export type AppTab = 'dashboard' | 'workout' | 'analytics' | 'settings';

export type AppLanguage = 'zh-HK' | 'zh-CN' | 'en';

export type MuscleGroup = '胸' | '背' | '肩' | '腿' | '二頭' | '三頭' | '核心';

export type EquipmentType = '固定器械' | '龍門架' | '啞鈴' | '槓鈴' | '自重';

export type LateralityType = '雙邊' | '單邊輪流';

export type WorkoutStatus = 'in_progress' | 'completed';

export type CardioType = 'treadmill_walk' | 'treadmill_run' | 'elliptical' | 'outdoor_walk';

export type BiologicalSex = 'male' | 'female';

export type TrainingGoal = 'recomp' | 'bulk' | 'cut' | 'maintain';

export type AiProvider = 'gemini' | 'openai_compat';

export type MealCategory = '早餐' | '午餐' | '晚餐' | '零食飲品';

export type MealSource = 'ai_photo' | 'ai_text' | 'quick_repeat' | 'manual';

export type CoachSummaryScope = 'daily' | 'weekly';

export const APP_LANGUAGES: ReadonlyArray<{ id: AppLanguage; label: string }> = [
  { id: 'zh-HK', label: '繁體中文' },
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en', label: 'English' },
] as const;

export const MUSCLE_GROUPS: readonly MuscleGroup[] = [
  '胸',
  '背',
  '肩',
  '腿',
  '二頭',
  '三頭',
  '核心',
] as const;

export const EQUIPMENT_TYPES: readonly EquipmentType[] = [
  '固定器械',
  '龍門架',
  '啞鈴',
  '槓鈴',
  '自重',
] as const;

export const LATERALITY_TYPES: readonly LateralityType[] = [
  '雙邊',
  '單邊輪流',
] as const;

export const WEIGHT_STEP_PRESETS: readonly number[] = [1, 2.5, 4, 5] as const;

export const DEFAULT_WEIGHT_STEP = 2.5;

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const CARDIO_TYPES: readonly CardioType[] = [
  'treadmill_walk',
  'treadmill_run',
  'elliptical',
  'outdoor_walk',
] as const;

export const CARDIO_TYPE_LABELS: Record<CardioType, string> = {
  treadmill_walk: '跑步機 — 快走 / 爬坡',
  treadmill_run: '跑步機 — 跑步',
  elliptical: '橢圓機',
  outdoor_walk: '戶外步行',
};

export const CARDIO_SHORT_LABELS: Record<CardioType, string> = {
  treadmill_walk: '快走 / 爬坡',
  treadmill_run: '跑步機跑步',
  elliptical: '橢圓機',
  outdoor_walk: '戶外步行',
};

export const MEAL_CATEGORIES: readonly MealCategory[] = [
  '早餐',
  '午餐',
  '晚餐',
  '零食飲品',
] as const;

export const TRAINING_GOAL_OPTIONS: ReadonlyArray<{ id: TrainingGoal; label: string }> = [
  { id: 'recomp', label: '增肌減脂' },
  { id: 'bulk', label: '增肌' },
  { id: 'cut', label: '減脂' },
  { id: 'maintain', label: '維持' },
] as const;

export const SEX_OPTIONS: ReadonlyArray<{ id: BiologicalSex; label: string }> = [
  { id: 'male', label: '男' },
  { id: 'female', label: '女' },
] as const;

export interface UserProfile {
  heightCm: number | null;
  age: number | null;
  sex: BiologicalSex | null;
  trainingGoal: TrainingGoal;
}

export interface Exercise {
  id: string;
  name: string;
  standardName?: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  laterality: LateralityType;
  weightStep: number;
  isBuiltIn: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface WorkoutSession {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: WorkoutStatus;
  title: string;
  notes: string;
  aiCoachFeedback?: string;
  aiCoachGeneratedAt?: number;
  updatedAt: number;
}

export interface WorkoutExercise {
  id: string;
  workoutId: string;
  exerciseId: string;
  exerciseNameSnapshot: string;
  standardNameSnapshot?: string;
  muscleGroupSnapshot: MuscleGroup;
  equipmentSnapshot: EquipmentType;
  lateralitySnapshot: LateralityType;
  weightStepSnapshot?: number;
  order: number;
  notes?: string;
}

export interface WorkoutSet {
  id: string;
  workoutId: string;
  workoutExerciseId: string;
  exerciseId: string;
  setNumber: number;
  weightKg: number | null;
  reps: number | null;
  completed: boolean;
  completedAt: number | null;
  isPRWeight?: boolean;
  isPRE1RM?: boolean;
  isPRVolume?: boolean;
  updatedAt: number;
}

export interface CardioLog {
  id: string;
  workoutId: string | null;
  type: CardioType;
  incline: number | null;
  speedKmh: number | null;
  resistanceLevel: number | null;
  durationMinutes: number;
  loggedAt: number;
  notes?: string;
  updatedAt: number;
}

export interface BodyMetricLog {
  id: string;
  recordedAt: number;
  weightKg: number | null;
  bodyFatPercent: number | null;
  waistCm?: number | null;
  source?: 'manual' | 'samsung_watch';
  notes?: string;
  updatedAt: number;
}

export interface MealLog {
  id: string;
  loggedAt: number;
  category: MealCategory;
  foodName: string;
  description?: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  source: MealSource;
  updatedAt: number;
}

export interface CoachSummaryLog {
  id: string;
  scope: CoachSummaryScope;
  periodKey: string;
  language: AppLanguage;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  language: AppLanguage;
  aiProvider: AiProvider;
  geminiApiKey: string;
  geminiModel: string;
  useVercelGeminiProxy: boolean;
  openaiBaseUrl: string;
  openaiModel: string;
  openaiApiKey: string;
  autoGenerateAiFeedback: boolean;
  defaultRestSeconds: 60 | 90 | 120;
  restTimerMuted: boolean;
  profile: UserProfile;
}

export interface IronLogBackupPayload {
  schemaVersion: 1 | 2 | 3 | 4;
  exportedAt: number;
  profile?: UserProfile;
  data: {
    exercises: Exercise[];
    workouts: WorkoutSession[];
    workoutExercises: WorkoutExercise[];
    workoutSets: WorkoutSet[];
    cardioLogs: CardioLog[];
    bodyMetrics: BodyMetricLog[];
    mealLogs?: MealLog[];
    coachSummaries?: CoachSummaryLog[];
  };
}
