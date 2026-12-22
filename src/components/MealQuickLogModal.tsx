import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  PenLine,
  Plus,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';
import {
  MEAL_CATEGORIES,
  type AppSettings,
  type MealCategory,
  type MealSource,
} from '../types/models';
import {
  addMealLog,
  getFrequentMeals,
  type FrequentMealTemplate,
} from '../db/workoutRepo';
import { compressImageForAi, type CompressedImageResult } from '../utils/aiClient';
import { estimateMealNutritionWithAi } from '../utils/aiCoach';
import { hasConfiguredAiKey } from '../utils/storage';
import { formatCompactNumber } from '../utils/metrics';

interface MealQuickLogModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSaved: (summary: string) => void;
  onGoToSettings: () => void;
}

type InputMode = 'photo' | 'text' | 'recent';

interface DraftMealConfirmation {
  foodName: string;
  caloriesText: string;
  proteinText: string;
  carbsText: string;
  fatText: string;
  aiNote?: string;
  description?: string;
  source: MealSource;
}

function getDefaultCategoryByHour(): MealCategory {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return '早餐';
  if (hour >= 11 && hour < 15) return '午餐';
  if (hour >= 17 && hour < 22) return '晚餐';
  return '零食飲品';
}

export function MealQuickLogModal({
  settings,
  onClose,
  onSaved,
  onGoToSettings,
}: MealQuickLogModalProps) {
  const [mode, setMode] = useState<InputMode>('photo');
  const [category, setCategory] = useState<MealCategory>(getDefaultCategoryByHour);
  const [photo, setPhoto] = useState<CompressedImageResult | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [textInput, setTextInput] = useState('');
  const [frequentMeals, setFrequentMeals] = useState<FrequentMealTemplate[]>([]);
  const [draft, setDraft] = useState<DraftMealConfirmation | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const aiReady = hasConfiguredAiKey(settings);

  useEffect(() => {
    let active = true;
    getFrequentMeals(12)
      .then((list) => {
        if (active) setFrequentMeals(list);
      })
      .catch(() => {
        // Ignore transient read issues
      });
    return () => {
      active = false;
    };
  }, []);

  const handlePhotoSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageForAi(file);
      setPhoto(compressed);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '圖片壓縮失敗，請重新選擇圖片。');
    }
  };

  const handleAnalyzePhoto = async () => {
    if (!photo) {
      setError('請先拍照或選取食物／營養標籤照片。');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const est = await estimateMealNutritionWithAi(settings, {
        category,
        imageBase64: photo.base64,
        imageMimeType: photo.mimeType,
        textDescription: photoNote,
      });
      setDraft({
        foodName: est.foodName,
        caloriesText: String(est.calories),
        proteinText: formatCompactNumber(est.proteinG),
        carbsText: formatCompactNumber(est.carbsG),
        fatText: formatCompactNumber(est.fatG),
        aiNote: est.note,
        description: photoNote.trim() || undefined,
        source: 'ai_photo',
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI 圖片辨識失敗，請稍後再試。');
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeText = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) {
      setError('請輸入吃了什麼，例如「吞拿魚包」或「燒味雙拼少飯走汁」。');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const est = await estimateMealNutritionWithAi(settings, {
        category,
        textDescription: trimmed,
      });
      setDraft({
        foodName: est.foodName,
        caloriesText: String(est.calories),
        proteinText: formatCompactNumber(est.proteinG),
        carbsText: formatCompactNumber(est.carbsG),
        fatText: formatCompactNumber(est.fatG),
        aiNote: est.note,
        description: trimmed,
        source: 'ai_text',
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI 估算失敗，請稍後再試。');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickRepeatAdd = async (tpl: FrequentMealTemplate) => {
    setSaving(true);
    setError(null);
    try {
      await addMealLog({
        category,
        foodName: tpl.foodName,
        calories: tpl.calories,
        proteinG: tpl.proteinG,
        carbsG: tpl.carbsG,
        fatG: tpl.fatG,
        source: 'quick_repeat',
      });
      onSaved(`✓ 已加入：${tpl.foodName}（${tpl.calories} kcal）`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '加入飲食紀錄失敗');
      setSaving(false);
    }
  };

  const handleOpenManualDraft = () => {
    setError(null);
    setDraft({
      foodName: textInput.trim() || '',
      caloriesText: '',
      proteinText: '',
      carbsText: '',
      fatText: '',
      source: 'manual',
    });
  };

  const handleConfirmSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    const foodName = draft.foodName.trim();
    if (!foodName) {
      setError('請輸入食物名稱');
      return;
    }
    const calories = Number.parseFloat(draft.caloriesText.replace(',', '.'));
    if (!Number.isFinite(calories) || calories < 0) {
      setError('請輸入正確的卡路里數值（kcal）');
      return;
    }
    const proteinG = Number.parseFloat(draft.proteinText.replace(',', '.')) || 0;
    const carbsG = Number.parseFloat(draft.carbsText.replace(',', '.')) || 0;
    const fatG = Number.parseFloat(draft.fatText.replace(',', '.')) || 0;

    setSaving(true);
    setError(null);
    try {
      await addMealLog({
        category,
        foodName,
        description: draft.description,
        calories: Math.round(calories),
        proteinG: Math.max(0, proteinG),
        carbsG: Math.max(0, carbsG),
        fatG: Math.max(0, fatG),
        source: draft.source,
      });
      onSaved(`✓ 已記錄：${foodName}（${Math.round(calories)} kcal · ${formatCompactNumber(Math.max(0, proteinG))}g 蛋白）`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '儲存飲食失敗');
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-border-subtle bg-bg-surface sm:rounded-3xl"
        style={{ paddingBottom: 'var(--safe-bottom)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Utensils className="h-5 w-5 text-accent-volt" aria-hidden="true" />
            <h2 id="meal-modal-title" className="text-base font-extrabold text-text-primary">
              {draft ? '確認與微調營養數值' : 'AI 飲食快記'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉飲食視窗"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          {/* Meal Category Pills */}
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="選擇餐別">
            {MEAL_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  aria-pressed={active}
                  className={[
                    'min-h-11 rounded-xl border text-xs font-bold transition-colors duration-150',
                    active
                      ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                      : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/50 bg-danger/10 px-3.5 py-2.5 text-xs text-text-primary"
            >
              {error}
            </div>
          )}

          {/* Confirmation & Fine-Tune Step */}
          {draft ? (
            <form onSubmit={handleConfirmSave} className="space-y-3.5">
              {draft.aiNote && (
                <div className="rounded-xl border border-accent-cyan/30 bg-accent-cyan/10 px-3.5 py-2.5 text-xs leading-relaxed text-text-primary">
                  <span className="font-bold text-accent-cyan">AI 估算說明：</span>
                  {draft.aiNote}
                </div>
              )}

              <div>
                <label
                  htmlFor="meal-confirm-name"
                  className="mb-1 block text-xs font-semibold text-text-muted"
                >
                  食物名稱
                </label>
                <input
                  id="meal-confirm-name"
                  type="text"
                  autoComplete="off"
                  value={draft.foodName}
                  onChange={(e) => setDraft({ ...draft, foodName: e.target.value })}
                  placeholder="例如：吞拿魚包…"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm font-bold text-text-primary focus:border-accent-volt"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="meal-confirm-kcal"
                    className="mb-1 block text-xs font-semibold text-text-muted"
                  >
                    卡路里 (kcal)
                  </label>
                  <input
                    id="meal-confirm-kcal"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={draft.caloriesText}
                    onChange={(e) => setDraft({ ...draft, caloriesText: e.target.value })}
                    placeholder="例如：450"
                    className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-xl font-extrabold tabular-nums text-accent-volt focus:border-accent-volt"
                  />
                </div>

                <div>
                  <label
                    htmlFor="meal-confirm-protein"
                    className="mb-1 block text-xs font-semibold text-text-muted"
                  >
                    蛋白質 (g)
                  </label>
                  <input
                    id="meal-confirm-protein"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={draft.proteinText}
                    onChange={(e) => setDraft({ ...draft, proteinText: e.target.value })}
                    placeholder="例如：28"
                    className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-xl font-extrabold tabular-nums text-accent-cyan focus:border-accent-cyan"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="meal-confirm-carbs"
                    className="mb-1 block text-xs font-semibold text-text-muted"
                  >
                    碳水化合物 (g)
                  </label>
                  <input
                    id="meal-confirm-carbs"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={draft.carbsText}
                    onChange={(e) => setDraft({ ...draft, carbsText: e.target.value })}
                    placeholder="例如：45"
                    className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-base font-bold tabular-nums text-text-primary focus:border-accent-volt"
                  />
                </div>

                <div>
                  <label
                    htmlFor="meal-confirm-fat"
                    className="mb-1 block text-xs font-semibold text-text-muted"
                  >
                    脂肪 (g)
                  </label>
                  <input
                    id="meal-confirm-fat"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={draft.fatText}
                    onChange={(e) => setDraft({ ...draft, fatText: e.target.value })}
                    placeholder="例如：15"
                    className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-center text-base font-bold tabular-nums text-text-primary focus:border-accent-volt"
                  />
                </div>
              </div>

              <p className="text-[11px] text-text-muted">
                僅儲存文字與營養數值至 IndexedDB（不儲存原圖），保持資料庫輕量。
              </p>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setError(null);
                  }}
                  className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas text-sm font-bold text-text-muted"
                >
                  返回重填
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-12 flex-[1.6] items-center justify-center gap-1.5 rounded-xl bg-accent-volt text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-50"
                >
                  <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
                  {saving ? '寫入中…' : '確認寫入紀錄'}
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* 3-in-1 Mode Tabs */}
              <div
                className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border-subtle bg-bg-canvas p-1"
                role="tablist"
                aria-label="選擇飲食記錄方式"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'photo'}
                  onClick={() => {
                    setMode('photo');
                    setError(null);
                  }}
                  className={[
                    'flex min-h-11 items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold transition-colors duration-150',
                    mode === 'photo'
                      ? 'bg-bg-elevated text-accent-volt'
                      : 'text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  拍照辨識
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'text'}
                  onClick={() => {
                    setMode('text');
                    setError(null);
                  }}
                  className={[
                    'flex min-h-11 items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold transition-colors duration-150',
                    mode === 'text'
                      ? 'bg-bg-elevated text-accent-volt'
                      : 'text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                  口語文字
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'recent'}
                  onClick={() => {
                    setMode('recent');
                    setError(null);
                  }}
                  className={[
                    'flex min-h-11 items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold transition-colors duration-150',
                    mode === 'recent'
                      ? 'bg-bg-elevated text-accent-volt'
                      : 'text-text-muted hover:text-text-primary',
                  ].join(' ')}
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  最近常吃
                </button>
              </div>

              {/* Missing API Key Hint for AI Modes */}
              {!aiReady && mode !== 'recent' && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs">
                  <span className="text-text-primary">尚未設定 AI API Key，請先完成設定或改手動填寫。</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToSettings();
                    }}
                    className="shrink-0 rounded-lg bg-warning px-2.5 py-1.5 font-extrabold text-bg-canvas"
                  >
                    前往設定
                  </button>
                </div>
              )}

              {/* Mode 1: Photo / Nutrition Label + Optional Note */}
              {mode === 'photo' && (
                <div className="space-y-3">
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handlePhotoSelected(e)}
                    className="hidden"
                    aria-label="直接喚起相機拍攝食物照片"
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePhotoSelected(e)}
                    className="hidden"
                    aria-label="從相簿選擇食物照片"
                  />

                  {photo ? (
                    <div className="overflow-hidden rounded-2xl border border-border-strong bg-bg-canvas">
                      <img
                        src={photo.previewUrl}
                        alt="待 AI 辨識的食物預覽"
                        width={400}
                        height={240}
                        className="h-44 w-full object-cover"
                      />
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="tabular-nums truncate text-text-muted">
                          已壓縮約 {photo.sizeKb} KB（不存原圖）
                        </span>
                        <div className="flex shrink-0 items-center gap-3">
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
                            換相簿
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border border-accent-volt/40 bg-bg-canvas px-3 py-4 text-center transition-colors duration-150 hover:border-accent-volt active:bg-bg-elevated"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-volt/15 text-accent-volt">
                            <Camera className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="text-xs font-extrabold text-text-primary">直接拍照</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => galleryInputRef.current?.click()}
                          className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border border-border-strong bg-bg-canvas px-3 py-4 text-center transition-colors duration-150 hover:border-accent-cyan active:bg-bg-elevated"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-cyan/15 text-accent-cyan">
                            <ImageIcon className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="text-xs font-extrabold text-text-primary">從相簿選擇</span>
                        </button>
                      </div>
                      <p className="text-center text-[11px] text-text-muted">
                        拍照不佔手機相簿，前端壓縮後送 AI 辨識且不儲存原圖
                      </p>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="meal-photo-note"
                      className="mb-1 block text-xs font-semibold text-text-muted"
                    >
                      一句補充說明（選填）
                    </label>
                    <input
                      id="meal-photo-note"
                      type="text"
                      autoComplete="off"
                      value={photoNote}
                      onChange={(e) => setPhotoNote(e.target.value)}
                      placeholder="例如：少飯走汁、3 人份我吃 1/3…"
                      className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm text-text-primary placeholder:text-text-muted/60 focus:border-accent-volt"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={loading || !photo}
                    onClick={() => void handleAnalyzePhoto()}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-volt px-4 text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-45"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        AI 辨識計算中…
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        AI 辨識並估算營養
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenManualDraft}
                    className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-bg-canvas text-xs font-bold text-text-muted hover:text-text-primary"
                  >
                    <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                    離線或自行輸入營養數值
                  </button>
                </div>
              )}

              {/* Mode 2: Colloquial Text Input */}
              {mode === 'text' && (
                <form onSubmit={handleAnalyzeText} className="space-y-3">
                  <div>
                    <label
                      htmlFor="meal-text-input"
                      className="mb-1.5 block text-xs font-semibold text-text-muted"
                    >
                      口語輸入你吃了什麼
                    </label>
                    <textarea
                      id="meal-text-input"
                      rows={3}
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder="例如：吞拿魚包；或「打邊爐肥牛 8 片、響鈴 2 件、大量菜」…"
                      className="w-full rounded-xl border border-border-subtle bg-bg-canvas p-3.5 text-sm text-text-primary placeholder:text-text-muted/60 focus:border-accent-volt"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-volt px-4 text-sm font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-45"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        AI 估算中…
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        AI 估算熱量與蛋白質
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenManualDraft}
                    className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-bg-canvas text-xs font-bold text-text-muted hover:text-text-primary"
                  >
                    <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                    略過 AI，直接手動填數值
                  </button>
                </form>
              )}

              {/* Mode 3: Frequent / Recently Eaten One-Tap Repeat */}
              {mode === 'recent' && (
                <div className="space-y-2">
                  {frequentMeals.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border-subtle bg-bg-canvas px-4 py-8 text-center">
                      <p className="text-sm font-semibold text-text-primary">尚無最近常吃紀錄</p>
                      <p className="mt-1 text-xs text-text-muted">
                        先用拍照或口語文字記錄一次，之後就能在此一鍵重複加入。
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {frequentMeals.map((tpl) => (
                        <li
                          key={tpl.foodName}
                          className="flex items-center justify-between gap-2.5 rounded-xl border border-border-subtle bg-bg-canvas px-3 py-2.5"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                foodName: tpl.foodName,
                                caloriesText: String(tpl.calories),
                                proteinText: formatCompactNumber(tpl.proteinG),
                                carbsText: formatCompactNumber(tpl.carbsG),
                                fatText: formatCompactNumber(tpl.fatG),
                                source: 'quick_repeat',
                              })
                            }
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-bold text-text-primary">
                                {tpl.foodName}
                              </span>
                              <span className="tabular-nums shrink-0 rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">
                                {tpl.count} 次
                              </span>
                            </div>
                            <div className="tabular-nums mt-0.5 text-xs text-text-muted">
                              <span className="font-bold text-accent-volt">
                                {tpl.calories} kcal
                              </span>
                              {' · '}蛋白 {formatCompactNumber(tpl.proteinG)}g · 碳水{' '}
                              {formatCompactNumber(tpl.carbsG)}g · 脂{' '}
                              {formatCompactNumber(tpl.fatG)}g
                            </div>
                          </button>

                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleQuickRepeatAdd(tpl)}
                            aria-label={`一鍵加入 ${tpl.foodName}`}
                            className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl bg-accent-volt px-3 text-xs font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim disabled:opacity-50"
                          >
                            <Plus className="h-4 w-4" strokeWidth={2.75} aria-hidden="true" />
                            加入
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
