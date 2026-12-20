import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Activity, Check, Copy, Flame, Footprints, Plus, Trash2 } from 'lucide-react';
import {
  CARDIO_SHORT_LABELS,
  CARDIO_TYPES,
  CARDIO_TYPE_LABELS,
  type CardioLog,
  type CardioType,
} from '../types/models';
import { addCardioLog, deleteCardioLog, getLastCardioByType } from '../db/workoutRepo';
import {
  estimateCardioCalories,
  formatCompactNumber,
  formatDateHK,
} from '../utils/metrics';

interface CardioSectionProps {
  workoutId: string | null;
  logs: CardioLog[];
  latestWeightKg: number | null;
  title?: string;
  defaultOpen?: boolean;
  onSaved?: (message: string) => void;
}

export function formatCardioSummary(log: CardioLog): string {
  if (log.type === 'outdoor_walk') {
    return `${formatCompactNumber(log.durationMinutes)} 分鐘`;
  }
  if (log.type === 'elliptical') {
    const parts: string[] = [];
    if (log.resistanceLevel !== null) {
      parts.push(`阻力 Lv.${formatCompactNumber(log.resistanceLevel)}`);
    }
    parts.push(`${formatCompactNumber(log.durationMinutes)} 分鐘`);
    return parts.join(' · ');
  }

  const parts: string[] = [];
  if (log.incline !== null) {
    parts.push(`斜度 ${formatCompactNumber(log.incline)}`);
  }
  if (log.speedKmh !== null) {
    parts.push(`速度 ${formatCompactNumber(log.speedKmh)} km/h`);
  }
  parts.push(`${formatCompactNumber(log.durationMinutes)} 分鐘`);
  return parts.join(' · ');
}

export function CardioSection({
  workoutId,
  logs,
  latestWeightKg,
  title = '重訓後有氧訓練',
  defaultOpen = false,
  onSaved,
}: CardioSectionProps) {
  const [isAdding, setIsAdding] = useState(defaultOpen);
  const [selectedType, setSelectedType] = useState<CardioType>('treadmill_walk');
  const [lastRef, setLastRef] = useState<CardioLog | null>(null);

  const [inclineText, setInclineText] = useState('');
  const [speedText, setSpeedText] = useState('');
  const [resistanceText, setResistanceText] = useState('');
  const [durationText, setDurationText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    getLastCardioByType(selectedType)
      .then((latest) => {
        if (active) setLastRef(latest);
      })
      .catch(() => {
        // Ignore transient read issues
      });
    return () => {
      active = false;
    };
  }, [selectedType, logs.length]);

  const handleSelectType = (nextType: CardioType) => {
    setSelectedType(nextType);
    setError(null);
  };

  const handleApplyLast = () => {
    if (!lastRef) return;
    if (lastRef.type === 'elliptical') {
      setResistanceText(
        lastRef.resistanceLevel !== null ? formatCompactNumber(lastRef.resistanceLevel) : '',
      );
    } else if (lastRef.type !== 'outdoor_walk') {
      setInclineText(lastRef.incline !== null ? formatCompactNumber(lastRef.incline) : '');
      setSpeedText(lastRef.speedKmh !== null ? formatCompactNumber(lastRef.speedKmh) : '');
    }
    setDurationText(formatCompactNumber(lastRef.durationMinutes));
    setError(null);
  };

  const parseNullableDecimal = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const val = Number.parseFloat(cleaned);
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : null;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const duration = parseNullableDecimal(durationText);
    if (duration === null || duration <= 0) {
      setError('請輸入時間（分鐘）');
      return;
    }

    const isTreadmill = selectedType === 'treadmill_walk' || selectedType === 'treadmill_run';
    const isElliptical = selectedType === 'elliptical';

    const incline = isTreadmill ? parseNullableDecimal(inclineText) : null;
    const speedKmh = isTreadmill ? parseNullableDecimal(speedText) : null;
    const resistanceLevel = isElliptical ? parseNullableDecimal(resistanceText) : null;

    if (isTreadmill && incline === null && speedKmh === null) {
      setError('請至少輸入斜度或速度');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await addCardioLog({
        workoutId,
        type: selectedType,
        incline,
        speedKmh,
        resistanceLevel,
        durationMinutes: duration,
      });
      setInclineText('');
      setSpeedText('');
      setResistanceText('');
      setDurationText('');

      setJustSaved(true);
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
      savedTimerRef.current = window.setTimeout(() => {
        setJustSaved(false);
      }, 1500);

      onSaved?.(`✓ 已儲存：${CARDIO_TYPE_LABELS[selectedType]} ${formatCompactNumber(duration)} 分鐘`);

      if (!defaultOpen) {
        setIsAdding(false);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '儲存有氧紀錄失敗');
    } finally {
      setSaving(false);
    }
  };

  const isTreadmill = selectedType === 'treadmill_walk' || selectedType === 'treadmill_run';
  const isElliptical = selectedType === 'elliptical';
  const isOutdoorWalk = selectedType === 'outdoor_walk';

  const previewDuration = parseNullableDecimal(durationText) ?? 0;
  const previewKcal =
    previewDuration > 0
      ? estimateCardioCalories(
          {
            type: selectedType,
            incline: isTreadmill ? parseNullableDecimal(inclineText) : null,
            speedKmh: isTreadmill ? parseNullableDecimal(speedText) : null,
            resistanceLevel: isElliptical ? parseNullableDecimal(resistanceText) : null,
            durationMinutes: previewDuration,
          },
          latestWeightKg,
        )
      : 0;

  return (
    <section className="rounded-2xl border border-border-subtle bg-bg-surface p-4" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-text-primary">{title}</h3>
            <p className="text-[11px] text-text-muted">跑步機、橢圓機與戶外步行</p>
          </div>
        </div>

        {!defaultOpen && (
          <button
            type="button"
            onClick={() => setIsAdding((prev) => !prev)}
            aria-expanded={isAdding}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-accent-cyan/40 bg-accent-cyan/10 px-3 text-xs font-bold text-accent-cyan transition-colors duration-150 hover:bg-accent-cyan/20"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {isAdding ? '收起' : '新增有氧'}
          </button>
        )}
      </div>

      {/* Existing Cardio Entries */}
      {logs.length > 0 && (
        <ul className="mt-3 space-y-2">
          {logs.map((log) => {
            const kcal = estimateCardioCalories(log, latestWeightKg);
            return (
              <li
                key={log.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-accent-cyan/25 bg-bg-canvas px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-accent-cyan">
                      {CARDIO_TYPE_LABELS[log.type]}
                    </span>
                    <span className="inline-flex items-center gap-0.5 rounded bg-accent-cyan/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-accent-cyan">
                      <Flame className="h-2.5 w-2.5" aria-hidden="true" />~{kcal} kcal
                    </span>
                  </div>
                  <div className="tabular-nums mt-0.5 text-sm font-bold text-text-primary">
                    {formatCardioSummary(log)}
                  </div>
                  {workoutId === null && (
                    <div className="mt-0.5 text-[11px] text-text-muted">
                      {formatDateHK(log.loggedAt)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void deleteCardioLog(log.id)}
                  aria-label={`刪除 ${CARDIO_TYPE_LABELS[log.type]} 紀錄`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted hover:bg-bg-elevated hover:text-danger"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Cardio Add Form */}
      {isAdding && (
        <form onSubmit={handleSubmit} className="mt-3 space-y-3 border-t border-border-subtle pt-3">
          {/* Type Grid */}
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="選擇有氧項目">
            {CARDIO_TYPES.map((type) => {
              const active = selectedType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => handleSelectType(type)}
                  aria-pressed={active}
                  className={[
                    'min-h-11 rounded-xl border px-2.5 text-xs font-bold transition-colors duration-150',
                    active
                      ? 'border-accent-cyan bg-accent-cyan/15 text-accent-cyan'
                      : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  {CARDIO_SHORT_LABELS[type]}
                </button>
              );
            })}
          </div>

          {/* Quick preset for Outdoor Walk */}
          {isOutdoorWalk && (
            <button
              type="button"
              onClick={() => {
                setDurationText('40');
                setError(null);
              }}
              className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-accent-cyan/40 bg-accent-cyan/10 px-3.5 text-left transition-colors duration-150 hover:bg-accent-cyan/20"
            >
              <span className="flex items-center gap-2 text-xs font-extrabold text-accent-cyan">
                <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
                快捷套用：下班步行 40 分鐘
              </span>
              <span className="tabular-nums text-[11px] font-bold text-text-primary">
                ~{estimateCardioCalories(
                  {
                    type: 'outdoor_walk',
                    incline: null,
                    speedKmh: null,
                    resistanceLevel: null,
                    durationMinutes: 40,
                  },
                  latestWeightKg,
                )}{' '}
                kcal
              </span>
            </button>
          )}

          {/* Last Session Reference Banner */}
          {lastRef ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-accent-cyan/25 bg-bg-canvas px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] text-text-muted">
                  上次參考（{formatDateHK(lastRef.loggedAt)}）
                </div>
                <div className="tabular-nums truncate text-xs font-bold text-accent-cyan">
                  {formatCardioSummary(lastRef)}
                </div>
              </div>
              <button
                type="button"
                onClick={handleApplyLast}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-accent-cyan/40 bg-accent-cyan/10 px-3 text-xs font-bold text-accent-cyan hover:bg-accent-cyan/20"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                套用上次
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2 text-xs text-text-muted">
              尚無「{CARDIO_TYPE_LABELS[selectedType]}」的歷史紀錄
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/50 bg-danger/10 px-3 py-2 text-xs text-text-primary"
            >
              {error}
            </div>
          )}

          {/* Metric Inputs (explicit "例如：..." placeholders so cleared inputs never look pre-filled) */}
          {isTreadmill && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label
                  htmlFor="cardio-incline"
                  className="mb-1 block text-[11px] font-semibold text-text-muted"
                >
                  斜度 (Incline)
                </label>
                <input
                  id="cardio-incline"
                  name="incline"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={inclineText}
                  onChange={(e) => setInclineText(e.target.value)}
                  placeholder="例如：12"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-2 text-center text-base font-extrabold tabular-nums text-text-primary placeholder:text-xs placeholder:font-medium placeholder:text-text-muted/50 focus:border-accent-cyan"
                />
              </div>

              <div>
                <label
                  htmlFor="cardio-speed"
                  className="mb-1 block text-[11px] font-semibold text-text-muted"
                >
                  速度 (km/h)
                </label>
                <input
                  id="cardio-speed"
                  name="speedKmh"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={speedText}
                  onChange={(e) => setSpeedText(e.target.value)}
                  placeholder="例如：5.0"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-2 text-center text-base font-extrabold tabular-nums text-text-primary placeholder:text-xs placeholder:font-medium placeholder:text-text-muted/50 focus:border-accent-cyan"
                />
              </div>

              <div>
                <label
                  htmlFor="cardio-duration"
                  className="mb-1 block text-[11px] font-semibold text-text-muted"
                >
                  時間 (分鐘)
                </label>
                <input
                  id="cardio-duration"
                  name="durationMinutes"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={durationText}
                  onChange={(e) => setDurationText(e.target.value)}
                  placeholder="例如：30"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-2 text-center text-base font-extrabold tabular-nums text-text-primary placeholder:text-xs placeholder:font-medium placeholder:text-text-muted/50 focus:border-accent-cyan"
                />
              </div>
            </div>
          )}

          {isElliptical && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="cardio-resistance"
                  className="mb-1 block text-[11px] font-semibold text-text-muted"
                >
                  阻力等級 (選填)
                </label>
                <input
                  id="cardio-resistance"
                  name="resistanceLevel"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={resistanceText}
                  onChange={(e) => setResistanceText(e.target.value)}
                  placeholder="例如：8"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-base font-extrabold tabular-nums text-text-primary placeholder:text-xs placeholder:font-medium placeholder:text-text-muted/50 focus:border-accent-cyan"
                />
              </div>

              <div>
                <label
                  htmlFor="cardio-elliptical-duration"
                  className="mb-1 block text-[11px] font-semibold text-text-muted"
                >
                  時間 (分鐘)
                </label>
                <input
                  id="cardio-elliptical-duration"
                  name="durationMinutes"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={durationText}
                  onChange={(e) => setDurationText(e.target.value)}
                  placeholder="例如：30"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-base font-extrabold tabular-nums text-text-primary placeholder:text-xs placeholder:font-medium placeholder:text-text-muted/50 focus:border-accent-cyan"
                />
              </div>
            </div>
          )}

          {isOutdoorWalk && (
            <div>
              <label
                htmlFor="cardio-walk-duration"
                className="mb-1 block text-[11px] font-semibold text-text-muted"
              >
                步行時間（分鐘）
              </label>
              <input
                id="cardio-walk-duration"
                name="durationMinutes"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={durationText}
                onChange={(e) => setDurationText(e.target.value)}
                placeholder="例如：30"
                className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-lg font-extrabold tabular-nums text-text-primary placeholder:text-sm placeholder:font-medium placeholder:text-text-muted/50 focus:border-accent-cyan"
              />
            </div>
          )}

          {/* Live Calorie Preview */}
          {previewKcal > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2 text-xs">
              <span className="text-text-muted">
                METs 預估消耗
                {latestWeightKg ? `（按 ${formatCompactNumber(latestWeightKg)} kg）` : '（暫按 70 kg）'}
              </span>
              <span className="tabular-nums font-extrabold text-accent-cyan">~{previewKcal} kcal</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className={[
              'flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-extrabold text-bg-canvas transition-colors duration-150 disabled:opacity-50',
              justSaved
                ? 'bg-accent-volt'
                : 'bg-accent-cyan hover:bg-accent-cyan-dim',
            ].join(' ')}
          >
            {justSaved ? (
              <>
                <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
                已儲存
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" strokeWidth={2.75} aria-hidden="true" />
                {saving ? '儲存中…' : '儲存有氧紀錄'}
              </>
            )}
          </button>
        </form>
      )}
    </section>
  );
}
