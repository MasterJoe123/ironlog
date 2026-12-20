import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Dumbbell,
  Flame,
  Footprints,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  Trophy,
  Utensils,
  X,
} from 'lucide-react';
import { db } from '../db/db';
import {
  deleteCardioLog,
  deleteMealLog,
  getLastCompletedWorkoutPreview,
  startBlankWorkout,
  startWorkoutFromLastSession,
  type LastWorkoutPreview,
} from '../db/workoutRepo';
import {
  type AppSettings,
  type BodyMetricLog,
  type CardioLog,
  type CoachSummaryScope,
  type MealLog,
  type WorkoutExercise,
  type WorkoutSession,
  type WorkoutSet,
} from '../types/models';
import {
  calculateBMR,
  calculateE1RM,
  calculateFFMI,
  calculateLeanBodyMass,
  calculateSetVolume,
  daysSince,
  estimateCardioCalories,
  estimateStrengthCalories,
  formatCompactNumber,
  formatDateHK,
  formatDateTimeHK,
  formatElapsedClock,
  formatOneDecimal,
} from '../utils/metrics';
import {
  generateHolisticCoachSummary,
  generateWorkoutCoachFeedback,
  getPeriodKeyForScope,
} from '../utils/aiCoach';
import { hasConfiguredAiKey } from '../utils/storage';
import { t, translateCardioLabel, translateMealCategory } from '../i18n/translations';
import { BodyMetricModal } from './BodyMetricModal';
import { MealQuickLogModal } from './MealQuickLogModal';
import { MarkdownText } from './MarkdownText';
import { formatCardioSummary } from './CardioSection';

interface DashboardViewProps {
  activeWorkout: WorkoutSession | undefined;
  bodyMetrics: BodyMetricLog[];
  settings: AppSettings;
  pendingDetailWorkoutId: string | null;
  onConsumePendingDetail: () => void;
  onGoToWorkout: () => void;
  onGoToSettings: () => void;
  onNotify: (message: string) => void;
}

type FeedEntry =
  | {
      kind: 'workout';
      id: string;
      timestamp: number;
      workout: WorkoutSession;
      exerciseCount: number;
      completedSetCount: number;
      totalVolume: number;
      cardioMinutes: number;
      estimatedKcal: number;
      prCount: number;
    }
  | {
      kind: 'cardio';
      id: string;
      timestamp: number;
      cardio: CardioLog;
      estimatedKcal: number;
    };

interface WorkoutDetailData {
  workout: WorkoutSession;
  estimatedKcal: number;
  exercises: Array<{
    item: WorkoutExercise;
    sets: WorkoutSet[];
  }>;
  cardios: CardioLog[];
}

function getTodayBounds(): { start: number; end: number } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  return { start, end };
}

export function DashboardView({
  activeWorkout,
  bodyMetrics,
  settings,
  pendingDetailWorkoutId,
  onConsumePendingDetail,
  onGoToWorkout,
  onGoToSettings,
  onNotify,
}: DashboardViewProps) {
  const lang = settings.language;

  const [lastPreview, setLastPreview] = useState<LastWorkoutPreview | null>(null);
  const [showBodyModal, setShowBodyModal] = useState(false);
  const [showMealModal, setShowMealModal] = useState(false);
  const [showTodayMeals, setShowTodayMeals] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<WorkoutDetailData | null>(null);
  const [selectedCardio, setSelectedCardio] = useState<CardioLog | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Holistic AI Coach Summary state (Daily / Weekly persisted in IndexedDB)
  const [summaryScope, setSummaryScope] = useState<CoachSummaryScope>('daily');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const autoTriggeredWorkoutRef = useRef<string | null>(null);

  const currentPeriodKey = getPeriodKeyForScope(summaryScope);
  const savedSummary = useLiveQuery(
    () =>
      db.coachSummaries
        .where('[scope+periodKey]')
        .equals([summaryScope, currentPeriodKey])
        .first(),
    [summaryScope, currentPeriodKey],
  );

  const latestWeightEntry = bodyMetrics.find((item) => item.weightKg !== null) ?? null;
  const latestFatEntry = bodyMetrics.find((item) => item.bodyFatPercent !== null) ?? null;
  const latestWaistEntry = bodyMetrics.find((item) => item.waistCm != null) ?? null;
  const latestMetricTimestamp = bodyMetrics[0]?.recordedAt ?? null;
  const latestWeightKg = latestWeightEntry?.weightKg ?? null;

  const leanMass = calculateLeanBodyMass(
    latestWeightKg,
    latestFatEntry?.bodyFatPercent ?? null,
  );
  const ffmi = calculateFFMI(leanMass, settings.profile.heightCm);
  const bmrStats = useMemo(
    () =>
      calculateBMR({
        weightKg: latestWeightKg,
        heightCm: settings.profile.heightCm,
        age: settings.profile.age,
        sex: settings.profile.sex,
      }),
    [latestWeightKg, settings.profile.heightCm, settings.profile.age, settings.profile.sex],
  );

  // Today's meals (Daily Sum)
  const todayMeals = useLiveQuery(async (): Promise<MealLog[]> => {
    const { start, end } = getTodayBounds();
    const list = await db.mealLogs.where('loggedAt').between(start, end).toArray();
    return list.sort((a, b) => b.loggedAt - a.loggedAt);
  }, []);

  const todayExerciseBurn = useLiveQuery(async (): Promise<number> => {
    const { start, end } = getTodayBounds();
    const [completedWorkouts, allCardios] = await Promise.all([
      db.workouts.where('status').equals('completed').toArray(),
      db.cardioLogs.where('loggedAt').between(start, end).toArray(),
    ]);

    const cardioKcal = allCardios.reduce(
      (sum, c) => sum + estimateCardioCalories(c, latestWeightKg),
      0,
    );

    const todayWorkouts = completedWorkouts.filter((w) => {
      const ts = w.finishedAt ?? w.startedAt;
      return ts >= start && ts <= end;
    });

    let strengthKcal = 0;
    for (const w of todayWorkouts) {
      const [sets, attached] = await Promise.all([
        db.workoutSets.where('workoutId').equals(w.id).toArray(),
        db.cardioLogs.where('workoutId').equals(w.id).toArray(),
      ]);
      const completedCount = sets.filter((s) => s.completed).length;
      const attachedMin = attached.reduce((sum, c) => sum + c.durationMinutes, 0);
      strengthKcal += estimateStrengthCalories({
        workout: w,
        completedSetCount: completedCount,
        attachedCardioMinutes: attachedMin,
        weightKg: latestWeightKg,
      });
    }

    return strengthKcal + cardioKcal;
  }, [latestWeightKg]);

  const dailyTotals = useMemo(() => {
    const list = todayMeals ?? [];
    return {
      calories: list.reduce((sum, m) => sum + m.calories, 0),
      proteinG: Math.round(list.reduce((sum, m) => sum + m.proteinG, 0) * 10) / 10,
      carbsG: Math.round(list.reduce((sum, m) => sum + m.carbsG, 0) * 10) / 10,
      fatG: Math.round(list.reduce((sum, m) => sum + m.fatG, 0) * 10) / 10,
    };
  }, [todayMeals]);

  const todayTotalBurn = bmrStats ? bmrStats.sedentaryTdee + (todayExerciseBurn ?? 0) : null;
  const proteinTargetG = latestWeightKg ? Math.round(latestWeightKg * 1.8) : 130;

  const recentFeed = useLiveQuery(async (): Promise<FeedEntry[]> => {
    const [completedWorkouts, allStandaloneCardio] = await Promise.all([
      db.workouts.where('status').equals('completed').toArray(),
      db.cardioLogs.orderBy('loggedAt').reverse().limit(30).toArray(),
    ]);

    completedWorkouts.sort(
      (a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt),
    );
    const latestWorkouts = completedWorkouts.slice(0, 12);

    const workoutEntries: FeedEntry[] = [];
    for (const workout of latestWorkouts) {
      const [exs, sets, cardios] = await Promise.all([
        db.workoutExercises.where('workoutId').equals(workout.id).toArray(),
        db.workoutSets.where('workoutId').equals(workout.id).toArray(),
        db.cardioLogs.where('workoutId').equals(workout.id).toArray(),
      ]);

      const lateralityMap = new Map<string, '雙邊' | '單邊輪流'>();
      for (const ex of exs) {
        lateralityMap.set(ex.id, ex.lateralitySnapshot);
      }

      const completedSets = sets.filter((s) => s.completed);
      const totalVolume = completedSets.reduce(
        (sum, s) =>
          sum +
          calculateSetVolume(
            s.weightKg,
            s.reps,
            lateralityMap.get(s.workoutExerciseId) ?? '雙邊',
          ),
        0,
      );
      const cardioMinutes = cardios.reduce((sum, c) => sum + c.durationMinutes, 0);
      const cardioKcal = cardios.reduce(
        (sum, c) => sum + estimateCardioCalories(c, latestWeightKg),
        0,
      );
      const strengthKcal = estimateStrengthCalories({
        workout,
        completedSetCount: completedSets.length,
        attachedCardioMinutes: cardioMinutes,
        weightKg: latestWeightKg,
      });

      const prCount = completedSets.filter(
        (s) => s.isPRWeight || s.isPRE1RM || s.isPRVolume,
      ).length;

      workoutEntries.push({
        kind: 'workout',
        id: `w-${workout.id}`,
        timestamp: workout.finishedAt ?? workout.startedAt,
        workout,
        exerciseCount: exs.length,
        completedSetCount: completedSets.length,
        totalVolume,
        cardioMinutes,
        estimatedKcal: strengthKcal + cardioKcal,
        prCount,
      });
    }

    const cardioEntries: FeedEntry[] = allStandaloneCardio
      .filter((c) => c.workoutId === null)
      .slice(0, 12)
      .map((cardio) => ({
        kind: 'cardio',
        id: `c-${cardio.id}`,
        timestamp: cardio.loggedAt,
        cardio,
        estimatedKcal: estimateCardioCalories(cardio, latestWeightKg),
      }));

    return [...workoutEntries, ...cardioEntries]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 12);
  }, [latestWeightKg]);

  useEffect(() => {
    if (activeWorkout) return;
    let active = true;
    getLastCompletedWorkoutPreview()
      .then((res) => {
        if (active) setLastPreview(res);
      })
      .catch(() => {
        // Ignore transient read issues
      });
    return () => {
      active = false;
    };
  }, [activeWorkout, recentFeed?.length]);

  const handleGenerateHolisticSummary = async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      await generateHolisticCoachSummary(summaryScope, settings);
      onNotify(
        summaryScope === 'daily'
          ? '✓ 今日 AI 教練總結已生成並存檔'
          : '✓ 本週 AI 教練回顧已生成並存檔',
      );
    } catch (err: unknown) {
      setSummaryError(err instanceof Error ? err.message : '生成 AI 教練總結失敗');
    } finally {
      setSummaryLoading(false);
    }
  };

  const openWorkoutDetailById = useCallback(
    async (workoutId: string, overrideKcal?: number) => {
      const workout = await db.workouts.get(workoutId);
      if (!workout) return;

      const [allExercises, exs, sets, cardios] = await Promise.all([
        db.exercises.toArray(),
        db.workoutExercises
          .where('[workoutId+order]')
          .between([workout.id, -Infinity], [workout.id, Infinity])
          .toArray(),
        db.workoutSets.where('workoutId').equals(workout.id).toArray(),
        db.cardioLogs.where('workoutId').equals(workout.id).toArray(),
      ]);

      const exById = new Map(allExercises.map((e) => [e.id, e]));
      const completedSets = sets.filter((s) => s.completed);
      const cardioMinutes = cardios.reduce((sum, c) => sum + c.durationMinutes, 0);
      const cardioKcal = cardios.reduce(
        (sum, c) => sum + estimateCardioCalories(c, latestWeightKg),
        0,
      );
      const estimatedKcal =
        overrideKcal ??
        estimateStrengthCalories({
          workout,
          completedSetCount: completedSets.length,
          attachedCardioMinutes: cardioMinutes,
          weightKg: latestWeightKg,
        }) + cardioKcal;

      const grouped = exs.map((item) => ({
        item: {
          ...item,
          standardNameSnapshot: item.standardNameSnapshot ?? exById.get(item.exerciseId)?.standardName,
        },
        sets: completedSets
          .filter((s) => s.workoutExerciseId === item.id)
          .sort((a, b) => a.setNumber - b.setNumber),
      }));

      setAiError(null);
      setSelectedDetail({
        workout,
        estimatedKcal,
        exercises: grouped,
        cardios: cardios.sort((a, b) => a.loggedAt - b.loggedAt),
      });
    },
    [latestWeightKg],
  );

  const handleGenerateCoachFeedback = useCallback(
    async (workoutId: string) => {
      setAiLoading(true);
      setAiError(null);
      try {
        const feedback = await generateWorkoutCoachFeedback(workoutId, settings);
        setSelectedDetail((prev) =>
          prev && prev.workout.id === workoutId
            ? {
                ...prev,
                workout: {
                  ...prev.workout,
                  aiCoachFeedback: feedback,
                  aiCoachGeneratedAt: Date.now(),
                },
              }
            : prev,
        );
        onNotify('✓ AI 教練點評已生成並儲存');
      } catch (err: unknown) {
        setAiError(err instanceof Error ? err.message : '生成 AI 教練點評失敗');
      } finally {
        setAiLoading(false);
      }
    },
    [settings, onNotify],
  );

  useEffect(() => {
    if (!pendingDetailWorkoutId) return;
    const id = pendingDetailWorkoutId;
    onConsumePendingDetail();

    void openWorkoutDetailById(id).then(() => {
      if (
        settings.autoGenerateAiFeedback &&
        hasConfiguredAiKey(settings) &&
        autoTriggeredWorkoutRef.current !== id
      ) {
        autoTriggeredWorkoutRef.current = id;
        void handleGenerateCoachFeedback(id);
      }
    });
  }, [
    pendingDetailWorkoutId,
    onConsumePendingDetail,
    openWorkoutDetailById,
    settings,
    handleGenerateCoachFeedback,
  ]);

  const kcalProgressPct =
    todayTotalBurn && todayTotalBurn > 0
      ? Math.min(100, Math.round((dailyTotals.calories / todayTotalBurn) * 100))
      : 0;
  const proteinProgressPct =
    proteinTargetG > 0
      ? Math.min(100, Math.round((dailyTotals.proteinG / proteinTargetG) * 100))
      : 0;

  return (
    <section className="space-y-4" aria-label={t(lang, 'navDashboard')}>
      {/* 1. Pinned Latest Body Metrics Interactive Card */}
      <button
        type="button"
        onClick={() => setShowBodyModal(true)}
        className="block w-full rounded-2xl border border-border-subtle bg-bg-surface p-4 text-left transition-colors duration-150 hover:border-border-strong active:bg-bg-elevated"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(lang, 'latestBodyMetrics')}
            </h2>
          </div>

          <span className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-accent-cyan/40 bg-accent-cyan/10 px-2.5 text-xs font-bold text-accent-cyan">
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
            {t(lang, 'logBtn')}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2.5">
            <div className="text-xs text-text-muted">{t(lang, 'weight')}</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="tabular-nums text-2xl font-extrabold text-text-primary">
                {latestWeightKg != null ? formatOneDecimal(latestWeightKg) : '--'}
              </span>
              <span className="text-xs font-medium text-text-muted">kg</span>
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2.5">
            <div className="text-xs text-text-muted">{t(lang, 'bodyFat')}</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="tabular-nums text-2xl font-extrabold text-accent-cyan">
                {latestFatEntry?.bodyFatPercent != null
                  ? formatOneDecimal(latestFatEntry.bodyFatPercent)
                  : '--'}
              </span>
              <span className="text-xs font-medium text-text-muted">%</span>
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2.5">
            <div className="text-xs text-text-muted">{t(lang, 'leanMass')}</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="tabular-nums text-2xl font-extrabold text-text-primary">
                {leanMass != null ? formatOneDecimal(leanMass) : '--'}
              </span>
              <span className="text-xs font-medium text-text-muted">kg</span>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span className="text-text-muted">
              FFMI{' '}
              <strong className="font-extrabold text-accent-volt">
                {ffmi !== null ? formatOneDecimal(ffmi) : '--'}
              </strong>
            </span>
            {latestWaistEntry?.waistCm != null && (
              <span className="text-text-muted">
                {t(lang, 'waist')}{' '}
                <strong className="font-bold text-text-primary">
                  {formatOneDecimal(latestWaistEntry.waistCm)} cm
                </strong>
              </span>
            )}
          </div>

          <span className="tabular-nums text-text-muted">
            {latestMetricTimestamp !== null
              ? `${t(lang, 'daysAgoPrefix')} ${daysSince(latestMetricTimestamp)} ${t(lang, 'daysAgoSuffix')}`
              : t(lang, 'tapToLogFirst')}
          </span>
        </div>
      </button>

      {/* 2. Today's Nutrition Daily Sum Card + Quick AI Meal Log */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Utensils className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(lang, 'todayNutritionTitle')}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowMealModal(true)}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent-volt px-3.5 text-xs font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden="true" />
            {t(lang, 'logMealBtn')}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-border-subtle bg-bg-canvas p-3">
            <div className="flex items-baseline justify-between text-[11px] text-text-muted">
              <span>{t(lang, 'todayIntake')}</span>
              {todayTotalBurn && (
                <span className="tabular-nums">
                  {t(lang, 'burnLabel')} {todayTotalBurn}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="tabular-nums text-2xl font-extrabold text-text-primary">
                {dailyTotals.calories.toLocaleString('zh-HK')}
              </span>
              <span className="text-xs text-text-muted">kcal</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated">
              <div
                className={[
                  'h-full rounded-full transition-[width] duration-200',
                  todayTotalBurn && dailyTotals.calories > todayTotalBurn
                    ? 'bg-warning'
                    : 'bg-accent-volt',
                ].join(' ')}
                style={{
                  width: `${
                    todayTotalBurn
                      ? kcalProgressPct
                      : Math.min(100, dailyTotals.calories > 0 ? 35 : 0)
                  }%`,
                }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-canvas p-3">
            <div className="flex items-baseline justify-between text-[11px] text-text-muted">
              <span>{t(lang, 'protein')}</span>
              <span className="tabular-nums">
                {t(lang, 'proteinTarget')} {proteinTargetG}g
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="tabular-nums text-2xl font-extrabold text-accent-cyan">
                {formatCompactNumber(dailyTotals.proteinG)}
              </span>
              <span className="text-xs text-text-muted">g</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated">
              <div
                className="h-full rounded-full bg-accent-cyan transition-[width] duration-200"
                style={{ width: `${proteinProgressPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <div className="tabular-nums flex items-center gap-3 text-text-muted">
            <span>
              {t(lang, 'carbs')}{' '}
              <strong className="text-text-primary">
                {formatCompactNumber(dailyTotals.carbsG)}g
              </strong>
            </span>
            <span>
              {t(lang, 'fat')}{' '}
              <strong className="text-text-primary">{formatCompactNumber(dailyTotals.fatG)}g</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowTodayMeals((prev) => !prev)}
            aria-expanded={showTodayMeals}
            className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-text-muted hover:text-text-primary"
          >
            {t(lang, 'todayMealsDetail')}（{todayMeals?.length ?? 0}）
            {showTodayMeals ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {showTodayMeals && (
          <div className="mt-2 border-t border-border-subtle pt-2.5">
            {(todayMeals?.length ?? 0) === 0 ? (
              <p className="py-2 text-center text-xs text-text-muted">{t(lang, 'noMealsToday')}</p>
            ) : (
              <ul className="space-y-2">
                {todayMeals?.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] font-bold text-text-muted">
                          {translateMealCategory(lang, m.category)}
                        </span>
                        <span className="truncate text-xs font-bold text-text-primary">
                          {m.foodName}
                        </span>
                      </div>
                      <div className="tabular-nums mt-0.5 text-[11px] text-text-muted">
                        <span className="font-bold text-accent-volt">{m.calories} kcal</span>
                        {' · '}
                        {t(lang, 'protein')} {formatCompactNumber(m.proteinG)}g ·{' '}
                        {t(lang, 'carbs')} {formatCompactNumber(m.carbsG)}g · {t(lang, 'fat')}{' '}
                        {formatCompactNumber(m.fatG)}g
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteMealLog(m.id)}
                      aria-label={`刪除 ${m.foodName}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted hover:bg-bg-elevated hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* 3. Holistic AI Coach Summary Card (Daily / Weekly persisted in IndexedDB) */}
      <div className="rounded-2xl border border-accent-volt/35 bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(lang, 'aiCoachSummaryTitle')}
            </h2>
          </div>

          <div
            className="flex rounded-xl border border-border-subtle bg-bg-canvas p-0.5 text-xs font-bold"
            role="tablist"
            aria-label={t(lang, 'aiCoachSummaryTitle')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={summaryScope === 'daily'}
              onClick={() => {
                setSummaryScope('daily');
                setSummaryError(null);
              }}
              className={[
                'min-h-11 rounded-lg px-3 transition-colors duration-150',
                summaryScope === 'daily'
                  ? 'bg-accent-volt text-bg-canvas'
                  : 'text-text-muted hover:text-text-primary',
              ].join(' ')}
            >
              {t(lang, 'dailySummaryTab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={summaryScope === 'weekly'}
              onClick={() => {
                setSummaryScope('weekly');
                setSummaryError(null);
              }}
              className={[
                'min-h-11 rounded-lg px-3 transition-colors duration-150',
                summaryScope === 'weekly'
                  ? 'bg-accent-volt text-bg-canvas'
                  : 'text-text-muted hover:text-text-primary',
              ].join(' ')}
            >
              {t(lang, 'weeklySummaryTab')}
            </button>
          </div>
        </div>

        {summaryError && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-danger/50 bg-danger/10 px-3 py-2.5 text-xs text-text-primary"
          >
            {summaryError}
            {!hasConfiguredAiKey(settings) && (
              <button
                type="button"
                onClick={onGoToSettings}
                className="ml-2 font-extrabold text-accent-volt underline"
              >
                {t(lang, 'goSetApiKey')}
              </button>
            )}
          </div>
        )}

        {savedSummary ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-border-subtle bg-bg-canvas p-3.5">
              <MarkdownText content={savedSummary.content} />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="tabular-nums text-[11px] text-text-muted">
                {formatDateTimeHK(savedSummary.updatedAt)}
              </span>
              <button
                type="button"
                disabled={summaryLoading}
                onClick={() => void handleGenerateHolisticSummary()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent-volt/40 bg-accent-volt/10 px-3.5 text-xs font-extrabold text-accent-volt transition-colors duration-150 hover:bg-accent-volt/20 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${summaryLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {summaryLoading ? t(lang, 'analyzing') : t(lang, 'regenerate')}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-text-muted">
              {summaryScope === 'daily'
                ? t(lang, 'dailySummaryHint')
                : t(lang, 'weeklySummaryHint')}
            </p>
            <button
              type="button"
              disabled={summaryLoading}
              onClick={() => void handleGenerateHolisticSummary()}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-volt px-4 text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-60"
            >
              {summaryLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {t(lang, 'analyzing')}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {summaryScope === 'daily'
                    ? t(lang, 'generateDailySummary')
                    : t(lang, 'generateWeeklySummary')}
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* 4. Primary Workout Action Block */}
      {activeWorkout ? (
        <button
          type="button"
          onClick={onGoToWorkout}
          className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-accent-volt px-4 py-3.5 text-left text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim"
        >
          <div>
            <div className="text-xs font-bold opacity-80">{t(lang, 'workoutInProgress')}</div>
            <div className="text-base font-extrabold">{t(lang, 'returnToWorkout')}</div>
          </div>
          <div className="flex items-center gap-1.5 tabular-nums text-sm font-extrabold">
            <Clock className="h-4 w-4" aria-hidden="true" />
            {formatElapsedClock(activeWorkout.startedAt)}
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>
      ) : (
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await startBlankWorkout();
                onGoToWorkout();
              } finally {
                setBusy(false);
              }
            }}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-accent-volt px-5 py-3.5 text-base font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim active:bg-accent-volt-dim disabled:opacity-50"
          >
            <Plus className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
            {t(lang, 'startBlankWorkout')}
          </button>

          {lastPreview && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await startWorkoutFromLastSession();
                  onGoToWorkout();
                } finally {
                  setBusy(false);
                }
              }}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border-strong bg-bg-surface px-4 py-3 text-left transition-colors duration-150 hover:border-accent-volt"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold text-text-primary">
                  <Copy className="h-4 w-4 text-accent-volt" aria-hidden="true" />
                  {t(lang, 'copyLastWorkout')}
                </div>
                <p className="mt-0.5 truncate text-xs text-text-muted">
                  {lastPreview.exercises.map((e) => e.exerciseNameSnapshot).slice(0, 3).join('、')}
                  {lastPreview.exercises.length > 3
                    ? ` 等 ${lastPreview.exercises.length} 項`
                    : ''}
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-text-muted" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* 5. Unified Recent Workouts + Standalone Cardio/Walk Feed */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Dumbbell className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(lang, 'recentRecordsTitle')}
            </h2>
          </div>
          <span className="tabular-nums text-xs text-text-muted">
            {t(lang, 'recentCountPrefix')} {recentFeed?.length ?? 0} {t(lang, 'recentCountSuffix')}
          </span>
        </div>

        {(recentFeed?.length ?? 0) === 0 ? (
          <div className="rounded-xl border border-dashed border-border-subtle bg-bg-canvas px-4 py-6 text-center">
            <p className="text-sm font-semibold text-text-primary">
              {t(lang, 'noRecentRecords')}
            </p>
            <p className="mt-1 text-xs text-text-muted">{t(lang, 'noRecentRecordsSub')}</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {recentFeed?.map((entry) => {
              if (entry.kind === 'workout') {
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() =>
                        void openWorkoutDetailById(entry.workout.id, entry.estimatedKcal)
                      }
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-canvas px-3.5 py-3 text-left transition-colors duration-150 hover:border-border-strong active:bg-bg-elevated"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-extrabold text-text-primary">
                            {entry.workout.title}
                          </span>
                          {entry.prCount > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-extrabold text-warning">
                              <Trophy className="h-2.5 w-2.5" aria-hidden="true" />
                              {entry.prCount} PR
                            </span>
                          )}
                          {entry.workout.aiCoachFeedback && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent-volt/15 px-1.5 py-0.5 text-[10px] font-extrabold text-accent-volt">
                              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                              AI
                            </span>
                          )}
                        </div>
                        <div className="tabular-nums mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-text-muted">
                          <span>{formatDateHK(entry.timestamp)}</span>
                          <span>{entry.completedSetCount} 組</span>
                          {entry.totalVolume > 0 && (
                            <span>{formatCompactNumber(entry.totalVolume)} kg</span>
                          )}
                          {entry.cardioMinutes > 0 && (
                            <span className="text-accent-cyan">
                              有氧 {formatCompactNumber(entry.cardioMinutes)} 分鐘
                            </span>
                          )}
                          {entry.estimatedKcal > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-accent-volt">
                              <Flame className="h-3 w-3" aria-hidden="true" />~{entry.estimatedKcal}{' '}
                              kcal
                            </span>
                          )}
                        </div>
                      </div>
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-text-muted"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              }

              const isWalk = entry.cardio.type === 'outdoor_walk';
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedCardio(entry.cardio)}
                    className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-accent-cyan/25 bg-bg-canvas px-3.5 py-3 text-left transition-colors duration-150 hover:border-accent-cyan/50 active:bg-bg-elevated"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isWalk ? (
                          <Footprints
                            className="h-3.5 w-3.5 shrink-0 text-accent-cyan"
                            aria-hidden="true"
                          />
                        ) : (
                          <Activity
                            className="h-3.5 w-3.5 shrink-0 text-accent-cyan"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate text-sm font-extrabold text-accent-cyan">
                          {translateCardioLabel(lang, entry.cardio.type)}
                        </span>
                      </div>
                      <div className="tabular-nums mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-text-muted">
                        <span>{formatDateHK(entry.timestamp)}</span>
                        <span className="text-text-primary">
                          {formatCardioSummary(entry.cardio)}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-accent-cyan">
                          <Flame className="h-3 w-3" aria-hidden="true" />~{entry.estimatedKcal}{' '}
                          kcal
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Body Metric Quick Input Modal */}
      {showBodyModal && (
        <BodyMetricModal
          latestWeightKg={latestWeightKg}
          latestBodyFatPercent={latestFatEntry?.bodyFatPercent ?? null}
          latestWaistCm={latestWaistEntry?.waistCm ?? null}
          heightCm={settings.profile.heightCm}
          onClose={() => setShowBodyModal(false)}
          onSaved={() => {
            setShowBodyModal(false);
            onNotify('✓ 身體數據已儲存');
          }}
        />
      )}

      {/* 3-in-1 AI Meal Quick-Log Modal */}
      {showMealModal && (
        <MealQuickLogModal
          settings={settings}
          onClose={() => setShowMealModal(false)}
          onSaved={(msg) => {
            setShowMealModal(false);
            onNotify(msg);
          }}
          onGoToSettings={onGoToSettings}
        />
      )}

      {/* Completed Workout Detail + Supplemental Single-Session AI Coach Modal */}
      {selectedDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="workout-detail-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-border-subtle bg-bg-surface sm:rounded-3xl"
            style={{ paddingBottom: 'var(--safe-bottom)' }}
          >
            <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3.5">
              <div className="min-w-0">
                <h2
                  id="workout-detail-title"
                  className="truncate text-base font-extrabold text-text-primary"
                >
                  {selectedDetail.workout.title}
                </h2>
                <div className="tabular-nums mt-0.5 flex items-center gap-2 text-xs text-text-muted">
                  <span>
                    {formatDateTimeHK(
                      selectedDetail.workout.finishedAt ?? selectedDetail.workout.startedAt,
                    )}
                  </span>
                  {selectedDetail.estimatedKcal > 0 && (
                    <span className="font-bold text-accent-volt">
                      ~{selectedDetail.estimatedKcal} kcal
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                aria-label="關閉訓練詳情"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
              {/* Single-Session AI Coach Section (Markdown Rendered) */}
              <div className="rounded-2xl border border-accent-volt/35 bg-bg-canvas p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-accent-volt" aria-hidden="true" />
                    <h3 className="text-xs font-extrabold text-accent-volt">單次訓練 AI 點評</h3>
                  </div>

                  {selectedDetail.workout.aiCoachFeedback && (
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void handleGenerateCoachFeedback(selectedDetail.workout.id)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border-subtle bg-bg-surface px-3 text-xs font-bold text-text-muted hover:text-text-primary disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      {t(lang, 'regenerate')}
                    </button>
                  )}
                </div>

                {aiError && (
                  <div
                    role="alert"
                    className="mb-2.5 rounded-xl border border-danger/50 bg-danger/10 px-3 py-2 text-xs text-text-primary"
                  >
                    {aiError}
                    {!hasConfiguredAiKey(settings) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDetail(null);
                          onGoToSettings();
                        }}
                        className="ml-2 font-extrabold text-accent-volt underline"
                      >
                        {t(lang, 'goSetApiKey')}
                      </button>
                    )}
                  </div>
                )}

                {selectedDetail.workout.aiCoachFeedback ? (
                  <div className="space-y-2">
                    <MarkdownText content={selectedDetail.workout.aiCoachFeedback} />
                    {selectedDetail.workout.aiCoachGeneratedAt && (
                      <div className="tabular-nums text-right text-[10px] text-text-muted">
                        儲存於 {formatDateTimeHK(selectedDetail.workout.aiCoachGeneratedAt)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs leading-relaxed text-text-muted">
                      針對此筆重訓結合標準動作名稱、過往同重量次數與備註進行因材施教點評並永久存檔。
                    </p>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void handleGenerateCoachFeedback(selectedDetail.workout.id)}
                      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-volt px-4 text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-60"
                    >
                      {aiLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          {t(lang, 'analyzing')}
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                          生成 AI 教練點評
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Strength Exercises Breakdown (Dual-Name) */}
              {selectedDetail.exercises.map(({ item, sets }) => {
                const isUni = item.lateralitySnapshot === '單邊輪流';
                const exVol = sets.reduce(
                  (sum, s) => sum + calculateSetVolume(s.weightKg, s.reps, item.lateralitySnapshot),
                  0,
                );
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-border-subtle bg-bg-canvas p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-text-primary">
                          {item.exerciseNameSnapshot}
                        </div>
                        {item.standardNameSnapshot && (
                          <div className="truncate text-[11px] text-text-muted">
                            {item.standardNameSnapshot}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-text-muted">
                        {item.muscleGroupSnapshot} · {item.lateralitySnapshot}
                      </span>
                    </div>

                    <ul className="mt-2 space-y-1.5">
                      {sets.map((s) => {
                        const e1rm = calculateE1RM(s.weightKg, s.reps);
                        const hasPR = s.isPRWeight || s.isPRE1RM || s.isPRVolume;
                        return (
                          <li
                            key={s.id}
                            className="tabular-nums flex items-center justify-between text-xs"
                          >
                            <span className="text-text-muted">第 {s.setNumber} 組</span>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-text-primary">
                                {s.weightKg != null
                                  ? `${formatCompactNumber(s.weightKg)} kg`
                                  : '--'}{' '}
                                × {s.reps ?? '--'}
                                {isUni ? ' (單邊)' : ''}
                              </span>
                              {e1rm > 0 && (
                                <span className="text-[11px] text-text-muted">
                                  e1RM {formatCompactNumber(e1rm)}
                                </span>
                              )}
                              {hasPR && (
                                <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-extrabold text-warning">
                                  PR!
                                </span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    {exVol > 0 && (
                      <div className="tabular-nums mt-2 border-t border-border-subtle pt-1.5 text-right text-[11px] text-text-muted">
                        動作總量{' '}
                        <strong className="text-text-primary">
                          {formatCompactNumber(exVol)} kg
                        </strong>
                        {isUni ? '（左右合計 ×2）' : ''}
                      </div>
                    )}
                  </div>
                );
              })}

              {selectedDetail.cardios.length > 0 && (
                <div className="rounded-xl border border-accent-cyan/30 bg-bg-canvas p-3">
                  <div className="mb-1.5 text-xs font-bold text-accent-cyan">有氧紀錄</div>
                  <ul className="space-y-1.5 text-xs tabular-nums text-text-primary">
                    {selectedDetail.cardios.map((c) => (
                      <li key={c.id} className="flex justify-between gap-2">
                        <span>{translateCardioLabel(lang, c.type)}</span>
                        <span className="font-bold">
                          {formatCardioSummary(c)} (~{estimateCardioCalories(c, latestWeightKg)}{' '}
                          kcal)
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedDetail.workout.notes && (
                <div className="rounded-xl border border-border-subtle bg-bg-canvas p-3">
                  <div className="mb-1 text-xs font-bold text-text-muted">訓練備註</div>
                  <p className="text-sm text-text-primary">{selectedDetail.workout.notes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Standalone Cardio / Outdoor Walk Detail Modal */}
      {selectedCardio && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cardio-detail-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            className="w-full max-w-md overscroll-contain rounded-t-3xl border border-border-subtle bg-bg-surface p-5 sm:rounded-3xl"
            style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
          >
            <div className="flex items-center justify-between">
              <h2 id="cardio-detail-title" className="text-base font-extrabold text-accent-cyan">
                {translateCardioLabel(lang, selectedCardio.type)}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedCardio(null)}
                aria-label="關閉有氧詳情"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-3 space-y-2 rounded-xl border border-border-subtle bg-bg-canvas p-3.5 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-text-muted">記錄時間</span>
                <span className="font-semibold text-text-primary">
                  {formatDateTimeHK(selectedCardio.loggedAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">內容</span>
                <span className="font-bold text-text-primary">
                  {formatCardioSummary(selectedCardio)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">預估消耗</span>
                <span className="font-extrabold text-accent-cyan">
                  ~{estimateCardioCalories(selectedCardio, latestWeightKg)} kcal
                </span>
              </div>
            </div>

            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedCardio(null)}
                className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas text-sm font-bold text-text-primary"
              >
                關閉
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteCardioLog(selectedCardio.id);
                  setSelectedCardio(null);
                  onNotify('✓ 已刪除有氧紀錄');
                }}
                className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-danger text-sm font-extrabold text-white"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                刪除紀錄
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
