import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Clock,
  Copy,
  Dumbbell,
  Flag,
  Plus,
  Timer,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { db } from '../db/db';
import {
  addExerciseToWorkout,
  discardWorkout,
  finishWorkout,
  getLastCompletedWorkoutPreview,
  startBlankWorkout,
  startWorkoutFromLastSession,
  type LastWorkoutPreview,
} from '../db/workoutRepo';
import type { AppSettings, Exercise, WorkoutSession, WorkoutSet } from '../types/models';
import {
  calculateSetVolume,
  estimateCardioCalories,
  estimateStrengthCalories,
  formatCompactNumber,
  formatDateHK,
  formatElapsedClock,
} from '../utils/metrics';
import { ExercisePickerModal } from './ExercisePickerModal';
import { ExerciseWorkoutCard } from './ExerciseWorkoutCard';
import { CardioSection } from './CardioSection';

interface WorkoutViewProps {
  activeWorkout: WorkoutSession | undefined;
  exercises: Exercise[];
  settings: AppSettings;
  latestWeightKg: number | null;
  onStartRestTimer: () => void;
  onWorkoutFinished: (finishedWorkoutId: string) => void;
  onNotify: (message: string) => void;
}

export function WorkoutView({
  activeWorkout,
  exercises,
  settings,
  latestWeightKg,
  onStartRestTimer,
  onWorkoutFinished,
  onNotify,
}: WorkoutViewProps) {
  const [showPicker, setShowPicker] = useState(false);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const [finishNotes, setFinishNotes] = useState('');
  const [lastPreview, setLastPreview] = useState<LastWorkoutPreview | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busy, setBusy] = useState(false);

  // Live elapsed workout clock
  useEffect(() => {
    if (!activeWorkout) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeWorkout?.id]);

  // Load last workout preview when idle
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
  }, [activeWorkout]);

  const workoutExercises = useLiveQuery(
    async () => {
      if (!activeWorkout) return [];
      return db.workoutExercises
        .where('[workoutId+order]')
        .between([activeWorkout.id, -Infinity], [activeWorkout.id, Infinity])
        .toArray();
    },
    [activeWorkout?.id],
  );

  const workoutSets = useLiveQuery(
    async () => {
      if (!activeWorkout) return [];
      return db.workoutSets.where('workoutId').equals(activeWorkout.id).toArray();
    },
    [activeWorkout?.id],
  );

  const workoutCardioLogs = useLiveQuery(
    async () => {
      if (!activeWorkout) return [];
      const list = await db.cardioLogs.where('workoutId').equals(activeWorkout.id).toArray();
      return list.sort((a, b) => b.loggedAt - a.loggedAt);
    },
    [activeWorkout?.id],
  );

  const standaloneCardioLogs = useLiveQuery(
    async () => {
      if (activeWorkout) return [];
      const all = await db.cardioLogs.orderBy('loggedAt').reverse().limit(10).toArray();
      return all.filter((c) => c.workoutId === null).slice(0, 5);
    },
    [activeWorkout?.id],
  );

  const exerciseById = useMemo(() => {
    const map = new Map<string, Exercise>();
    for (const ex of exercises) map.set(ex.id, ex);
    return map;
  }, [exercises]);

  const setsByWorkoutExercise = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    for (const s of workoutSets ?? []) {
      const arr = map.get(s.workoutExerciseId) ?? [];
      arr.push(s);
      map.set(s.workoutExerciseId, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.setNumber - b.setNumber);
    }
    return map;
  }, [workoutSets]);

  const addedExerciseIds = useMemo(
    () => new Set((workoutExercises ?? []).map((we) => we.exerciseId)),
    [workoutExercises],
  );

  const lateralityByWorkoutExerciseId = useMemo(() => {
    const map = new Map<string, '雙邊' | '單邊輪流'>();
    for (const we of workoutExercises ?? []) {
      const live = exerciseById.get(we.exerciseId);
      map.set(we.id, live?.laterality ?? we.lateralitySnapshot);
    }
    return map;
  }, [workoutExercises, exerciseById]);

  const completedSets = useMemo(
    () => (workoutSets ?? []).filter((s) => s.completed),
    [workoutSets],
  );

  const totalVolume = useMemo(
    () =>
      completedSets.reduce(
        (sum, s) =>
          sum +
          calculateSetVolume(
            s.weightKg,
            s.reps,
            lateralityByWorkoutExerciseId.get(s.workoutExerciseId) ?? '雙邊',
          ),
        0,
      ),
    [completedSets, lateralityByWorkoutExerciseId],
  );

  const estimatedTotalKcal = useMemo(() => {
    if (!activeWorkout) return 0;
    const cardios = workoutCardioLogs ?? [];
    const cardioMinutes = cardios.reduce((sum, c) => sum + c.durationMinutes, 0);
    const cardioKcal = cardios.reduce(
      (sum, c) => sum + estimateCardioCalories(c, latestWeightKg),
      0,
    );
    const strengthKcal = estimateStrengthCalories({
      workout: { startedAt: activeWorkout.startedAt, finishedAt: nowMs },
      completedSetCount: completedSets.length,
      attachedCardioMinutes: cardioMinutes,
      weightKg: latestWeightKg,
    });
    return strengthKcal + cardioKcal;
  }, [activeWorkout, workoutCardioLogs, completedSets.length, latestWeightKg, nowMs]);

  const prCount = useMemo(
    () => completedSets.filter((s) => s.isPRWeight || s.isPRE1RM || s.isPRVolume).length,
    [completedSets],
  );

  // Idle state: start blank, copy last session, or log standalone cardio
  if (!activeWorkout) {
    return (
      <section className="space-y-4" aria-label="開始訓練">
        <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
          <div className="mb-3 flex items-center gap-2">
            <Dumbbell className="h-5 w-5 text-accent-volt" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-text-primary">開始今日重訓</h2>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await startBlankWorkout();
                  setShowPicker(true);
                } finally {
                  setBusy(false);
                }
              }}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-accent-volt px-4 text-base font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim active:bg-accent-volt-dim disabled:opacity-50"
            >
              <Plus className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
              從空白課表開始
            </button>

            <button
              type="button"
              disabled={busy || !lastPreview}
              onClick={async () => {
                setBusy(true);
                try {
                  await startWorkoutFromLastSession();
                } finally {
                  setBusy(false);
                }
              }}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border-strong bg-bg-canvas px-4 py-3 text-left transition-colors duration-150 hover:border-accent-volt disabled:cursor-not-allowed disabled:opacity-45"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold text-text-primary">
                  <Copy className="h-4 w-4 text-accent-volt" aria-hidden="true" />
                  複製最近一次訓練課表
                </div>
                <p className="mt-0.5 truncate text-xs text-text-muted">
                  {lastPreview
                    ? `${formatDateHK(lastPreview.workout.finishedAt ?? lastPreview.workout.startedAt)} · ${lastPreview.exercises
                        .map((e) => e.exerciseNameSnapshot)
                        .slice(0, 3)
                        .join('、')}${lastPreview.exercises.length > 3 ? ` 等 ${lastPreview.exercises.length} 項` : ''}`
                    : '完成首次重訓後，即可一鍵複製上次課表'}
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Standalone Cardio Logger for cardio-only days */}
        <CardioSection
          workoutId={null}
          logs={standaloneCardioLogs ?? []}
          latestWeightKg={latestWeightKg}
          title="獨立有氧 / 步行紀錄"
          defaultOpen
          onSaved={onNotify}
        />
      </section>
    );
  }

  // Active workout live tracker
  return (
    <section className="space-y-4" aria-label="進行中的訓練">
      {/* Live Session Telemetry Strip */}
      <div className="sticky top-[57px] z-20 -mx-4 border-b border-border-subtle bg-bg-canvas/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-1 text-[11px] font-medium text-text-muted">
                <Clock className="h-3 w-3 text-accent-volt" aria-hidden="true" />
                訓練時間
              </div>
              <div className="tabular-nums text-xl font-extrabold leading-tight text-text-primary">
                {formatElapsedClock(activeWorkout.startedAt, nowMs)}
              </div>
            </div>

            <div className="h-7 w-px bg-border-subtle" aria-hidden="true" />

            <div>
              <div className="text-[11px] font-medium text-text-muted">完成組數 / 總量</div>
              <div className="tabular-nums text-sm font-extrabold text-text-primary">
                {completedSets.length} 組
                <span className="ml-1.5 text-text-muted font-semibold">
                  {formatCompactNumber(totalVolume)} kg
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onStartRestTimer}
              aria-label="手動開啟組間休息計時器"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-surface text-accent-volt transition-colors duration-150 hover:border-accent-volt"
            >
              <Timer className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setFinishNotes(activeWorkout.notes);
                setShowFinishModal(true);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent-volt px-3.5 text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim"
            >
              <Flag className="h-4 w-4" aria-hidden="true" />
              結束訓練
            </button>
          </div>
        </div>
      </div>

      {/* Empty exercises invitation */}
      {(workoutExercises?.length ?? 0) === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-strong bg-bg-surface px-4 py-8 text-center">
          <Dumbbell className="mx-auto h-8 w-8 text-accent-volt" aria-hidden="true" />
          <h2 className="mt-3 text-base font-extrabold text-text-primary">加入第一個重訓動作</h2>
          <p className="mt-1 text-xs text-text-muted">
            每個動作皆可獨立設定加碼刻度（如 ±2.5 或 ±4 kg），並自動帶入上次重量。
          </p>
          <button
            type="button"
            onClick={() => setShowPicker(true)}
            className="mt-4 inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-accent-volt px-5 text-sm font-extrabold text-bg-canvas"
          >
            <Plus className="h-4 w-4" strokeWidth={2.75} aria-hidden="true" />
            挑選重訓動作
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {workoutExercises?.map((we) => (
            <ExerciseWorkoutCard
              key={we.id}
              workoutExercise={we}
              liveExercise={exerciseById.get(we.exerciseId)}
              sets={setsByWorkoutExercise.get(we.id) ?? []}
              onSetCompleted={onStartRestTimer}
            />
          ))}
        </div>
      )}

      {/* Add Exercise Action */}
      <button
        type="button"
        onClick={() => setShowPicker(true)}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-border-strong bg-bg-surface px-4 text-sm font-extrabold text-text-primary transition-colors duration-150 hover:border-accent-volt hover:text-accent-volt active:bg-bg-elevated"
      >
        <Plus className="h-5 w-5 text-accent-volt" strokeWidth={2.5} aria-hidden="true" />
        新增重訓動作
      </button>

      {/* Post-Strength Cardio Section */}
      <CardioSection
        workoutId={activeWorkout.id}
        logs={workoutCardioLogs ?? []}
        latestWeightKg={latestWeightKg}
        title="重訓後有氧訓練"
        onSaved={onNotify}
      />

      {/* Safe Discard Action */}
      <div className="pt-2">
        <button
          type="button"
          onClick={() => setShowDiscardModal(true)}
          className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl border border-danger/30 bg-bg-surface px-4 text-xs font-bold text-danger transition-colors duration-150 hover:bg-danger/10"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          放棄本次訓練
        </button>
      </div>

      {/* Exercise Picker Modal */}
      {showPicker && (
        <ExercisePickerModal
          exercises={exercises}
          settings={settings}
          addedExerciseIds={addedExerciseIds}
          onClose={() => setShowPicker(false)}
          onSelect={async (ex) => {
            await addExerciseToWorkout(activeWorkout.id, ex);
            setShowPicker(false);
          }}
        />
      )}

      {/* Finish Workout Confirmation Modal */}
      {showFinishModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-workout-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            className="w-full max-w-md overscroll-contain rounded-t-3xl border border-border-subtle bg-bg-surface p-5 sm:rounded-3xl"
            style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-accent-volt" aria-hidden="true" />
                <h2 id="finish-workout-title" className="text-base font-extrabold text-text-primary">
                  結束並儲存訓練
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFinishModal(false)}
                aria-label="關閉視窗"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-border-subtle bg-bg-canvas p-2.5">
                <div className="text-[11px] text-text-muted">時長</div>
                <div className="tabular-nums mt-0.5 text-base font-extrabold text-text-primary">
                  {formatElapsedClock(activeWorkout.startedAt, nowMs)}
                </div>
              </div>
              <div className="rounded-xl border border-border-subtle bg-bg-canvas p-2.5">
                <div className="text-[11px] text-text-muted">已完成組數</div>
                <div className="tabular-nums mt-0.5 text-base font-extrabold text-accent-volt">
                  {completedSets.length} 組
                </div>
              </div>
              <div className="rounded-xl border border-border-subtle bg-bg-canvas p-2.5">
                <div className="text-[11px] text-text-muted">總訓練量</div>
                <div className="tabular-nums mt-0.5 text-base font-extrabold text-text-primary">
                  {formatCompactNumber(totalVolume)} kg
                </div>
              </div>
            </div>

            {estimatedTotalKcal > 0 && (
              <div className="mt-2.5 flex items-center justify-between rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2 text-xs">
                <span className="text-text-muted">預估消耗熱量（重訓 + 有氧）</span>
                <span className="tabular-nums font-extrabold text-accent-cyan">
                  ~{estimatedTotalKcal} kcal
                </span>
              </div>
            )}

            {prCount > 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-bold text-warning">
                <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                本次打破 {prCount} 項個人紀錄（PR）！
              </div>
            )}

            {completedSets.length === 0 && (workoutCardioLogs?.length ?? 0) === 0 && (
              <p className="mt-3 rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2 text-xs text-text-muted">
                提醒：目前尚未勾選任何已完成組數或有氧項目。未打勾的空白組數會在儲存時自動清理。
              </p>
            )}

            <div className="mt-4">
              <label
                htmlFor="finish-workout-notes"
                className="mb-1.5 block text-xs font-semibold text-text-muted"
              >
                訓練備註（選填）
              </label>
              <textarea
                id="finish-workout-notes"
                rows={2}
                value={finishNotes}
                onChange={(e) => setFinishNotes(e.target.value)}
                placeholder="例如：今日推肩手感順暢，下次可試加 4kg…"
                className="w-full rounded-xl border border-border-subtle bg-bg-canvas p-3 text-sm text-text-primary placeholder:text-text-muted/60 focus:border-accent-volt"
              />
            </div>

            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowFinishModal(false)}
                className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas text-sm font-bold text-text-muted"
              >
                繼續訓練
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const finishedId = activeWorkout.id;
                    await finishWorkout(finishedId, finishNotes);
                    setShowFinishModal(false);
                    onWorkoutFinished(finishedId);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-12 flex-[1.5] rounded-xl bg-accent-volt text-sm font-extrabold text-bg-canvas disabled:opacity-50"
              >
                {busy ? '儲存中…' : '確認儲存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discard Workout Confirmation Modal */}
      {showDiscardModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="discard-workout-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            className="w-full max-w-md overscroll-contain rounded-t-3xl border border-border-subtle bg-bg-surface p-5 sm:rounded-3xl"
            style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
          >
            <h2 id="discard-workout-title" className="text-base font-extrabold text-text-primary">
              確定放棄本次訓練？
            </h2>
            <p className="mt-1.5 text-sm text-text-muted">
              本次尚未結束的重訓組數與有氧紀錄將全部刪除，且無法復原。
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowDiscardModal(false)}
                className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas text-sm font-bold text-text-primary"
              >
                返回訓練
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await discardWorkout(activeWorkout.id);
                    setShowDiscardModal(false);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-12 flex-1 rounded-xl bg-danger text-sm font-extrabold text-white disabled:opacity-50"
              >
                確認放棄
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
