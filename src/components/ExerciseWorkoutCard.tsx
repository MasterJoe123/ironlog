import { useEffect, useState } from 'react';
import { Check, Copy, Plus, SlidersHorizontal, Trash2, Trophy } from 'lucide-react';
import {
  DEFAULT_WEIGHT_STEP,
  WEIGHT_STEP_PRESETS,
  type Exercise,
  type WorkoutExercise,
  type WorkoutSet,
} from '../types/models';
import {
  addSetToWorkoutExercise,
  applyGhostToExercise,
  getGhostHistoryForExercise,
  removeExerciseFromWorkout,
  removeSet,
  toggleSetCompleted,
  updateExercise,
  updateSetValues,
  type ExerciseGhostHistory,
  type GhostSetInfo,
} from '../db/workoutRepo';
import {
  calculateSetVolume,
  formatCompactNumber,
  formatStepNumber,
  roundWeight,
} from '../utils/metrics';
import { unlockAudioContext } from '../utils/audio';

interface SetRowProps {
  setItem: WorkoutSet;
  ghost: GhostSetInfo | null;
  previousSetWeightKg: number | null;
  weightStep: number;
  isUnilateral: boolean;
  canDelete: boolean;
  onSetCompleted: () => void;
}

function SetRow({
  setItem,
  ghost,
  previousSetWeightKg,
  weightStep,
  isUnilateral,
  canDelete,
  onSetCompleted,
}: SetRowProps) {
  const [weightText, setWeightText] = useState<string>(
    setItem.weightKg !== null ? formatCompactNumber(setItem.weightKg) : '',
  );
  const [repsText, setRepsText] = useState<string>(
    setItem.reps !== null ? String(setItem.reps) : '',
  );

  // Sync external updates (e.g., "一鍵套用上次" or stepper clicks)
  useEffect(() => {
    const dbWeightStr = setItem.weightKg !== null ? formatCompactNumber(setItem.weightKg) : '';
    setWeightText((prev) => {
      const parsedPrev = Number.parseFloat(prev.replace(',', '.'));
      if (setItem.weightKg === null) return prev === '' ? '' : '';
      if (Number.isFinite(parsedPrev) && Math.abs(parsedPrev - setItem.weightKg) < 0.001) {
        return prev;
      }
      return dbWeightStr;
    });
  }, [setItem.weightKg]);

  useEffect(() => {
    const dbRepsStr = setItem.reps !== null ? String(setItem.reps) : '';
    setRepsText((prev) => (prev === dbRepsStr ? prev : dbRepsStr));
  }, [setItem.reps]);

  const handleWeightChange = (raw: string) => {
    // Allow digits and a single decimal point/comma
    const cleaned = raw.replace(',', '.');
    if (cleaned !== '' && !/^\d*\.?\d*$/.test(cleaned)) return;
    setWeightText(cleaned);

    if (cleaned === '' || cleaned === '.') {
      void updateSetValues(setItem.id, { weightKg: null });
      return;
    }
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed >= 0) {
      void updateSetValues(setItem.id, { weightKg: roundWeight(parsed) });
    }
  };

  const handleStepWeight = (direction: -1 | 1) => {
    const hasCurrentWeight = setItem.weightKg !== null && setItem.weightKg > 0;
    const base = hasCurrentWeight
      ? (setItem.weightKg as number)
      : previousSetWeightKg !== null && previousSetWeightKg > 0
        ? previousSetWeightKg
        : ghost?.weightKg !== undefined && ghost.weightKg > 0
          ? ghost.weightKg
          : 0;
    const next = roundWeight(base + direction * weightStep);
    setWeightText(formatCompactNumber(next));
    void updateSetValues(setItem.id, { weightKg: next });
  };

  const handleRepsChange = (raw: string) => {
    if (raw !== '' && !/^\d*$/.test(raw)) return;
    setRepsText(raw);

    if (raw === '') {
      void updateSetValues(setItem.id, { reps: null });
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      void updateSetValues(setItem.id, { reps: parsed });
    }
  };

  const handleToggleComplete = async () => {
    unlockAudioContext();
    const fallback =
      ghost !== null ? { weightKg: ghost.weightKg, reps: ghost.reps } : null;
    const result = await toggleSetCompleted(setItem.id, fallback);
    if (result.completed) {
      onSetCompleted();
    }
  };

  const stepLabel = formatStepNumber(weightStep);
  const hasPR = Boolean(setItem.isPRWeight || setItem.isPRE1RM || setItem.isPRVolume);

  return (
    <div
      className={[
        'rounded-xl border p-2.5 transition-colors duration-150',
        setItem.completed
          ? 'border-accent-volt/40 bg-accent-volt/[0.06]'
          : 'border-border-subtle bg-bg-canvas',
      ].join(' ')}
    >
      {/* Slim set header with Ghost Text & PR badge */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={[
              'tabular-nums text-xs font-bold',
              setItem.completed ? 'text-accent-volt' : 'text-text-muted',
            ].join(' ')}
          >
            第 {setItem.setNumber} 組
          </span>

          {ghost && (
            <span className="tabular-nums truncate text-[11px] text-text-muted">
              上次 {formatCompactNumber(ghost.weightKg)}kg × {ghost.reps}
            </span>
          )}

          {setItem.completed && hasPR && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-warning/20 px-1.5 py-0.5 text-[11px] font-extrabold text-warning">
              <Trophy className="h-3 w-3" aria-hidden="true" />
              PR!
            </span>
          )}
        </div>

        {canDelete && (
          <button
            type="button"
            onClick={() => void removeSet(setItem.id)}
            aria-label={`刪除第 ${setItem.setNumber} 組`}
            className="-my-1.5 -mr-1 flex h-11 w-11 items-center justify-center rounded-xl text-text-muted transition-colors duration-150 hover:bg-bg-elevated hover:text-danger"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Thumb-Zone Controls Row: 48px min height everywhere, safe at 375px width */}
      <div className="flex items-center gap-2">
        {/* Weight stepper cluster */}
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button
            type="button"
            onClick={() => handleStepWeight(-1)}
            aria-label={`減少 ${stepLabel} 公斤`}
            className="flex h-12 min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated px-1.5 text-xs font-extrabold tabular-nums text-text-primary transition-colors duration-150 hover:border-border-strong active:bg-bg-surface"
          >
            -{stepLabel}
          </button>

          <div className="relative min-w-0 flex-1">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label={`第 ${setItem.setNumber} 組重量（公斤）`}
              value={weightText}
              onChange={(e) => handleWeightChange(e.target.value)}
              placeholder={ghost ? formatCompactNumber(ghost.weightKg) : 'kg'}
              className="h-12 w-full min-w-0 rounded-xl border border-border-subtle bg-bg-surface px-2 text-center text-lg font-extrabold tabular-nums text-text-primary placeholder:font-semibold placeholder:text-text-muted/45 focus:border-accent-volt"
            />
          </div>

          <button
            type="button"
            onClick={() => handleStepWeight(1)}
            aria-label={`增加 ${stepLabel} 公斤`}
            className="flex h-12 min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated px-1.5 text-xs font-extrabold tabular-nums text-text-primary transition-colors duration-150 hover:border-border-strong active:bg-bg-surface"
          >
            +{stepLabel}
          </button>
        </div>

        {/* Reps input */}
        <div className="relative w-[64px] shrink-0">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={
              isUnilateral
                ? `第 ${setItem.setNumber} 組單邊次數`
                : `第 ${setItem.setNumber} 組次數`
            }
            value={repsText}
            onChange={(e) => handleRepsChange(e.target.value)}
            placeholder={ghost ? String(ghost.reps) : isUnilateral ? '單邊' : '次'}
            className="h-12 w-full rounded-xl border border-border-subtle bg-bg-surface px-2 text-center text-lg font-extrabold tabular-nums text-text-primary placeholder:font-semibold placeholder:text-text-muted/45 focus:border-accent-volt"
          />
        </div>

        {/* Complete Checkmark CTA */}
        <button
          type="button"
          onClick={() => void handleToggleComplete()}
          aria-label={setItem.completed ? `取消完成第 ${setItem.setNumber} 組` : `完成第 ${setItem.setNumber} 組`}
          aria-pressed={setItem.completed}
          className={[
            'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-colors duration-150',
            setItem.completed
              ? 'border-accent-volt bg-accent-volt text-bg-canvas'
              : 'border-border-strong bg-bg-elevated text-text-muted hover:border-accent-volt hover:text-accent-volt',
          ].join(' ')}
        >
          <Check className="h-6 w-6" strokeWidth={3} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

interface ExerciseWorkoutCardProps {
  workoutExercise: WorkoutExercise;
  liveExercise?: Exercise;
  sets: WorkoutSet[];
  onSetCompleted: () => void;
}

export function ExerciseWorkoutCard({
  workoutExercise,
  liveExercise,
  sets,
  onSetCompleted,
}: ExerciseWorkoutCardProps) {
  const [ghostHistory, setGhostHistory] = useState<ExerciseGhostHistory>({
    lastWorkoutAt: null,
    sets: [],
  });
  const [showStepEditor, setShowStepEditor] = useState(false);
  const [customStepDraft, setCustomStepDraft] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const weightStep =
    liveExercise?.weightStep ?? workoutExercise.weightStepSnapshot ?? DEFAULT_WEIGHT_STEP;
  const laterality = liveExercise?.laterality ?? workoutExercise.lateralitySnapshot;
  const isUnilateral = laterality === '單邊輪流';

  useEffect(() => {
    let active = true;
    getGhostHistoryForExercise(workoutExercise.exerciseId, workoutExercise.workoutId)
      .then((res) => {
        if (active) setGhostHistory(res);
      })
      .catch(() => {
        // Ignore transient read issues
      });
    return () => {
      active = false;
    };
  }, [workoutExercise.exerciseId, workoutExercise.workoutId]);

  const completedSets = sets.filter((s) => s.completed);
  const totalVolume = completedSets.reduce(
    (sum, s) => sum + calculateSetVolume(s.weightKg, s.reps, laterality),
    0,
  );
  const hasUncompletedSets = sets.some((s) => !s.completed);

  const handleApplyStep = async (nextStep: number) => {
    if (!Number.isFinite(nextStep) || nextStep <= 0) return;
    const rounded = Math.round(nextStep * 100) / 100;
    if (liveExercise) {
      await updateExercise(liveExercise.id, { weightStep: rounded });
    }
    setShowStepEditor(false);
  };

  return (
    <article className="rounded-2xl border border-border-subtle bg-bg-surface p-3.5">
      {/* Exercise Card Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-extrabold text-text-primary">
            {liveExercise?.name ?? workoutExercise.exerciseNameSnapshot}
          </h3>
          {(liveExercise?.standardName ?? workoutExercise.standardNameSnapshot) && (
            <div className="truncate text-[11px] font-medium text-text-muted">
              {liveExercise?.standardName ?? workoutExercise.standardNameSnapshot}
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded bg-bg-elevated px-2 py-0.5 font-semibold text-text-primary">
              {liveExercise?.muscleGroup ?? workoutExercise.muscleGroupSnapshot}
            </span>
            <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-muted">
              {liveExercise?.equipment ?? workoutExercise.equipmentSnapshot}
            </span>
            <span
              className={[
                'rounded px-2 py-0.5',
                (liveExercise?.laterality ?? workoutExercise.lateralitySnapshot) === '單邊輪流'
                  ? 'bg-accent-cyan/15 font-semibold text-accent-cyan'
                  : 'bg-bg-elevated text-text-muted',
              ].join(' ')}
            >
              {liveExercise?.laterality ?? workoutExercise.lateralitySnapshot}
            </span>

            {/* Interactive Weight Step Chip */}
            <button
              type="button"
              onClick={() => {
                setCustomStepDraft(formatStepNumber(weightStep));
                setShowStepEditor((prev) => !prev);
              }}
              aria-expanded={showStepEditor}
              aria-label={`調整加碼間距，目前為加減 ${formatStepNumber(weightStep)} 公斤`}
              className="inline-flex items-center gap-1 rounded border border-accent-volt/40 bg-accent-volt/10 px-2 py-0.5 font-bold tabular-nums text-accent-volt transition-colors duration-150 hover:bg-accent-volt/20"
            >
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              ±{formatStepNumber(weightStep)} kg
            </button>
          </div>
        </div>

        {/* Delete exercise button with safe confirm */}
        {confirmRemove ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void removeExerciseFromWorkout(workoutExercise.id)}
              className="min-h-11 rounded-xl bg-danger px-3 text-xs font-bold text-white"
            >
              移除
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemove(false)}
              className="min-h-11 rounded-xl border border-border-subtle bg-bg-canvas px-2.5 text-xs font-semibold text-text-muted"
            >
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            aria-label={`從課表移除 ${workoutExercise.exerciseNameSnapshot}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors duration-150 hover:bg-bg-elevated hover:text-danger"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Inline Quick Weight Step Editor */}
      {showStepEditor && (
        <div className="mt-3 rounded-xl border border-accent-volt/30 bg-bg-canvas p-3">
          <div className="mb-2 text-xs font-bold text-text-primary">
            設定此動作加碼刻度（即時套用至微調按鈕）
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {WEIGHT_STEP_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void handleApplyStep(preset)}
                className={[
                  'min-h-11 rounded-xl border text-xs font-bold tabular-nums transition-colors duration-150',
                  weightStep === preset
                    ? 'border-accent-volt bg-accent-volt text-bg-canvas'
                    : 'border-border-subtle bg-bg-surface text-text-primary hover:border-border-strong',
                ].join(' ')}
              >
                ±{formatStepNumber(preset)} kg
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              aria-label="自訂加碼間距（公斤）"
              value={customStepDraft}
              onChange={(e) => setCustomStepDraft(e.target.value)}
              placeholder="自訂，例如 3.5…"
              className="h-11 min-w-0 flex-1 rounded-xl border border-border-subtle bg-bg-surface px-3 text-sm font-bold tabular-nums text-text-primary"
            />
            <button
              type="button"
              onClick={() => {
                const parsed = Number.parseFloat(customStepDraft.replace(',', '.'));
                if (Number.isFinite(parsed) && parsed > 0) {
                  void handleApplyStep(parsed);
                }
              }}
              className="min-h-11 rounded-xl bg-accent-volt px-4 text-xs font-extrabold text-bg-canvas"
            >
              套用
            </button>
          </div>
        </div>
      )}

      {/* One-Tap Apply Ghost Banner */}
      {ghostHistory.sets.length > 0 && hasUncompletedSets && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2">
          <span className="truncate text-xs text-text-muted tabular-nums">
            上次紀錄：{ghostHistory.sets.length} 組（首組{' '}
            {formatCompactNumber(ghostHistory.sets[0].weightKg)}kg × {ghostHistory.sets[0].reps}）
          </span>
          <button
            type="button"
            onClick={() => void applyGhostToExercise(workoutExercise.id, ghostHistory.sets)}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-accent-volt/40 bg-accent-volt/10 px-3 text-xs font-bold text-accent-volt transition-colors duration-150 hover:bg-accent-volt/20"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            一鍵套用上次
          </button>
        </div>
      )}

      {/* Column Hint Bar */}
      <div className="mt-3 mb-1.5 flex items-center justify-between px-1 text-[11px] font-medium text-text-muted">
        <span>重量（kg，點數字可手動輸入）</span>
        <span className={isUnilateral ? 'pr-12 font-semibold text-accent-cyan' : 'pr-14'}>
          {isUnilateral ? '單邊次數' : '次數'}
        </span>
      </div>

      {/* Sets List */}
      <div className="space-y-2">
        {sets.map((setItem, index) => {
          const ghost =
            ghostHistory.sets[index] ??
            (ghostHistory.sets.length > 0
              ? ghostHistory.sets[ghostHistory.sets.length - 1]
              : null);

          let previousSetWeightKg: number | null = null;
          for (let j = index - 1; j >= 0; j--) {
            const w = sets[j].weightKg;
            if (w !== null && w > 0) {
              previousSetWeightKg = w;
              break;
            }
          }

          return (
            <SetRow
              key={setItem.id}
              setItem={setItem}
              ghost={ghost}
              previousSetWeightKg={previousSetWeightKg}
              weightStep={weightStep}
              isUnilateral={isUnilateral}
              canDelete={sets.length > 1}
              onSetCompleted={onSetCompleted}
            />
          );
        })}
      </div>

      {/* Footer: +1 Set + Exercise Volume Summary */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="tabular-nums text-xs text-text-muted">
          完成{' '}
          <span className="font-bold text-text-primary">
            {completedSets.length}/{sets.length}
          </span>{' '}
          組
          {totalVolume > 0 && (
            <>
              {' · '}總量{' '}
              <span className="font-bold text-text-primary">
                {formatCompactNumber(totalVolume)} kg
              </span>
              {isUnilateral && (
                <span className="ml-1 text-[10px] font-semibold text-accent-cyan">(×2)</span>
              )}
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() =>
            void addSetToWorkoutExercise(
              workoutExercise.workoutId,
              workoutExercise.id,
              workoutExercise.exerciseId,
            )
          }
          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-4 text-sm font-bold text-text-primary transition-colors duration-150 hover:border-accent-volt hover:text-accent-volt active:bg-bg-canvas"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          +1 組
        </button>
      </div>
    </article>
  );
}
