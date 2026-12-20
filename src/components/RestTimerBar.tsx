import { useEffect, useRef, useState } from 'react';
import { Plus, Timer, Volume2, VolumeX, X } from 'lucide-react';
import { formatCountdown } from '../utils/metrics';
import { playRestCompleteAlert } from '../utils/audio';

export interface RestTimerState {
  id: number;
  durationSeconds: number;
  endTimeMs: number;
}

interface RestTimerBarProps {
  timer: RestTimerState | null;
  muted: boolean;
  onSelectPreset: (seconds: 60 | 90 | 120) => void;
  onAddSeconds: (delta: number) => void;
  onToggleMute: () => void;
  onDismiss: () => void;
}

const PRESETS: readonly (60 | 90 | 120)[] = [60, 90, 120] as const;

export function RestTimerBar({
  timer,
  muted,
  onSelectPreset,
  onAddSeconds,
  onToggleMute,
  onDismiss,
}: RestTimerBarProps) {
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const alertedIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!timer) {
      setRemainingSeconds(0);
      return;
    }

    const sync = () => {
      const diff = Math.ceil((timer.endTimeMs - Date.now()) / 1000);
      const next = Math.max(0, diff);
      setRemainingSeconds(next);

      if (next === 0 && alertedIdRef.current !== timer.id) {
        alertedIdRef.current = timer.id;
        playRestCompleteAlert(muted);
      }
    };

    sync();
    const interval = window.setInterval(sync, 250);
    return () => window.clearInterval(interval);
  }, [timer, muted]);

  if (!timer) return null;

  const isDone = remainingSeconds === 0;
  const progressPct =
    timer.durationSeconds > 0
      ? Math.min(100, Math.max(0, (remainingSeconds / timer.durationSeconds) * 100))
      : 0;

  return (
    <div
      role="region"
      aria-label="組間休息計時器"
      aria-live="polite"
      className="fixed inset-x-0 z-30 px-3"
      style={{ bottom: 'calc(4rem + var(--safe-bottom) + 0.5rem)' }}
    >
      <div
        className={[
          'mx-auto max-w-md overflow-hidden rounded-2xl border bg-bg-surface shadow-2xl',
          isDone ? 'border-accent-volt' : 'border-border-strong',
        ].join(' ')}
      >
        {/* Crisp progress hairline */}
        <div className="h-1 w-full bg-bg-canvas">
          <div
            className={isDone ? 'h-full bg-accent-volt' : 'h-full bg-accent-volt transition-[width] duration-200'}
            style={{ width: isDone ? '100%' : `${progressPct}%` }}
          />
        </div>

        <div className="p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className={[
                  'flex h-10 w-10 items-center justify-center rounded-xl border',
                  isDone
                    ? 'border-accent-volt bg-accent-volt text-bg-canvas'
                    : 'border-border-subtle bg-bg-canvas text-accent-volt',
                ].join(' ')}
              >
                <Timer className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="text-[11px] font-medium text-text-muted">
                  {isDone ? '休息完成，準備下一組' : '組間休息倒數'}
                </div>
                <div
                  className={[
                    'tabular-nums text-2xl font-extrabold leading-tight tracking-tight',
                    isDone ? 'text-accent-volt' : 'text-text-primary',
                  ].join(' ')}
                >
                  {formatCountdown(remainingSeconds)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onAddSeconds(15)}
                className="flex min-h-11 items-center gap-0.5 rounded-xl border border-border-subtle bg-bg-elevated px-3 text-sm font-bold text-text-primary tabular-nums transition-colors duration-150 hover:border-border-strong active:bg-bg-canvas"
              >
                <Plus className="h-3.5 w-3.5 text-accent-volt" aria-hidden="true" />
                15s
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? '開啟計時提示音' : '靜音計時提示音'}
                aria-pressed={muted}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-text-muted transition-colors duration-150 hover:text-text-primary active:bg-bg-canvas"
              >
                {muted ? (
                  <VolumeX className="h-4 w-4 text-text-muted" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4 text-accent-volt" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onDismiss}
                aria-label="關閉休息計時器"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-text-muted transition-colors duration-150 hover:text-text-primary active:bg-bg-canvas"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Preset selector row */}
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {PRESETS.map((sec) => {
              const isSelected = timer.durationSeconds === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onSelectPreset(sec)}
                  className={[
                    'min-h-11 rounded-xl border text-xs font-bold tabular-nums transition-colors duration-150',
                    isSelected
                      ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                      : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  {sec}s
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
