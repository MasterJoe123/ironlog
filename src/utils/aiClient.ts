import { DEFAULT_GEMINI_MODEL, type AppSettings } from '../types/models';

const DEFAULT_COMPLETION_TIMEOUT_MS = 55_000;
const FALLBACK_LITE_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_FLASH_MODEL = 'gemini-3.5-flash';

export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  imageBase64?: string;
  imageMimeType?: string;
  expectJson?: boolean;
  jsonMode?: boolean;
  temperature?: number;
  timeoutMs?: number;
  disableFallback?: boolean;
}

export interface CompressedImageResult {
  base64: string;
  mimeType: 'image/jpeg';
  previewUrl: string;
  sizeKb: number;
}

export interface AvailableModelOption {
  id: string;
  displayName: string;
  description?: string;
}

export interface AiFallbackEvent {
  fromModel: string;
  toModel: string;
  reason: string;
}

type FallbackListener = (event: AiFallbackEvent) => void;
const fallbackListeners = new Set<FallbackListener>();

/**
 * Subscribe to auto-fallback notifications so the UI can show a brief notice
 * whenever Gemini automatically switches from a busy primary model to the fallback model.
 */
export function subscribeAiFallback(listener: FallbackListener): () => void {
  fallbackListeners.add(listener);
  return () => {
    fallbackListeners.delete(listener);
  };
}

function emitAiFallback(event: AiFallbackEvent): void {
  for (const listener of fallbackListeners) {
    try {
      listener(event);
    } catch {
      // Ignore listener errors
    }
  }
}

/**
 * Compresses an uploaded/captured image in-browser via Canvas (max 1024px, JPEG 0.78)
 * so AI vision requests are fast and never store large raw photos in IndexedDB.
 */
export async function compressImageForAi(file: File): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('無法讀取此圖片檔案，請改選 JPG 或 PNG 格式。'));
      el.src = objectUrl;
    });

    const maxDim = 1024;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;

    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器不支援圖片壓縮，請更新瀏覽器後再試。');
    }

    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const sizeKb = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));

    return {
      base64,
      mimeType: 'image/jpeg',
      previewUrl: dataUrl,
      sizeKb,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function normalizeOpenAiBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.slice(0, -'/chat/completions'.length);
  }
  return trimmed;
}

function normalizeOpenAiChatEndpoint(baseUrl: string): string {
  const base = normalizeOpenAiBase(baseUrl);
  return `${base}/chat/completions`;
}

function normalizeOpenAiModelsEndpoint(baseUrl: string): string {
  const base = normalizeOpenAiBase(baseUrl);
  return `${base}/models`;
}

function extractErrorDetail(bodyText: string, status: number): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; status?: string };
      message?: string;
    };
    const msg = parsed.error?.message || parsed.message;
    if (msg) return `HTTP ${status}：${msg}`;
  } catch {
    // Fallback to raw status
  }
  return `HTTP ${status} 請求失敗`;
}

function extractModelVersionScore(id: string): number {
  const match = id.match(/(\d+)\.(\d+)/);
  if (match) {
    return Number(match[1]) * 100 + Number(match[2]);
  }
  const single = id.match(/(\d+)/);
  return single ? Number(single[1]) * 10 : 0;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

class RetryableGeminiError extends Error {
  status?: number;
  isTimeout: boolean;

  constructor(message: string, opts: { status?: number; isTimeout?: boolean }) {
    super(message);
    this.name = 'RetryableGeminiError';
    this.status = opts.status;
    this.isTimeout = Boolean(opts.isTimeout);
  }
}

function pickGeminiFallbackModel(primaryModel: string): string {
  const normalized = primaryModel.trim().toLowerCase();
  if (normalized === FALLBACK_LITE_MODEL || normalized.includes('flash-lite')) {
    return FALLBACK_FLASH_MODEL;
  }
  return FALLBACK_LITE_MODEL;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<{ response: Response; timedOut: false }> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return { response, timedOut: false };
  } catch (err: unknown) {
    if (timedOut) {
      throw new RetryableGeminiError(
        `模型回應超時（>${Math.round(timeoutMs / 1000)} 秒）或目前負載過高，請稍後再試。`,
        { isTimeout: true },
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function executeSingleGeminiRequest(params: {
  settings: AppSettings;
  model: string;
  req: AiCompletionRequest;
  timeoutMs: number;
  externalSignal?: AbortSignal;
}): Promise<string> {
  const { settings, model, req, timeoutMs, externalSignal } = params;
  const apiKey = settings.geminiApiKey.trim();
  const useJsonMode = Boolean(req.jsonMode || req.expectJson);

  const parts: Array<Record<string, unknown>> = [{ text: req.userPrompt }];
  if (req.imageBase64) {
    parts.push({
      inline_data: {
        mime_type: req.imageMimeType ?? 'image/jpeg',
        data: req.imageBase64,
      },
    });
  }

  const payload: Record<string, unknown> = {
    system_instruction: {
      parts: [{ text: req.systemPrompt }],
    },
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      temperature: req.temperature ?? 0.4,
      ...(useJsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  let resp: Response;
  try {
    if (settings.useVercelGeminiProxy) {
      const result = await fetchWithTimeout(
        '/api/gemini',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'generate',
            apiKey,
            model,
            jsonMode: useJsonMode,
            payload,
          }),
        },
        timeoutMs,
        externalSignal,
      );
      resp = result.response;
    } else {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const result = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        timeoutMs,
        externalSignal,
      );
      resp = result.response;
    }
  } catch (err: unknown) {
    if (err instanceof RetryableGeminiError) {
      throw err;
    }
    if (externalSignal?.aborted || isAbortError(err)) {
      throw err;
    }
    throw new Error(
      settings.useVercelGeminiProxy
        ? '無法連線至內建免 VPN 中轉接口（/api/gemini）。若目前在本地 localhost 開發，請先關閉中轉改直連。'
        : '無法連線至 Gemini API，請檢查網路狀態或於線上部署時開啟免 VPN 中轉。',
    );
  }

  const text = await resp.text();
  if (!resp.ok) {
    const detail = extractErrorDetail(text, resp.status);
    if (resp.status === 503 || resp.status === 429 || resp.status === 504) {
      throw new RetryableGeminiError(detail, { status: resp.status });
    }
    throw new Error(detail);
  }

  const data = JSON.parse(text) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const output = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? '')
    .join('')
    .trim();

  if (!output) {
    throw new Error('Gemini API 未回傳文字內容，請稍後再試或改用其他可用模型。');
  }
  return output;
}

/**
 * Dual-track AI completion caller:
 * - Mode A: Google Gemini REST API (direct or via Vercel Serverless Proxy `/api/gemini`)
 *   with 55s default timeout, strict JSON mode support, and automatic fallback on 503/429/504/timeout.
 * - Mode B: OpenAI-compatible Chat Completions API (Qwen-VL, DeepSeek, GPT-4o, etc.)
 */
export async function callAiCompletion(
  settings: AppSettings,
  req: AiCompletionRequest,
  signal?: AbortSignal,
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('目前處於離線狀態，AI 功能需要網路連線。');
  }

  const timeoutMs = req.timeoutMs ?? DEFAULT_COMPLETION_TIMEOUT_MS;

  if (settings.aiProvider === 'gemini') {
    const apiKey = settings.geminiApiKey.trim();
    const primaryModel = settings.geminiModel.trim() || DEFAULT_GEMINI_MODEL;
    if (!apiKey) {
      throw new Error('請先至「設定」分頁填寫 Google Gemini API Key。');
    }

    try {
      return await executeSingleGeminiRequest({
        settings,
        model: primaryModel,
        req,
        timeoutMs,
        externalSignal: signal,
      });
    } catch (err: unknown) {
      if (
        !req.disableFallback &&
        !signal?.aborted &&
        err instanceof RetryableGeminiError
      ) {
        const fallbackModel = pickGeminiFallbackModel(primaryModel);
        if (fallbackModel !== primaryModel) {
          const fallbackOutput = await executeSingleGeminiRequest({
            settings,
            model: fallbackModel,
            req,
            timeoutMs,
            externalSignal: signal,
          });
          emitAiFallback({
            fromModel: primaryModel,
            toModel: fallbackModel,
            reason: err.isTimeout ? 'timeout' : `HTTP ${err.status ?? 'busy'}`,
          });
          return fallbackOutput;
        }
      }
      throw err;
    }
  }

  // Mode B: OpenAI-compatible API
  const baseUrl = settings.openaiBaseUrl.trim();
  const model = settings.openaiModel.trim();
  const apiKey = settings.openaiApiKey.trim();

  if (!baseUrl || !model || !apiKey) {
    throw new Error('請先至「設定」分頁完整填寫 Base URL、Model Name 與 API Key。');
  }

  const userContent: unknown = req.imageBase64
    ? [
        { type: 'text', text: req.userPrompt },
        {
          type: 'image_url',
          image_url: {
            url: `data:${req.imageMimeType ?? 'image/jpeg'};base64,${req.imageBase64}`,
          },
        },
      ]
    : req.userPrompt;

  const body: Record<string, unknown> = {
    model,
    temperature: req.temperature ?? 0.4,
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: userContent },
    ],
  };

  const endpoint = normalizeOpenAiChatEndpoint(baseUrl);
  let resp: Response;
  try {
    const result = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      },
      timeoutMs,
      signal,
    );
    resp = result.response;
  } catch (err: unknown) {
    if (err instanceof RetryableGeminiError) {
      throw new Error(err.message);
    }
    if (signal?.aborted || isAbortError(err)) {
      throw err;
    }
    throw new Error(
      '無法連線至 OpenAI 相容接口（請檢查 Base URL、網路連線或該平台是否允許瀏覽器 CORS）。',
    );
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(extractErrorDetail(text, resp.status));
  }

  const data = JSON.parse(text) as {
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> };
    }>;
  };

  const rawContent = data.choices?.[0]?.message?.content;
  const output =
    typeof rawContent === 'string'
      ? rawContent.trim()
      : Array.isArray(rawContent)
        ? rawContent
            .map((part) => part.text ?? '')
            .join('')
            .trim()
        : '';

  if (!output) {
    throw new Error(
      '模型未回傳文字內容，請確認模型名稱是否支援此請求（若含圖片需使用 VL 多模態模型）。',
    );
  }
  return output;
}

/**
 * Dynamically fetches the latest available chat/vision models from the configured provider.
 */
export async function fetchAvailableModels(
  settings: AppSettings,
): Promise<AvailableModelOption[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('目前處於離線狀態，無法讀取模型清單。');
  }

  if (settings.aiProvider === 'gemini') {
    const apiKey = settings.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error('請先填入 Google Gemini API Key 再讀取可用模型。');
    }

    let resp: Response;
    try {
      if (settings.useVercelGeminiProxy) {
        resp = await fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'listModels', apiKey }),
        });
      } else {
        resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(
            apiKey,
          )}`,
        );
      }
    } catch {
      throw new Error(
        settings.useVercelGeminiProxy
          ? '無法透過中轉接口讀取模型清單；若在本地 localhost 請先關閉中轉。'
          : '無法連線至 Gemini 模型接口，請檢查網路狀態。',
      );
    }

    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(extractErrorDetail(text, resp.status));
    }

    const parsed = JSON.parse(text) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    const excludedKeywords = [
      'transcribe',
      'image',
      'imagen',
      'tts',
      'audio',
      'embedding',
      'embed',
      'veo',
      'aqa',
      'robotics',
      'computer-use',
      'bisociate',
    ];

    const list: AvailableModelOption[] = (parsed.models ?? [])
      .filter((m) => {
        const methods = m.supportedGenerationMethods ?? [];
        if (!methods.includes('generateContent')) return false;
        const id = (m.name ?? '').replace(/^models\//, '').toLowerCase();
        if (!id.includes('gemini')) return false;
        return !excludedKeywords.some((kw) => id.includes(kw));
      })
      .map((m) => {
        const id = (m.name ?? '').replace(/^models\//, '');
        return {
          id,
          displayName: m.displayName || id,
          description: m.description,
        };
      })
      .sort((a, b) => {
        const scoreDiff = extractModelVersionScore(b.id) - extractModelVersionScore(a.id);
        if (scoreDiff !== 0) return scoreDiff;
        const aPreview = /exp|preview|001|002/i.test(a.id) ? 1 : 0;
        const bPreview = /exp|preview|001|002/i.test(b.id) ? 1 : 0;
        if (aPreview !== bPreview) return aPreview - bPreview;
        return a.id.localeCompare(b.id);
      });

    if (list.length === 0) {
      throw new Error('查無支援對話與看圖的 Gemini 模型，請確認 API Key 權限。');
    }
    return list;
  }

  // Mode B: OpenAI-compatible `/models`
  const baseUrl = settings.openaiBaseUrl.trim();
  const apiKey = settings.openaiApiKey.trim();
  if (!baseUrl || !apiKey) {
    throw new Error('請先填入 Base URL 與 API Key 再讀取可用模型。');
  }

  let resp: Response;
  try {
    resp = await fetch(normalizeOpenAiModelsEndpoint(baseUrl), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
    });
  } catch {
    throw new Error('無法讀取模型清單（請確認 Base URL 正確且供應商允許瀏覽器 CORS）。');
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(extractErrorDetail(text, resp.status));
  }

  const parsed = JSON.parse(text) as {
    data?: Array<{ id?: string; created?: number }>;
  };

  const excluded = [
    'transcribe',
    'image',
    'imagen',
    'tts',
    'audio',
    'embedding',
    'embed',
    'veo',
    'whisper',
    'dall-e',
    'moderation',
    'rerank',
    'bge-',
  ];

  const list: AvailableModelOption[] = (parsed.data ?? [])
    .filter((m) => {
      const id = (m.id ?? '').toLowerCase();
      if (!id) return false;
      return !excluded.some((kw) => id.includes(kw));
    })
    .sort((a, b) => {
      const createdDiff = (b.created ?? 0) - (a.created ?? 0);
      if (createdDiff !== 0) return createdDiff;
      const aVl = /vl|vision|4o|gemini|claude/i.test(a.id ?? '') ? 1 : 0;
      const bVl = /vl|vision|4o|gemini|claude/i.test(b.id ?? '') ? 1 : 0;
      if (bVl !== aVl) return bVl - aVl;
      return extractModelVersionScore(b.id ?? '') - extractModelVersionScore(a.id ?? '');
    })
    .slice(0, 40)
    .map((m) => ({
      id: m.id as string,
      displayName: m.id as string,
    }));

  if (list.length === 0) {
    throw new Error('此接口未回傳可用模型清單，仍可直接手動輸入 Model Name。');
  }
  return list;
}

/**
 * Bulletproof JSON extractor: strips BOM, markdown fences, and leading/trailing chatter,
 * slices strictly from the first `{` to the last `}`, cleans trailing commas, and parses.
 */
export function parseAiJsonObject<T>(raw: string): T {
  const withoutBom = raw.replace(/^\uFEFF/, '').trim();
  const fencedMatch = withoutBom.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fencedMatch ? fencedMatch[1] : withoutBom).trim();

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');

  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('AI 回傳格式無法解析為 JSON，請再試一次或改手動填寫。');
  }

  const jsonSlice = candidate
    .slice(firstBrace, lastBrace + 1)
    .replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(jsonSlice) as T;
  } catch {
    throw new Error('AI 回傳格式無法解析為 JSON，請再試一次或改手動填寫。');
  }
}

export class AiTestCancelledError extends Error {
  constructor() {
    super('已取消 AI 連線測試');
    this.name = 'AiTestCancelledError';
  }
}

/**
 * Lightweight connectivity test for the Settings tab with 20s timeout & manual cancel support.
 * Keeps `disableFallback: true` so the test validates the exact selected model.
 */
export async function testAiConnection(
  settings: AppSettings,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<{ latencyMs: number; reply: string }> {
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const started = performance.now();

  try {
    const reply = await callAiCompletion(
      settings,
      {
        systemPrompt: '你是連線測試助手，請只簡短回覆「OK」兩字。',
        userPrompt: '連線測試，請回覆 OK。',
        temperature: 0,
        timeoutMs,
        disableFallback: true,
      },
      options?.signal,
    );
    return {
      latencyMs: Math.round(performance.now() - started),
      reply: reply.slice(0, 40),
    };
  } catch (err: unknown) {
    if (err instanceof RetryableGeminiError && err.isTimeout) {
      throw new Error(
        `模型回應超時或目前負載過高，建議切換其他模型（如 ${DEFAULT_GEMINI_MODEL}）`,
      );
    }
    if (options?.signal?.aborted || isAbortError(err)) {
      throw new AiTestCancelledError();
    }
    throw err;
  }
}
