import type { ChatMessage, ChatResponse, ToolDefinition } from '../types';

export interface ProviderChatInput {
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ModelProvider {
  chat(input: ProviderChatInput): Promise<ChatResponse>;
}

export type ProviderError = Error & {
  status?: number;
  retryAfterSeconds?: number;
};

export async function createApiError(res: Response, providerName: string): Promise<ProviderError> {
  const text = await res.text().catch(() => '');
  let detail = text.slice(0, 600);
  try {
    const parsed = JSON.parse(text);
    detail = parsed?.error?.message || parsed?.message || parsed?.detail || detail;
  } catch (e) {}

  const error = new Error(`${providerName} API ${res.status}: ${detail || res.statusText}`) as ProviderError;
  error.status = res.status;

  const retryAfter = res.headers?.get?.('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) {
      error.retryAfterSeconds = Math.max(0, seconds);
    } else {
      const date = Date.parse(retryAfter);
      if (Number.isFinite(date)) {
        error.retryAfterSeconds = Math.max(0, Math.round((date - Date.now()) / 1000));
      }
    }
  }
  return error;
}

export function parseJsonObject(value: unknown): Record<string, any> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}
