import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Flame, Scale, Trash2, TrendingUp, Trophy, Utensils } from 'lucide-react';
import { db } from '../db/db';
import { deleteBodyMetricLog } from '../db/workoutRepo';
import {
  MUSCLE_GROUPS,
  type AppLanguage,
  type BodyMetricLog,
  type Exercise,
  type LateralityType,
  type MuscleGroup,
  type UserProfile,
} from '../types/models';
import { t, translateMuscleGroup } from '../i18n/translations';
import {
  calculateBMR,
  calculateE1RM,
  calculateSetVolume,
  estimateCardioCalories,
  estimateStrengthCalories,
  formatCompactNumber,
  formatDateHK,
  formatOneDecimal,
  formatShortDateHK,
  getWeekStartMs,
} from '../utils/metrics';

interface AnalyticsViewProps {
  exercises: Exercise[];
  bodyMetrics: BodyMetricLog[];
  profile: UserProfile;
  language: AppLanguage;
}

const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: '#16161A',
  border: '1px solid #383844',
  borderRadius: '12px',
  color: '#F4F4F6',
  fontSize: '12px',
  fontVariantNumeric: 'tabular-nums',
};

const AXIS_TICK_STYLE = { fill: '#8E8E98', fontSize: 11 };

function toLocalDayKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function AnalyticsView({
  exercises,
  bodyMetrics,
  profile,
  language,
}: AnalyticsViewProps) {
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>('');
  const [hasManualExercisePick, setHasManualExercisePick] = useState(false);
  const [muscleRange, setMuscleRange] = useState<'this_week' | 'last_4_weeks'>('this_week');
  const [prGroupFilter, setPrGroupFilter] = useState<'全部' | MuscleGroup>('全部');

  const completedWorkouts = useLiveQuery(
    () => db.workouts.where('status').equals('completed').toArray(),
    [],
  );
  const allWorkoutExercises = useLiveQuery(() => db.workoutExercises.toArray(), []);
  const allWorkoutSets = useLiveQuery(() => db.workoutSets.toArray(), []);
  const allCardioLogs = useLiveQuery(() => db.cardioLogs.toArray(), []);
  const allMealLogs = useLiveQuery(() => db.mealLogs.toArray(), []);

  const workoutDataLoaded = completedWorkouts !== undefined && allWorkoutSets !== undefined;

  const latestWeightKg = useMemo(
    () => bodyMetrics.find((m) => m.weightKg !== null)?.weightKg ?? null,
    [bodyMetrics],
  );

  const bmrResult = useMemo(
    () =>
      calculateBMR({
        weightKg: latestWeightKg,
        heightCm: profile.heightCm,
        age: profile.age,
        sex: profile.sex,
      }),
    [latestWeightKg, profile.heightCm, profile.age, profile.sex],
  );

  const exerciseById = useMemo(() => {
    const map = new Map<string, Exercise>();
    for (const ex of exercises) map.set(ex.id, ex);
    return map;
  }, [exercises]);

  const completedWorkoutMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof completedWorkouts>[number]>();
    for (const w of completedWorkouts ?? []) {
      map.set(w.id, w);
    }
    return map;
  }, [completedWorkouts]);

  const workoutExerciseById = useMemo(() => {
    const map = new Map<string, NonNullable<typeof allWorkoutExercises>[number]>();
    for (const we of allWorkoutExercises ?? []) {
      map.set(we.id, we);
    }
    return map;
  }, [allWorkoutExercises]);

  const validCompletedSets = useMemo(() => {
    return (allWorkoutSets ?? []).filter(
      (s) =>
        s.completed &&
        s.weightKg !== null &&
        s.reps !== null &&
        completedWorkoutMap.has(s.workoutId),
    );
  }, [allWorkoutSets, completedWorkoutMap]);

  const exercisesWithHistoryIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of validCompletedSets) set.add(s.exerciseId);
    return set;
  }, [validCompletedSets]);

  // Most recently completed exercise ID (for smart default dropdown selection)
  const mostRecentExerciseId = useMemo(() => {
    let bestId: string | null = null;
    let bestTs = -1;

    for (const s of validCompletedSets) {
      if (!exerciseById.has(s.exerciseId)) continue;
      const w = completedWorkoutMap.get(s.workoutId);
      const ts = s.completedAt ?? w?.finishedAt ?? w?.startedAt ?? 0;
      if (ts > bestTs) {
        bestTs = ts;
        bestId = s.exerciseId;
      }
    }
    return bestId;
  }, [validCompletedSets, exerciseById, completedWorkoutMap]);

  // Auto-select the most recently recorded exercise once IndexedDB finishes loading
  useEffect(() => {
    if (!workoutDataLoaded || exercises.length === 0) return;

    if (hasManualExercisePick && selectedExerciseId && exerciseById.has(selectedExerciseId)) {
      return;
    }

    const nextId = mostRecentExerciseId ?? exercises[0].id;
    if (nextId !== selectedExerciseId) {
      setSelectedExerciseId(nextId);
    }
  }, [
    workoutDataLoaded,
    exercises,
    hasManualExercisePick,
    selectedExerciseId,
    exerciseById,
    mostRecentExerciseId,
  ]);

  // 1. Single Exercise Weight & e1RM Trend Series
  const exerciseTrendData = useMemo(() => {
    if (!selectedExerciseId) return [];
    const byWorkout = new Map<
      string,
      { timestamp: number; maxWeight: number; maxE1RM: number }
    >();

    for (const s of validCompletedSets) {
      if (s.exerciseId !== selectedExerciseId) continue;
      const workout = completedWorkoutMap.get(s.workoutId);
      if (!workout) continue;

      const ts = workout.finishedAt ?? workout.startedAt;
      const w = s.weightKg ?? 0;
      const e1rm = calculateE1RM(w, s.reps);

      const prev = byWorkout.get(s.workoutId);
      if (!prev) {
        byWorkout.set(s.workoutId, { timestamp: ts, maxWeight: w, maxE1RM: e1rm });
      } else {
        prev.maxWeight = Math.max(prev.maxWeight, w);
        prev.maxE1RM = Math.max(prev.maxE1RM, e1rm);
      }
    }

    return Array.from(byWorkout.values())
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((item) => ({
        dateLabel: formatShortDateHK(item.timestamp),
        maxWeight: item.maxWeight,
        maxE1RM: item.maxE1RM,
      }));
  }, [selectedExerciseId, validCompletedSets, completedWorkoutMap]);

  // 2. Last 7 Days Calorie Balance (Intake vs. Total Expenditure = BMR*1.2 + Exercise)
  const sevenDayBalance = useMemo(() => {
    const sedentary = bmrResult?.sedentaryTdee ?? 0;
    const now = new Date();
    const days: Array<{
      key: string;
      label: string;
      intake: number;
      exerciseBurn: number;
      sedentaryBurn: number;
      totalBurn: number;
      net: number;
      hasMealLog: boolean;
    }> = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      days.push({
        key: toLocalDayKey(d.getTime()),
        label: i === 0 ? '今日' : formatShortDateHK(d.getTime()),
        intake: 0,
        exerciseBurn: 0,
        sedentaryBurn: sedentary,
        totalBurn: sedentary,
        net: -sedentary,
        hasMealLog: false,
      });
    }

    const dayMap = new Map(days.map((d) => [d.key, d]));

    // Sum meals per day
    for (const meal of allMealLogs ?? []) {
      const bucket = dayMap.get(toLocalDayKey(meal.loggedAt));
      if (bucket) {
        bucket.intake += meal.calories;
        bucket.hasMealLog = true;
      }
    }

    // Sum cardio & outdoor walking kcal per day
    const attachedCardioMinByWorkout = new Map<string, number>();
    for (const c of allCardioLogs ?? []) {
      const bucket = dayMap.get(toLocalDayKey(c.loggedAt));
      if (bucket) {
        bucket.exerciseBurn += estimateCardioCalories(c, latestWeightKg);
      }
      if (c.workoutId) {
        attachedCardioMinByWorkout.set(
          c.workoutId,
          (attachedCardioMinByWorkout.get(c.workoutId) ?? 0) + c.durationMinutes,
        );
      }
    }

    // Sum strength workout kcal per day
    const setCountByWorkout = new Map<string, number>();
    for (const s of validCompletedSets) {
      setCountByWorkout.set(s.workoutId, (setCountByWorkout.get(s.workoutId) ?? 0) + 1);
    }

    for (const w of completedWorkouts ?? []) {
      const ts = w.finishedAt ?? w.startedAt;
      const bucket = dayMap.get(toLocalDayKey(ts));
      if (!bucket) continue;
      bucket.exerciseBurn += estimateStrengthCalories({
        workout: w,
        completedSetCount: setCountByWorkout.get(w.id) ?? 0,
        attachedCardioMinutes: attachedCardioMinByWorkout.get(w.id) ?? 0,
        weightKg: latestWeightKg,
      });
    }

    for (const d of days) {
      d.totalBurn = d.sedentaryBurn + d.exerciseBurn;
      d.net = d.intake - d.totalBurn;
    }

    const loggedDays = days.filter((d) => d.hasMealLog);
    const cumulativeNetLogged = loggedDays.reduce((sum, d) => sum + d.net, 0);
    const cumulativeIntake = days.reduce((sum, d) => sum + d.intake, 0);
    const cumulativeBurn = days.reduce((sum, d) => sum + d.totalBurn, 0);

    return {
      days,
      loggedDaysCount: loggedDays.length,
      cumulativeNetLogged,
      cumulativeIntake,
      cumulativeBurn,
    };
  }, [bmrResult, allMealLogs, allCardioLogs, validCompletedSets, completedWorkouts, latestWeightKg]);

  // 3. Weekly Sets per Muscle Group Bar Chart
  const muscleSetsData = useMemo(() => {
    const now = Date.now();
    const thisWeekStart = getWeekStartMs(now);
    const cutoff =
      muscleRange === 'this_week'
        ? thisWeekStart
        : thisWeekStart - 3 * 7 * 24 * 60 * 60 * 1000;

    const counts = new Map<MuscleGroup, number>();
    for (const g of MUSCLE_GROUPS) counts.set(g, 0);

    for (const s of validCompletedSets) {
      const workout = completedWorkoutMap.get(s.workoutId);
      if (!workout) continue;
      const ts = workout.finishedAt ?? workout.startedAt;
      if (ts < cutoff) continue;

      const we = workoutExerciseById.get(s.workoutExerciseId);
      const liveEx = exerciseById.get(s.exerciseId);
      const group = liveEx?.muscleGroup ?? we?.muscleGroupSnapshot;
      if (group) {
        counts.set(group, (counts.get(group) ?? 0) + 1);
      }
    }

    return MUSCLE_GROUPS.map((group) => ({
      group,
      sets: counts.get(group) ?? 0,
    }));
  }, [muscleRange, validCompletedSets, completedWorkoutMap, workoutExerciseById, exerciseById]);

  // 4. Weekly Exercise Calorie Expenditure (Last 6 Weeks Stacked Bar)
  const weeklyBurnData = useMemo(() => {
    const currentWeekStart = getWeekStartMs(Date.now());
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const buckets: Array<{
      weekStart: number;
      label: string;
      strengthKcal: number;
      cardioKcal: number;
    }> = [];

    for (let i = 5; i >= 0; i--) {
      const ws = currentWeekStart - i * weekMs;
      buckets.push({
        weekStart: ws,
        label: i === 0 ? '本週' : formatShortDateHK(ws),
        strengthKcal: 0,
        cardioKcal: 0,
      });
    }

    const bucketMap = new Map(buckets.map((b) => [b.weekStart, b]));

    const setCountByWorkout = new Map<string, number>();
    for (const s of validCompletedSets) {
      setCountByWorkout.set(s.workoutId, (setCountByWorkout.get(s.workoutId) ?? 0) + 1);
    }

    const attachedCardioMinByWorkout = new Map<string, number>();
    for (const c of allCardioLogs ?? []) {
      const ws = getWeekStartMs(c.loggedAt);
      const bucket = bucketMap.get(ws);
      if (bucket) {
        bucket.cardioKcal += estimateCardioCalories(c, latestWeightKg);
      }
      if (c.workoutId) {
        attachedCardioMinByWorkout.set(
          c.workoutId,
          (attachedCardioMinByWorkout.get(c.workoutId) ?? 0) + c.durationMinutes,
        );
      }
    }

    for (const w of completedWorkouts ?? []) {
      const ts = w.finishedAt ?? w.startedAt;
      const ws = getWeekStartMs(ts);
      const bucket = bucketMap.get(ws);
      if (!bucket) continue;

      const setCount = setCountByWorkout.get(w.id) ?? 0;
      const attachedMin = attachedCardioMinByWorkout.get(w.id) ?? 0;
      bucket.strengthKcal += estimateStrengthCalories({
        workout: w,
        completedSetCount: setCount,
        attachedCardioMinutes: attachedMin,
        weightKg: latestWeightKg,
      });
    }

    return buckets.map((b) => ({
      ...b,
      totalKcal: b.strengthKcal + b.cardioKcal,
    }));
  }, [completedWorkouts, validCompletedSets, allCardioLogs, latestWeightKg]);

  const thisWeekBurn = weeklyBurnData[weeklyBurnData.length - 1]?.totalKcal ?? 0;

  // 5. Body Weight & Body Fat Trend
  const bodyTrendData = useMemo(() => {
    return [...bodyMetrics]
      .sort((a, b) => a.recordedAt - b.recordedAt)
      .slice(-24)
      .map((m) => ({
        dateLabel: formatShortDateHK(m.recordedAt),
        weightKg: m.weightKg,
        bodyFatPercent: m.bodyFatPercent,
      }));
  }, [bodyMetrics]);

  // 6. Historical PR Leaderboard
  const prRecords = useMemo(() => {
    const byExercise = new Map<
      string,
      {
        exerciseId: string;
        name: string;
        standardName?: string;
        muscleGroup: MuscleGroup;
        laterality: LateralityType;
        bestWeight: number;
        bestE1RM: number;
        bestE1RMDate: number;
        bestSessionVolume: number;
        volumeByWorkout: Map<string, number>;
      }
    >();

    for (const s of validCompletedSets) {
      const workout = completedWorkoutMap.get(s.workoutId);
      if (!workout) continue;
      const liveEx = exerciseById.get(s.exerciseId);
      const we = workoutExerciseById.get(s.workoutExerciseId);

      const name = liveEx?.name ?? we?.exerciseNameSnapshot ?? '未命名動作';
      const standardName = liveEx?.standardName ?? we?.standardNameSnapshot;
      const muscleGroup = liveEx?.muscleGroup ?? we?.muscleGroupSnapshot ?? '胸';
      const laterality = liveEx?.laterality ?? we?.lateralitySnapshot ?? '雙邊';

      let entry = byExercise.get(s.exerciseId);
      if (!entry) {
        entry = {
          exerciseId: s.exerciseId,
          name,
          standardName,
          muscleGroup,
          laterality,
          bestWeight: 0,
          bestE1RM: 0,
          bestE1RMDate: workout.finishedAt ?? workout.startedAt,
          bestSessionVolume: 0,
          volumeByWorkout: new Map<string, number>(),
        };
        byExercise.set(s.exerciseId, entry);
      }

      const w = s.weightKg ?? 0;
      const r = s.reps ?? 0;
      const e1rm = calculateE1RM(w, r);
      const vol = calculateSetVolume(w, r, laterality);

      if (w > entry.bestWeight) entry.bestWeight = w;
      if (e1rm >= entry.bestE1RM) {
        entry.bestE1RM = e1rm;
        entry.bestE1RMDate = workout.finishedAt ?? workout.startedAt;
      }

      const prevWorkoutVol = entry.volumeByWorkout.get(s.workoutId) ?? 0;
      const nextWorkoutVol = Math.round((prevWorkoutVol + vol) * 10) / 10;
      entry.volumeByWorkout.set(s.workoutId, nextWorkoutVol);
      if (nextWorkoutVol > entry.bestSessionVolume) {
        entry.bestSessionVolume = nextWorkoutVol;
      }
    }

    return Array.from(byExercise.values())
      .filter((r) => prGroupFilter === '全部' || r.muscleGroup === prGroupFilter)
      .sort((a, b) => b.bestE1RM - a.bestE1RM);
  }, [validCompletedSets, completedWorkoutMap, exerciseById, workoutExerciseById, prGroupFilter]);

  const selectedExercise = exerciseById.get(selectedExerciseId);
  const netDeficitLabel =
    sevenDayBalance.cumulativeNetLogged <= 0 ? '累計熱量赤字' : '累計熱量盈餘';

  return (
    <section className="space-y-4" aria-label="數據與趨勢分析">
      {/* 1. Single Exercise Weight / e1RM Line Chart */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(language, 'exerciseGrowthTitle')}
            </h2>
          </div>
          {selectedExercise?.laterality === '單邊輪流' && (
            <span className="rounded bg-accent-cyan/15 px-2 py-0.5 text-[10px] font-bold text-accent-cyan">
              單邊 e1RM
            </span>
          )}
        </div>

        <label htmlFor="analytics-exercise-select" className="sr-only">
          選擇要查看成長曲線的動作
        </label>
        <select
          id="analytics-exercise-select"
          value={selectedExerciseId}
          onChange={(e) => {
            setHasManualExercisePick(true);
            setSelectedExerciseId(e.target.value);
          }}
          className="mb-3 min-h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-sm font-bold text-text-primary focus:border-accent-volt"
        >
          {exercises.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}（{ex.muscleGroup}）{exercisesWithHistoryIds.has(ex.id) ? '' : ' — 尚無紀錄'}
            </option>
          ))}
        </select>

        {exerciseTrendData.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-subtle bg-bg-canvas px-4 py-8 text-center text-xs text-text-muted">
            此動作尚無已完成訓練紀錄，完成重訓後即自動繪製重量與 e1RM 曲線。
          </div>
        ) : (
          <>
            <div className="mb-2 flex items-center gap-4 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-accent-volt">
                <span className="h-2 w-2 rounded-full bg-accent-volt" aria-hidden="true" />
                預估 e1RM (kg)
              </span>
              <span className="inline-flex items-center gap-1.5 text-accent-cyan">
                <span className="h-2 w-2 rounded-full bg-accent-cyan" aria-hidden="true" />
                最高重量 (kg)
              </span>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={exerciseTrendData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#26262E" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="dateLabel" tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
                  <YAxis tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
                  <Tooltip
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                    formatter={(value, name) => [
                      `${formatCompactNumber(Number(value))} kg`,
                      name === 'maxE1RM' ? '預估 e1RM' : '最高重量',
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="maxE1RM"
                    stroke="#CCFF00"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#CCFF00', strokeWidth: 0 }}
                    activeDot={{ r: 6 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="maxWeight"
                    stroke="#00E5FF"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#00E5FF', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>

      {/* 2. Weekly Calorie Intake vs. Expenditure & Deficit Review (Last 7 Days) */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Utensils className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(language, 'weeklyDeficitTitle')}
            </h2>
          </div>
          <span className="tabular-nums text-xs text-text-muted">{t(language, 'last7Days')}</span>
        </div>

        {!bmrResult ? (
          <div className="mb-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs leading-relaxed text-text-primary">
            請先於「設定」填寫身高、年齡與性別，並於儀表板記錄體重，即可自動套用久坐消耗（BMR × 1.2）計算每日熱量赤字。
          </div>
        ) : (
          <div className="mb-3 grid grid-cols-2 gap-2.5 rounded-xl border border-border-subtle bg-bg-canvas p-3 tabular-nums">
            <div>
              <div className="text-[11px] text-text-muted">
                {netDeficitLabel}（已記 {sevenDayBalance.loggedDaysCount}/7 天）
              </div>
              <div
                className={[
                  'mt-0.5 text-xl font-extrabold',
                  sevenDayBalance.loggedDaysCount === 0
                    ? 'text-text-muted'
                    : sevenDayBalance.cumulativeNetLogged <= 0
                      ? 'text-accent-volt'
                      : 'text-warning',
                ].join(' ')}
              >
                {sevenDayBalance.loggedDaysCount === 0
                  ? '--'
                  : `${sevenDayBalance.cumulativeNetLogged > 0 ? '+' : ''}${sevenDayBalance.cumulativeNetLogged.toLocaleString('zh-HK')} kcal`}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-text-muted">近 7 天總消耗（基礎+運動）</div>
              <div className="mt-0.5 text-xl font-extrabold text-accent-cyan">
                {sevenDayBalance.cumulativeBurn.toLocaleString('zh-HK')}
                <span className="ml-1 text-xs font-medium text-text-muted">kcal</span>
              </div>
            </div>
          </div>
        )}

        <div className="mb-2 flex items-center gap-4 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 text-accent-volt">
            <span className="h-2 w-2 rounded-full bg-accent-volt" aria-hidden="true" />
            飲食攝取 (kcal)
          </span>
          <span className="inline-flex items-center gap-1.5 text-accent-cyan">
            <span className="h-2 w-2 rounded-full bg-accent-cyan" aria-hidden="true" />
            每日總消耗 (kcal)
          </span>
        </div>

        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={sevenDayBalance.days}
              margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              barGap={3}
            >
              <CartesianGrid stroke="#26262E" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                contentStyle={TOOLTIP_CONTENT_STYLE}
                formatter={(value, name) => [
                  `${Number(value).toLocaleString('zh-HK')} kcal`,
                  name === 'intake' ? '飲食攝取' : '每日總消耗',
                ]}
              />
              <Bar dataKey="intake" fill="#CCFF00" radius={[5, 5, 0, 0]} maxBarSize={18} />
              <Bar dataKey="totalBurn" fill="#00E5FF" radius={[5, 5, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Compact 7-day net deficit strip */}
        {bmrResult && (
          <div className="mt-3 grid grid-cols-7 gap-1 border-t border-border-subtle pt-2.5 text-center tabular-nums">
            {sevenDayBalance.days.map((d) => (
              <div key={d.key} className="rounded-lg bg-bg-canvas px-0.5 py-1.5">
                <div className="text-[10px] text-text-muted">{d.label}</div>
                <div
                  className={[
                    'mt-0.5 text-[10px] font-extrabold',
                    !d.hasMealLog
                      ? 'text-text-muted/50'
                      : d.net <= 0
                        ? 'text-accent-volt'
                        : 'text-warning',
                  ].join(' ')}
                >
                  {!d.hasMealLog ? '--' : `${d.net > 0 ? '+' : ''}${d.net}`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Weekly Sets per Muscle Group Bar Chart */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(language, 'muscleSetsTitle')}
            </h2>
          </div>

          <div className="flex rounded-xl border border-border-subtle bg-bg-canvas p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setMuscleRange('this_week')}
              aria-pressed={muscleRange === 'this_week'}
              className={[
                'min-h-11 rounded-lg px-3 transition-colors duration-150',
                muscleRange === 'this_week'
                  ? 'bg-accent-volt text-bg-canvas'
                  : 'text-text-muted hover:text-text-primary',
              ].join(' ')}
            >
              {t(language, 'thisWeek')}
            </button>
            <button
              type="button"
              onClick={() => setMuscleRange('last_4_weeks')}
              aria-pressed={muscleRange === 'last_4_weeks'}
              className={[
                'min-h-11 rounded-lg px-3 transition-colors duration-150',
                muscleRange === 'last_4_weeks'
                  ? 'bg-accent-volt text-bg-canvas'
                  : 'text-text-muted hover:text-text-primary',
              ].join(' ')}
            >
              {t(language, 'last4Weeks')}
            </button>
          </div>
        </div>

        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={muscleSetsData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid stroke="#26262E" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="group" tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(204, 255, 0, 0.08)' }}
                contentStyle={TOOLTIP_CONTENT_STYLE}
                formatter={(value) => [`${value} 組`, '完成組數']}
              />
              <Bar dataKey="sets" fill="#CCFF00" radius={[6, 6, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 4. Weekly Exercise Calorie Expenditure Trend */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(language, 'weeklyBurnTitle')}
            </h2>
          </div>
          <span className="tabular-nums text-xs font-extrabold text-accent-cyan">
            本週 ~{formatCompactNumber(thisWeekBurn)} kcal
          </span>
        </div>

        {bmrResult ? (
          <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2 text-xs tabular-nums">
            <div>
              <span className="text-text-muted">久坐日常基準</span>
              <div className="font-extrabold text-text-primary">
                {bmrResult.sedentaryTdee.toLocaleString('zh-HK')} kcal/日
              </div>
            </div>
            <div>
              <span className="text-text-muted">本週日均運動消耗</span>
              <div className="font-extrabold text-accent-volt">
                +{Math.round(thisWeekBurn / 7).toLocaleString('zh-HK')} kcal/日
              </div>
            </div>
          </div>
        ) : (
          <p className="mb-3 rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2 text-[11px] text-text-muted">
            於「設定」填寫身高、年齡與性別，即可顯示 Mifflin-St Jeor 久坐消耗基準對照。
          </p>
        )}

        <div className="mb-2 flex items-center gap-4 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 text-accent-volt">
            <span className="h-2 w-2 rounded-full bg-accent-volt" aria-hidden="true" />
            重訓消耗
          </span>
          <span className="inline-flex items-center gap-1.5 text-accent-cyan">
            <span className="h-2 w-2 rounded-full bg-accent-cyan" aria-hidden="true" />
            有氧 / 步行消耗
          </span>
        </div>

        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeklyBurnData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#26262E" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(0, 229, 255, 0.08)' }}
                contentStyle={TOOLTIP_CONTENT_STYLE}
                formatter={(value, name) => [
                  `${value} kcal`,
                  name === 'strengthKcal' ? '重訓消耗' : '有氧 / 步行',
                ]}
              />
              <Bar dataKey="strengthKcal" stackId="burn" fill="#CCFF00" maxBarSize={32} />
              <Bar
                dataKey="cardioKcal"
                stackId="burn"
                fill="#00E5FF"
                radius={[6, 6, 0, 0]}
                maxBarSize={32}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 5. Body Weight & Body Fat Dual-Axis Trend */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(language, 'bodyTrendTitle')}
            </h2>
          </div>
          <span className="tabular-nums text-xs text-text-muted">共 {bodyMetrics.length} 筆</span>
        </div>

        {bodyTrendData.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-subtle bg-bg-canvas px-4 py-8 text-center text-xs text-text-muted">
            尚未記錄身體數據，點擊儀表板「最新身體數據」卡片即可快速新增。
          </div>
        ) : (
          <>
            <div className="mb-2 flex items-center gap-4 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-text-primary">
                <span className="h-2 w-2 rounded-full bg-text-primary" aria-hidden="true" />
                體重 (kg)
              </span>
              <span className="inline-flex items-center gap-1.5 text-accent-cyan">
                <span className="h-2 w-2 rounded-full bg-accent-cyan" aria-hidden="true" />
                體脂率 (%)
              </span>
            </div>

            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={bodyTrendData} margin={{ top: 8, right: -12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#26262E" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="dateLabel" tick={AXIS_TICK_STYLE} axisLine={false} tickLine={false} />
                  <YAxis
                    yAxisId="weight"
                    tick={AXIS_TICK_STYLE}
                    axisLine={false}
                    tickLine={false}
                    domain={['auto', 'auto']}
                  />
                  <YAxis
                    yAxisId="fat"
                    orientation="right"
                    tick={{ fill: '#00E5FF', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                    formatter={(value, name) => [
                      name === 'weightKg'
                        ? `${formatOneDecimal(Number(value))} kg`
                        : `${formatOneDecimal(Number(value))} %`,
                      name === 'weightKg' ? '體重' : '體脂率',
                    ]}
                  />
                  <Line
                    yAxisId="weight"
                    type="monotone"
                    dataKey="weightKg"
                    stroke="#F4F4F6"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{ r: 4, fill: '#F4F4F6', strokeWidth: 0 }}
                  />
                  <Line
                    yAxisId="fat"
                    type="monotone"
                    dataKey="bodyFatPercent"
                    stroke="#00E5FF"
                    strokeWidth={2}
                    connectNulls
                    dot={{ r: 3.5, fill: '#00E5FF', strokeWidth: 0 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <ul className="mt-3 divide-y divide-border-subtle border-t border-border-subtle pt-2">
              {bodyMetrics.slice(0, 5).map((m) => (
                <li
                  key={m.id}
                  className="tabular-nums flex items-center justify-between gap-2 py-2 text-xs"
                >
                  <span className="text-text-muted">{formatDateHK(m.recordedAt)}</span>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {m.weightKg != null && (
                      <span className="font-bold text-text-primary">
                        {formatOneDecimal(m.weightKg)} kg
                      </span>
                    )}
                    {m.bodyFatPercent != null && (
                      <span className="font-bold text-accent-cyan">
                        {formatOneDecimal(m.bodyFatPercent)}%
                      </span>
                    )}
                    {m.waistCm != null && (
                      <span className="text-text-muted">
                        腰 {formatOneDecimal(m.waistCm)} cm
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteBodyMetricLog(m.id)}
                      aria-label="刪除此筆身體數據"
                      className="flex h-11 w-11 items-center justify-center rounded-xl text-text-muted hover:bg-bg-elevated hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* 6. Historical PR Leaderboard */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-warning" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(language, 'prLeaderboardTitle')}
            </h2>
          </div>
          <span className="tabular-nums text-xs text-text-muted">{prRecords.length} 項動作</span>
        </div>

        <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-0.5">
          {(['全部', ...MUSCLE_GROUPS] as const).map((group) => {
            const active = prGroupFilter === group;
            return (
              <button
                key={group}
                type="button"
                onClick={() => setPrGroupFilter(group)}
                aria-pressed={active}
                className={[
                  'min-h-11 shrink-0 rounded-xl border px-3 text-xs font-bold transition-colors duration-150',
                  active
                    ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                    : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                ].join(' ')}
              >
                {group === '全部' ? t(language, 'allGroups') : translateMuscleGroup(language, group)}
              </button>
            );
          })}
        </div>

        {prRecords.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-subtle bg-bg-canvas px-4 py-6 text-center text-xs text-text-muted">
            尚無此分類的歷史 PR 紀錄
          </div>
        ) : (
          <ul className="space-y-2">
            {prRecords.map((rec) => (
              <li
                key={rec.exerciseId}
                className="rounded-xl border border-border-subtle bg-bg-canvas p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-text-primary">
                      {rec.name}
                    </div>
                    {rec.standardName && (
                      <div className="truncate text-[11px] font-medium text-text-muted">
                        {rec.standardName}
                      </div>
                    )}
                  </div>
                  <span className="tabular-nums shrink-0 text-[11px] text-text-muted">
                    {formatDateHK(rec.bestE1RMDate)}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-lg bg-bg-surface px-2 py-1.5">
                    <div className="text-[10px] text-text-muted">最高重量</div>
                    <div className="text-sm font-extrabold text-text-primary">
                      {formatCompactNumber(rec.bestWeight)} kg
                    </div>
                  </div>
                  <div className="rounded-lg bg-bg-surface px-2 py-1.5">
                    <div className="text-[10px] text-text-muted">最高 e1RM</div>
                    <div className="text-sm font-extrabold text-accent-volt">
                      {formatCompactNumber(rec.bestE1RM)} kg
                    </div>
                  </div>
                  <div className="rounded-lg bg-bg-surface px-2 py-1.5">
                    <div className="text-[10px] text-text-muted">
                      最高總量{rec.laterality === '單邊輪流' ? ' (×2)' : ''}
                    </div>
                    <div className="text-sm font-extrabold text-accent-cyan">
                      {formatCompactNumber(rec.bestSessionVolume)} kg
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
