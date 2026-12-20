import type {
  BiologicalSex,
  CardioLog,
  LateralityType,
  WorkoutSession,
} from '../types/models';

/**
 * Pure domain calculation & formatting helpers for IronLog.
 */

export const DEFAULT_FALLBACK_WEIGHT_KG = 70;

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Volume for a single set: weight (kg) * reps * (2 if unilateral, 1 if bilateral).
 */
export function calculateSetVolume(
  weightKg: number | null,
  reps: number | null,
  laterality: LateralityType = '雙邊',
): number {
  if (weightKg === null || reps === null || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  const sideMultiplier = laterality === '單邊輪流' ? 2 : 1;
  return Math.round(weightKg * reps * sideMultiplier * 10) / 10;
}

/**
 * Estimated 1RM via Epley formula: weight * (1 + reps / 30).
 * Always calculated per single side (for unilateral exercises, uses single-side weight & reps).
 */
export function calculateE1RM(weightKg: number | null, reps: number | null): number {
  if (weightKg === null || reps === null || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

/**
 * Lean Body Mass = weight * (1 - bodyFatPercent / 100).
 */
export function calculateLeanBodyMass(
  weightKg: number | null,
  bodyFatPercent: number | null,
): number | null {
  if (
    weightKg === null ||
    bodyFatPercent === null ||
    weightKg <= 0 ||
    bodyFatPercent < 0 ||
    bodyFatPercent >= 100
  ) {
    return null;
  }
  return Math.round(weightKg * (1 - bodyFatPercent / 100) * 10) / 10;
}

/**
 * FFMI (Fat-Free Mass Index) = Lean Body Mass (kg) / (height (m))^2.
 */
export function calculateFFMI(
  leanBodyMassKg: number | null,
  heightCm: number | null,
): number | null {
  if (
    leanBodyMassKg === null ||
    heightCm === null ||
    leanBodyMassKg <= 0 ||
    heightCm < 100 ||
    heightCm > 250
  ) {
    return null;
  }
  const heightM = heightCm / 100;
  return Math.round((leanBodyMassKg / (heightM * heightM)) * 10) / 10;
}

/**
 * Mifflin-St Jeor BMR (kcal/day) and Sedentary TDEE (BMR * 1.2).
 */
export function calculateBMR(params: {
  weightKg: number | null;
  heightCm: number | null;
  age: number | null;
  sex: BiologicalSex | null;
}): { bmr: number; sedentaryTdee: number } | null {
  const { weightKg, heightCm, age, sex } = params;
  if (
    weightKg === null ||
    heightCm === null ||
    age === null ||
    sex === null ||
    weightKg <= 0 ||
    heightCm <= 0 ||
    age <= 0
  ) {
    return null;
  }
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  const bmr = Math.round(sex === 'male' ? base + 5 : base - 161);
  if (bmr <= 0) return null;
  return {
    bmr,
    sedentaryTdee: Math.round(bmr * 1.2),
  };
}

/**
 * Standard MET value for each cardio / walking modality.
 */
export function getCardioMET(log: Pick<CardioLog, 'type' | 'incline' | 'speedKmh' | 'resistanceLevel'>): number {
  switch (log.type) {
    case 'outdoor_walk':
      return 3.5;
    case 'treadmill_walk': {
      const incline = Math.max(0, log.incline ?? 0);
      const speed = Math.max(2, log.speedKmh ?? 5.0);
      const met = 3.5 + incline * 0.35 + Math.max(0, speed - 4.5) * 0.6;
      return Math.min(12.0, Math.max(3.0, met));
    }
    case 'treadmill_run': {
      const incline = Math.max(0, log.incline ?? 0);
      const speed = Math.max(5.5, log.speedKmh ?? 8.5);
      const met = speed * 1.0 + incline * 0.25;
      return Math.min(15.0, Math.max(6.5, met));
    }
    case 'elliptical': {
      const level = log.resistanceLevel ?? 5;
      const met = 5.0 + (level - 5) * 0.25;
      return Math.min(9.5, Math.max(4.5, met));
    }
  }
}

/**
 * Estimates kcal burned for a single cardio/walking entry using standard METs formula:
 * kcal = MET * bodyWeightKg * (durationMinutes / 60).
 */
export function estimateCardioCalories(
  log: Pick<CardioLog, 'type' | 'incline' | 'speedKmh' | 'resistanceLevel' | 'durationMinutes'>,
  weightKg: number | null,
): number {
  const effectiveWeight = weightKg && weightKg > 0 ? weightKg : DEFAULT_FALLBACK_WEIGHT_KG;
  if (!log.durationMinutes || log.durationMinutes <= 0) return 0;
  const met = getCardioMET(log);
  return Math.round(met * effectiveWeight * (log.durationMinutes / 60));
}

/**
 * Estimates kcal burned during the strength portion of a workout session (MET = 5.0).
 * Subtracts any attached cardio duration to avoid double-counting.
 */
export function estimateStrengthCalories(params: {
  workout: Pick<WorkoutSession, 'startedAt' | 'finishedAt'>;
  completedSetCount: number;
  attachedCardioMinutes: number;
  weightKg: number | null;
}): number {
  const { workout, completedSetCount, attachedCardioMinutes, weightKg } = params;
  if (completedSetCount <= 0) return 0;

  const effectiveWeight = weightKg && weightKg > 0 ? weightKg : DEFAULT_FALLBACK_WEIGHT_KG;
  const endMs = workout.finishedAt ?? Date.now();
  const rawElapsedMin = Math.max(0, (endMs - workout.startedAt) / 60000);
  const netElapsedMin = Math.max(0, rawElapsedMin - attachedCardioMinutes);

  // If user logged a session retroactively in under 2 minutes, fall back to ~2.2 min per completed set
  const estimatedMin =
    netElapsedMin >= Math.max(5, completedSetCount * 1.2)
      ? Math.min(netElapsedMin, 180)
      : Math.max(netElapsedMin, completedSetCount * 2.2);

  const STRENGTH_MET = 5.0;
  return Math.round(STRENGTH_MET * effectiveWeight * (estimatedMin / 60));
}

/**
 * Returns the Monday 00:00:00 local timestamp for the week containing `timestampMs`.
 */
export function getWeekStartMs(timestampMs: number): number {
  const d = new Date(timestampMs);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return d.getTime();
}

/**
 * Whole days elapsed between a past timestamp and `now`.
 */
export function daysSince(timestampMs: number, nowMs: number = Date.now()): number {
  const diffMs = Math.max(0, nowMs - timestampMs);
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

const hkDateFormatter = new Intl.DateTimeFormat('zh-HK', {
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
});

const hkShortDateFormatter = new Intl.DateTimeFormat('zh-HK', {
  month: 'numeric',
  day: 'numeric',
});

const hkDateTimeFormatter = new Intl.DateTimeFormat('zh-HK', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const numberFormatter1Dec = new Intl.NumberFormat('zh-HK', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const numberFormatterCompact = new Intl.NumberFormat('zh-HK', {
  maximumFractionDigits: 2,
});

export function formatDateHK(timestampMs: number): string {
  return hkDateFormatter.format(new Date(timestampMs));
}

export function formatShortDateHK(timestampMs: number): string {
  return hkShortDateFormatter.format(new Date(timestampMs));
}

export function formatDateTimeHK(timestampMs: number): string {
  return hkDateTimeFormatter.format(new Date(timestampMs));
}

export function formatOneDecimal(value: number): string {
  return numberFormatter1Dec.format(value);
}

export function formatCompactNumber(value: number): string {
  return numberFormatterCompact.format(value);
}

export function formatStepNumber(step: number): string {
  return Number.isInteger(step) ? String(step) : String(Math.round(step * 100) / 100);
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatElapsedClock(startedAtMs: number, nowMs: number = Date.now()): string {
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function roundWeight(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}
