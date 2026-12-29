import type { ProviderId } from './types';
import { providerPresets } from './settings';

export type ModelPower = 'high' | 'medium' | 'light';
export type ModelQuota = 'high' | 'medium' | 'low';

export type ModelInfo = {
  id: string;
  /** Friendly name people recognise, e.g. "Gemini 2.5 Flash". */
  name: string;
  provider: ProviderId;
  power: ModelPower;
  quota: ModelQuota;
  vision: boolean;
  tools: boolean;
  /** True when the model is free (OpenRouter :free ids or zero price). */
  free: boolean;
  goodForSparx: boolean;
  tags: string[];
  note: string;
  contextLength?: number;
};

type RawModel = {
  id: string;
  displayName?: string;
  contextLength?: number;
  inputModalities?: string[];
  outputModalities?: string[];
  toolsSupport?: boolean;
  pricingPrompt?: number;
  pricingCompletion?: number;
};

function curatedModelIds(): Record<ProviderId, string[]> {
  const gemini = providerPresets.gemini;
  return {
    gemini: [gemini.defaultModel, ...gemini.fallbackModels],
    openai: ['gpt-6.2-sol', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
    anthropic: ['claude-sonnet-5-6', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'],
    openrouter: [
      'openrouter/free',
      'google/gemini-3-flash-preview',
      'google/gemini-2.5-pro',
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-5',
      'meta-llama/llama-3.3-70b-instruct',
      'qwen/qwen3-235b-a22b'
    ],
    groq: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'llama-3.1-8b-instant'],
    mistral: ['mistral-large-latest', 'mistral-medium-latest', 'pixtral-large-latest', 'mistral-small-latest'],
    deepseek: ['deepseek-flash', 'deepseek-chat', 'deepseek-reasoner'],
    ollama: ['qwen3', 'llama3.2', 'llama3.1', 'gemma3', 'llava', 'mistral'],
    custom: []
  };
}

async function fetchJson(url: string, headers: Record<string, string> = {}, timeoutMs = 12000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function inferPower(id: string): ModelPower {
  const lower = id.toLowerCase();
  const sizeMatch = /(\d+(?:\.\d+)?)b\b/.exec(lower);
  if (sizeMatch) {
    const size = Number(sizeMatch[1]);
    if (Number.isFinite(size)) {
      if (size >= 30) return 'high';
      if (size <= 10) return 'light';
      return 'medium';
    }
  }
  if (/(^|[-_/ ])(opus|pro|large|max|ultra|heavy|reasoning|r1|o3|o4)([-_/ .]|$)/.test(lower)) return 'high';
  if (/gpt-(5|6)|claude-(opus|sonnet-5)|gemini-.*(pro|ultra)/.test(lower)) return 'high';
  if (/(^|[-_/ ])(lite|mini|nano|haiku|small|tiny|instant)([-_/ .]|$)/.test(lower)) return 'light';
  if (/(^|[-_/ ])(flash-lite|small|tiny)([-_/ .]|$)/.test(lower)) return 'light';
  return 'medium';
}

function inferQuota(id: string, power: ModelPower, pricingPrompt?: number): ModelQuota {
  if (pricingPrompt !== undefined && Number.isFinite(pricingPrompt)) {
    if (pricingPrompt <= 0) return 'low';
    if (pricingPrompt >= 0.000005) return 'high';
    if (pricingPrompt <= 0.000001) return 'low';
    return 'medium';
  }
  const lower = id.toLowerCase();
  if (/(free|lite|mini|nano|haiku|small|tiny|instant)/.test(lower) && power !== 'high') return 'low';
  if (/flash/.test(lower) && power !== 'high') return 'low';
  if (power === 'high' || /(opus|o3|o4|reasoning|r1|max|ultra)/.test(lower)) return 'high';
  return 'medium';
}

function inferVision(id: string, provider: ProviderId, raw: RawModel): boolean {
  if (raw.inputModalities && raw.inputModalities.length > 0) {
    return raw.inputModalities.some(modality => modality.toLowerCase().includes('image'));
  }
  const lower = id.toLowerCase();
  if (/(embed|whisper|tts|dall|moderation|audio|transcribe)/.test(lower)) return false;
  if (/(llava|vision|pixtral|moondream|minicpm-v|[-_/ ]vl([-_/ .]|$))/.test(lower)) return true;
  if (/(gemini-(1\.5|2|3|4)|gpt-(4o|4\.1|5|6)|claude-(3|4|5)|o[134])/.test(lower)) return true;
  if (provider === 'ollama' && /(llama3\.2|gemma3|qwen2\.5-vl|qwen3.*vl)/.test(lower)) return true;
  return false;
}

function inferTools(id: string, raw: RawModel): boolean {
  if (raw.toolsSupport !== undefined) return raw.toolsSupport;
  const lower = id.toLowerCase();
  if (/(embed|whisper|tts|dall|moderation|image-preview)/.test(lower)) return false;
  if (/(gpt-3\.5|text-davinci|davinci|llama-2|mixtral-8x7b|phi-2|codex)/.test(lower)) return false;
  return true;
}

function isChatModel(raw: RawModel): boolean {
  const id = raw.id.toLowerCase();
  if (!id) return false;
  if (id === 'openrouter/free') return true;
  if (/(embed|whisper|tts|dall-?e|moderation|speech|transcribe|rerank|sora|realtime)/.test(id)) return false;
  // Only show models that accept text and return text, the way this app uses them.
  if (raw.inputModalities && raw.inputModalities.length > 0 && !raw.inputModalities.some(m => m.toLowerCase().includes('text'))) {
    return false;
  }
  if (raw.outputModalities && raw.outputModalities.length > 0 && !raw.outputModalities.some(m => m.toLowerCase().includes('text'))) {
    return false;
  }
  // The app needs tool calling, so hide models that the provider says cannot call tools.
  if (raw.toolsSupport === false) return false;
  if (/\/image(-\d+)?$/.test(id) || /image-preview/.test(id)) return false;
  return true;
}

function isFreeModel(id: string, raw: RawModel): boolean {
  const lower = id.toLowerCase();
  if (lower.endsWith(':free') || lower === 'openrouter/free') return true;
  if (raw.pricingPrompt !== undefined && raw.pricingCompletion !== undefined) {
    const prompt = Number(raw.pricingPrompt);
    const completion = Number(raw.pricingCompletion);
    if (Number.isFinite(prompt) && Number.isFinite(completion)) {
      return prompt === 0 && completion === 0;
    }
  }
  return false;
}

function buildModelInfo(provider: ProviderId, raw: RawModel): ModelInfo {
  const isOpenRouterFree = raw.id.toLowerCase() === 'openrouter/free';
  const free = isFreeModel(raw.id, raw);
  const power = isOpenRouterFree ? 'medium' : inferPower(raw.id);
  const quota = isOpenRouterFree ? 'low' : inferQuota(raw.id, power, raw.pricingPrompt);
  const vision = isOpenRouterFree ? true : inferVision(raw.id, provider, raw);
  const tools = isOpenRouterFree ? true : inferTools(raw.id, raw);
  const goodForSparx = tools && vision;

  const tags: string[] = [];
  tags.push(power === 'high' ? 'Powerful' : power === 'medium' ? 'Balanced' : 'Light & fast');
  tags.push(free ? 'Free' : 'Paid');
  if (quota === 'high') tags.push('Uses lots of quota');
  else if (quota === 'low') tags.push('Low quota use');
  else tags.push('Medium quota use');
  tags.push(vision ? 'Vision' : 'Text only');
  tags.push(tools ? 'Tools' : 'No tools');
  if (goodForSparx) tags.push('Good for Sparx');
  else tags.push('Not ideal');

  let note: string;
  if (isOpenRouterFree) note = 'OpenRouter automatic free router: picks an available free model. Good default choice.';
  else if (goodForSparx && power === 'high') note = 'Strong choice: sees screenshots, can call tools, but may use more quota.';
  else if (goodForSparx && power === 'medium') note = 'Good all-round choice for Sparx.';
  else if (goodForSparx) note = 'Cheap and fast, good for simple questions.';
  else if (!vision && !tools) note = 'Text only and may not call tools. Not suitable for Sparx page work.';
  else if (!vision) note = 'Text only: cannot read screenshots. Turn off screenshots or pick a vision model.';
  else note = 'May not support tool calls, so it may not be able to control the page.';

  return {
    id: raw.id,
    name: friendlyModelName(raw.id, raw.displayName),
    provider,
    power,
    quota,
    vision,
    tools,
    free,
    goodForSparx,
    tags,
    note,
    contextLength: raw.contextLength
  };
}

/** Turns a raw model id into a friendly name people recognise. */
export function friendlyModelName(id: string, displayName?: string): string {
  if (displayName && displayName.trim()) return displayName.trim();
  if (id.toLowerCase() === 'openrouter/free') return 'OpenRouter Free';
  let base = id;
  if (base.includes('/')) base = base.split('/').slice(1).join('/');
  base = base.replace(/:\w+$/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '').replace(/-latest$/, '');

  const known: Record<string, string> = {
    gpt: 'GPT', ai: 'AI', vl: 'VL', api: 'API', hf: 'HF', gguf: 'GGUF',
    pro: 'Pro', max: 'Max', mini: 'Mini', nano: 'Nano', flash: 'Flash', turbo: 'Turbo',
    preview: 'Preview', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku', instant: 'Instant',
    latest: 'Latest', instruct: 'Instruct', coder: 'Coder', chat: 'Chat', thinking: 'Thinking',
    qwen: 'Qwen', llama: 'Llama', mistral: 'Mistral', gemini: 'Gemini', claude: 'Claude',
    deepseek: 'DeepSeek', gemma: 'Gemma', phi: 'Phi', grok: 'Grok', pixtral: 'Pixtral',
    codestral: 'Codestral', mixtral: 'Mixtral', vision: 'Vision'
  };

  const tokens = base.split(/[-_]/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];
    // Join version parts such as 3-5 or 2-5 into 3.5 / 2.5.
    if (/^\d{1,2}$/.test(token) && next && /^\d{1,2}$/.test(next)) {
      out.push(`${token}.${next}`);
      i++;
      continue;
    }
    const lower = token.toLowerCase();
    if (known[lower]) {
      out.push(known[lower]);
    } else if (/^o\d/.test(lower) && lower.length <= 3) {
      out.push(lower.toUpperCase());
    } else if (/^\d/.test(token)) {
      out.push(token.replace(/(\d)b$/, '$1B'));
    } else {
      out.push(token.charAt(0).toUpperCase() + token.slice(1));
    }
  }
  return out.join(' ') || id;
}

function sortModels(models: ModelInfo[]): ModelInfo[] {
  const powerRank: Record<ModelPower, number> = { high: 0, medium: 1, light: 2 };
  const quotaRank: Record<ModelQuota, number> = { low: 0, medium: 1, high: 2 };
  return models.slice().sort((a, b) => {
    const aDefault = a.id.toLowerCase() === 'openrouter/free' ? 0 : 1;
    const bDefault = b.id.toLowerCase() === 'openrouter/free' ? 0 : 1;
    if (aDefault !== bDefault) return aDefault - bDefault;
    if (a.goodForSparx !== b.goodForSparx) return a.goodForSparx ? -1 : 1;
    const powerDiff = powerRank[a.power] - powerRank[b.power];
    if (powerDiff !== 0) return powerDiff;
    const quotaDiff = quotaRank[a.quota] - quotaRank[b.quota];
    if (quotaDiff !== 0) return quotaDiff;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

/**
 * Fetches the live model list from the provider's official models endpoint
 * when possible. Falls back to a curated list when the request fails or the
 * provider is not reachable (for example Ollama is offline).
 */
export async function listProviderModels(
  provider: ProviderId,
  baseUrlInput: string | undefined,
  apiKey: string | undefined
): Promise<{ models: ModelInfo[]; source: 'api' | 'curated'; error?: string }> {
  const preset = providerPresets[provider];
  const baseUrl = (baseUrlInput || preset.baseUrl || '').replace(/\/+$/, '');
  const key = (apiKey || '').trim();
  let raws: RawModel[] | null = null;
  let error: string | undefined;

  try {
    if (!baseUrl) throw new Error('No base URL set.');
    if (preset.requiresKey && !key) throw new Error('Enter an API key to load the live model list.');
    if (provider === 'gemini') {
      if (!key) throw new Error('Enter an API key to load the live model list.');
      const data = await fetchJson(`${baseUrl}/models?key=${encodeURIComponent(key)}&pageSize=200`);
      const list = Array.isArray(data?.models) ? data.models : [];
      raws = list
        .filter((model: any) => !Array.isArray(model.supportedGenerationMethods) || model.supportedGenerationMethods.includes('generateContent'))
        .map((model: any) => ({
          id: String(model.name || '').replace(/^models\//, ''),
          displayName: typeof model.displayName === 'string' ? model.displayName : undefined,
          contextLength: typeof model.inputTokenLimit === 'number' ? model.inputTokenLimit : undefined
        }));
    } else if (provider === 'anthropic') {
      if (!key) throw new Error('Enter an API key to load the live model list.');
      const data = await fetchJson(`${baseUrl}/models?limit=1000`, {
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
      });
      const list = Array.isArray(data?.data) ? data.data : [];
      raws = list.map((model: any) => ({
        id: String(model.id || ''),
        displayName: typeof model.display_name === 'string' ? model.display_name : undefined
      }));
    } else {
      const headers: Record<string, string> = {};
      if (key) headers.Authorization = `Bearer ${key}`;
      const data = await fetchJson(`${baseUrl}/models`, headers);
      const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      raws = list.map((model: any) => ({
        id: String(model.id || model.name || ''),
        displayName: typeof model.name === 'string' && model.name && model.name !== model.id ? model.name : undefined,
        contextLength: model.context_length || model.context_window || undefined,
        inputModalities: model.architecture?.input_modalities,
        outputModalities: model.architecture?.output_modalities,
        toolsSupport: Array.isArray(model.supported_parameters)
          ? (model.supported_parameters.includes('tools') || model.supported_parameters.includes('tool_choice'))
          : undefined,
        pricingPrompt: model.pricing?.prompt !== undefined ? Number(model.pricing.prompt) : undefined,
        pricingCompletion: model.pricing?.completion !== undefined ? Number(model.pricing.completion) : undefined
      }));
    }
  } catch (e: any) {
    error = e?.name === 'AbortError' ? 'Model list request timed out.' : (e?.message || String(e));
    raws = null;
  }

  if (raws && raws.length > 0) {
    const models = raws
      .filter(raw => raw.id && isChatModel(raw))
      .slice(0, 400)
      .map(raw => buildModelInfo(provider, raw));
    if (models.length > 0) {
      return { models: sortModels(models), source: 'api' };
    }
  }

  const curated = (curatedModelIds()[provider] || []).map(id => buildModelInfo(provider, { id }));
  return { models: sortModels(curated), source: 'curated', error };
}
