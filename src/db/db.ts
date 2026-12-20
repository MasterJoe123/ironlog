import Dexie, { type EntityTable } from 'dexie';
import {
  DEFAULT_WEIGHT_STEP,
  type BodyMetricLog,
  type CardioLog,
  type CoachSummaryLog,
  type Exercise,
  type MealLog,
  type WorkoutExercise,
  type WorkoutSession,
  type WorkoutSet,
} from '../types/models';

const BUILTIN_STANDARD_NAMES: Record<string, string> = {
  'builtin-shoulder-press-machine': 'Seated Machine Shoulder Press',
  'builtin-lat-pulldown-machine': 'Machine Lat Pulldown',
  'builtin-single-leg-press': 'Single-Leg Press Machine',
  'builtin-chest-press-machine': 'Seated Machine Chest Press',
  'builtin-cable-decline-chest-press': 'High-to-Low Cable Chest Press',
  'builtin-cable-flat-chest-press': 'Standing Middle Cable Chest Press',
  'builtin-cable-tricep-pushdown': 'Cable Tricep Pushdown',
  'builtin-cable-ezbar-bicep-curl': 'Cable / EZ-Bar Bicep Curl',
};

export class IronLogDB extends Dexie {
  exercises!: EntityTable<Exercise, 'id'>;
  workouts!: EntityTable<WorkoutSession, 'id'>;
  workoutExercises!: EntityTable<WorkoutExercise, 'id'>;
  workoutSets!: EntityTable<WorkoutSet, 'id'>;
  cardioLogs!: EntityTable<CardioLog, 'id'>;
  bodyMetrics!: EntityTable<BodyMetricLog, 'id'>;
  mealLogs!: EntityTable<MealLog, 'id'>;
  coachSummaries!: EntityTable<CoachSummaryLog, 'id'>;

  constructor() {
    super('IronLogDB');

    this.version(1).stores({
      exercises: 'id, name, muscleGroup, equipment, laterality, createdAt',
      workouts: 'id, startedAt, finishedAt, status, updatedAt',
      workoutExercises: 'id, workoutId, exerciseId, [workoutId+order]',
      workoutSets:
        'id, workoutId, workoutExerciseId, exerciseId, completedAt, [exerciseId+completedAt], [workoutExerciseId+setNumber]',
      cardioLogs: 'id, workoutId, type, loggedAt, [type+loggedAt]',
      bodyMetrics: 'id, recordedAt',
    });

    this.version(2)
      .stores({
        exercises: 'id, name, muscleGroup, equipment, laterality, createdAt',
        workouts: 'id, startedAt, finishedAt, status, updatedAt',
        workoutExercises: 'id, workoutId, exerciseId, [workoutId+order]',
        workoutSets:
          'id, workoutId, workoutExerciseId, exerciseId, completedAt, [exerciseId+completedAt], [workoutExerciseId+setNumber]',
        cardioLogs: 'id, workoutId, type, loggedAt, [type+loggedAt]',
        bodyMetrics: 'id, recordedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table<Exercise>('exercises')
          .toCollection()
          .modify((exercise) => {
            if (typeof exercise.weightStep !== 'number' || exercise.weightStep <= 0) {
              exercise.weightStep = DEFAULT_WEIGHT_STEP;
            }
          });
      });

    this.version(3).stores({
      exercises: 'id, name, muscleGroup, equipment, laterality, createdAt',
      workouts: 'id, startedAt, finishedAt, status, updatedAt',
      workoutExercises: 'id, workoutId, exerciseId, [workoutId+order]',
      workoutSets:
        'id, workoutId, workoutExerciseId, exerciseId, completedAt, [exerciseId+completedAt], [workoutExerciseId+setNumber]',
      cardioLogs: 'id, workoutId, type, loggedAt, [type+loggedAt]',
      bodyMetrics: 'id, recordedAt',
      mealLogs: 'id, loggedAt, category, foodName',
    });

    this.version(4)
      .stores({
        exercises: 'id, name, muscleGroup, equipment, laterality, createdAt',
        workouts: 'id, startedAt, finishedAt, status, updatedAt',
        workoutExercises: 'id, workoutId, exerciseId, [workoutId+order]',
        workoutSets:
          'id, workoutId, workoutExerciseId, exerciseId, completedAt, [exerciseId+completedAt], [workoutExerciseId+setNumber]',
        cardioLogs: 'id, workoutId, type, loggedAt, [type+loggedAt]',
        bodyMetrics: 'id, recordedAt',
        mealLogs: 'id, loggedAt, category, foodName',
        coachSummaries: 'id, scope, periodKey, [scope+periodKey], createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table<Exercise>('exercises')
          .toCollection()
          .modify((exercise) => {
            if (!exercise.standardName && BUILTIN_STANDARD_NAMES[exercise.id]) {
              exercise.standardName = BUILTIN_STANDARD_NAMES[exercise.id];
            }
          });
      });
  }
}

export const db = new IronLogDB();
