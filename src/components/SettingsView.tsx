import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  Loader2,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  APP_LANGUAGES,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_WEIGHT_STEP,
  MUSCLE_GROUPS,
  SEX_OPTIONS,
  TRAINING_GOAL_OPTIONS,
  type AppSettings,
  type Exercise,
  type IronLogBackupPayload,
  type MuscleGroup,
  type UserProfile,
} from '../types/models';
import { createExercise, deleteExercise, updateExercise } from '../db/workoutRepo';
import {
  calculateBMR,
  formatOneDecimal,
  formatStepNumber,
} from '../utils/metrics';
import {
  exportBackupJson,
  exportRecordsCsv,
  parseBackupJson,
  restoreBackupJson,
} from '../utils/backup';
import {
  AiTestCancelledError,
  fetchAvailableModels,
  testAiConnection,
  type AvailableModelOption,
} from '../utils/aiClient';
import {
  t,
  translateEquipment,
  translateGoal,
  translateLaterality,
  translateMuscleGroup,
} from '../i18n/translations';
import { ExerciseFormModal, type ExerciseFormValues } from './ExerciseFormModal';

interface SettingsViewProps {
  exercises: Exercise[];
  settings: AppSettings;
  latestWeightKg: number | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onNotify: (message: string) => void;
}

const REST_OPTIONS: readonly (60 | 90 | 120)[] = [60, 90, 120] as const;

const OPENAI_COMPAT_PRESETS: ReadonlyArray<{
  label: string;
  baseUrl: string;
  model: string;
}> = [
  {
    label: '通義千問 Qwen-VL',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-vl-max',
  },
  {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    label: 'OpenAI GPT-4o mini',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
];

export function SettingsView({
  exercises,
  settings,
  latestWeightKg,
  onUpdateSettings,
  onNotify,
}: SettingsViewProps) {
  const lang = settings.language;

  const [groupFilter, setGroupFilter] = useState<'全部' | MuscleGroup>('全部');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Dual-Track AI + Dynamic Models UI state
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<
    { ok: true; message: string } | { ok: false; message: string } | null
  >(null);
  const testAbortRef = useRef<AbortController | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<AvailableModelOption[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort();
    };
  }, []);

  // Profile local text inputs synced to settings.profile
  const [heightText, setHeightText] = useState<string>(
    settings.profile.heightCm != null ? String(settings.profile.heightCm) : '',
  );
  const [ageText, setAgeText] = useState<string>(
    settings.profile.age != null ? String(settings.profile.age) : '',
  );

  // Backup / Restore state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingRestore, setPendingRestore] = useState<IronLogBackupPayload | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const updateProfile = (patch: Partial<UserProfile>) => {
    onUpdateSettings({
      profile: {
        ...settings.profile,
        ...patch,
      },
    });
  };

  const handleHeightChange = (raw: string) => {
    const cleaned = raw.replace(',', '.');
    if (cleaned !== '' && !/^\d*\.?\d*$/.test(cleaned)) return;
    setHeightText(cleaned);
    const val = Number.parseFloat(cleaned);
    updateProfile({
      heightCm: Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : null,
    });
  };

  const handleAgeChange = (raw: string) => {
    if (raw !== '' && !/^\d*$/.test(raw)) return;
    setAgeText(raw);
    const val = Number.parseInt(raw, 10);
    updateProfile({
      age: Number.isFinite(val) && val > 0 ? val : null,
    });
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setModelsError(null);
    try {
      const list = await fetchAvailableModels(settings);
      setFetchedModels(list);
      onNotify(`✓ 已讀取 ${list.length} 個最新可用模型`);
    } catch (err: unknown) {
      setModelsError(err instanceof Error ? err.message : '讀取模型清單失敗');
    } finally {
      setFetchingModels(false);
    }
  };

  const handleCancelAiTest = () => {
    testAbortRef.current?.abort();
  };

  const handleTestAiConnection = async () => {
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;

    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection(settings, {
        signal: controller.signal,
        timeoutMs: 20_000,
      });
      setAiTestResult({
        ok: true,
        message: `連線成功（${res.latencyMs} ms），模型回應：${res.reply}`,
      });
    } catch (err: unknown) {
      if (err instanceof AiTestCancelledError) {
        setAiTestResult({
          ok: false,
          message: '已取消連線測試。',
        });
      } else {
        setAiTestResult({
          ok: false,
          message: err instanceof Error ? err.message : '連線測試失敗，請檢查設定。',
        });
      }
    } finally {
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
      }
      setTestingAi(false);
    }
  };

  const bmrStats = useMemo(
    () =>
      calculateBMR({
        weightKg: latestWeightKg,
        heightCm: settings.profile.heightCm,
        age: settings.profile.age,
        sex: settings.profile.sex,
      }),
    [latestWeightKg, settings.profile.heightCm, settings.profile.age, settings.profile.sex],
  );

  const filteredExercises = useMemo(() => {
    if (groupFilter === '全部') return exercises;
    return exercises.filter((e) => e.muscleGroup === groupFilter);
  }, [exercises, groupFilter]);

  const handleCreate = async (values: ExerciseFormValues) => {
    await createExercise(values);
    setShowCreateModal(false);
  };

  const handleEdit = async (values: ExerciseFormValues) => {
    if (!editingExercise) return;
    await updateExercise(editingExercise.id, values);
    setEditingExercise(null);
  };

  const handleExportJson = async () => {
    setBackupError(null);
    setBackupBusy(true);
    try {
      const stats = await exportBackupJson(settings.profile);
      onNotify(
        `✓ 已匯出 JSON 備份（${stats.workoutCount} 筆重訓、${stats.cardioCount} 筆有氧、${stats.mealCount} 筆飲食）`,
      );
    } catch (err: unknown) {
      setBackupError(err instanceof Error ? err.message : '匯出 JSON 失敗');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportCsv = async () => {
    setBackupError(null);
    setBackupBusy(true);
    try {
      const count = await exportRecordsCsv(latestWeightKg);
      onNotify(`✓ 已匯出 CSV（共 ${count} 列明細，支援 Excel 直接開啟）`);
    } catch (err: unknown) {
      setBackupError(err instanceof Error ? err.message : '匯出 CSV 失敗');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBackupError(null);
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      setPendingRestore(parsed);
    } catch (err: unknown) {
      setBackupError(err instanceof Error ? err.message : '讀取備份檔失敗');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setBackupBusy(true);
    setBackupError(null);
    try {
      await restoreBackupJson(pendingRestore);
      if (pendingRestore.profile) {
        onUpdateSettings({ profile: pendingRestore.profile });
        setHeightText(
          pendingRestore.profile.heightCm != null ? String(pendingRestore.profile.heightCm) : '',
        );
        setAgeText(pendingRestore.profile.age != null ? String(pendingRestore.profile.age) : '');
      }
      setPendingRestore(null);
      onNotify('✓ JSON 備份已成功還原');
    } catch (err: unknown) {
      setBackupError(err instanceof Error ? err.message : '還原備份失敗');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <section className="space-y-4" aria-label={t(lang, 'navSettings')}>
      {/* 0. Language Switcher (Top of Settings) */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <Globe className="h-4 w-4 text-accent-volt" aria-hidden="true" />
          <h2 className="text-sm font-extrabold text-text-primary">{t(lang, 'languageTitle')}</h2>
        </div>

        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t(lang, 'languageTitle')}>
          {APP_LANGUAGES.map((opt) => {
            const active = settings.language === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onUpdateSettings({ language: opt.id })}
                className={[
                  'min-h-12 rounded-xl border text-xs font-extrabold transition-colors duration-150',
                  active
                    ? 'border-accent-volt bg-accent-volt text-bg-canvas'
                    : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                ].join(' ')}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. Dual-Track AI API Settings + Dynamic Model Fetcher + Vercel HK Proxy */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">{t(lang, 'aiApiTitle')}</h2>
          </div>
          <span className="text-[11px] text-text-muted">{t(lang, 'localOnlyBadge')}</span>
        </div>

        {/* Provider Switcher */}
        <div
          className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl border border-border-subtle bg-bg-canvas p-1"
          role="tablist"
          aria-label="選擇 AI 供應商"
        >
          <button
            type="button"
            role="tab"
            aria-selected={settings.aiProvider === 'gemini'}
            onClick={() => {
              onUpdateSettings({ aiProvider: 'gemini' });
              setAiTestResult(null);
              setFetchedModels([]);
              setModelsError(null);
            }}
            className={[
              'min-h-11 rounded-lg px-2 text-xs font-extrabold transition-colors duration-150',
              settings.aiProvider === 'gemini'
                ? 'bg-accent-volt text-bg-canvas'
                : 'text-text-muted hover:text-text-primary',
            ].join(' ')}
          >
            {t(lang, 'modeGemini')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={settings.aiProvider === 'openai_compat'}
            onClick={() => {
              onUpdateSettings({ aiProvider: 'openai_compat' });
              setAiTestResult(null);
              setFetchedModels([]);
              setModelsError(null);
            }}
            className={[
              'min-h-11 rounded-lg px-2 text-xs font-extrabold transition-colors duration-150',
              settings.aiProvider === 'openai_compat'
                ? 'bg-accent-volt text-bg-canvas'
                : 'text-text-muted hover:text-text-primary',
            ].join(' ')}
          >
            {t(lang, 'modeOpenAi')}
          </button>
        </div>

        {settings.aiProvider === 'gemini' ? (
          <div className="space-y-3">
            <div>
              <label
                htmlFor="gemini-api-key"
                className="mb-1 block text-xs font-semibold text-text-muted"
              >
                Google Gemini API Key
              </label>
              <div className="relative">
                <input
                  id="gemini-api-key"
                  name="geminiApiKey"
                  type={showApiKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={settings.geminiApiKey}
                  onChange={(e) => {
                    onUpdateSettings({ geminiApiKey: e.target.value });
                    setAiTestResult(null);
                  }}
                  placeholder="AIzaSy…"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas pl-3.5 pr-12 text-sm text-text-primary placeholder:text-text-muted/50 focus:border-accent-volt"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? '隱藏 API Key' : '顯示 API Key'}
                  className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-text-muted hover:text-text-primary"
                >
                  {showApiKey ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {/* Dynamic Model Input + Live Fetch Button */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="gemini-model-name"
                  className="text-xs font-semibold text-text-muted"
                >
                  {t(lang, 'modelNameLabel')}
                </label>
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={() => void handleFetchModels()}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-accent-cyan/40 bg-accent-cyan/10 px-3 text-[11px] font-bold text-accent-cyan transition-colors duration-150 hover:bg-accent-cyan/20 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${fetchingModels ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {fetchingModels ? t(lang, 'fetchingModels') : t(lang, 'fetchModelsBtn')}
                </button>
              </div>

              <input
                id="gemini-model-name"
                name="geminiModel"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={settings.geminiModel}
                onChange={(e) => {
                  onUpdateSettings({ geminiModel: e.target.value });
                  setAiTestResult(null);
                }}
                placeholder={DEFAULT_GEMINI_MODEL}
                className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm font-medium text-text-primary focus:border-accent-volt"
              />
            </div>

            {/* Vercel Built-in No-VPN Proxy Toggle (HK Recommended) */}
            <div className="rounded-xl border border-border-subtle bg-bg-canvas p-3">
              <button
                type="button"
                onClick={() => {
                  onUpdateSettings({ useVercelGeminiProxy: !settings.useVercelGeminiProxy });
                  setAiTestResult(null);
                }}
                aria-pressed={settings.useVercelGeminiProxy}
                className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-2 text-xs font-bold text-text-primary">
                  <ShieldCheck
                    className={`h-4 w-4 shrink-0 ${
                      settings.useVercelGeminiProxy ? 'text-accent-volt' : 'text-text-muted'
                    }`}
                    aria-hidden="true"
                  />
                  {t(lang, 'vercelProxyLabel')}
                </span>
                <span
                  className={[
                    'shrink-0 rounded-md px-2 py-0.5 text-xs font-extrabold',
                    settings.useVercelGeminiProxy
                      ? 'bg-accent-volt/15 text-accent-volt'
                      : 'bg-bg-elevated text-text-muted',
                  ].join(' ')}
                >
                  {settings.useVercelGeminiProxy ? '已開啟' : '直連'}
                </span>
              </button>
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                {t(lang, 'vercelProxyHint')}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {OPENAI_COMPAT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    onUpdateSettings({
                      openaiBaseUrl: preset.baseUrl,
                      openaiModel: preset.model,
                    });
                    setAiTestResult(null);
                  }}
                  className="min-h-11 shrink-0 rounded-xl border border-border-subtle bg-bg-canvas px-3 text-[11px] font-bold text-accent-cyan transition-colors duration-150 hover:border-accent-cyan"
                >
                  套用：{preset.label}
                </button>
              ))}
            </div>

            <div>
              <label
                htmlFor="openai-base-url"
                className="mb-1 block text-xs font-semibold text-text-muted"
              >
                Base URL
              </label>
              <input
                id="openai-base-url"
                name="openaiBaseUrl"
                type="url"
                autoComplete="off"
                spellCheck={false}
                value={settings.openaiBaseUrl}
                onChange={(e) => {
                  onUpdateSettings({ openaiBaseUrl: e.target.value });
                  setAiTestResult(null);
                }}
                placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
                className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm text-text-primary placeholder:text-text-muted/50 focus:border-accent-volt"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="openai-model-name"
                  className="text-xs font-semibold text-text-muted"
                >
                  Model Name（拍照需 VL 模型）
                </label>
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={() => void handleFetchModels()}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-accent-cyan/40 bg-accent-cyan/10 px-3 text-[11px] font-bold text-accent-cyan transition-colors duration-150 hover:bg-accent-cyan/20 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${fetchingModels ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {fetchingModels ? t(lang, 'fetchingModels') : t(lang, 'fetchModelsBtn')}
                </button>
              </div>
              <input
                id="openai-model-name"
                name="openaiModel"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={settings.openaiModel}
                onChange={(e) => {
                  onUpdateSettings({ openaiModel: e.target.value });
                  setAiTestResult(null);
                }}
                placeholder="例如：qwen-vl-max 或 deepseek-chat"
                className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm text-text-primary placeholder:text-text-muted/50 focus:border-accent-volt"
              />
            </div>

            <div>
              <label
                htmlFor="openai-api-key"
                className="mb-1 block text-xs font-semibold text-text-muted"
              >
                API Key
              </label>
              <div className="relative">
                <input
                  id="openai-api-key"
                  name="openaiApiKey"
                  type={showApiKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={settings.openaiApiKey}
                  onChange={(e) => {
                    onUpdateSettings({ openaiApiKey: e.target.value });
                    setAiTestResult(null);
                  }}
                  placeholder="sk-…"
                  className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas pl-3.5 pr-12 text-sm text-text-primary placeholder:text-text-muted/50 focus:border-accent-volt"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? '隱藏 API Key' : '顯示 API Key'}
                  className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-text-muted hover:text-text-primary"
                >
                  {showApiKey ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dynamic Fetched Models Picker */}
        {modelsError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-danger/50 bg-danger/10 px-3 py-2 text-xs text-text-primary"
          >
            {modelsError}
          </div>
        )}

        {fetchedModels.length > 0 && (
          <div className="mt-3 rounded-xl border border-border-subtle bg-bg-canvas p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-text-muted">
              <span>點選套用最新可用模型（已依新舊排序）</span>
              <span className="tabular-nums">{fetchedModels.length} 個</span>
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
              {fetchedModels.map((m) => {
                const currentModel =
                  settings.aiProvider === 'gemini' ? settings.geminiModel : settings.openaiModel;
                const active = currentModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (settings.aiProvider === 'gemini') {
                        onUpdateSettings({ geminiModel: m.id });
                      } else {
                        onUpdateSettings({ openaiModel: m.id });
                      }
                      setAiTestResult(null);
                    }}
                    className={[
                      'flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-xs transition-colors duration-150',
                      active
                        ? 'border-accent-volt bg-accent-volt/15 font-extrabold text-accent-volt'
                        : 'border-border-subtle bg-bg-surface font-semibold text-text-primary hover:border-border-strong',
                    ].join(' ')}
                  >
                    <span className="truncate" translate="no">
                      {m.id}
                    </span>
                    {active && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Auto-generate toggle + Test Connection */}
        <div className="mt-3 space-y-2.5">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ autoGenerateAiFeedback: !settings.autoGenerateAiFeedback })
            }
            aria-pressed={settings.autoGenerateAiFeedback}
            className="flex min-h-12 w-full items-center justify-between rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-xs font-semibold text-text-primary"
          >
            <span>{t(lang, 'autoCoachLabel')}</span>
            <span
              className={[
                'rounded-md px-2 py-0.5 text-xs font-bold',
                settings.autoGenerateAiFeedback
                  ? 'bg-accent-volt/15 text-accent-volt'
                  : 'bg-bg-elevated text-text-muted',
              ].join(' ')}
            >
              {settings.autoGenerateAiFeedback ? t(lang, 'autoMode') : t(lang, 'manualMode')}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testingAi}
              onClick={() => void handleTestAiConnection()}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-accent-volt/40 bg-accent-volt/10 px-4 text-sm font-extrabold text-accent-volt transition-colors duration-150 hover:bg-accent-volt/20 disabled:opacity-60"
            >
              {testingAi ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {t(lang, 'testingAi')}
                </>
              ) : (
                <>
                  <PlugZap className="h-4 w-4" aria-hidden="true" />
                  {t(lang, 'testAiConnection')}
                </>
              )}
            </button>

            {testingAi && (
              <button
                type="button"
                onClick={handleCancelAiTest}
                className="min-h-12 shrink-0 rounded-xl border border-danger/50 bg-danger/10 px-4 text-sm font-extrabold text-danger transition-colors duration-150 hover:bg-danger/20"
              >
                取消測試
              </button>
            )}
          </div>

          {aiTestResult && (
            <div
              role="status"
              aria-live="polite"
              className={[
                'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed',
                aiTestResult.ok
                  ? 'border-accent-volt/40 bg-accent-volt/10 text-accent-volt'
                  : 'border-danger/50 bg-danger/10 text-text-primary',
              ].join(' ')}
            >
              {aiTestResult.ok && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{aiTestResult.message}</span>
            </div>
          )}
        </div>
      </div>

      {/* 2. User Basic Profile & Mifflin-St Jeor BMR / Sedentary TDEE */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <User className="h-4 w-4 text-accent-volt" aria-hidden="true" />
          <h2 className="text-sm font-extrabold text-text-primary">{t(lang, 'profileTitle')}</h2>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="profile-height"
                className="mb-1 block text-xs font-semibold text-text-muted"
              >
                身高 (cm)
              </label>
              <input
                id="profile-height"
                name="heightCm"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={heightText}
                onChange={(e) => handleHeightChange(e.target.value)}
                placeholder="例如：175"
                className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-base font-bold tabular-nums text-text-primary placeholder:text-text-muted/50 focus:border-accent-volt"
              />
            </div>

            <div>
              <label
                htmlFor="profile-age"
                className="mb-1 block text-xs font-semibold text-text-muted"
              >
                年齡 (歲)
              </label>
              <input
                id="profile-age"
                name="age"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={ageText}
                onChange={(e) => handleAgeChange(e.target.value)}
                placeholder="例如：30"
                className="h-12 w-full rounded-xl border border-border-subtle bg-bg-canvas px-3 text-base font-bold tabular-nums text-text-primary placeholder:text-text-muted/50 focus:border-accent-volt"
              />
            </div>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-text-muted">性別</legend>
            <div className="grid grid-cols-2 gap-2">
              {SEX_OPTIONS.map((opt) => {
                const selected = settings.profile.sex === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateProfile({ sex: opt.id })}
                    aria-pressed={selected}
                    className={[
                      'min-h-11 rounded-xl border text-sm font-bold transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-text-muted">目前訓練目標</legend>
            <div className="grid grid-cols-2 gap-2">
              {TRAINING_GOAL_OPTIONS.map((opt) => {
                const selected = settings.profile.trainingGoal === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateProfile({ trainingGoal: opt.id })}
                    aria-pressed={selected}
                    className={[
                      'min-h-11 rounded-xl border text-sm font-bold transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    {translateGoal(lang, opt.id)}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="rounded-xl border border-border-subtle bg-bg-canvas p-3">
            {bmrStats ? (
              <>
                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <div>
                    <div className="text-[11px] text-text-muted">BMR 基礎代謝</div>
                    <div className="mt-0.5 text-xl font-extrabold text-text-primary">
                      {bmrStats.bmr.toLocaleString('zh-HK')}
                      <span className="ml-1 text-xs font-medium text-text-muted">kcal</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-text-muted">久坐日常消耗 (×1.2)</div>
                    <div className="mt-0.5 text-xl font-extrabold text-accent-cyan">
                      {bmrStats.sedentaryTdee.toLocaleString('zh-HK')}
                      <span className="ml-1 text-xs font-medium text-text-muted">kcal</span>
                    </div>
                  </div>
                </div>
                <p className="tabular-nums mt-2 text-[11px] text-text-muted">
                  依 Mifflin-St Jeor 公式與最新體重（
                  {latestWeightKg != null ? `${formatOneDecimal(latestWeightKg)} kg` : '--'}
                  ）即時估算。
                </p>
              </>
            ) : (
              <p className="text-xs leading-relaxed text-text-muted">
                填寫身高、年齡、性別，並在儀表板記錄一次體重後，系統將自動以 Mifflin-St Jeor 公式計算你的 BMR 與久坐日常消耗（BMR × 1.2）。
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 3. Data Sovereignty: JSON Backup/Restore & CSV Export */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">{t(lang, 'backupTitle')}</h2>
          </div>
          <span className="text-[11px] text-text-muted">100% 本地擁有</span>
        </div>

        {backupError && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-danger/50 bg-danger/10 px-3 py-2 text-xs text-text-primary"
          >
            {backupError}
          </div>
        )}

        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => void handleExportJson()}
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary transition-colors duration-150 hover:border-accent-volt hover:text-accent-volt disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-accent-volt" aria-hidden="true" />
              匯出 JSON 備份
            </button>

            <button
              type="button"
              disabled={backupBusy}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-bg-canvas px-3 text-xs font-bold text-text-primary transition-colors duration-150 hover:border-accent-cyan hover:text-accent-cyan disabled:opacity-50"
            >
              <Upload className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
              匯入 JSON 還原
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
              aria-label="選擇 JSON 備份檔案"
            />
          </div>

          <button
            type="button"
            disabled={backupBusy}
            onClick={() => void handleExportCsv()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-accent-cyan/40 bg-accent-cyan/10 px-4 text-sm font-extrabold text-accent-cyan transition-colors duration-150 hover:bg-accent-cyan/20 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            一鍵匯出 CSV（Excel / Power BI）
          </button>
        </div>
      </div>

      {/* 4. Rest Timer Preferences */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <Timer className="h-4 w-4 text-accent-volt" aria-hidden="true" />
          <h2 className="text-sm font-extrabold text-text-primary">{t(lang, 'restTimerTitle')}</h2>
        </div>

        <div className="space-y-3">
          <div>
            <div className="mb-1.5 text-xs font-medium text-text-muted">預設倒數秒數</div>
            <div className="grid grid-cols-3 gap-2">
              {REST_OPTIONS.map((sec) => {
                const selected = settings.defaultRestSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdateSettings({ defaultRestSeconds: sec })}
                    aria-pressed={selected}
                    className={[
                      'min-h-12 rounded-xl border text-sm font-bold tabular-nums transition-colors duration-150',
                      selected
                        ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                        : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                    ].join(' ')}
                  >
                    {sec} 秒
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onUpdateSettings({ restTimerMuted: !settings.restTimerMuted })}
            aria-pressed={settings.restTimerMuted}
            className="flex min-h-12 w-full items-center justify-between rounded-xl border border-border-subtle bg-bg-canvas px-3.5 text-sm font-semibold text-text-primary"
          >
            <span className="flex items-center gap-2">
              {settings.restTimerMuted ? (
                <VolumeX className="h-4 w-4 text-text-muted" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-accent-volt" aria-hidden="true" />
              )}
              倒數結束提示音
            </span>
            <span
              className={[
                'rounded-md px-2 py-0.5 text-xs font-bold',
                settings.restTimerMuted
                  ? 'bg-bg-elevated text-text-muted'
                  : 'bg-accent-volt/15 text-accent-volt',
              ].join(' ')}
            >
              {settings.restTimerMuted ? '已靜音' : '開啟'}
            </span>
          </button>
        </div>
      </div>

      {/* 5. Exercise Library & Custom Weight Step + Dual-Name Display */}
      <div className="rounded-2xl border border-border-subtle bg-bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-accent-volt" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-text-primary">
              {t(lang, 'exerciseLibTitle')}（{exercises.length}）
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent-volt px-3.5 text-xs font-extrabold text-bg-canvas transition-colors duration-150 hover:bg-accent-volt-dim"
          >
            <Plus className="h-4 w-4" strokeWidth={2.75} aria-hidden="true" />
            {t(lang, 'addExerciseBtn')}
          </button>
        </div>

        <p className="mb-3 text-xs text-text-muted">
          點擊編輯可使用 AI 拍照／口語辨識標準專業動作名稱，並調整各器械專屬加碼刻度（如 ±2.5 / ±4 kg）。
        </p>

        <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-1">
          {(['全部', ...MUSCLE_GROUPS] as const).map((group) => {
            const active = groupFilter === group;
            return (
              <button
                key={group}
                type="button"
                onClick={() => setGroupFilter(group)}
                aria-pressed={active}
                className={[
                  'min-h-11 shrink-0 rounded-xl border px-3 text-xs font-bold transition-colors duration-150',
                  active
                    ? 'border-accent-volt bg-accent-volt/15 text-accent-volt'
                    : 'border-border-subtle bg-bg-canvas text-text-muted hover:text-text-primary',
                ].join(' ')}
              >
                {group === '全部' ? t(lang, 'allGroups') : translateMuscleGroup(lang, group)}
              </button>
            );
          })}
        </div>

        <ul className="divide-y divide-border-subtle">
          {filteredExercises.map((ex) => {
            const step = ex.weightStep || DEFAULT_WEIGHT_STEP;
            const isConfirming = confirmDeleteId === ex.id;

            return (
              <li
                key={ex.id}
                className="flex items-center justify-between gap-2 py-3 first:pt-1 last:pb-1"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-text-primary">{ex.name}</div>
                  {ex.standardName && (
                    <div className="truncate text-[11px] font-medium text-text-muted">
                      {ex.standardName}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded bg-bg-elevated px-2 py-0.5 font-semibold text-text-primary">
                      {translateMuscleGroup(lang, ex.muscleGroup)}
                    </span>
                    <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-muted">
                      {translateEquipment(lang, ex.equipment)}
                    </span>
                    <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-muted">
                      {translateLaterality(lang, ex.laterality)}
                    </span>
                    <span className="tabular-nums rounded border border-accent-volt/35 bg-accent-volt/10 px-2 py-0.5 font-bold text-accent-volt">
                      ±{formatStepNumber(step)} kg
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {isConfirming ? (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteExercise(ex.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-11 rounded-xl bg-danger px-3 text-xs font-bold text-white"
                      >
                        刪除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-11 rounded-xl border border-border-subtle bg-bg-canvas px-2.5 text-xs text-text-muted"
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingExercise(ex)}
                        aria-label={`編輯 ${ex.name}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted transition-colors duration-150 hover:border-accent-volt hover:text-accent-volt"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {!ex.isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ex.id)}
                          aria-label={`刪除自訂動作 ${ex.name}`}
                          className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-subtle bg-bg-canvas text-text-muted transition-colors duration-150 hover:border-danger hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Restore JSON Confirmation Modal */}
      {pendingRestore && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-confirm-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            className="w-full max-w-md overscroll-contain rounded-t-3xl border border-border-subtle bg-bg-surface p-5 sm:rounded-3xl"
            style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
          >
            <h2 id="restore-confirm-title" className="text-base font-extrabold text-text-primary">
              確認覆蓋並還原備份？
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-text-muted">
              此操作會以備份檔案的資料覆蓋目前裝置中的本地紀錄。建議先匯出一份目前備份再執行還原。
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-border-subtle bg-bg-canvas p-3 text-center tabular-nums">
              <div>
                <div className="text-[11px] text-text-muted">訓練紀錄</div>
                <div className="text-base font-extrabold text-text-primary">
                  {pendingRestore.data.workouts.length}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">有氧 / 步行</div>
                <div className="text-base font-extrabold text-accent-cyan">
                  {pendingRestore.data.cardioLogs.length}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">身體數據</div>
                <div className="text-base font-extrabold text-accent-volt">
                  {pendingRestore.data.bodyMetrics.length}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">飲食紀錄</div>
                <div className="text-base font-extrabold text-text-primary">
                  {pendingRestore.data.mealLogs?.length ?? 0}
                </div>
              </div>
            </div>

            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="min-h-12 flex-1 rounded-xl border border-border-subtle bg-bg-canvas text-sm font-bold text-text-primary"
              >
                取消
              </button>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleConfirmRestore()}
                className="min-h-12 flex-1 rounded-xl bg-accent-volt text-sm font-extrabold text-bg-canvas disabled:opacity-50"
              >
                {backupBusy ? '還原中…' : '確認還原'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Custom Exercise Modal */}
      {showCreateModal && (
        <ExerciseFormModal
          title="新增自訂動作"
          submitLabel="建立動作"
          settings={settings}
          onClose={() => setShowCreateModal(false)}
          onSubmit={handleCreate}
        />
      )}

      {/* Edit Exercise Modal */}
      {editingExercise && (
        <ExerciseFormModal
          title="編輯動作與加碼間距"
          submitLabel="儲存變更"
          settings={settings}
          initial={editingExercise}
          onClose={() => setEditingExercise(null)}
          onSubmit={handleEdit}
        />
      )}
    </section>
  );
}
