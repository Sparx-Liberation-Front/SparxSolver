import type { AgentSettings, AgentMode, ChatMessage, ChatResponse, ProviderConfig, ToolCall, ToolContentBlock, ToolResultContent } from '../types';
import { buildAutopilotSystemPrompt, buildChatSystemPrompt, buildInitialPrompt, TASK_NUDGE_PROMPT } from '../prompt';
import { protocolForProvider } from '../settings';
import { createProvider, type ModelProvider } from '../providers';
import { connectSparxMcp, type McpConnection } from '../mcp/client';
import type { RuntimeHooks, ToolRuntime } from './runtime';

export interface RunAutomationOptions {
  runtime: ToolRuntime;
  config: ProviderConfig;
  /** Optional pool of extra providers to rotate through when all keys/models of one provider fail. */
  providers?: ProviderConfig[];
  getSettings(): AgentSettings;
  hooks: RuntimeHooks;
  mcpUrl?: string;
  mcpHandler?: { fetch(request: Request): Promise<Response> };
}

export interface ChatSendOptions {
  runtime: ToolRuntime;
  config: ProviderConfig;
  providers?: ProviderConfig[];
  getSettings(): AgentSettings;
  hooks: RuntimeHooks;
  mcpUrl?: string;
  mcpHandler?: { fetch(request: Request): Promise<Response> };
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function toToolResultContent(result: any): ToolResultContent {
  const blocks: ToolContentBlock[] = Array.isArray(result?.content) ? result.content : [];
  const textParts: string[] = [];
  const images: { data: string; mimeType: string }[] = [];
  for (const block of blocks) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text);
    } else if (block?.type === 'image' && typeof block.data === 'string') {
      images.push({ data: block.data, mimeType: block.mimeType || 'image/png' });
    }
  }
  return {
    text: textParts.join('\n'),
    images: images.length > 0 ? images : undefined
  };
}

function toolSummary(content: ToolResultContent): string {
  const text = content.text || '';
  const clipped = text.length > 1500 ? `${text.slice(0, 1500)}...` : text;
  const imageNote = content.images && content.images.length > 0 ? `\n[${content.images.length} image(s) returned]` : '';
  return `${clipped}${imageNote}`;
}

/** Drops huge arrays and image blobs so the chat UI can show a tidy table. */
function compactForUi(value: any): any {
  if (Array.isArray(value)) return value.map(item => compactForUi(item));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, any> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key === 'interactiveElements' && Array.isArray(raw)) { out.interactiveElementCount = raw.length; continue; }
    if (key === 'htmlSnippet' && typeof raw === 'string') { out.htmlSnippetLength = raw.length; continue; }
    if (key === 'data' && typeof raw === 'string' && raw.length > 200) continue;
    out[key] = compactForUi(raw);
  }
  return out;
}

/** Small structured copy of a tool result for the expanded tool card table. */
function toolDetails(content: ToolResultContent): Record<string, any> {
  const details: Record<string, any> = {};
  const text = (content.text || '').trim();
  if (text) {
    let parsed: any = undefined;
    let failed = false;
    try { parsed = JSON.parse(text); } catch { failed = true; }
    if (!failed) {
      details.result = compactForUi(parsed);
    } else {
      // Screenshot results join several text blocks: the first line is JSON.
      const lines = text.split('\n');
      try { parsed = JSON.parse(lines[0]); } catch { parsed = undefined; }
      if (parsed !== undefined && parsed !== null && typeof parsed === 'object') {
        details.result = compactForUi(parsed);
        const rest = lines.slice(1).join(' ').trim();
        if (rest) details.note = rest.length > 300 ? `${rest.slice(0, 300)}...` : rest;
      } else {
        details.resultText = text.length > 600 ? `${text.slice(0, 600)}...` : text;
      }
    }
  }
  if (content.images && content.images.length > 0) details.imageCount = content.images.length;
  return details;
}

/** Calls one MCP tool and emits live start/end events for the chat UI. */
async function runToolCall(
  call: ToolCall,
  connection: McpConnection,
  runtime: ToolRuntime,
  hooks: RuntimeHooks,
  config: ProviderConfig
): Promise<ToolResultContent> {
  const id = call.id || `${call.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const args = call.arguments || {};
  hooks.status(`AI Tool: ${call.name}(${JSON.stringify(args)})`, 'action');
  hooks.onEvent?.({ type: 'tool_start', id, name: call.name, args });
  let ok = true;
  let content: ToolResultContent;
  try {
    const result = await connection.client.callTool({ name: call.name, arguments: args });
    content = toToolResultContent(result);
  } catch (error: any) {
    ok = false;
    hooks.log(`Tool ${call.name} failed: ${error?.message || error}`, 'error');
    content = { text: JSON.stringify({ error: error?.message || String(error) }) };
  }
  if (!config.sendScreenshots) content = { text: content.text };
  if (/^\s*\{\s*"error"\s*:/.test(content.text || '')) ok = false;
  hooks.onEvent?.({ type: 'tool_end', id, name: call.name, ok, summary: toolSummary(content), details: toolDetails(content) });
  return content;
}

/** One concrete attempt target: a provider config, one key, and one model. */
type RotationSlot = {
  provider: ModelProvider;
  config: ProviderConfig;
  key: string;
  model: string;
  label: string;
  keyLabel: string;
};

function buildRotationSlots(primary: ProviderConfig, extra: ProviderConfig[] = []): RotationSlot[] {
  const configs: ProviderConfig[] = [];
  const seenConfigs = new Set<string>();
  for (const config of [primary, ...extra]) {
    if (!config) continue;
    const signature = [
      config.provider,
      config.baseUrl,
      (config.apiKeys || []).join('\u0001'),
      config.model,
      (config.fallbackModels || []).join('\u0001')
    ].join('|').toLowerCase();
    if (seenConfigs.has(signature)) continue;
    seenConfigs.add(signature);
    configs.push(config);
  }

  // Count distinct providers so status lines show the provider only when it matters.
  const providerKeys = new Set(configs.map(config => `${config.provider}|${config.baseUrl}`.toLowerCase()));
  const multiProvider = providerKeys.size > 1;
  const slots: RotationSlot[] = [];

  for (const config of configs) {
    const provider = createProvider(protocolForProvider(config.provider));
    const keys = config.apiKeys.length > 0 ? config.apiKeys : [''];
    const models: string[] = [];
    for (const model of [config.model, ...config.fallbackModels]) {
      if (!model) continue;
      if (!models.some(existing => existing.toLowerCase() === model.toLowerCase())) models.push(model);
    }
    if (models.length === 0) continue;

    // Diverse order: the key cycles every step, and the model advances to the
    // next model not yet used with that key (never repeating the previous
    // model when another choice exists). Every key x model pair is visited
    // exactly once before the order repeats.
    const total = keys.length * models.length;
    const usedPairs = new Set<number>();
    let previousModelIndex = -1;
    for (let i = 0; i < total; i++) {
      const keyIndex = i % keys.length;
      let modelIndex = 0;
      for (let step = 1; step <= models.length; step++) {
        const candidate = (previousModelIndex + step + models.length) % models.length;
        if (!usedPairs.has(keyIndex * models.length + candidate)) {
          modelIndex = candidate;
          break;
        }
      }
      usedPairs.add(keyIndex * models.length + modelIndex);
      previousModelIndex = modelIndex;
      const model = models[modelIndex];
      const key = keys[keyIndex];
      const label = multiProvider ? `${config.provider} / ${model}` : model;
      slots.push({
        provider,
        config,
        key,
        model,
        label,
        keyLabel: keys.length > 1 ? ` (Key ${keyIndex + 1}/${keys.length})` : ''
      });
    }
  }
  return slots;
}

/**
 * Shared provider client. It rotates through every provider, key, and model
 * pair: each failed call moves to the next key and model, and after all pairs
 * of one provider fail it moves to the next provider. Every pair gets a turn
 * before a round repeats.
 */
export class ModelClient {
  private slots: RotationSlot[];
  private slotIndex = 0;
  private disabled = new Set<number>();

  constructor(
    config: ProviderConfig,
    providers: ProviderConfig[] | undefined,
    private getSettings: () => AgentSettings,
    private hooks: RuntimeHooks
  ) {
    this.slots = buildRotationSlots(config, providers || []);
  }

  private nextSlotIndex(tried: Set<number>): number {
    const total = this.slots.length;
    for (let offset = 0; offset < total; offset++) {
      const index = (this.slotIndex + offset) % total;
      if (!this.disabled.has(index) && !tried.has(index)) return index;
    }
    return -1;
  }

  describeSlot(index: number): string {
    const slot = this.slots[index];
    return `${slot.label}${slot.keyLabel}`;
  }

  async request(input: {
    system: string;
    messages: ChatMessage[];
    tools: any[];
    shouldContinue: () => boolean;
  }): Promise<ChatResponse | null> {
    const settings = this.getSettings();
    const total = this.slots.length;
    if (total === 0) return null;
    // maxRequestAttempts counts full rounds through every key, model, and provider.
    const maxRounds = Math.max(1, settings.maxRequestAttempts);
    let roundsDone = 0;
    let tried = new Set<number>();
    let lastStatus: number | undefined;
    let lastRetryAfter: number | undefined;

    while (input.shouldContinue() && roundsDone < maxRounds) {
      if (this.disabled.size >= total) {
        this.hooks.status('All configured keys, models, and providers rejected the request. Check the keys, model names, and tool support.', 'error');
        return null;
      }

      const index = this.nextSlotIndex(tried);
      if (index === -1) {
        roundsDone++;
        if (roundsDone >= maxRounds) break;
        this.hooks.status(
          `Tried every key, model, and provider (round ${roundsDone}/${maxRounds}). Retrying in a moment...`,
          'warn'
        );
        // Back off longer for rate limits / overload, honouring Retry-After.
        let delayMs = settings.retryDelaySeconds * 1000;
        if (lastStatus === 429 || lastStatus === 503) {
          delayMs = Math.max(delayMs, 5000, lastRetryAfter !== undefined ? lastRetryAfter * 1000 : 0);
        }
        if (delayMs > 0 && input.shouldContinue()) {
          await sleep(delayMs);
        }
        if (!input.shouldContinue()) break;
        tried = new Set();
        continue;
      }

      const slot = this.slots[index];
      this.slotIndex = (index + 1) % total;
      tried.add(index);
      this.hooks.status(`Querying ${slot.label}${slot.keyLabel}...`, 'info');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), settings.requestTimeoutSeconds * 1000);
      try {
        const response = await slot.provider.chat({
          system: input.system,
          messages: input.messages,
          tools: input.tools,
          apiKey: slot.key,
          model: slot.model,
          baseUrl: slot.config.baseUrl,
          temperature: slot.config.temperature,
          maxTokens: slot.config.maxTokens,
          signal: controller.signal
        });
        clearTimeout(timer);
        return response;
      } catch (error: any) {
        clearTimeout(timer);
        const message = controller.signal.aborted
          ? `Request timed out after ${settings.requestTimeoutSeconds}s`
          : (error?.message || String(error));
        const status: number | undefined = typeof error?.status === 'number' ? error.status : undefined;
        lastStatus = status;
        lastRetryAfter = typeof error?.retryAfterSeconds === 'number' ? error.retryAfterSeconds : undefined;
        this.hooks.status(
          `Model request failed (${slot.label}${slot.keyLabel}, round ${Math.min(roundsDone + 1, maxRounds)}/${maxRounds}): ${message}`,
          'warn'
        );

        // A 400-class error (not auth, missing model, or rate limit) means
        // this exact target is invalid. Skip it and try the next key/model/provider.
        const nonRetryable = status !== undefined && status >= 400 && status < 500 && status !== 401 && status !== 403 && status !== 404 && status !== 429;
        if (nonRetryable) {
          this.disabled.add(index);
          this.hooks.status(`Skipping ${slot.label}${slot.keyLabel}: the provider rejected this request.`, 'warn');
        }

        const nextIndex = this.nextSlotIndex(tried);
        if (nextIndex !== -1) {
          this.hooks.status(`Switching to ${this.describeSlot(nextIndex)}...`, 'warn');
        }
      }
    }
    return null;
  }
}

class SparxAgent {
  constructor(
    private runtime: ToolRuntime,
    private connection: McpConnection,
    private model: ModelClient,
    private config: ProviderConfig,
    private hooks: RuntimeHooks
  ) {}

  async solveCurrentQuestion(): Promise<void> {
    this.runtime.beginQuestion();
    const messages: ChatMessage[] = [{ role: 'user', content: buildInitialPrompt(this.runtime.previousMemory) }];
    const system = buildAutopilotSystemPrompt(this.runtime.autopilotInstructions);
    const keepGoing = () => this.hooks.isRunning() && this.runtime.mode === 'autopilot';
    this.hooks.log('Solving current question...', 'info');

    while (keepGoing() && !this.runtime.isDone) {
      const response = await this.model.request({
        system,
        messages,
        tools: this.connection.tools,
        shouldContinue: keepGoing
      });
      if (!response) {
        if (!keepGoing()) return;
        // Keep the same messages so the agent does not forget what it already did.
        this.hooks.status('Model unavailable after retries. Retrying with the same progress in 5s...', 'warn');
        await sleep(5000);
        continue;
      }
      if (!keepGoing()) return;

      messages.push({
        role: 'assistant',
        content: response.text || '',
        toolCalls: response.toolCalls,
        thoughtSignature: response.thoughtSignature
      });

      if (response.toolCalls.length === 0) {
        this.hooks.log(`Model responded with text: ${response.text}`, 'info');
        messages.push({ role: 'user', content: TASK_NUDGE_PROMPT });
        await sleep(1000);
        continue;
      }

      for (const call of response.toolCalls) {
        if (!keepGoing()) return;
        const content = await runToolCall(call, this.connection, this.runtime, this.hooks, this.config);
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
      }
    }
  }
}

/**
 * Live chat session. Keeps conversation history between user messages and lets
 * the model talk, use tools, or call set_mode to switch into autopilot.
 */
export class ChatSession {
  private messages: ChatMessage[] = [];
  private transcript: { role: 'user' | 'assistant'; text: string }[] = [];

  getHistory(): { role: 'user' | 'assistant'; text: string }[] {
    return this.transcript.map(entry => ({ ...entry }));
  }

  clear(): void {
    this.messages = [];
    this.transcript = [];
  }

  async sendUserMessage(options: ChatSendOptions, userText: string): Promise<{ mode: AgentMode }> {
    const { runtime, config, getSettings, hooks } = options;
    let connection: McpConnection;
    try {
      connection = await connectSparxMcp({ url: options.mcpUrl, handler: options.mcpHandler });
    } catch (error: any) {
      hooks.log(`Could not connect to MCP server: ${error?.message || error}`, 'error');
      return { mode: runtime.mode };
    }

    const model = new ModelClient(config, options.providers, getSettings, hooks);
    const system = buildChatSystemPrompt();
    const shouldContinue = () => hooks.isRunning() || runtime.mode === 'chat';
    this.messages.push({ role: 'user', content: userText });
    this.transcript.push({ role: 'user', text: userText });

    try {
      for (let step = 0; step < 16; step++) {
        if (runtime.mode !== 'chat') break;
        const response = await model.request({
          system,
          messages: this.messages,
          tools: connection.tools,
          shouldContinue
        });
        if (!response) {
          hooks.log('Model unavailable after retries.', 'warn');
          break;
        }
        if (runtime.mode !== 'chat') break;

        this.messages.push({
          role: 'assistant',
          content: response.text || '',
          toolCalls: response.toolCalls,
          thoughtSignature: response.thoughtSignature
        });
        if (response.text && response.text.trim()) {
          this.transcript.push({ role: 'assistant', text: response.text });
          hooks.onEvent?.({ type: 'chat_assistant', text: response.text });
        }
        if (response.toolCalls.length === 0) break;

        for (const call of response.toolCalls) {
          const content = await runToolCall(call, connection, runtime, hooks, config);
          this.messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
        }
        if (runtime.mode !== 'chat') break;
      }
    } finally {
      await connection.close();
      this.trimHistory();
    }
    return { mode: runtime.mode };
  }

  /** Keeps the last 4 user turns so chat history does not grow without limit. */
  private trimHistory(): void {
    const userIndices = this.messages
      .map((message, index) => (message.role === 'user' ? index : -1))
      .filter(index => index >= 0);
    if (userIndices.length > 4) {
      this.messages = this.messages.slice(userIndices[userIndices.length - 4]);
    }
    if (this.transcript.length > 60) {
      this.transcript = this.transcript.slice(-60);
    }
  }
}

/**
 * Connects to the hosted MCP server and runs the autopilot solve loop until
 * stopped or until the agent switches back to chat mode.
 */
export async function runAutomationLoop(options: RunAutomationOptions): Promise<void> {
  const { runtime, config, getSettings, hooks } = options;
  hooks.log(`Starting AI agent (${config.provider} / ${config.model}) via hosted MCP server...`, 'success');

  let connection: McpConnection;
  try {
    connection = await connectSparxMcp({ url: options.mcpUrl, handler: options.mcpHandler });
    hooks.log(`Connected to MCP server (${connection.tools.length} tools available).`, 'info');
  } catch (error: any) {
    hooks.log(`Could not connect to MCP server: ${error?.message || error}`, 'error');
    return;
  }

  if (runtime.mode !== 'autopilot') runtime.switchMode('autopilot');
  const model = new ModelClient(config, options.providers, getSettings, hooks);
  const agent = new SparxAgent(runtime, connection, model, config, hooks);
  try {
    while (hooks.isRunning() && runtime.mode === 'autopilot') {
      try {
        if (!runtime.pageAvailable()) {
          await sleep(2000);
          continue;
        }
        await agent.solveCurrentQuestion();
      } catch (error: any) {
        hooks.log(`Error during agent loop: ${error?.message || error}`, 'error');
      }
      await sleep(2000);
    }
  } finally {
    await connection.close();
    if (runtime.mode === 'autopilot') runtime.switchMode('chat');
    hooks.log('Automation loop stopped.', 'info');
  }
}
