import type { IncomingMessage, ServerResponse } from 'node:http';

export const maxDuration = 60;

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_NAME_REGEX = /^[a-zA-Z0-9._-]+$/;

interface ProxyRequestBody {
  action?: 'generate' | 'listModels';
  apiKey?: string;
  model?: string;
  jsonMode?: boolean;
  payload?: Record<string, unknown>;
}

async function readJsonBody(
  req: IncomingMessage & { body?: unknown },
): Promise<ProxyRequestBody> {
  if (req.body && typeof req.body === 'object') {
    return req.body as ProxyRequestBody;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as ProxyRequestBody;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as ProxyRequestBody;
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: { message: 'Method Not Allowed. Use POST.' } });
    return;
  }

  let body: ProxyRequestBody;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: { message: 'Invalid JSON request body.' } });
    return;
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!apiKey) {
    sendJson(res, 400, { error: { message: 'Missing Gemini API Key.' } });
    return;
  }

  const action = body.action === 'listModels' ? 'listModels' : 'generate';

  try {
    if (action === 'listModels') {
      const upstreamUrl = `${GEMINI_API_BASE}/models?pageSize=100&key=${encodeURIComponent(
        apiKey,
      )}`;
      const upstream = await fetch(upstreamUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      const text = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(text);
      return;
    }

    const model = typeof body.model === 'string' ? body.model.trim() : '';
    if (!model || !MODEL_NAME_REGEX.test(model)) {
      sendJson(res, 400, { error: { message: 'Invalid or missing Gemini model name.' } });
      return;
    }

    const rawPayload = body.payload && typeof body.payload === 'object' ? { ...body.payload } : {};
    if (body.jsonMode === true) {
      const existingGenConfig =
        rawPayload.generationConfig && typeof rawPayload.generationConfig === 'object'
          ? (rawPayload.generationConfig as Record<string, unknown>)
          : {};
      rawPayload.generationConfig = {
        ...existingGenConfig,
        responseMimeType: 'application/json',
      };
    }

    const upstreamUrl = `${GEMINI_API_BASE}/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(upstreamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rawPayload),
    });

    const text = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(text);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upstream Gemini proxy request failed.';
    sendJson(res, 502, { error: { message } });
  }
}
