import { useState, type FormEvent } from 'react';
import { Scale, X } from 'lucide-react';
import { addBodyMetricLog } from '../db/workoutRepo';
import {
  calculateFFMI,
  calculateLeanBodyMass,
  formatOneDecimal,
} from '../utils/metrics';

interface BodyMetricModalProps {
  latestWeightKg: number | null;
  latestBodyFatPercent: number | null;
  latestWaistCm: number | null;
  heightCm: number | null;
  onClose: () => void;
  onSaved: () => void;
}

export function BodyMetricModal({
  latestWeightKg,
  latestBodyFatPercent,
  latestWaistCm,
  heightCm,
  onClose,
  onSaved,
}: BodyMetricModalProps) {
  const [weightText, setWeightText] = useState('');
  const [fatText, setFatText] = useState('');
  const [waistText, setWaistText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parseDecimal = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const val = Number.parseFloat(cleaned);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : null;
  };

  const parsedWeight = parseDecimal(weightText);
  const parsedFat = parseDecimal(fatText);
  const parsedWaist = parseDecimal(waistText);

  const previewWeight = parsedWeight ?? latestWeightKg;
  const previewFat = parsedFat ?? latestBodyFatPercent;
  const previewLean = calculateLeanBodyMass(previewWeight, previewFat);
  const previewFFMI = calculateFFMI(previewLean, heightCm);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (parsedWeight === null && parsedFat === null && parsedWaist === null) {
      setError('請至少輸入體重、體脂率或腰圍其中一項');
      return;
    }
    if (parsedWeight !== null && (parsedWeight < 20 || parsedWeight > 300)) {
      setError('體重數值請介於 20 至 300 kg 之間');
      return;
    }
    if (parsedFat !== null && (parsedFat < 2 || parsedFat > 70)) {
      setError('體脂率請介於 2% 至 70% 之間');
      return;
    }
    if (parsedWaist !== null && (parsedWaist < 40 || parsedWaist > 200)) {
      setError('腰圍數值請介於 40 至 200 cm 之間');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await addBodyMetricLog({
        weightKg: parsedWeight,
        bodyFatPercent: parsedFat,
        waistCm: parsedWaist,
        source: parsedFat !== null ? 'samsung_watch' : 'manual',
      });
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '儲存身體數據失敗');
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="body-metric-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        className="w-full max-w-md overscroll-contain rounded-t-3xl border border-border-subtle bg-bg-surface sm:rounded-3xl"
        style={{ paddingBottom: 'calc(1rem + var(--safe-bottom))' }}
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-accent-cyan" aria-hidden="true" />
            <h2 id="body-metric-modal-title" className="text-base font-extrabold text-text-primary">
              記錄身體數據
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉身體數據視窗"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          <p className="text-xs text-text-muted">
            可單獨或同時記錄任意項目（例如今日只量體重，體脂率與腰圍留空即可）。
          </p>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/50 bg-danger/10 px-3.5 py-2.5 text-xs text-text-primary"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="body-weight-input"
                className="mb-1.5 block text-xs font-semibold text-text-muted"
              >
                體重 (kg)
              </label>
              <input
                id="body-weight-input"
                name="weightKg"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={weightText}
                onChange={(e) => setWeightText(e.target.value)}
                placeholder={
                  latestWeightKg !== null ? formatOneDecimal(latestWeightKg) : '70.0…'
                }
                className="h-13 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-2xl font-extrabold tabular-nums text-text-primary placeholder:font-semibold placeholder:text-text-muted/45 focus:border-accent-volt"
              />
            </div>

            <div>
              <label
                htmlFor="body-fat-input"
                className="mb-1.5 block text-xs font-semibold text-text-muted"
              >
                體脂率 (%)
              </label>
              <input
                id="body-fat-input"
                name="bodyFatPercent"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={fatText}
                onChange={(e) => setFatText(e.target.value)}
                placeholder={
                  latestBodyFatPercent !== null
                    ? formatOneDecimal(latestBodyFatPercent)
                    : '18.5…'
                }
                className="h-13 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-2xl font-extrabold tabular-nums text-accent-cyan placeholder:font-semibold placeholder:text-text-muted/45 focus:border-accent-cyan"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="body-waist-input"
              className="mb-1.5 block text-xs font-semibold text-text-muted"
            >
              腰圍 (cm，選填)
            </label>
            <input
              id="body-waist-input"
              name="waistCm"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={waistText}
              onChange={(e) => setWaistText(e.target.value)}
              placeholder={latestWaistCm !== null ? formatOneDecimal(latestWaistCm) : '82.0…'}
              className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-lg font-bold tabular-nums text-text-primary placeholder:font-semibold placeholder:text-text-muted/45 focus:border-accent-volt"
            />
          </div>

          {/* Instant Lean Body Mass & FFMI Preview */}
          <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border-subtle bg-bg-canvas p-3">
            <div>
              <div className="text-[11px] text-text-muted">預覽瘦體重</div>
              <div className="tabular-nums mt-0.5 text-lg font-extrabold text-text-primary">
                {previewLean !== null ? `${formatOneDecimal(previewLean)} kg` : '--'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-text-muted">
                預覽 FFMI{heightCm ? ` (${heightCm} cm)` : ''}
              </div>
              <div className="tabular-nums mt-0.5 text-lg font-extrabold text-accent-volt">
                {previewFFMI !== null ? formatOneDecimal(previewFFMI) : '--'}
              </div>
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas text-sm font-bold text-text-muted"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-12 flex-[1.6] rounded-xl bg-accent-volt text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-50"
            >
              {saving ? '儲存中…' : '儲存數據'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
