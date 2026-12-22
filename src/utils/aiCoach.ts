import { db } from '../db/db';
import { saveCoachSummary, saveWorkoutAiFeedback } from '../db/workoutRepo';
import {
  CARDIO_TYPE_LABELS,
  EQUIPMENT_TYPES,
  LATERALITY_TYPES,
  MUSCLE_GROUPS,
  TRAINING_GOAL_OPTIONS,
  type AppSettings,
  type CoachSummaryLog,
  type CoachSummaryScope,
  type EquipmentType,
  type LateralityType,
  type MealCategory,
  type MuscleGroup,
} from '../types/models';
import { getAiLanguageDirective } from '../i18n/translations';
import { callAiCompletion, parseAiJsonObject } from './aiClient';
import {
  calculateBMR,
  calculateE1RM,
  calculateFFMI,
  calculateLeanBodyMass,
  calculateSetVolume,
  estimateCardioCalories,
  estimateStrengthCalories,
  formatDateTimeHK,
  getWeekStartMs,
} from './metrics';

export function toLocalDateKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function getPeriodKeyForScope(
  scope: CoachSummaryScope,
  nowMs: number = Date.now(),
): string {
  if (scope === 'daily') {
    return toLocalDateKey(nowMs);
  }
  return toLocalDateKey(getWeekStartMs(nowMs));
}

function getLocalDayBounds(timestampMs: number): { start: number; end: number } {
  const d = new Date(timestampMs);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
  return { start, end };
}

const ADAPTIVE_COACHING_RULES = [
  '【核心因材施教原則（必須嚴格遵守）】',
  '1. 若某動作的歷史紀錄為空（priorCompletedSessionCount === 0，代表初次建立基準），或同一工作重量僅完成過 1 次（sameWeightSessionCount <= 1），【嚴禁】盲目要求下次立刻加重量！此時應以肯定基準建立、強調動作行程控制、肌群發力感受、觀察關節與恢復狀態，建議穩定適應 1–2 週為主。',
  '2. 【唯有】當歷史紀錄顯示同一重量已連續 2–3 次穩定達標（sameWeightSessionCount >= 2），或使用者在訓練備註（remarkNotes）中明確提到感覺輕鬆、仍有餘力時，才可以依該動作的器械刻度（weightStepKg，如 +2.5kg 或 +4kg）提出具體的加碼或加次數突破建議。',
  '3. 單邊輪流動作的總訓練量（totalVolumeKg）已自動乘以 2（左右合計），e1RM 則維持單邊計算。',
  '4. 若動作附有 standardName（標準英文動作名稱），請結合該生物力學動作給出精準建議，但在內文中仍以使用者的習慣動作名稱為主。',
  '5. 【嚴禁輸出內部欄位名稱】嚴禁在評語文字中直接輸出任何內部欄位名稱或程式變數（例如 sameWeightSessionCount、priorCompletedSessionCount、weightStepKg、totalVolumeKg、standardName、remarkNotes 等），請一律轉化為自然口語（如：首度記錄、連續第二次達標、該器械加碼刻度、總訓練量）。',
].join('\n');

/**
 * Helper: builds per-exercise session progression metrics including same-weight session counts
 * so the AI can apply adaptive coaching (no blind weight hikes on baseline or 1st session).
 */
async function buildExerciseHistoryStats(
  targetExerciseIds: Set<string>,
  beforeTimestamp: number,
  excludeWorkoutIds: Set<string>,
) {
  const lookbackStart = beforeTimestamp - 28 * 24 * 60 * 60 * 1000;
  const [allExercises, completedWorkouts, allWe, allSets] = await Promise.all([
    db.exercises.toArray(),
    db.workouts.where('status').equals('completed').toArray(),
    db.workoutExercises.toArray(),
    db.workoutSets.toArray(),
  ]);

  const exerciseById = new Map(allExercises.map((e) => [e.id, e]));
  const pastWorkouts = completedWorkouts.filter((w) => {
    if (excludeWorkoutIds.has(w.id)) return false;
    const ts = w.finishedAt ?? w.startedAt;
    return ts >= lookbackStart && ts <= beforeTimestamp;
  });

  const pastWorkoutMap = new Map(pastWorkouts.map((w) => [w.id, w]));
  const pastIds = new Set(pastWorkouts.map((w) => w.id));

  const historyByExercise = new Map<
    string,
    {
      exerciseName: string;
      standardName?: string;
      priorCompletedSessionCount: number;
      sessions: Array<{
        date: string;
        setsCount: number;
        maxWeightKg: number;
        maxE1RMKg: number;
        totalVolumeKg: number;
      }>;
    }
  >();

  for (const exId of targetExerciseIds) {
    const liveEx = exerciseById.get(exId);
    const matchingWes = allWe.filter(
      (we) => pastIds.has(we.workoutId) && we.exerciseId === exId,
    );

    const sessions = matchingWes
      .map((we) => {
        const w = pastWorkoutMap.get(we.workoutId);
        if (!w) return null;
        const sets = allSets.filter((s) => s.completed && s.workoutExerciseId === we.id);
        if (sets.length === 0) return null;
        const lat = liveEx?.laterality ?? we.lateralitySnapshot;
        const totalVolumeKg = sets.reduce(
          (sum, s) => sum + calculateSetVolume(s.weightKg, s.reps, lat),
          0,
        );
        return {
          ts: w.finishedAt ?? w.startedAt,
          date: formatDateTimeHK(w.finishedAt ?? w.startedAt),
          setsCount: sets.length,
          maxWeightKg: sets.reduce((m, s) => Math.max(m, s.weightKg ?? 0), 0),
          maxE1RMKg: sets.reduce((m, s) => Math.max(m, calculateE1RM(s.weightKg, s.reps)), 0),
          totalVolumeKg: Math.round(totalVolumeKg * 10) / 10,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.ts - a.ts);

    historyByExercise.set(exId, {
      exerciseName: liveEx?.name ?? matchingWes[0]?.exerciseNameSnapshot ?? exId,
      standardName: liveEx?.standardName ?? matchingWes[0]?.standardNameSnapshot,
      priorCompletedSessionCount: sessions.length,
      sessions: sessions.slice(0, 5).map(({ ts: _ts, ...rest }) => rest),
    });
  }

  return historyByExercise;
}

/**
 * Generates and persists a holistic Daily ("今日總結") or Weekly ("本週回顧") AI Coach summary,
 * combining all strength sessions, cardio/walks, meal intake (Daily Sum), and calorie deficit.
 */
export async function generateHolisticCoachSummary(
  scope: CoachSummaryScope,
  settings: AppSettings,
): Promise<CoachSummaryLog> {
  const now = Date.now();
  const periodKey = getPeriodKeyForScope(scope, now);
  const { start: todayStart, end: todayEnd } = getLocalDayBounds(now);
  const weekStart = getWeekStartMs(now);

  const rangeStart = scope === 'daily' ? todayStart : weekStart;
  const rangeEnd = todayEnd;

  const [allExercises, allWorkouts, allWe, allSets, allCardios, allMeals, bodyMetrics] =
    await Promise.all([
      db.exercises.toArray(),
      db.workouts.where('status').equals('completed').toArray(),
      db.workoutExercises.toArray(),
      db.workoutSets.toArray(),
      db.cardioLogs.toArray(),
      db.mealLogs.toArray(),
      db.bodyMetrics.orderBy('recordedAt').reverse().toArray(),
    ]);

  const exerciseById = new Map(allExercises.map((e) => [e.id, e]));
  const latestWeightKg = bodyMetrics.find((m) => m.weightKg !== null)?.weightKg ?? null;
  const latestBodyFat = bodyMetrics.find((m) => m.bodyFatPercent !== null)?.bodyFatPercent ?? null;
  const latestWaistCm = bodyMetrics.find((m) => m.waistCm != null)?.waistCm ?? null;
  const leanMass = calculateLeanBodyMass(latestWeightKg, latestBodyFat);
  const ffmi = calculateFFMI(leanMass, settings.profile.heightCm);
  const bmr = calculateBMR({
    weightKg: latestWeightKg,
    heightCm: settings.profile.heightCm,
    age: settings.profile.age,
    sex: settings.profile.sex,
  });

  const periodWorkouts = allWorkouts
    .filter((w) => {
      const ts = w.finishedAt ?? w.startedAt;
      return ts >= rangeStart && ts <= rangeEnd;
    })
    .sort((a, b) => (a.finishedAt ?? a.startedAt) - (b.finishedAt ?? b.startedAt));

  const periodCardios = allCardios
    .filter((c) => c.loggedAt >= rangeStart && c.loggedAt <= rangeEnd)
    .sort((a, b) => a.loggedAt - b.loggedAt);

  const periodMeals = allMeals
    .filter((m) => m.loggedAt >= rangeStart && m.loggedAt <= rangeEnd)
    .sort((a, b) => a.loggedAt - b.loggedAt);

  if (periodWorkouts.length === 0 && periodCardios.length === 0 && periodMeals.length === 0) {
    throw new Error(
      scope === 'daily'
        ? '今日尚無任何重訓、有氧／步行或飲食紀錄，先記錄一筆再生成點評。'
        : '本週尚無任何重訓、有氧／步行或飲食紀錄，先記錄一筆再生成回顧。',
    );
  }

  const periodWorkoutIds = new Set(periodWorkouts.map((w) => w.id));
  const targetExerciseIds = new Set<string>();
  for (const we of allWe) {
    if (periodWorkoutIds.has(we.workoutId)) {
      targetExerciseIds.add(we.exerciseId);
    }
  }

  const historyMap = await buildExerciseHistoryStats(
    targetExerciseIds,
    rangeEnd,
    periodWorkoutIds,
  );

  let totalStrengthKcal = 0;
  const strengthSessionsPayload = periodWorkouts.map((w) => {
    const wes = allWe
      .filter((we) => we.workoutId === w.id)
      .sort((a, b) => a.order - b.order);
    const sets = allSets.filter((s) => s.completed && s.workoutId === w.id);
    const attachedCardios = periodCardios.filter((c) => c.workoutId === w.id);
    const attachedMin = attachedCardios.reduce((sum, c) => sum + c.durationMinutes, 0);
    const estKcal = estimateStrengthCalories({
      workout: w,
      completedSetCount: sets.length,
      attachedCardioMinutes: attachedMin,
      weightKg: latestWeightKg,
    });
    totalStrengthKcal += estKcal;

    return {
      date: formatDateTimeHK(w.finishedAt ?? w.startedAt),
      title: w.title,
      remarkNotes: w.notes || null,
      estimatedStrengthKcal: estKcal,
      exercises: wes.map((we) => {
        const liveEx = exerciseById.get(we.exerciseId);
        const laterality = liveEx?.laterality ?? we.lateralitySnapshot;
        const weightStepKg = liveEx?.weightStep ?? we.weightStepSnapshot ?? 2.5;
        const exSets = sets
          .filter((s) => s.workoutExerciseId === we.id)
          .sort((a, b) => a.setNumber - b.setNumber);
        const maxWeightKg = exSets.reduce((m, s) => Math.max(m, s.weightKg ?? 0), 0);
        const maxE1RMKg = exSets.reduce(
          (m, s) => Math.max(m, calculateE1RM(s.weightKg, s.reps)),
          0,
        );
        const totalVolumeKg =
          Math.round(
            exSets.reduce((sum, s) => sum + calculateSetVolume(s.weightKg, s.reps, laterality), 0) *
              10,
          ) / 10;

        const hist = historyMap.get(we.exerciseId);
        const priorSameWeightCount = (hist?.sessions ?? []).filter(
          (hs) => Math.abs(hs.maxWeightKg - maxWeightKg) <= 0.5,
        ).length;

        return {
          name: liveEx?.name ?? we.exerciseNameSnapshot,
          standardName: liveEx?.standardName ?? we.standardNameSnapshot ?? null,
          muscleGroup: liveEx?.muscleGroup ?? we.muscleGroupSnapshot,
          equipment: liveEx?.equipment ?? we.equipmentSnapshot,
          laterality,
          weightStepKg,
          setsCount: exSets.length,
          maxWeightKg,
          maxE1RMKg,
          totalVolumeKg,
          priorCompletedSessionCount: hist?.priorCompletedSessionCount ?? 0,
          sameWeightSessionCount: priorSameWeightCount + 1,
          sets: exSets.map((s) => ({
            w: s.weightKg,
            r: s.reps,
            pr: Boolean(s.isPRWeight || s.isPRE1RM || s.isPRVolume),
          })),
        };
      }),
    };
  });

  const cardioPayload = periodCardios.map((c) => ({
    date: formatDateTimeHK(c.loggedAt),
    type: CARDIO_TYPE_LABELS[c.type],
    standalone: c.workoutId === null,
    incline: c.incline,
    speedKmh: c.speedKmh,
    resistanceLevel: c.resistanceLevel,
    durationMinutes: c.durationMinutes,
    estimatedKcal: estimateCardioCalories(c, latestWeightKg),
  }));

  const totalCardioKcal = cardioPayload.reduce((sum, c) => sum + c.estimatedKcal, 0);
  const totalExerciseKcal = totalStrengthKcal + totalCardioKcal;

  // Nutrition totals & per-day summary
  const mealDayKeys = new Set(periodMeals.map((m) => toLocalDateKey(m.loggedAt)));
  const totalIntakeKcal = periodMeals.reduce((sum, m) => sum + m.calories, 0);
  const totalProteinG = Math.round(periodMeals.reduce((sum, m) => sum + m.proteinG, 0) * 10) / 10;
  const totalCarbsG = Math.round(periodMeals.reduce((sum, m) => sum + m.carbsG, 0) * 10) / 10;
  const totalFatG = Math.round(periodMeals.reduce((sum, m) => sum + m.fatG, 0) * 10) / 10;

  const daysElapsedInPeriod =
    scope === 'daily'
      ? 1
      : Math.max(1, Math.floor((todayStart - weekStart) / (24 * 60 * 60 * 1000)) + 1);
  const baselineSedentaryTotal = bmr ? bmr.sedentaryTdee * daysElapsedInPeriod : null;
  const estimatedPeriodTotalBurn =
    baselineSedentaryTotal !== null ? baselineSedentaryTotal + totalExerciseKcal : null;

  const loggedMealDaysSedentary = bmr ? bmr.sedentaryTdee * mealDayKeys.size : null;
  const estimatedLoggedDaysNetDeficit =
    loggedMealDaysSedentary !== null && mealDayKeys.size > 0
      ? totalIntakeKcal - (loggedMealDaysSedentary + totalExerciseKcal)
      : null;

  const goalLabel =
    TRAINING_GOAL_OPTIONS.find((g) => g.id === settings.profile.trainingGoal)?.label ?? '增肌減脂';

  const contextPayload = {
    scope: scope === 'daily' ? 'today_holistic_summary' : 'weekly_holistic_review',
    periodKey,
    daysCoveredInPeriod: daysElapsedInPeriod,
    userProfile: {
      heightCm: settings.profile.heightCm,
      age: settings.profile.age,
      sex: settings.profile.sex === 'male' ? '男' : settings.profile.sex === 'female' ? '女' : null,
      trainingGoal: goalLabel,
      bmrKcalPerDay: bmr?.bmr ?? null,
      sedentaryTdeeKcalPerDay: bmr?.sedentaryTdee ?? null,
    },
    latestBodyMetrics: {
      weightKg: latestWeightKg,
      bodyFatPercent: latestBodyFat,
      waistCm: latestWaistCm,
      leanBodyMassKg: leanMass,
      ffmi,
    },
    strengthSessions: strengthSessionsPayload,
    cardioAndWalking: cardioPayload,
    nutritionSummary: {
      loggedMealDaysCount: mealDayKeys.size,
      totalMealsCount: periodMeals.length,
      totalIntakeKcal,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      meals: periodMeals.slice(0, 24).map((m) => ({
        date: formatDateTimeHK(m.loggedAt),
        category: m.category,
        foodName: m.foodName,
        kcal: m.calories,
        proteinG: m.proteinG,
      })),
    },
    energyBalance: {
      totalStrengthKcal,
      totalCardioKcal,
      totalExerciseKcal,
      estimatedPeriodTotalBurnKcal: estimatedPeriodTotalBurn,
      netBalanceForLoggedMealDaysKcal: estimatedLoggedDaysNetDeficit,
    },
    past2To4WeeksSameExerciseHistory: Array.from(historyMap.values()).filter(
      (h) => h.priorCompletedSessionCount > 0,
    ),
  };

  const isRestDay = scope === 'daily' && periodWorkouts.length === 0;

  const restDayHeading =
    settings.language === 'en'
      ? "### Today's Recovery & Daily Activity"
      : settings.language === 'zh-CN'
        ? '### 今日恢复与日常活动评估'
        : '### 今日恢復與日常活動評估';

  const restDayRules = [
    '【休息日 / 動態恢復日專屬點評規則（必須嚴格遵守）】',
    `1. 今日沒有任何重訓紀錄，屬於「休息日」或「純有氧／日常步行恢復日」。`,
    `2. 第 1 段小標題必須使用「${restDayHeading}」，聚焦分析今日步行／有氧消耗、身體恢復品質、蛋白質修復攝取與熱量赤字表現。`,
    '3. 【嚴禁】在休息日重複背誦「初次建立基準」、「先穩定適應 1–2 週」、「同重量達標」、「下次加碼」等重訓漸進套話。',
    '4. 【嚴禁輸出內部欄位名稱】嚴禁在評語文字中直接輸出任何 JSON 鍵名或程式變數（例如 totalIntakeKcal、sedentaryTdeeKcalPerDay、netBalanceForLoggedMealDaysKcal 等），請一律轉化為自然口語。',
  ].join('\n');

  const scopeGuidance = isRestDay
    ? `請針對今日休息日／日常恢復日的活動消耗、飲食蛋白質修復與熱量收支，撰寫 200–350 字簡潔務實的總結，分為 3 個清楚小標題：1) ${restDayHeading.replace(/^###\s+/, '')}、2) 飲食攝取與熱量收支評估、3) 明日訓練前準備與恢復建議。`
    : scope === 'daily'
      ? '請針對「今日」的整體重訓、有氧/步行、飲食熱量/蛋白質與當日熱量收支，撰寫 250–420 字的全局總結。包含 3 個清楚小標題：1) 今日訓練與動作表現、2) 有氧與飲食熱量收支評估、3) 下次訓練與明日調整建議。'
      : '請針對「本週」累積的重訓頻率與各肌群負荷、有氧/步行消耗、飲食蛋白質攝取與本週熱量赤字，撰寫 300–450 字的全局回顧。包含 3 個清楚小標題：1) 本週重訓負荷與漸進觀察、2) 本週有氧消耗與飲食赤字復盤、3) 下週訓練與營養執行重點。';

  const systemPrompt = [
    '你是一位資深私人重訓教練兼運動營養師，語氣務實、鼓勵且數據驅動。',
    getAiLanguageDirective(settings.language),
    isRestDay ? restDayRules : ADAPTIVE_COACHING_RULES,
    scopeGuidance,
    '排版要求：使用乾淨的「### 小標題」與簡短要點或段落，重點數字可用 **粗體** 標示，不要輸出冗長開場白。',
  ].join('\n\n');

  const userPrompt = `以下為本時段完整數據 JSON：\n${JSON.stringify(contextPayload)}`;

  const content = await callAiCompletion(settings, {
    systemPrompt,
    userPrompt,
    temperature: 0.45,
  });

  return saveCoachSummary({
    scope,
    periodKey,
    language: settings.language,
    content,
  });
}

/**
 * Single-workout post-session AI Coach review (kept as supplemental drill-down inside Workout Detail),
 * upgraded with adaptive coaching rules, standardName, and active UI language.
 */
export async function generateWorkoutCoachFeedback(
  workoutId: string,
  settings: AppSettings,
): Promise<string> {
  const workout = await db.workouts.get(workoutId);
  if (!workout) {
    throw new Error('找不到該筆訓練紀錄。');
  }

  const workoutTimestamp = workout.finishedAt ?? workout.startedAt;
  const { start: dayStart, end: dayEnd } = getLocalDayBounds(workoutTimestamp);

  const [allExercises, todayWorkoutExercises, todaySets, allCardios, bodyMetrics] =
    await Promise.all([
      db.exercises.toArray(),
      db.workoutExercises
        .where('[workoutId+order]')
        .between([workoutId, -Infinity], [workoutId, Infinity])
        .toArray(),
      db.workoutSets.where('workoutId').equals(workoutId).toArray(),
      db.cardioLogs.toArray(),
      db.bodyMetrics.orderBy('recordedAt').reverse().toArray(),
    ]);

  const exerciseById = new Map(allExercises.map((e) => [e.id, e]));
  const latestWeightKg = bodyMetrics.find((m) => m.weightKg !== null)?.weightKg ?? null;
  const latestBodyFat = bodyMetrics.find((m) => m.bodyFatPercent !== null)?.bodyFatPercent ?? null;
  const latestWaistCm = bodyMetrics.find((m) => m.waistCm != null)?.waistCm ?? null;
  const leanMass = calculateLeanBodyMass(latestWeightKg, latestBodyFat);
  const ffmi = calculateFFMI(leanMass, settings.profile.heightCm);
  const bmr = calculateBMR({
    weightKg: latestWeightKg,
    heightCm: settings.profile.heightCm,
    age: settings.profile.age,
    sex: settings.profile.sex,
  });

  const completedSets = todaySets.filter((s) => s.completed);
  const todayExerciseIds = new Set(todayWorkoutExercises.map((e) => e.exerciseId));

  const historyMap = await buildExerciseHistoryStats(
    todayExerciseIds,
    workoutTimestamp,
    new Set([workoutId]),
  );

  const todayStrength = todayWorkoutExercises.map((we) => {
    const liveEx = exerciseById.get(we.exerciseId);
    const laterality = liveEx?.laterality ?? we.lateralitySnapshot;
    const weightStep = liveEx?.weightStep ?? we.weightStepSnapshot ?? 2.5;
    const sets = completedSets
      .filter((s) => s.workoutExerciseId === we.id)
      .sort((a, b) => a.setNumber - b.setNumber);

    const totalVolumeKg = sets.reduce(
      (sum, s) => sum + calculateSetVolume(s.weightKg, s.reps, laterality),
      0,
    );
    const maxWeightKg = sets.reduce((m, s) => Math.max(m, s.weightKg ?? 0), 0);
    const maxE1RMKg = sets.reduce((m, s) => Math.max(m, calculateE1RM(s.weightKg, s.reps)), 0);

    const hist = historyMap.get(we.exerciseId);
    const priorSameWeightCount = (hist?.sessions ?? []).filter(
      (hs) => Math.abs(hs.maxWeightKg - maxWeightKg) <= 0.5,
    ).length;

    return {
      name: liveEx?.name ?? we.exerciseNameSnapshot,
      standardName: liveEx?.standardName ?? we.standardNameSnapshot ?? null,
      muscleGroup: liveEx?.muscleGroup ?? we.muscleGroupSnapshot,
      equipment: liveEx?.equipment ?? we.equipmentSnapshot,
      laterality,
      weightStepKg: weightStep,
      totalVolumeKg: Math.round(totalVolumeKg * 10) / 10,
      maxWeightKg,
      maxE1RMKg,
      priorCompletedSessionCount: hist?.priorCompletedSessionCount ?? 0,
      sameWeightSessionCount: priorSameWeightCount + 1,
      sets: sets.map((s) => ({
        set: s.setNumber,
        weightKg: s.weightKg,
        reps: s.reps,
        e1RMKg: calculateE1RM(s.weightKg, s.reps),
        pr: Boolean(s.isPRWeight || s.isPRE1RM || s.isPRVolume),
      })),
    };
  });

  const relevantCardio = allCardios.filter(
    (c) =>
      c.workoutId === workoutId ||
      (c.workoutId === null && c.loggedAt >= dayStart && c.loggedAt <= dayEnd),
  );
  const attachedCardioMinutes = relevantCardio
    .filter((c) => c.workoutId === workoutId)
    .reduce((sum, c) => sum + c.durationMinutes, 0);

  const todayCardio = relevantCardio.map((c) => ({
    type: CARDIO_TYPE_LABELS[c.type],
    attachedToWorkout: c.workoutId === workoutId,
    incline: c.incline,
    speedKmh: c.speedKmh,
    resistanceLevel: c.resistanceLevel,
    durationMinutes: c.durationMinutes,
    estimatedKcal: estimateCardioCalories(c, latestWeightKg),
  }));

  const strengthKcal = estimateStrengthCalories({
    workout,
    completedSetCount: completedSets.length,
    attachedCardioMinutes,
    weightKg: latestWeightKg,
  });

  const goalLabel =
    TRAINING_GOAL_OPTIONS.find((g) => g.id === settings.profile.trainingGoal)?.label ?? '增肌減脂';

  const contextPayload = {
    userProfile: {
      heightCm: settings.profile.heightCm,
      age: settings.profile.age,
      sex: settings.profile.sex === 'male' ? '男' : settings.profile.sex === 'female' ? '女' : null,
      trainingGoal: goalLabel,
      bmrKcal: bmr?.bmr ?? null,
      sedentaryTdeeKcal: bmr?.sedentaryTdee ?? null,
    },
    latestBodyMetrics: {
      weightKg: latestWeightKg,
      bodyFatPercent: latestBodyFat,
      waistCm: latestWaistCm,
      leanBodyMassKg: leanMass,
      ffmi,
    },
    todayWorkout: {
      date: formatDateTimeHK(workoutTimestamp),
      title: workout.title,
      durationMinutes: workout.finishedAt
        ? Math.max(1, Math.round((workout.finishedAt - workout.startedAt) / 60000))
        : null,
      remarkNotes: workout.notes || null,
      estimatedStrengthKcal: strengthKcal,
      strengthExercises: todayStrength,
      cardioAndWalking: todayCardio,
    },
    past2To4WeeksSameExerciseHistory: Array.from(historyMap.values()).filter(
      (h) => h.priorCompletedSessionCount > 0,
    ),
  };

  const systemPrompt = [
    '你是一位專業、務實的私人重訓教練。',
    getAiLanguageDirective(settings.language),
    ADAPTIVE_COACHING_RULES,
    '請撰寫 200–380 字結構化課後點評，使用「### 小標題」分為三個段落：1) 今日亮點與容量對比、2) 有氧與整體搭配評估、3) 下次訓練策略建議。語氣精準、零廢話。',
  ].join('\n\n');

  const userPrompt = `以下為單次訓練完整數據 JSON：\n${JSON.stringify(contextPayload)}`;

  const feedback = await callAiCompletion(settings, {
    systemPrompt,
    userPrompt,
    temperature: 0.45,
  });

  await saveWorkoutAiFeedback(workoutId, feedback);
  return feedback;
}

export interface EstimatedMealNutrition {
  foodName: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  note?: string;
}

/**
 * Estimates meal nutrition via AI from either a compressed photo (+ optional note)
 * or colloquial food description, localized to the active UI language.
 */
export async function estimateMealNutritionWithAi(
  settings: AppSettings,
  input: {
    category: MealCategory;
    textDescription?: string;
    imageBase64?: string;
    imageMimeType?: string;
  },
): Promise<EstimatedMealNutrition> {
  const systemPrompt = [
    '你是熟悉香港、內地及國際飲食文化（茶餐廳、燒味、打邊爐、麵包店、便利店、營養標籤）的專業運動營養師。',
    getAiLanguageDirective(settings.language),
    '請根據使用者提供的食物照片（或營養標籤）及/或口語文字補充，合理估算使用者「實際吃下份量」的熱量與三大營養素。',
    '你必須只回傳一個純 JSON 物件（不要加上其他說明文字），格式如下：',
    '{"foodName":"簡短食物名稱(18字內)","calories":450,"proteinG":28,"carbsG":45,"fatG":15,"note":"1句估算依據，例如份量或少飯扣減說明"}',
    '規則：',
    '- calories 必須為非負整數（kcal）。',
    '- proteinG、carbsG、fatG 必須為非負數字（克，最多一位小數）。',
    '- 若有營養標籤，請按每份或使用者補充的實際食用比例精確換算。',
  ].join('\n');

  const desc = input.textDescription?.trim();
  const userPrompt = input.imageBase64
    ? `餐別：${input.category}。請辨識這張食物照片或營養標籤，並估算我實際吃下的熱量與三大營養素。${
        desc ? `使用者補充說明：「${desc}」` : '無額外補充說明，請按圖片完整份量估算。'
      }`
    : `餐別：${input.category}。請估算以下食物描述的熱量與三大營養素：「${desc ?? ''}」`;

  const raw = await callAiCompletion(settings, {
    systemPrompt,
    userPrompt,
    imageBase64: input.imageBase64,
    imageMimeType: input.imageMimeType,
    expectJson: true,
    jsonMode: true,
    temperature: 0.2,
  });

  const parsed = parseAiJsonObject<Partial<EstimatedMealNutrition>>(raw);
  const calories = Number(parsed.calories);
  const proteinG = Number(parsed.proteinG);
  const carbsG = Number(parsed.carbsG);
  const fatG = Number(parsed.fatG);

  if (!Number.isFinite(calories) || calories < 0) {
    throw new Error('AI 估算出的熱量格式無效，請再試一次或手動輸入。');
  }

  return {
    foodName: (parsed.foodName || desc || `${input.category}`).trim().slice(0, 40),
    calories: Math.max(0, Math.round(calories)),
    proteinG: Number.isFinite(proteinG) && proteinG >= 0 ? Math.round(proteinG * 10) / 10 : 0,
    carbsG: Number.isFinite(carbsG) && carbsG >= 0 ? Math.round(carbsG * 10) / 10 : 0,
    fatG: Number.isFinite(fatG) && fatG >= 0 ? Math.round(fatG * 10) / 10 : 0,
    note: typeof parsed.note === 'string' ? parsed.note.trim() : undefined,
  };
}

export interface TranslatedExerciseResult {
  standardName: string;
  suggestedName?: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  laterality: LateralityType;
  note?: string;
}

/**
 * AI Exercise Translator: identifies standard international gym exercise name + muscle/equipment/laterality
 * from a compressed gym machine photo (+ optional note) OR colloquial text description.
 */
export async function translateExerciseWithAi(
  settings: AppSettings,
  input: {
    textDescription?: string;
    imageBase64?: string;
    imageMimeType?: string;
  },
): Promise<TranslatedExerciseResult> {
  const systemPrompt = [
    '你是資深肌力與體能教練（CSCS），擅長辨識健身室器械照片與口語描述，並精準對應標準英文專業動作名稱。',
    getAiLanguageDirective(settings.language),
    '請只回傳一個純 JSON 物件（不要加上其他文字），格式如下：',
    '{"standardName":"Standing Middle Cable Fly","suggestedName":"龍門架平夾胸","muscleGroup":"胸","equipment":"龍門架","laterality":"雙邊","note":"簡短說明此器械發力軌跡"}',
    `嚴格欄位規則：`,
    `- standardName：必須為標準國際英文健身動作名稱（例如 Seated Machine Shoulder Press, Standing Middle Cable Fly, Single-Leg Press）。`,
    `- suggestedName：符合目前語系的簡短常用動作名稱（15字內）。`,
    `- muscleGroup：必須嚴格從以下 7 個值選一：${MUSCLE_GROUPS.join('、')}。`,
    `- equipment：必須嚴格從以下 5 個值選一：${EQUIPMENT_TYPES.join('、')}。`,
    `- laterality：必須嚴格從以下 2 個值選一：${LATERALITY_TYPES.join('、')}。`,
  ].join('\n');

  const desc = input.textDescription?.trim();
  const userPrompt = input.imageBase64
    ? `請辨識這張健身器械照片所對應的標準動作名稱與屬性。${
        desc ? `使用者補充動作方式：「${desc}」` : '請依器械結構判斷最標準的訓練動作。'
      }`
    : `請將以下口語描述翻譯為標準健身動作名稱並判斷屬性：「${desc ?? ''}」`;

  const raw = await callAiCompletion(settings, {
    systemPrompt,
    userPrompt,
    imageBase64: input.imageBase64,
    imageMimeType: input.imageMimeType,
    expectJson: true,
    jsonMode: true,
    temperature: 0.2,
  });

  const parsed = parseAiJsonObject<Partial<TranslatedExerciseResult>>(raw);
  const standardName = (parsed.standardName || '').trim();
  if (!standardName) {
    throw new Error('AI 未能辨識出標準動作名稱，請補充一句動作方向後重試。');
  }

  const muscleGroup: MuscleGroup = MUSCLE_GROUPS.includes(parsed.muscleGroup as MuscleGroup)
    ? (parsed.muscleGroup as MuscleGroup)
    : '胸';
  const equipment: EquipmentType = EQUIPMENT_TYPES.includes(parsed.equipment as EquipmentType)
    ? (parsed.equipment as EquipmentType)
    : '固定器械';
  const laterality: LateralityType = LATERALITY_TYPES.includes(parsed.laterality as LateralityType)
    ? (parsed.laterality as LateralityType)
    : '雙邊';

  return {
    standardName: standardName.slice(0, 80),
    suggestedName: parsed.suggestedName?.trim().slice(0, 40) || undefined,
    muscleGroup,
    equipment,
    laterality,
    note: parsed.note?.trim() || undefined,
  };
}
