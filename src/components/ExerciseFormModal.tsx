import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Image as ImageIcon, Loader2, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_WEIGHT_STEP,
  EQUIPMENT_TYPES,
  LATERALITY_TYPES,
  MUSCLE_GROUPS,
  WEIGHT_STEP_PRESETS,
  type AppSettings,
  type EquipmentType,
  type Exercise,
  type LateralityType,
  type MuscleGroup,
} from '../types/models';
import { compressImageForAi, type CompressedImageResult } from '../utils/aiClient';
import { translateExerciseWithAi } from '../utils/aiCoach';
import { formatStepNumber } from '../utils/metrics';
import { hasConfiguredAiKey } from '../utils/storage';

export interface ExerciseFormValues {
  name: string;
  standardName?: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  laterality: LateralityType;
  weightStep: number;
}

interface ExerciseFormModalProps {
  title: string;
  submitLabel: string;
  settings: AppSettings;
  initial?: Partial<Exercise>;
  onClose: () => void;
  onSubmit: (values: ExerciseFormValues) => Promise<void> | void;
}

export function ExerciseFormModal({
  title,
  submitLabel,
  settings,
  initial,
  onClose,
  onSubmit,
}: ExerciseFormModalProps) {
  const initialStep =
    typeof initial?.weightStep === 'number' && initial.weightStep > 0
      ? initial.weightStep
      : DEFAULT_WEIGHT_STEP;

  const isInitialPreset = WEIGHT_STEP_PRESETS.includes(initialStep);

  const [name, setName] = useState(initial?.name ?? '');
  const [standardName, setStandardName] = useState(initial?.standardName ?? '');
  const [muscleGroup, setMuscleGroup] = useState<MuscleGroup>(initial?.muscleGroup ?? '胸');
  const [equipment, setEquipment] = useState<EquipmentType>(initial?.equipment ?? '固定器械');
  const [laterality, setLaterality] = useState<LateralityType>(initial?.laterality ?? '雙邊');
  const [weightStep, setWeightStep] = useState<number>(initialStep);
  const [useCustomStep, setUseCustomStep] = useState<boolean>(!isInitialPreset);
  const [customStepText, setCustomStepText] = useState<string>(formatStepNumber(initialStep));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // AI Exercise Translator state
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiPhoto, setAiPhoto] = useState<CompressedImageResult | null>(null);
  const [aiDescription, setAiDescription] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const aiReady = hasConfiguredAiKey(settings);

  const handlePhotoSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageForAi(file);
      setAiPhoto(compressed);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '圖片壓縮失敗');
    }
  };

  const handleRunAiTranslator = async () => {
    const desc = aiDescription.trim() || name.trim();
    if (!aiPhoto && !desc) {
      setError('請上傳器械照片，或輸入一句口語描述（例如：龍門架從上往下推胸）。');
      return;
    }

    setAiLoading(true);
    setError(null);
    setAiNote(null);
    try {
      const result = await translateExerciseWithAi(settings, {
        imageBase64: aiPhoto?.base64,
        imageMimeType: aiPhoto?.mimeType,
        textDescription: desc || undefined,
      });

      setStandardName(result.standardName);
      setMuscleGroup(result.muscleGroup);
      setEquipment(result.equipment);
      setLaterality(result.laterality);
      if (!name.trim() && result.suggestedName) {
        setName(result.suggestedName);
      }
      setAiNote(
        result.note
          ? `已辨識為 ${result.standardName}（${result.note}）`
          : `已自動填入標準動作：${result.standardName}`,
      );
      setShowAiPanel(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI 動作辨識失敗，請稍後再試。');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSelectPreset = (preset: number) => {
    setUseCustomStep(false);
    setWeightStep(preset);
    setCustomStepText(formatStepNumber(preset));
    setError(null);
  };

  const handleCustomStepChange = (raw: string) => {
    setUseCustomStep(true);
    setCustomStepText(raw);
    const parsed = Number.parseFloat(raw.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      setWeightStep(Math.round(parsed * 100) / 100);
      setError(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('請輸入動作名稱');
      return;
    }

    const finalStep = useCustomStep
      ? Number.parseFloat(customStepText.replace(',', '.'))
      : weightStep;

    if (!Number.isFinite(finalStep) || finalStep <= 0 || finalStep > 100) {
      setError('加碼間距必須為大於 0 的數字（例如 1、2.5、4 或 5）');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        name: trimmed,
        standardName: standardName.trim() || undefined,
        muscleGroup,
        equipment,
        laterality,
        weightStep: Math.round(finalStep * 100) / 100,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '儲存動作失敗，請再試一次');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exercise-form-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl border border-border-subtle bg-bg-surface sm:rounded-3xl"
        style={{ paddingBottom: 'calc(1rem + var(--safe-bottom))' }}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border-subtle bg-bg-surface px-4 py-3.5">
          <h2 id="exercise-form-title" className="text-base font-extrabold text-text-primary">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          {/* AI Exercise Translator Toggle + Panel */}
          <div className="rounded-2xl border border-accent-volt/35 bg-bg-canvas p-3">
            <button
              type="button"
              onClick={() => setShowAiPanel((prev) => !prev)}
              aria-expanded={showAiPanel}
              className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-2 text-xs font-extrabold text-accent-volt">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                AI 自動辨識標準動作（拍器械或口語描述）
              </span>
              <span className="rounded-md bg-accent-volt/15 px-2 py-0.5 text-[11px] font-bold text-accent-volt">
                {showAiPanel ? '收起' : '展開'}
              </span>
            </button>

            {showAiPanel && (
              <div className="mt-3 space-y-2.5 border-t border-border-subtle pt-3">
                {!aiReady && (
                  <p className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-2 text-[11px] text-text-primary">
                    尚未設定 AI API Key，請先於「設定」分頁完成 API 設定即可啟用自動辨識。
                  </p>
                )}

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handlePhotoSelected(e)}
                  className="hidden"
                  aria-label="直接喚起相機拍攝健身器械照片"
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handlePhotoSelected(e)}
                  className="hidden"
                  aria-label="從相簿選擇健身器械照片"
                />

                {aiPhoto ? (
                  <div className="overflow-hidden rounded-xl border border-border-strong bg-bg-surface">
                    <img
                      src={aiPhoto.previewUrl}
                      alt="待辨識器械照片預覽"
                      width={360}
                      height={160}
                      className="h-32 w-full object-cover"
                    />
                    <div className="flex items-center justify-between gap-2 px-3 py-1 text-[11px]">
                      <span className="tabular-nums truncate text-text-muted">
                        壓縮約 {aiPhoto.sizeKb} KB（不存原圖）
                      </span>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="min-h-11 px-1 font-bold text-accent-volt"
                        >
                          重拍
                        </button>
                        <button
                          type="button"
                          onClick={() => galleryInputRef.current?.click()}
                          className="min-h-11 px-1 font-bold text-accent-cyan"
                        >
                          相簿
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiPhoto(null)}
                          className="min-h-11 px-1 font-bold text-text-muted"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-accent-volt/40 bg-bg-surface px-3 text-xs font-extrabold text-text-primary transition-colors duration-150 hover:border-accent-volt active:bg-bg-elevated"
                    >
                      <Camera className="h-4 w-4 text-accent-volt" aria-hidden="true" />
                      直接拍照
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-3 text-xs font-extrabold text-text-primary transition-colors duration-150 hover:border-accent-cyan active:bg-bg-elevated"
                    >
                      <ImageIcon className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
                      從相簿選擇
                    </button>
                  </div>
                )}

                <div>
                  <label htmlFor="ai-exercise-desc" className="sr-only">
                    口語補充動作方式
                  </label>
                  <input
                    id="ai-exercise-desc"
                    type="text"
                    autoComplete="off"
                    value={aiDescription}
                    onChange={(e) => setAiDescription(e.target.value)}
                    placeholder="一句補充或純口語描述，如「向前夾胸」或「龍門架從上往下推胸」…"
                    className="h-12 w-full rounded-xl border border-border-subtle bg-bg-surface px-3 text-xs text-text-primary placeholder:text-text-muted/60 focus:border-accent-volt"
                  />
                </div>

                <button
                  type="button"
                  disabled={aiLoading || !aiReady}
                  onClick={() => void handleRunAiTranslator()}
                  className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-accent-volt px-4 text-xs font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-45"
                >
                  {aiLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      AI 辨識器械與動作中…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      AI 辨識並自動填入屬性
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {aiNote && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-accent-cyan/35 bg-accent-cyan/10 px-3.5 py-2.5 text-xs leading-relaxed text-text-primary"
            >
              {aiNote}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/50 bg-danger/10 px-3.5 py-2.5 text-sm text-text-primary"
            >
              {error}
            </div>
          )}

          {/* Exercise Custom Nickname */}
          <div>
            <label
              htmlFor="exercise-name-input"
              className="mb-1.5 block text-xs font-semibold text-text-muted"
            >
              習慣動作名稱（主標題）
            </label>
            <input
              id="exercise-name-input"
              name="exerciseName"
              type="text"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：上斜胸推（固定器械）…"
              className="min-h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-base font-medium text-text-primary placeholder:text-text-muted/60 focus:border-accent-volt"
            />
          </div>

          {/* Standard Professional Name (Optional) */}
          <div>
            <label
              htmlFor="exercise-standard-name-input"
              className="mb-1.5 block text-xs font-semibold text-text-muted"
            >
              標準專業名稱（副標題，選填，供 AI 教練精準理解）
            </label>
            <input
              id="exercise-standard-name-input"
              name="standardName"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={standardName}
              onChange={(e) => setStandardName(e.target.value)}
              placeholder="例如：Standing Middle Cable Fly…"
              className="min-h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm font-medium text-text-primary placeholder:text-text-muted/60 focus:border-accent-cyan"
            />
          </div>

          {/* Muscle Group */}
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-text-muted">肌群</legend>
            <div className="grid grid-cols-4 gap-2">
              {MUSCLE_GROUPS.map((group) => {
                const selected = muscleGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    onClick={() => setMuscleGroup(group)}
                    aria-pressed={selected}
                    className={[
                      'min-h-11 rounded-xl border text-sm font-bold transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    {group}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Equipment Type */}
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-text-muted">器械類型</legend>
            <div className="flex flex-wrap gap-2">
              {EQUIPMENT_TYPES.map((eq) => {
                const selected = equipment === eq;
                return (
                  <button
                    key={eq}
                    type="button"
                    onClick={() => setEquipment(eq)}
                    aria-pressed={selected}
                    className={[
                      'min-h-11 rounded-xl border px-3.5 text-sm font-semibold transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    {eq}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Laterality */}
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-text-muted">發力模式</legend>
            <div className="grid grid-cols-2 gap-2">
              {LATERALITY_TYPES.map((lat) => {
                const selected = laterality === lat;
                return (
                  <button
                    key={lat}
                    type="button"
                    onClick={() => setLaterality(lat)}
                    aria-pressed={selected}
                    className={[
                      'min-h-11 rounded-xl border text-sm font-semibold transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    {lat}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Custom Weight Step */}
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-text-muted">
              快捷加碼間距（kg）
            </legend>
            <div className="grid grid-cols-4 gap-2">
              {WEIGHT_STEP_PRESETS.map((preset) => {
                const selected = !useCustomStep && weightStep === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    aria-pressed={selected}
                    className={[
                      'min-h-12 rounded-xl border text-sm font-bold tabular-nums transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    ±{formatStepNumber(preset)}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center gap-2">
              <label
                htmlFor="custom-weight-step"
                className="shrink-0 text-xs font-medium text-text-muted"
              >
                自訂刻度
              </label>
              <div className="relative flex-1">
                <input
                  id="custom-weight-step"
                  name="weightStep"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={customStepText}
                  onFocus={() => setUseCustomStep(true)}
                  onChange={(e) => handleCustomStepChange(e.target.value)}
                  placeholder="2.5…"
                  className={[
                    'min-h-12 w-full rounded-xl border bg-bg-canvas px-3.5 pr-10 text-base font-bold tabular-nums text-text-primary',
                    useCustomStep ? 'border-accent-volt' : 'border-border-subtle',
                  ].join(' ')}
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-text-muted">
                  kg
                </span>
              </div>
            </div>
          </fieldset>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas px-4 text-sm font-bold text-text-muted hover:text-text-primary"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-12 flex-[1.6] rounded-xl bg-accent-volt px-4 text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-50"
            >
              {submitting ? '儲存中…' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
