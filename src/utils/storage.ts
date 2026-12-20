import {
  DEFAULT_GEMINI_MODEL,
  type AiProvider,
  type AppLanguage,
  type AppSettings,
  type TrainingGoal,
  type UserProfile,
} from '../types/models';

const SETTINGS_KEY = 'ironlog_settings_v1';

export const DEFAULT_PROFILE: UserProfile = {
  heightCm: null,
  age: null,
  sex: null,
  trainingGoal: 'recomp',
};

/**
 * Online deployments (e.g., Vercel) default to enabling the built-in proxy (HK no-VPN);
 * local dev hosts (localhost / LAN IP) default to direct connection.
 */
export function isLocalDevHost(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname;
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    host.endsWith('.local')
  );
}

export function getDefaultSettings(): AppSettings {
  return {
    language: 'zh-HK',
    aiProvider: 'gemini',
    geminiApiKey: '',
    geminiModel: DEFAULT_GEMINI_MODEL,
    useVercelGeminiProxy: !isLocalDevHost(),
    openaiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    openaiModel: 'qwen-vl-max',
    openaiApiKey: '',
    autoGenerateAiFeedback: false,
    defaultRestSeconds: 90,
    restTimerMuted: false,
    profile: { ...DEFAULT_PROFILE },
  };
}

function encodeKey(raw: string): string {
  if (!raw) return '';
  try {
    return btoa(unescape(encodeURIComponent(raw)));
  } catch {
    return raw;
  }
}

function decodeKey(encoded: string): string {
  if (!encoded) return '';
  try {
    return decodeURIComponent(escape(atob(encoded)));
  } catch {
    return encoded;
  }
}

function normalizeGoal(goal: unknown): TrainingGoal {
  if (goal === 'recomp' || goal === 'bulk' || goal === 'cut' || goal === 'maintain') {
    return goal;
  }
  return DEFAULT_PROFILE.trainingGoal;
}

function normalizeProvider(provider: unknown): AiProvider {
  return provider === 'openai_compat' ? 'openai_compat' : 'gemini';
}

function normalizeLanguage(lang: unknown): AppLanguage {
  if (lang === 'zh-HK' || lang === 'zh-CN' || lang === 'en') {
    return lang;
  }
  return 'zh-HK';
}

export function loadSettings(): AppSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<
      AppSettings & { geminiApiKeyEncoded?: string; openaiApiKeyEncoded?: string }
    >;

    const geminiApiKey = parsed.geminiApiKeyEncoded
      ? decodeKey(parsed.geminiApiKeyEncoded)
      : parsed.geminiApiKey ?? '';

    const openaiApiKey = parsed.openaiApiKeyEncoded
      ? decodeKey(parsed.openaiApiKeyEncoded)
      : parsed.openaiApiKey ?? '';

    const rest =
      parsed.defaultRestSeconds === 60 ||
      parsed.defaultRestSeconds === 90 ||
      parsed.defaultRestSeconds === 120
        ? parsed.defaultRestSeconds
        : defaults.defaultRestSeconds;

    const rawProfile = parsed.profile;
    const profile: UserProfile = {
      heightCm:
        typeof rawProfile?.heightCm === 'number' && rawProfile.heightCm > 0
          ? rawProfile.heightCm
          : null,
      age: typeof rawProfile?.age === 'number' && rawProfile.age > 0 ? rawProfile.age : null,
      sex: rawProfile?.sex === 'male' || rawProfile?.sex === 'female' ? rawProfile.sex : null,
      trainingGoal: normalizeGoal(rawProfile?.trainingGoal),
    };

    return {
      language: normalizeLanguage(parsed.language),
      aiProvider: normalizeProvider(parsed.aiProvider),
      geminiApiKey,
      geminiModel: parsed.geminiModel?.trim() || defaults.geminiModel,
      useVercelGeminiProxy:
        typeof parsed.useVercelGeminiProxy === 'boolean'
          ? parsed.useVercelGeminiProxy
          : defaults.useVercelGeminiProxy,
      openaiBaseUrl: parsed.openaiBaseUrl?.trim() || defaults.openaiBaseUrl,
      openaiModel: parsed.openaiModel?.trim() || defaults.openaiModel,
      openaiApiKey,
      autoGenerateAiFeedback: Boolean(parsed.autoGenerateAiFeedback),
      defaultRestSeconds: rest,
      restTimerMuted: Boolean(parsed.restTimerMuted),
      profile,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  const payload = {
    language: settings.language,
    aiProvider: settings.aiProvider,
    geminiApiKeyEncoded: encodeKey(settings.geminiApiKey.trim()),
    geminiModel: settings.geminiModel.trim() || DEFAULT_GEMINI_MODEL,
    useVercelGeminiProxy: Boolean(settings.useVercelGeminiProxy),
    openaiBaseUrl: settings.openaiBaseUrl.trim(),
    openaiModel: settings.openaiModel.trim(),
    openaiApiKeyEncoded: encodeKey(settings.openaiApiKey.trim()),
    autoGenerateAiFeedback: settings.autoGenerateAiFeedback,
    defaultRestSeconds: settings.defaultRestSeconds,
    restTimerMuted: settings.restTimerMuted,
    profile: settings.profile,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
}

export function hasConfiguredAiKey(settings: AppSettings): boolean {
  if (settings.aiProvider === 'gemini') {
    return settings.geminiApiKey.trim().length > 0;
  }
  return (
    settings.openaiBaseUrl.trim().length > 0 &&
    settings.openaiModel.trim().length > 0 &&
    settings.openaiApiKey.trim().length > 0
  );
}
