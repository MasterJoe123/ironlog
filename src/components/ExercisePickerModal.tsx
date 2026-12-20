import { useMemo, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import {
  DEFAULT_WEIGHT_STEP,
  MUSCLE_GROUPS,
  type AppSettings,
  type Exercise,
  type MuscleGroup,
} from '../types/models';
import { createExercise } from '../db/workoutRepo';
import { formatStepNumber } from '../utils/metrics';
import { ExerciseFormModal, type ExerciseFormValues } from './ExerciseFormModal';

interface ExercisePickerModalProps {
  exercises: Exercise[];
  settings: AppSettings;
  addedExerciseIds: ReadonlySet<string>;
  onSelect: (exercise: Exercise) => Promise<void> | void;
  onClose: () => void;
}

export function ExercisePickerModal({
  exercises,
  settings,
  addedExerciseIds,
  onSelect,
  onClose,
}: ExercisePickerModalProps) {
  const [selectedGroup, setSelectedGroup] = useState<'全部' | MuscleGroup>('全部');
  const [query, setQuery] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exercises.filter((ex) => {
      if (selectedGroup !== '全部' && ex.muscleGroup !== selectedGroup) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        (ex.standardName?.toLowerCase().includes(q) ?? false) ||
        ex.muscleGroup.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q)
      );
    });
  }, [exercises, selectedGroup, query]);

  const handleCreateAndAdd = async (values: ExerciseFormValues) => {
    const created = await createExercise(values);
    setShowCreateForm(false);
    await onSelect(created);
  };

  if (showCreateForm) {
    return (
      <ExerciseFormModal
        title="新增自訂動作"
        submitLabel="建立並加入課表"
        settings={settings}
        onClose={() => setShowCreateForm(false)}
        onSubmit={handleCreateAndAdd}
      />
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exercise-picker-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-border-subtle bg-bg-surface sm:rounded-3xl"
        style={{ paddingBottom: 'var(--safe-bottom)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3.5">
          <h2 id="exercise-picker-title" className="text-base font-extrabold text-text-primary">
            加入重訓動作
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉動作清單"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Search + Muscle Group Filter */}
        <div className="space-y-2.5 border-b border-border-subtle px-4 py-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              name="exerciseSearch"
              aria-label="搜尋動作名稱或器械"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜尋動作名稱、肌群或器械…"
              className="min-h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas pl-10 pr-3.5 text-sm text-text-primary placeholder:text-text-muted/70 focus:border-accent-volt"
            />
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {(['全部', ...MUSCLE_GROUPS] as const).map((group) => {
              const active = selectedGroup === group;
              return (
                <button
                  key={group}
                  type="button"
                  onClick={() => setSelectedGroup(group)}
                  aria-pressed={active}
                  className={[
                    'min-h-11 shrink-0 rounded-xl border px-3 text-xs font-bold transition-colors duration-150',
                    active
                      ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                      : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  {group}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Exercise List */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-subtle px-4 py-8 text-center">
              <p className="text-sm text-text-muted">找不到符合條件的動作</p>
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                className="mt-3 inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-accent-volt px-4 text-sm font-extrabold text-bg-canvas"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                立即建立自訂動作
              </button>
            </div>
          ) : (
            <ul className="space-y-2">
              {filtered.map((ex) => {
                const alreadyIn = addedExerciseIds.has(ex.id);
                const step = ex.weightStep || DEFAULT_WEIGHT_STEP;
                return (
                  <li key={ex.id}>
                    <button
                      type="button"
                      onClick={() => void onSelect(ex)}
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-canvas px-3.5 py-3 text-left transition-colors duration-150 hover:border-border-strong active:bg-bg-elevated"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-text-primary">
                          {ex.name}
                        </div>
                        {ex.standardName && (
                          <div className="truncate text-[11px] font-medium text-text-muted">
                            {ex.standardName}
                          </div>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded bg-bg-elevated px-2 py-0.5 font-semibold text-text-primary">
                            {ex.muscleGroup}
                          </span>
                          <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-muted">
                            {ex.equipment}
                          </span>
                          <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-muted">
                            {ex.laterality}
                          </span>
                          <span className="tabular-nums rounded border border-border-subtle px-2 py-0.5 font-semibold text-accent-volt">
                            ±{formatStepNumber(step)} kg
                          </span>
                        </div>
                      </div>

                      <span
                        className={[
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                          alreadyIn
                            ? 'border-accent-volt/40 bg-accent-volt/10 text-accent-volt'
                            : 'border-border-subtle bg-bg-surface text-text-primary',
                        ].join(' ')}
                        aria-hidden="true"
                      >
                        {alreadyIn ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Sticky Footer CTA to create custom exercise */}
        <div className="border-t border-border-subtle p-3">
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-4 text-sm font-bold text-text-primary transition-colors duration-150 hover:border-accent-volt hover:text-accent-volt"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            建立自訂動作（自設器械與加碼刻度）
          </button>
        </div>
      </div>
    </div>
  );
}
