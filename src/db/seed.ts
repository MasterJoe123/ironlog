import { db } from './db';
import { DEFAULT_WEIGHT_STEP, type Exercise } from '../types/models';

const SEED_TIMESTAMP = 1735689600000;

export const BUILT_IN_EXERCISES: readonly Exercise[] = [
  {
    id: 'builtin-shoulder-press-machine',
    name: '推肩（固定器械）',
    standardName: 'Seated Machine Shoulder Press',
    muscleGroup: '肩',
    equipment: '固定器械',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'builtin-lat-pulldown-machine',
    name: '拉背（固定器械）',
    standardName: 'Machine Lat Pulldown',
    muscleGroup: '背',
    equipment: '固定器械',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 1,
    updatedAt: SEED_TIMESTAMP + 1,
  },
  {
    id: 'builtin-single-leg-press',
    name: '單腳 Leg Press',
    standardName: 'Single-Leg Press Machine',
    muscleGroup: '腿',
    equipment: '固定器械',
    laterality: '單邊輪流',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 2,
    updatedAt: SEED_TIMESTAMP + 2,
  },
  {
    id: 'builtin-chest-press-machine',
    name: '胸平推（固定器械）',
    standardName: 'Seated Machine Chest Press',
    muscleGroup: '胸',
    equipment: '固定器械',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 3,
    updatedAt: SEED_TIMESTAMP + 3,
  },
  {
    id: 'builtin-cable-decline-chest-press',
    name: '龍門架下推胸',
    standardName: 'High-to-Low Cable Chest Press',
    muscleGroup: '胸',
    equipment: '龍門架',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 4,
    updatedAt: SEED_TIMESTAMP + 4,
  },
  {
    id: 'builtin-cable-flat-chest-press',
    name: '龍門架平推胸',
    standardName: 'Standing Middle Cable Chest Press',
    muscleGroup: '胸',
    equipment: '龍門架',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 5,
    updatedAt: SEED_TIMESTAMP + 5,
  },
  {
    id: 'builtin-cable-tricep-pushdown',
    name: '三頭下壓（龍門架）',
    standardName: 'Cable Tricep Pushdown',
    muscleGroup: '三頭',
    equipment: '龍門架',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 6,
    updatedAt: SEED_TIMESTAMP + 6,
  },
  {
    id: 'builtin-cable-ezbar-bicep-curl',
    name: '二頭彎舉（龍門架/曲桿）',
    standardName: 'Cable / EZ-Bar Bicep Curl',
    muscleGroup: '二頭',
    equipment: '龍門架',
    laterality: '雙邊',
    weightStep: DEFAULT_WEIGHT_STEP,
    isBuiltIn: true,
    createdAt: SEED_TIMESTAMP + 7,
    updatedAt: SEED_TIMESTAMP + 7,
  },
] as const;

let seedPromise: Promise<void> | null = null;

/**
 * Idempotently seeds built-in Hong Kong gym exercises on first app load.
 * Never overwrites existing exercises so user customizations remain intact.
 */
export function ensureSeedExercises(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const existingCount = await db.exercises.count();
      if (existingCount > 0) return;

      await db.exercises.bulkPut([...BUILT_IN_EXERCISES]);
    })().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}
