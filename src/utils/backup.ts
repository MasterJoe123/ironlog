import { db } from '../db/db';
import {
  CARDIO_TYPE_LABELS,
  DEFAULT_WEIGHT_STEP,
  type IronLogBackupPayload,
  type UserProfile,
} from '../types/models';
import {
  calculateE1RM,
  calculateLeanBodyMass,
  calculateSetVolume,
  estimateCardioCalories,
  formatDateTimeHK,
} from './metrics';

function formatFileDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports all 7 IndexedDB tables plus UserProfile as a full JSON backup file.
 * Intentionally excludes API keys so exported backups are safe to store or move.
 */
export async function exportBackupJson(profile: UserProfile): Promise<{
  workoutCount: number;
  cardioCount: number;
  bodyMetricCount: number;
  mealCount: number;
}> {
  const [
    exercises,
    workouts,
    workoutExercises,
    workoutSets,
    cardioLogs,
    bodyMetrics,
    mealLogs,
    coachSummaries,
  ] = await Promise.all([
    db.exercises.toArray(),
    db.workouts.toArray(),
    db.workoutExercises.toArray(),
    db.workoutSets.toArray(),
    db.cardioLogs.toArray(),
    db.bodyMetrics.toArray(),
    db.mealLogs.toArray(),
    db.coachSummaries.toArray(),
  ]);

  const payload: IronLogBackupPayload = {
    schemaVersion: 4,
    exportedAt: Date.now(),
    profile,
    data: {
      exercises,
      workouts,
      workoutExercises,
      workoutSets,
      cardioLogs,
      bodyMetrics,
      mealLogs,
      coachSummaries,
    },
  };

  triggerDownload(
    JSON.stringify(payload, null, 2),
    `ironlog-backup-${formatFileDate()}.json`,
    'application/json;charset=utf-8',
  );

  return {
    workoutCount: workouts.length,
    cardioCount: cardioLogs.length,
    bodyMetricCount: bodyMetrics.length,
    mealCount: mealLogs.length,
  };
}

/**
 * Parses and strictly validates an imported JSON backup file before restoring.
 */
export function parseBackupJson(rawText: string): IronLogBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('JSON 格式無效，請確認選擇的是 IronLog 匯出的備份檔案。');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('備份檔案內容結構不正確。');
  }

  const obj = parsed as Partial<IronLogBackupPayload>;
  if (!obj.data || typeof obj.data !== 'object') {
    throw new Error('備份檔案缺少 data 欄位。');
  }

  const requiredArrays: Array<keyof IronLogBackupPayload['data']> = [
    'exercises',
    'workouts',
    'workoutExercises',
    'workoutSets',
    'cardioLogs',
    'bodyMetrics',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(obj.data[key])) {
      throw new Error(`備份檔案缺少或格式錯誤：${key}`);
    }
  }

  if (obj.data.mealLogs !== undefined && !Array.isArray(obj.data.mealLogs)) {
    throw new Error('備份檔案的 mealLogs 格式錯誤。');
  }

  return obj as IronLogBackupPayload;
}

/**
 * Atomically replaces IndexedDB contents with the validated backup payload.
 */
export async function restoreBackupJson(payload: IronLogBackupPayload): Promise<void> {
  const normalizedExercises = payload.data.exercises.map((ex) => ({
    ...ex,
    weightStep:
      typeof ex.weightStep === 'number' && ex.weightStep > 0
        ? ex.weightStep
        : DEFAULT_WEIGHT_STEP,
  }));

  const mealLogs = Array.isArray(payload.data.mealLogs) ? payload.data.mealLogs : [];
  const coachSummaries = Array.isArray(payload.data.coachSummaries)
    ? payload.data.coachSummaries
    : [];

  await db.transaction(
    'rw',
    [
      db.exercises,
      db.workouts,
      db.workoutExercises,
      db.workoutSets,
      db.cardioLogs,
      db.bodyMetrics,
      db.mealLogs,
      db.coachSummaries,
    ],
    async () => {
      await Promise.all([
        db.exercises.clear(),
        db.workouts.clear(),
        db.workoutExercises.clear(),
        db.workoutSets.clear(),
        db.cardioLogs.clear(),
        db.bodyMetrics.clear(),
        db.mealLogs.clear(),
        db.coachSummaries.clear(),
      ]);

      if (normalizedExercises.length > 0) await db.exercises.bulkPut(normalizedExercises);
      if (payload.data.workouts.length > 0) await db.workouts.bulkPut(payload.data.workouts);
      if (payload.data.workoutExercises.length > 0) {
        await db.workoutExercises.bulkPut(payload.data.workoutExercises);
      }
      if (payload.data.workoutSets.length > 0) {
        await db.workoutSets.bulkPut(payload.data.workoutSets);
      }
      if (payload.data.cardioLogs.length > 0) {
        await db.cardioLogs.bulkPut(payload.data.cardioLogs);
      }
      if (payload.data.bodyMetrics.length > 0) {
        await db.bodyMetrics.bulkPut(payload.data.bodyMetrics);
      }
      if (mealLogs.length > 0) {
        await db.mealLogs.bulkPut(mealLogs);
      }
      if (coachSummaries.length > 0) {
        await db.coachSummaries.bulkPut(coachSummaries);
      }
    },
  );
}

/**
 * Exports all strength sets, cardio/walking logs, body metrics, and meal logs to a UTF-8 BOM CSV
 * so Excel and Power BI read Traditional Chinese headers cleanly without mojibake.
 */
export async function exportRecordsCsv(latestWeightKg: number | null): Promise<number> {
  const [workouts, workoutExercises, workoutSets, cardioLogs, bodyMetrics, mealLogs] =
    await Promise.all([
      db.workouts.toArray(),
      db.workoutExercises.toArray(),
      db.workoutSets.toArray(),
      db.cardioLogs.toArray(),
      db.bodyMetrics.toArray(),
      db.mealLogs.toArray(),
    ]);

  const workoutMap = new Map(workouts.map((w) => [w.id, w]));
  const weMap = new Map(workoutExercises.map((we) => [we.id, we]));

  const headers = [
    '紀錄類型',
    '日期時間',
    '項目名稱',
    '分類/肌群',
    '器械',
    '發力模式',
    '組次',
    '重量(kg)',
    '次數',
    '單組總量(kg)',
    '預估e1RM(kg)',
    'PR標記',
    '斜度',
    '速度(km/h)',
    '阻力等級',
    '時間(分鐘)',
    '熱量(kcal)',
    '蛋白質(g)',
    '碳水(g)',
    '脂肪(g)',
    '體重(kg)',
    '體脂率(%)',
    '腰圍(cm)',
    '瘦體重(kg)',
    '備註',
  ];

  const rows: Array<{ ts: number; cells: Array<string | number | null | undefined> }> = [];

  for (const s of workoutSets) {
    if (!s.completed) continue;
    const workout = workoutMap.get(s.workoutId);
    if (!workout || workout.status !== 'completed') continue;
    const we = weMap.get(s.workoutExerciseId);
    const laterality = we?.lateralitySnapshot ?? '雙邊';
    const ts = s.completedAt ?? workout.finishedAt ?? workout.startedAt;
    const prLabels: string[] = [];
    if (s.isPRWeight) prLabels.push('重量PR');
    if (s.isPRE1RM) prLabels.push('e1RM PR');
    if (s.isPRVolume) prLabels.push('總量PR');

    rows.push({
      ts,
      cells: [
        '重訓',
        formatDateTimeHK(ts),
        we?.exerciseNameSnapshot ?? '',
        we?.muscleGroupSnapshot ?? '',
        we?.equipmentSnapshot ?? '',
        laterality,
        s.setNumber,
        s.weightKg,
        s.reps,
        calculateSetVolume(s.weightKg, s.reps, laterality),
        calculateE1RM(s.weightKg, s.reps),
        prLabels.join('/'),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        workout.notes || '',
      ],
    });
  }

  for (const c of cardioLogs) {
    rows.push({
      ts: c.loggedAt,
      cells: [
        c.type === 'outdoor_walk' ? '戶外步行' : '有氧',
        formatDateTimeHK(c.loggedAt),
        CARDIO_TYPE_LABELS[c.type],
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        c.incline,
        c.speedKmh,
        c.resistanceLevel,
        c.durationMinutes,
        estimateCardioCalories(c, latestWeightKg),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        c.notes || '',
      ],
    });
  }

  for (const m of mealLogs) {
    rows.push({
      ts: m.loggedAt,
      cells: [
        '飲食',
        formatDateTimeHK(m.loggedAt),
        m.foodName,
        m.category,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        m.calories,
        m.proteinG,
        m.carbsG,
        m.fatG,
        '',
        '',
        '',
        '',
        m.description || '',
      ],
    });
  }

  for (const m of bodyMetrics) {
    const lean = calculateLeanBodyMass(m.weightKg, m.bodyFatPercent);
    rows.push({
      ts: m.recordedAt,
      cells: [
        '身體數據',
        formatDateTimeHK(m.recordedAt),
        '體態紀錄',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        m.weightKg,
        m.bodyFatPercent,
        m.waistCm ?? null,
        lean,
        m.notes || '',
      ],
    });
  }

  rows.sort((a, b) => b.ts - a.ts);

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.cells.map(escapeCsvCell).join(',')),
  ];

  // UTF-8 BOM for clean Excel Traditional Chinese support
  const csvContent = `\uFEFF${csvLines.join('\r\n')}`;
  triggerDownload(
    csvContent,
    `ironlog-records-${formatFileDate()}.csv`,
    'text/csv;charset=utf-8',
  );

  return rows.length;
}
