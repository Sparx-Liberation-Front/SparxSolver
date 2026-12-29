import { ToolRuntime, type PageAdapter } from './engine/agent/runtime';
import { ChatSession, runAutomationLoop } from './engine/agent/agent';
import { createSparxMcpHandler } from './engine/mcp/server';
import { connectSparxMcp } from './engine/mcp/client';
import { listProviderModels } from './engine/models';
import { sparxPageEngine } from './engine/pageEngine';
import { exportBookworkHtml, exportBookworkMarkdown } from './engine/bookwork';
import {
  defaultAgentSettings,
  normalizeAgentSettings,
  normalizeProviderConfig,
  normalizeProviderPool,
  validateProviderConfig,
  type AgentSettings,
  type ProviderConfig
} from './engine/settings';
import type { AgentEvent, AgentMode } from './engine/types';

/**
 * Mobile entry point. Bundled into mobile_app/assets/sparx_engine_bridge.js and
 * injected into the Flutter WebView. It hosts the same Sparx MCP server in
 * memory, drives the shared page engine, and talks to the MCP server through
 * a real MCP client connection.
 */
(function () {
  if ((window as any).SparxEngineInjected) return;
  (window as any).SparxEngineInjected = true;

  function notifyFlutter(type: string, payload: any) {
    const bridge = (window as any).flutter_inappwebview;
    if (bridge && bridge.callHandler) {
      bridge.callHandler('SparxBridge', { type: type, payload: payload });
    }
  }

  // Stream console output to the Flutter logs page.
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;
  const formatArgs = (args: any[]) => args.map(arg => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' ');
  console.log = function (...args: any[]) {
    originalLog.apply(console, args);
    notifyFlutter('console', { text: formatArgs(args), level: 'info' });
  };
  console.warn = function (...args: any[]) {
    originalWarn.apply(console, args);
    notifyFlutter('console', { text: formatArgs(args), level: 'warn' });
  };
  console.error = function (...args: any[]) {
    originalError.apply(console, args);
    notifyFlutter('console', { text: formatArgs(args), level: 'error' });
  };

  const pageEngine = sparxPageEngine();
  const adapter: PageAdapter = {
    isAvailable: () => true,
    scan: async (selector) => pageEngine.scan(selector),
    click: (selector) => pageEngine.click(selector),
    fill: (selector, value) => pageEngine.fill(selector, value),
    evaluate: (script) => pageEngine.evaluate(script),
    capture: async () => null,
    readText: async () => document.body.innerText || ''
  };

  let automationRunning = false;
  let chatBusy = false;
  let agentSettings: AgentSettings = { ...defaultAgentSettings };
  let currentMode: AgentMode = 'chat';
  let currentStatus = { text: 'Idle', level: 'info' };
  let mcpTools: string[] = [];

  function emit(event: AgentEvent) {
    if (event.type === 'mode') currentMode = event.mode;
    if (event.type === 'status') currentStatus = { text: event.text, level: event.level };
    notifyFlutter('event', event);
  }

  const hooks = {
    status: (text: string, level: string = 'info') => {
      currentStatus = { text, level };
      notifyFlutter('event', { type: 'status', text, level } satisfies AgentEvent);
      notifyFlutter('status', { text, level });
    },
    log: (text: string, level: string = 'info') => {
      originalLog.call(console, `[Agent] ${text}`);
      notifyFlutter('event', { type: 'log', text, level } satisfies AgentEvent);
    },
    isRunning: () => automationRunning || chatBusy,
    onBookworksChanged: () => notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() }),
    onEvent: emit,
    onModeChange: (mode: AgentMode) => {
      currentMode = mode;
    }
  };

  const runtime = new ToolRuntime(adapter, () => agentSettings, hooks);
  const chatSession = new ChatSession();
  const mcpHandler = createSparxMcpHandler(runtime);

  function notifyState() {
    notifyFlutter('state', {
      mode: currentMode,
      running: automationRunning,
      chatBusy,
      status: currentStatus
    });
  }

  function readConfig(input: any): { config?: ProviderConfig; error?: string } {
    // Legacy mobile builds passed an array of Gemini keys.
    const providerInput = Array.isArray(input) ? { provider: 'gemini', apiKeys: input } : input;
    const config = normalizeProviderConfig(providerInput);
    const validationError = validateProviderConfig(config);
    if (validationError) return { error: validationError };
    return { config };
  }

  function buildProviders(input: any, config: ProviderConfig): ProviderConfig[] {
    return normalizeProviderPool(config, input?.providers);
  }

  function configure(input: any, settings?: Partial<AgentSettings>) {
    agentSettings = normalizeAgentSettings(settings || {}, agentSettings);
    const parsed = readConfig(input?.provider ?? input);
    if (parsed.error || !parsed.config) return { error: parsed.error || 'Invalid provider.' };
    return { config: parsed.config, providers: buildProviders(input, parsed.config) };
  }

  async function startAutopilotLoop(config: ProviderConfig, providers: ProviderConfig[], instructions?: string) {
    if (automationRunning) return;
    if (typeof instructions === 'string' && instructions.trim()) {
      runtime.autopilotInstructions = instructions.trim();
    }
    automationRunning = true;
    notifyState();
    hooks.log(`Starting AI agent (${config.provider} / ${config.model}) via hosted MCP server...`, 'success');
    try {
      await runAutomationLoop({
        runtime,
        config,
        providers,
        getSettings: () => agentSettings,
        hooks,
        mcpHandler
      });
    } catch (error: any) {
      hooks.log(`Engine error: ${error?.message || error}`, 'error');
    } finally {
      automationRunning = false;
      currentMode = runtime.mode;
      hooks.status('Idle', 'info');
      notifyState();
    }
  }

  function startAutopilot(input: any, settings?: Partial<AgentSettings>, instructions?: string): { ok: boolean; error?: string } {
    if (automationRunning) return { ok: true };
    const parsed = configure(input, settings);
    if (parsed.error || !parsed.config || !parsed.providers) return { ok: false, error: parsed.error };
    // Start the loop in the background; the Flutter side gets live events.
    void startAutopilotLoop(parsed.config, parsed.providers, instructions);
    return { ok: true };
  }

  // Probe the hosted MCP server once so the UI can show that it is ready.
  (async () => {
    try {
      const connection = await connectSparxMcp({ handler: mcpHandler });
      mcpTools = connection.tools.map(tool => tool.name);
      await connection.close();
      notifyFlutter('mcp_ready', { tools: mcpTools });
    } catch (error: any) {
      hooks.log(`MCP self-check failed: ${error?.message || error}`, 'error');
    }
  })();

  (window as any).SparxEngine = {
    // Legacy single-call autopilot entry point.
    startAutomation: async function (input: any, settings?: Partial<AgentSettings>) {
      const result = startAutopilot(input, settings);
      if (!result.ok) {
        hooks.log(result.error || 'Could not start autopilot.', 'error');
        return result;
      }
      return result;
    },

    startAutopilot: function (input: any, settings?: Partial<AgentSettings>, instructions?: string) {
      return startAutopilot(input, settings, instructions);
    },

    stopAutomation: function () {
      automationRunning = false;
      if (runtime.mode === 'autopilot') runtime.switchMode('chat');
      notifyState();
      return { ok: true };
    },

    stopAutopilot: function () {
      automationRunning = false;
      if (runtime.mode === 'autopilot') runtime.switchMode('chat');
      notifyState();
      return { ok: true };
    },

    sendChat: async function (input: any, settings?: Partial<AgentSettings>): Promise<{ ok: boolean; mode?: AgentMode; error?: string }> {
      let ok = false;
      let errorText: string | undefined;
      if (automationRunning) {
        errorText = 'Autopilot is running. Stop it before sending a chat message.';
        notifyFlutter('chat_done', { ok: false, error: errorText, mode: currentMode });
        return { ok: false, error: errorText };
      }
      if (chatBusy) {
        errorText = 'The agent is still replying. Wait for the reply first.';
        notifyFlutter('chat_done', { ok: false, error: errorText, mode: currentMode });
        return { ok: false, error: errorText };
      }
      const message = String(input?.message ?? '').trim();
      if (!message) {
        errorText = 'Message is empty.';
        notifyFlutter('chat_done', { ok: false, error: errorText, mode: currentMode });
        return { ok: false, error: errorText };
      }
      const parsed = configure(input, settings);
      if (parsed.error || !parsed.config || !parsed.providers) {
        errorText = parsed.error || 'Invalid provider.';
        notifyFlutter('chat_done', { ok: false, error: errorText, mode: currentMode });
        return { ok: false, error: errorText };
      }

      chatBusy = true;
      notifyState();
      notifyFlutter('event', { type: 'chat_user', text: message } satisfies AgentEvent);
      try {
        const result = await chatSession.sendUserMessage({
          runtime,
          config: parsed.config,
          providers: parsed.providers,
          getSettings: () => agentSettings,
          hooks,
          mcpHandler
        }, message);
        ok = true;
        // The model may have called set_mode('autopilot') during the chat turn.
        if (runtime.mode === 'autopilot' && !automationRunning) {
          void startAutopilotLoop(parsed.config, parsed.providers);
        }
        return { ok: true, mode: result.mode };
      } catch (error: any) {
        errorText = error?.message || String(error);
        hooks.log(`Chat error: ${errorText}`, 'error');
        return { ok: false, error: errorText };
      } finally {
        chatBusy = false;
        notifyState();
        notifyFlutter('chat_done', { ok, error: errorText, mode: currentMode });
      }
    },

    resetChat: function () {
      if (chatBusy) return { ok: false, error: 'The agent is still replying.' };
      chatSession.clear();
      notifyFlutter('event', { type: 'chat_reset' } satisfies AgentEvent);
      return { ok: true };
    },

    getChatHistory: function () {
      return { messages: chatSession.getHistory(), mode: currentMode, running: automationRunning, chatBusy };
    },

    getState: function () {
      return {
        mode: currentMode,
        running: automationRunning,
        chatBusy,
        status: currentStatus,
        mcpTools
      };
    },

    listModels: async function (provider: string, baseUrl: string, apiKey: string, requestId?: number) {
      try {
        const result = await listProviderModels(provider as any, baseUrl, apiKey);
        notifyFlutter('models_result', { requestId, provider, result });
        return result;
      } catch (error: any) {
        const result = { models: [], source: 'curated', error: error?.message || String(error) };
        notifyFlutter('models_result', { requestId, provider, result });
        return result;
      }
    },

    exportBookworkMarkdown: function () {
      return exportBookworkMarkdown(runtime.bookworks.list());
    },

    exportBookworkHtml: function () {
      return exportBookworkHtml(runtime.bookworks.list());
    },

    getBookworks: function () {
      notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() });
      return runtime.bookworks.list();
    },

    setBookworks: function (entries: any[]) {
      runtime.bookworks.setAll(entries || []);
      notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() });
    },

    deleteBookwork: function (code: string) {
      runtime.bookworks.deleteOne(code);
      notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() });
    },

    clearBookworks: function () {
      runtime.bookworks.clear();
      notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() });
    },

    updateBookworkInfo: function (code: string, info: string) {
      const entry = runtime.bookworks.find(code);
      if (entry) entry.info = String(info || '');
      notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() });
    }
  };

  notifyFlutter('boot', { ready: true, state: { mode: currentMode, running: automationRunning, chatBusy, status: currentStatus } });
})();
