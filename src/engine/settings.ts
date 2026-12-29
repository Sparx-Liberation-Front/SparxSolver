import type { AgentSettings, ProviderConfig, ProviderId, ProviderProtocol } from './types';

export type { AgentSettings, ProviderConfig, ProviderId, ProviderProtocol } from './types';

export const defaultAgentSettings: AgentSettings = {
  minDelaySeconds: 30,
  maxDelaySeconds: 180,
  requestTimeoutSeconds: 60,
  retryDelaySeconds: 2,
  maxRequestAttempts: 3,
  debugMode: false
};

export type ProviderPreset = {
  label: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  fallbackModels: string[];
  requiresKey: boolean;
  keyPlaceholder: string;
  modelPlaceholder: string;
};

export const providerPresets: Record<ProviderId, ProviderPreset> = {
  gemini: {
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-4-hydrogen',
    fallbackModels: [
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.7-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-pro'
    ],
    requiresKey: true,
    keyPlaceholder: 'AIza... (one key per line)',
    modelPlaceholder: 'gemini-4-hydrogen'
  },
  openai: {
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.2-sol',
    fallbackModels: [],
    requiresKey: true,
    keyPlaceholder: 'sk-... (one key per line)',
    modelPlaceholder: 'gpt-6.2-sol'
  },
  anthropic: {
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-6',
    fallbackModels: [],
    requiresKey: true,
    keyPlaceholder: 'sk-ant-... (one key per line)',
    modelPlaceholder: 'claude-sonnet-5-6'
  },
  openrouter: {
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    fallbackModels: [],
    requiresKey: true,
    keyPlaceholder: 'sk-or-... (one key per line)',
    modelPlaceholder: 'openrouter/free'
  },
  groq: {
    label: 'Groq',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    fallbackModels: [],
    requiresKey: true,
    keyPlaceholder: 'gsk_... (one key per line)',
    modelPlaceholder: 'llama-3.3-70b-versatile'
  },
  mistral: {
    label: 'Mistral AI',
    protocol: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-latest',
    fallbackModels: [],
    requiresKey: true,
    keyPlaceholder: 'API key (one per line)',
    modelPlaceholder: 'mistral-large-latest'
  },
  deepseek: {
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    fallbackModels: [],
    requiresKey: true,
    keyPlaceholder: 'sk-... (one key per line)',
    modelPlaceholder: 'deepseek-flash'
  },
  ollama: {
    label: 'Ollama (local)',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen3',
    fallbackModels: [],
    requiresKey: false,
    keyPlaceholder: 'Not needed for Ollama',
    modelPlaceholder: 'qwen3'
  },
  custom: {
    label: 'Custom (OpenAI-compatible)',
    protocol: 'openai',
    baseUrl: '',
    defaultModel: '',
    fallbackModels: [],
    requiresKey: false,
    keyPlaceholder: 'API key (if required)',
    modelPlaceholder: 'Model name'
  }
};

const providerIds = Object.keys(providerPresets) as ProviderId[];

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && providerIds.includes(value as ProviderId);
}

export function protocolForProvider(id: ProviderId): ProviderProtocol {
  return providerPresets[id].protocol;
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

export function normalizeAgentSettings(input: any, previous: AgentSettings = defaultAgentSettings): AgentSettings {
  const minDelaySeconds = boundedNumber(input?.minDelaySeconds, previous.minDelaySeconds, 0, 120);
  const maxDelaySeconds = boundedNumber(input?.maxDelaySeconds, previous.maxDelaySeconds, minDelaySeconds, 300);
  return {
    minDelaySeconds,
    maxDelaySeconds,
    requestTimeoutSeconds: boundedNumber(input?.requestTimeoutSeconds, previous.requestTimeoutSeconds, 10, 300),
    retryDelaySeconds: boundedNumber(input?.retryDelaySeconds, previous.retryDelaySeconds, 0, 60),
    maxRequestAttempts: Math.round(boundedNumber(input?.maxRequestAttempts, previous.maxRequestAttempts, 1, 10)),
    debugMode: typeof input?.debugMode === 'boolean' ? input.debugMode : previous.debugMode
  };
}

function splitKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(entry => splitKeys(entry));
  }
  if (typeof value !== 'string') return [];
  return value.split(/[\r\n,]+/).map(key => key.trim()).filter(Boolean);
}

function uniqueList(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

/**
 * Accepts the new provider config shape and legacy `{ apiKeys / apiKey }` Gemini payloads.
 */
export function normalizeProviderConfig(input: any): ProviderConfig {
  const raw = input && typeof input === 'object' ? input : {};
  const provider: ProviderId = isProviderId(raw.provider) ? raw.provider : 'gemini';
  const preset = providerPresets[provider];

  // Legacy extension/mobile payloads sent flat Gemini keys.
  const rawKeys = raw.apiKeys !== undefined ? raw.apiKeys : raw.apiKey;
  const apiKeys = splitKeys(rawKeys);

  const model = typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : preset.defaultModel;
  const baseUrl = (typeof raw.baseUrl === 'string' && raw.baseUrl.trim() ? raw.baseUrl.trim() : preset.baseUrl).replace(/\/+$/, '');
  const fallbackModels = Array.isArray(raw.fallbackModels)
    ? uniqueList(raw.fallbackModels.filter((m: unknown) => typeof m === 'string'))
    : preset.fallbackModels;

  const temperature = Number(raw.temperature);
  const maxTokens = Number(raw.maxTokens);

  return {
    provider,
    apiKeys,
    model,
    baseUrl,
    fallbackModels,
    sendScreenshots: raw.sendScreenshots !== false,
    temperature: Number.isFinite(temperature) ? temperature : undefined,
    maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? Math.round(maxTokens) : undefined
  };
}

export function validateProviderConfig(config: ProviderConfig): string | null {
  const preset = providerPresets[config.provider];
  if (!config.model) return 'Please enter a model name.';
  if (!config.baseUrl) return `Please enter a base URL for ${preset.label}.`;
  if (preset.requiresKey && config.apiKeys.length === 0) return `Please enter at least one API key for ${preset.label}.`;
  return null;
}

/**
 * Builds the ordered rotation pool: the active provider first, then every other
 * saved provider that has a valid key, base URL, and model. Duplicate configs
 * are removed. Invalid extra providers are skipped so one bad profile cannot
 * stop the active provider from running.
 */
export function normalizeProviderPool(primary: ProviderConfig | null | undefined, rawProviders: unknown): ProviderConfig[] {
  const pool: ProviderConfig[] = [];
  const seen = new Set<string>();
  const add = (config: ProviderConfig) => {
    const signature = [
      config.provider,
      config.baseUrl,
      config.model,
      config.apiKeys.join('\u0001'),
      config.fallbackModels.join('\u0001')
    ].join('|').toLowerCase();
    if (seen.has(signature)) return;
    seen.add(signature);
    pool.push(config);
  };
  if (primary) add(primary);
  if (Array.isArray(rawProviders)) {
    for (const raw of rawProviders) {
      try {
        const config = normalizeProviderConfig(raw);
        if (validateProviderConfig(config)) continue;
        add(config);
      } catch {
        // Skip profiles that cannot be parsed.
      }
    }
  }
  return pool;
}
