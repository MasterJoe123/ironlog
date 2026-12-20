import { db } from './db';
import {
  DEFAULT_WEIGHT_STEP,
  type AppLanguage,
  type BodyMetricLog,
  type CardioLog,
  type CardioType,
  type CoachSummaryLog,
  type CoachSummaryScope,
  type EquipmentType,
  type Exercise,
  type LateralityType,
  type MealCategory,
  type MealLog,
  type MealSource,
  type MuscleGroup,
  type WorkoutExercise,
  type WorkoutSession,
  type WorkoutSet,
} from '../types/models';
import { calculateE1RM, calculateSetVolume, generateId } from '../utils/metrics';

export interface GhostSetInfo {
  setNumber: number;
  weightKg: number;
  reps: number;
}

export interface ExerciseGhostHistory {
  lastWorkoutAt: number | null;
  sets: GhostSetInfo[];
}

export interface LastWorkoutPreview {
  workout: WorkoutSession;
  exercises: WorkoutExercise[];
}

/**
 * Fetches the ordered completed sets from the most recent prior completed workout
 * for a given exercise, used as Ghost Text & one-tap copy.
 */
export async function getGhostHistoryForExercise(
  exerciseId: string,
  excludeWorkoutId?: string,
): Promise<ExerciseGhostHistory> {
  const completedSets = await db.workoutSets
    .where('[exerciseId+completedAt]')
    .between([exerciseId, 0], [exerciseId, Infinity])
    .reverse()
    .toArray();

  if (completedSets.length === 0) {
    return { lastWorkoutAt: null, sets: [] };
  }

  // Gather candidate workout IDs ordered by most recent set first
  const candidateWorkoutIds: string[] = [];
  const seen = new Set<string>();
  for (const s of completedSets) {
    if (s.workoutId === excludeWorkoutId) continue;
    if (s.weightKg === null || s.reps === null) continue;
    if (!seen.has(s.workoutId)) {
      seen.add(s.workoutId);
      candidateWorkoutIds.push(s.workoutId);
    }
  }

  if (candidateWorkoutIds.length === 0) {
    return { lastWorkoutAt: null, sets: [] };
  }

  // Pick the most recent workout that is completed
  let targetWorkoutId: string | null = null;
  let targetWorkoutTime: number | null = null;

  for (const wId of candidateWorkoutIds) {
    const workout = await db.workouts.get(wId);
    if (workout && workout.status === 'completed') {
      targetWorkoutId = wId;
      targetWorkoutTime = workout.finishedAt ?? workout.startedAt;
      break;
    }
  }

  if (!targetWorkoutId) {
    return { lastWorkoutAt: null, sets: [] };
  }

  const setsFromLast = completedSets
    .filter(
      (s) =>
        s.workoutId === targetWorkoutId &&
        s.completed &&
        s.weightKg !== null &&
        s.reps !== null,
    )
    .sort((a, b) => a.setNumber - b.setNumber)
    .map((s) => ({
      setNumber: s.setNumber,
      weightKg: s.weightKg as number,
      reps: s.reps as number,
    }));

  return {
    lastWorkoutAt: targetWorkoutTime,
    sets: setsFromLast,
  };
}

/**
 * Starts a blank workout session immediately persisted in IndexedDB.
 */
export async function startBlankWorkout(): Promise<WorkoutSession> {
  const existing = await db.workouts.where('status').equals('in_progress').first();
  if (existing) return existing;

  const now = Date.now();
  const workout: WorkoutSession = {
    id: generateId(),
    startedAt: now,
    finishedAt: null,
    status: 'in_progress',
    title: '重訓紀錄',
    notes: '',
    updatedAt: now,
  };
  await db.workouts.add(workout);
  return workout;
}

/**
 * Finds the most recent completed workout that contains at least one strength exercise.
 */
export async function getLastCompletedWorkoutPreview(): Promise<LastWorkoutPreview | null> {
  const completedWorkouts = await db.workouts
    .where('status')
    .equals('completed')
    .toArray();

  completedWorkouts.sort((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt));

  for (const workout of completedWorkouts) {
    const exercises = await db.workoutExercises
      .where('[workoutId+order]')
      .between([workout.id, -Infinity], [workout.id, Infinity])
      .toArray();

    if (exercises.length > 0) {
      return { workout, exercises };
    }
  }
  return null;
}

/**
 * Starts a new in-progress workout by cloning exercises and set counts from the last completed workout.
 * Sets start empty so Ghost Text displays the last session's exact weights & reps.
 */
export async function startWorkoutFromLastSession(): Promise<WorkoutSession> {
  const existing = await db.workouts.where('status').equals('in_progress').first();
  if (existing) return existing;

  const last = await getLastCompletedWorkoutPreview();
  if (!last) {
    return startBlankWorkout();
  }

  const now = Date.now();
  const workout: WorkoutSession = {
    id: generateId(),
    startedAt: now,
    finishedAt: null,
    status: 'in_progress',
    title: '重訓紀錄',
    notes: '',
    updatedAt: now,
  };

  await db.transaction('rw', [db.workouts, db.workoutExercises, db.workoutSets, db.exercises], async () => {
    await db.workouts.add(workout);

    const newWorkoutExercises: WorkoutExercise[] = [];
    const newSets: WorkoutSet[] = [];

    for (let idx = 0; idx < last.exercises.length; idx++) {
      const prevEx = last.exercises[idx];
      const liveEx = await db.exercises.get(prevEx.exerciseId);

      const prevSets = await db.workoutSets
        .where('[workoutExerciseId+setNumber]')
        .between([prevEx.id, -Infinity], [prevEx.id, Infinity])
        .toArray();

      const completedCount = prevSets.filter((s) => s.completed).length;
      const targetSetCount = Math.max(1, completedCount || prevSets.length || 3);

      const workoutExerciseId = generateId();
      newWorkoutExercises.push({
        id: workoutExerciseId,
        workoutId: workout.id,
        exerciseId: prevEx.exerciseId,
        exerciseNameSnapshot: liveEx?.name ?? prevEx.exerciseNameSnapshot,
        standardNameSnapshot: liveEx?.standardName ?? prevEx.standardNameSnapshot,
        muscleGroupSnapshot: liveEx?.muscleGroup ?? prevEx.muscleGroupSnapshot,
        equipmentSnapshot: liveEx?.equipment ?? prevEx.equipmentSnapshot,
        lateralitySnapshot: liveEx?.laterality ?? prevEx.lateralitySnapshot,
        weightStepSnapshot: liveEx?.weightStep ?? prevEx.weightStepSnapshot ?? DEFAULT_WEIGHT_STEP,
        order: idx,
      });

      for (let setNo = 1; setNo <= targetSetCount; setNo++) {
        newSets.push({
          id: generateId(),
          workoutId: workout.id,
          workoutExerciseId,
          exerciseId: prevEx.exerciseId,
          setNumber: setNo,
          weightKg: null,
          reps: null,
          completed: false,
          completedAt: null,
          updatedAt: now,
        });
      }
    }

    if (newWorkoutExercises.length > 0) {
      await db.workoutExercises.bulkAdd(newWorkoutExercises);
    }
    if (newSets.length > 0) {
      await db.workoutSets.bulkAdd(newSets);
    }
  });

  return workout;
}

/**
 * Adds an exercise to an active workout with initial empty sets (matching last session's set count or 3).
 */
export async function addExerciseToWorkout(
  workoutId: string,
  exercise: Exercise,
): Promise<WorkoutExercise> {
  const existingExercises = await db.workoutExercises
    .where('workoutId')
    .equals(workoutId)
    .toArray();

  const nextOrder =
    existingExercises.length > 0
      ? Math.max(...existingExercises.map((e) => e.order)) + 1
      : 0;

  const ghost = await getGhostHistoryForExercise(exercise.id, workoutId);
  const initialSetCount = ghost.sets.length > 0 ? Math.min(Math.max(ghost.sets.length, 1), 8) : 3;

  const now = Date.now();
  const workoutExercise: WorkoutExercise = {
    id: generateId(),
    workoutId,
    exerciseId: exercise.id,
    exerciseNameSnapshot: exercise.name,
    standardNameSnapshot: exercise.standardName,
    muscleGroupSnapshot: exercise.muscleGroup,
    equipmentSnapshot: exercise.equipment,
    lateralitySnapshot: exercise.laterality,
    weightStepSnapshot: exercise.weightStep || DEFAULT_WEIGHT_STEP,
    order: nextOrder,
  };

  const sets: WorkoutSet[] = Array.from({ length: initialSetCount }, (_, i) => ({
    id: generateId(),
    workoutId,
    workoutExerciseId: workoutExercise.id,
    exerciseId: exercise.id,
    setNumber: i + 1,
    weightKg: null,
    reps: null,
    completed: false,
    completedAt: null,
    updatedAt: now,
  }));

  await db.transaction('rw', [db.workoutExercises, db.workoutSets, db.workouts], async () => {
    await db.workoutExercises.add(workoutExercise);
    await db.workoutSets.bulkAdd(sets);
    await db.workouts.update(workoutId, { updatedAt: now });
  });

  return workoutExercise;
}

/**
 * Removes an exercise and all of its sets from the active workout.
 */
export async function removeExerciseFromWorkout(workoutExerciseId: string): Promise<void> {
  const we = await db.workoutExercises.get(workoutExerciseId);
  if (!we) return;

  await db.transaction('rw', [db.workoutExercises, db.workoutSets, db.workouts], async () => {
    await db.workoutSets.where('workoutExerciseId').equals(workoutExerciseId).delete();
    await db.workoutExercises.delete(workoutExerciseId);
    await db.workouts.update(we.workoutId, { updatedAt: Date.now() });
  });
}

/**
 * Appends a new set (+1 組) to a workout exercise immediately in IndexedDB.
 */
export async function addSetToWorkoutExercise(
  workoutId: string,
  workoutExerciseId: string,
  exerciseId: string,
): Promise<WorkoutSet> {
  const existingSets = await db.workoutSets
    .where('workoutExerciseId')
    .equals(workoutExerciseId)
    .toArray();

  const nextSetNumber =
    existingSets.length > 0 ? Math.max(...existingSets.map((s) => s.setNumber)) + 1 : 1;

  const now = Date.now();
  const newSet: WorkoutSet = {
    id: generateId(),
    workoutId,
    workoutExerciseId,
    exerciseId,
    setNumber: nextSetNumber,
    weightKg: null,
    reps: null,
    completed: false,
    completedAt: null,
    updatedAt: now,
  };

  await db.transaction('rw', [db.workoutSets, db.workouts], async () => {
    await db.workoutSets.add(newSet);
    await db.workouts.update(workoutId, { updatedAt: now });
  });

  return newSet;
}

/**
 * Deletes a single set and renumbers remaining sets cleanly.
 */
export async function removeSet(setId: string): Promise<void> {
  const target = await db.workoutSets.get(setId);
  if (!target) return;

  const now = Date.now();
  await db.transaction('rw', [db.workoutSets, db.workouts], async () => {
    await db.workoutSets.delete(setId);
    const remaining = await db.workoutSets
      .where('workoutExerciseId')
      .equals(target.workoutExerciseId)
      .sortBy('setNumber');

    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i].setNumber !== i + 1) {
        await db.workoutSets.update(remaining[i].id, {
          setNumber: i + 1,
          updatedAt: now,
        });
      }
    }
    await db.workouts.update(target.workoutId, { updatedAt: now });
  });
}

/**
 * Immediately persists weight or reps edits to IndexedDB (zero data loss).
 */
export async function updateSetValues(
  setId: string,
  patch: { weightKg?: number | null; reps?: number | null },
): Promise<void> {
  const now = Date.now();
  await db.workoutSets.update(setId, {
    ...patch,
    updatedAt: now,
  });
}

/**
 * One-tap applies ghost weight & reps from the last workout into all uncompleted sets of an exercise.
 */
export async function applyGhostToExercise(
  workoutExerciseId: string,
  ghostSets: GhostSetInfo[],
): Promise<void> {
  if (ghostSets.length === 0) return;

  const currentSets = await db.workoutSets
    .where('workoutExerciseId')
    .equals(workoutExerciseId)
    .sortBy('setNumber');

  const now = Date.now();
  await db.transaction('rw', db.workoutSets, async () => {
    for (let i = 0; i < currentSets.length; i++) {
      const setItem = currentSets[i];
      if (setItem.completed) continue;
      const ghost = ghostSets[i] ?? ghostSets[ghostSets.length - 1];
      if (!ghost) continue;

      await db.workoutSets.update(setItem.id, {
        weightKg: ghost.weightKg,
        reps: ghost.reps,
        updatedAt: now,
      });
    }
  });
}

/**
 * Toggles set completion with immediate IndexedDB write and PR detection against historical completed workouts.
 * If values are empty and a ghost fallback exists, auto-fills from ghost values on check-off.
 */
export async function toggleSetCompleted(
  setId: string,
  ghostFallback?: { weightKg: number; reps: number } | null,
): Promise<{ completed: boolean; isPR: boolean }> {
  const existing = await db.workoutSets.get(setId);
  if (!existing) return { completed: false, isPR: false };

  const now = Date.now();

  if (existing.completed) {
    await db.workoutSets.update(setId, {
      completed: false,
      completedAt: null,
      isPRWeight: false,
      isPRE1RM: false,
      isPRVolume: false,
      updatedAt: now,
    });
    return { completed: false, isPR: false };
  }

  const finalWeight =
    existing.weightKg !== null ? existing.weightKg : (ghostFallback?.weightKg ?? null);
  const finalReps = existing.reps !== null ? existing.reps : (ghostFallback?.reps ?? null);

  // Detect PRs against prior completed sessions for this exercise
  let isPRWeight = false;
  let isPRE1RM = false;
  let isPRVolume = false;

  if (finalWeight !== null && finalReps !== null && finalWeight > 0 && finalReps > 0) {
    const allCompletedForEx = await db.workoutSets
      .where('[exerciseId+completedAt]')
      .between([existing.exerciseId, 0], [existing.exerciseId, Infinity])
      .toArray();

    // Filter to prior workouts only
    const priorSets = allCompletedForEx.filter(
      (s) => s.workoutId !== existing.workoutId && s.weightKg !== null && s.reps !== null,
    );

    if (priorSets.length > 0) {
      const [liveEx, currentWe] = await Promise.all([
        db.exercises.get(existing.exerciseId),
        db.workoutExercises.get(existing.workoutExerciseId),
      ]);
      const laterality: LateralityType =
        liveEx?.laterality ?? currentWe?.lateralitySnapshot ?? '雙邊';

      let maxHistWeight = 0;
      let maxHistE1RM = 0;
      const histVolumeByWorkout = new Map<string, number>();

      for (const s of priorSets) {
        const w = s.weightKg ?? 0;
        const r = s.reps ?? 0;
        if (w > maxHistWeight) maxHistWeight = w;
        const e1rm = calculateE1RM(w, r);
        if (e1rm > maxHistE1RM) maxHistE1RM = e1rm;

        const prevVol = histVolumeByWorkout.get(s.workoutId) ?? 0;
        histVolumeByWorkout.set(s.workoutId, prevVol + calculateSetVolume(w, r, laterality));
      }

      const maxHistTotalVol = Math.max(0, ...histVolumeByWorkout.values());

      // Compute current workout's total volume for this exercise including this newly completed set
      const currentWorkoutCompletedSets = allCompletedForEx.filter(
        (s) => s.workoutId === existing.workoutId && s.id !== existing.id,
      );
      const currentTotalVol =
        currentWorkoutCompletedSets.reduce(
          (sum, s) => sum + calculateSetVolume(s.weightKg, s.reps, laterality),
          0,
        ) + calculateSetVolume(finalWeight, finalReps, laterality);

      isPRWeight = finalWeight > maxHistWeight;
      isPRE1RM = calculateE1RM(finalWeight, finalReps) > maxHistE1RM;
      isPRVolume = maxHistTotalVol > 0 && currentTotalVol > maxHistTotalVol;
    }
  }

  await db.transaction('rw', [db.workoutSets, db.workouts], async () => {
    await db.workoutSets.update(setId, {
      weightKg: finalWeight,
      reps: finalReps,
      completed: true,
      completedAt: now,
      isPRWeight,
      isPRE1RM,
      isPRVolume,
      updatedAt: now,
    });
    await db.workouts.update(existing.workoutId, { updatedAt: now });
  });

  return {
    completed: true,
    isPR: isPRWeight || isPRE1RM || isPRVolume,
  };
}

/**
 * Completes the active workout, trims empty uncompleted sets, and generates a descriptive HK title.
 */
export async function finishWorkout(workoutId: string, notes?: string): Promise<void> {
  const now = Date.now();

  await db.transaction(
    'rw',
    [db.workouts, db.workoutExercises, db.workoutSets, db.cardioLogs],
    async () => {
      const workout = await db.workouts.get(workoutId);
      if (!workout) return;

      const exercises = await db.workoutExercises
        .where('[workoutId+order]')
        .between([workoutId, -Infinity], [workoutId, Infinity])
        .toArray();

      const sets = await db.workoutSets.where('workoutId').equals(workoutId).toArray();
      const cardios = await db.cardioLogs.where('workoutId').equals(workoutId).toArray();

      // Remove uncompleted sets to keep historical records crisp
      const uncompletedIds = sets.filter((s) => !s.completed).map((s) => s.id);
      if (uncompletedIds.length > 0) {
        await db.workoutSets.bulkDelete(uncompletedIds);
      }

      // Remove exercises that ended up with 0 completed sets
      const completedExerciseIds = new Set(
        sets.filter((s) => s.completed).map((s) => s.workoutExerciseId),
      );
      const emptyWorkoutExerciseIds = exercises
        .filter((e) => !completedExerciseIds.has(e.id))
        .map((e) => e.id);
      if (emptyWorkoutExerciseIds.length > 0) {
        await db.workoutExercises.bulkDelete(emptyWorkoutExerciseIds);
      }

      const keptExercises = exercises.filter((e) => completedExerciseIds.has(e.id));
      const uniqueGroups = Array.from(new Set(keptExercises.map((e) => e.muscleGroupSnapshot)));

      let title = workout.title;
      if (title === '重訓紀錄' || !title.trim()) {
        if (uniqueGroups.length > 0 && cardios.length > 0) {
          title = `${uniqueGroups.slice(0, 3).join('・')} + 有氧`;
        } else if (uniqueGroups.length > 0) {
          title = `${uniqueGroups.slice(0, 3).join('・')}訓練`;
        } else if (cardios.length > 0) {
          title = '有氧訓練';
        } else {
          title = '自由訓練';
        }
      }

      await db.workouts.update(workoutId, {
        status: 'completed',
        finishedAt: now,
        title,
        notes: notes !== undefined ? notes.trim() : workout.notes,
        updatedAt: now,
      });
    },
  );
}

/**
 * Discards an in-progress workout and all associated sets & cardio logs.
 */
export async function discardWorkout(workoutId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.workouts, db.workoutExercises, db.workoutSets, db.cardioLogs],
    async () => {
      await db.workoutSets.where('workoutId').equals(workoutId).delete();
      await db.workoutExercises.where('workoutId').equals(workoutId).delete();
      await db.cardioLogs.where('workoutId').equals(workoutId).delete();
      await db.workouts.delete(workoutId);
    },
  );
}

/**
 * Gets the most recent CardioLog of a specific type for reference / one-tap copy.
 */
export async function getLastCardioByType(type: CardioType): Promise<CardioLog | null> {
  const latest = await db.cardioLogs
    .where('[type+loggedAt]')
    .between([type, 0], [type, Infinity])
    .reverse()
    .first();
  return latest ?? null;
}

export async function addCardioLog(input: {
  workoutId: string | null;
  type: CardioType;
  incline: number | null;
  speedKmh: number | null;
  resistanceLevel: number | null;
  durationMinutes: number;
  notes?: string;
}): Promise<CardioLog> {
  const now = Date.now();
  const entry: CardioLog = {
    id: generateId(),
    workoutId: input.workoutId,
    type: input.type,
    incline: input.incline,
    speedKmh: input.speedKmh,
    resistanceLevel: input.resistanceLevel,
    durationMinutes: input.durationMinutes,
    loggedAt: now,
    notes: input.notes?.trim() || undefined,
    updatedAt: now,
  };

  await db.cardioLogs.add(entry);
  if (input.workoutId) {
    await db.workouts.update(input.workoutId, { updatedAt: now });
  }
  return entry;
}

export async function deleteCardioLog(id: string): Promise<void> {
  await db.cardioLogs.delete(id);
}

/**
 * Exercise Library CRUD (supports custom weightStep & AI standardName!)
 */
export async function createExercise(input: {
  name: string;
  standardName?: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  laterality: LateralityType;
  weightStep: number;
}): Promise<Exercise> {
  const now = Date.now();
  const exercise: Exercise = {
    id: generateId(),
    name: input.name.trim(),
    standardName: input.standardName?.trim() || undefined,
    muscleGroup: input.muscleGroup,
    equipment: input.equipment,
    laterality: input.laterality,
    weightStep: input.weightStep > 0 ? input.weightStep : DEFAULT_WEIGHT_STEP,
    isBuiltIn: false,
    createdAt: now,
    updatedAt: now,
  };
  await db.exercises.add(exercise);
  return exercise;
}

export async function updateExercise(
  id: string,
  patch: Partial<
    Pick<Exercise, 'name' | 'standardName' | 'muscleGroup' | 'equipment' | 'laterality' | 'weightStep'>
  >,
): Promise<void> {
  const now = Date.now();
  const cleaned: Partial<Exercise> = {
    ...patch,
    updatedAt: now,
  };
  if (cleaned.name !== undefined) {
    cleaned.name = cleaned.name.trim();
  }
  if (cleaned.standardName !== undefined) {
    cleaned.standardName = cleaned.standardName.trim() || undefined;
  }
  if (cleaned.weightStep !== undefined && cleaned.weightStep <= 0) {
    cleaned.weightStep = DEFAULT_WEIGHT_STEP;
  }
  await db.exercises.update(id, cleaned);
}

export async function deleteExercise(id: string): Promise<void> {
  await db.exercises.delete(id);
}

/**
 * Body Metrics CRUD (weight kg, body fat %, optional waist cm).
 */
export async function addBodyMetricLog(input: {
  weightKg: number | null;
  bodyFatPercent: number | null;
  waistCm: number | null;
  source?: 'manual' | 'samsung_watch';
  notes?: string;
}): Promise<BodyMetricLog> {
  const now = Date.now();
  const entry: BodyMetricLog = {
    id: generateId(),
    recordedAt: now,
    weightKg: input.weightKg !== null ? Math.round(input.weightKg * 10) / 10 : null,
    bodyFatPercent:
      input.bodyFatPercent !== null ? Math.round(input.bodyFatPercent * 10) / 10 : null,
    waistCm: input.waistCm !== null ? Math.round(input.waistCm * 10) / 10 : null,
    source: input.source ?? 'manual',
    notes: input.notes?.trim() || undefined,
    updatedAt: now,
  };
  await db.bodyMetrics.add(entry);
  return entry;
}

export async function deleteBodyMetricLog(id: string): Promise<void> {
  await db.bodyMetrics.delete(id);
}

/**
 * Permanently saves AI Coach feedback into a completed workout record.
 */
export async function saveWorkoutAiFeedback(workoutId: string, feedback: string): Promise<void> {
  const now = Date.now();
  await db.workouts.update(workoutId, {
    aiCoachFeedback: feedback.trim(),
    aiCoachGeneratedAt: now,
    updatedAt: now,
  });
}

/**
 * Meal Logs CRUD (text & nutrition numbers only — never stores raw photos).
 */
export async function addMealLog(input: {
  category: MealCategory;
  foodName: string;
  description?: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  source: MealSource;
  loggedAt?: number;
}): Promise<MealLog> {
  const now = Date.now();
  const entry: MealLog = {
    id: generateId(),
    loggedAt: input.loggedAt ?? now,
    category: input.category,
    foodName: input.foodName.trim(),
    description: input.description?.trim() || undefined,
    calories: Math.max(0, Math.round(input.calories)),
    proteinG: Math.max(0, Math.round(input.proteinG * 10) / 10),
    carbsG: Math.max(0, Math.round(input.carbsG * 10) / 10),
    fatG: Math.max(0, Math.round(input.fatG * 10) / 10),
    source: input.source,
    updatedAt: now,
  };
  await db.mealLogs.add(entry);
  return entry;
}

export async function deleteMealLog(id: string): Promise<void> {
  await db.mealLogs.delete(id);
}

export interface FrequentMealTemplate {
  foodName: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  category: MealCategory;
  count: number;
  lastLoggedAt: number;
}

/**
 * Aggregates recently & frequently eaten foods for one-tap repeat logging.
 */
export async function getFrequentMeals(limit: number = 12): Promise<FrequentMealTemplate[]> {
  const recent = await db.mealLogs.orderBy('loggedAt').reverse().limit(120).toArray();
  const map = new Map<string, FrequentMealTemplate>();

  for (const meal of recent) {
    const key = meal.foodName.trim().toLowerCase();
    if (!key) continue;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        foodName: meal.foodName.trim(),
        calories: meal.calories,
        proteinG: meal.proteinG,
        carbsG: meal.carbsG,
        fatG: meal.fatG,
        category: meal.category,
        count: 1,
        lastLoggedAt: meal.loggedAt,
      });
    } else {
      existing.count += 1;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.lastLoggedAt - a.lastLoggedAt;
    })
    .slice(0, limit);
}

/**
 * Persists holistic Daily / Weekly AI Coach Summary in IndexedDB (upsert by [scope+periodKey]).
 */
export async function saveCoachSummary(input: {
  scope: CoachSummaryScope;
  periodKey: string;
  language: AppLanguage;
  content: string;
}): Promise<CoachSummaryLog> {
  const now = Date.now();
  const existing = await db.coachSummaries
    .where('[scope+periodKey]')
    .equals([input.scope, input.periodKey])
    .first();

  if (existing) {
    const updated: CoachSummaryLog = {
      ...existing,
      language: input.language,
      content: input.content.trim(),
      updatedAt: now,
    };
    await db.coachSummaries.put(updated);
    return updated;
  }

  const entry: CoachSummaryLog = {
    id: generateId(),
    scope: input.scope,
    periodKey: input.periodKey,
    language: input.language,
    content: input.content.trim(),
    createdAt: now,
    updatedAt: now,
  };
  await db.coachSummaries.add(entry);
  return entry;
}
