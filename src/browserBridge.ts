import { ToolRuntime, type PageAdapter } from './engine/agent/runtime';
import { runAutomationLoop } from './engine/agent/agent';
import { createSparxMcpHandler } from './engine/mcp/server';
import { sparxPageEngine } from './engine/pageEngine';
import {
  defaultAgentSettings,
  normalizeAgentSettings,
  normalizeProviderConfig,
  normalizeProviderPool,
  validateProviderConfig,
  type AgentSettings
} from './engine/settings';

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

  // Stream console output to the Flutter log drawer.
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;
  const formatArgs = (args: any[]) => args.map(arg => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' ');
  console.log = function (...args: any[]) {
    originalLog.apply(console, args);
    notifyFlutter('log', { text: `[JS] ${formatArgs(args)}`, level: 'info' });
  };
  console.warn = function (...args: any[]) {
    originalWarn.apply(console, args);
    notifyFlutter('log', { text: `[JS WARN] ${formatArgs(args)}`, level: 'warn' });
  };
  console.error = function (...args: any[]) {
    originalError.apply(console, args);
    notifyFlutter('log', { text: `[JS ERR] ${formatArgs(args)}`, level: 'error' });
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
  let agentSettings: AgentSettings = { ...defaultAgentSettings };

  const hooks = {
    status: (text: string, level: string = 'info') => notifyFlutter('status', { text, level }),
    log: (text: string, level: string = 'info') => {
      if (level === 'error') console.error(`[Agent] ${text}`);
      else if (level === 'warn') console.warn(`[Agent] ${text}`);
      else console.log(`[Agent] ${text}`);
    },
    isRunning: () => automationRunning,
    onBookworksChanged: () => notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() })
  };

  const runtime = new ToolRuntime(adapter, () => agentSettings, hooks);
  const mcpHandler = createSparxMcpHandler(runtime);

  function notifyBookworks() {
    notifyFlutter('bookwork_sync', { bookworks: runtime.bookworks.list() });
  }

  (window as any).SparxEngine = {
    startAutomation: async function (input: any, settings?: Partial<AgentSettings>) {
      if (automationRunning) return;

      // Legacy mobile builds passed an array of Gemini keys.
      const providerInput = Array.isArray(input) ? { provider: 'gemini', apiKeys: input } : input;
      const config = normalizeProviderConfig(providerInput);
      const validationError = validateProviderConfig(config);
      if (validationError) {
        notifyFlutter('status', { text: validationError, level: 'warn' });
        hooks.log(validationError, 'error');
        return;
      }

      agentSettings = normalizeAgentSettings(settings || {}, agentSettings);
      const providers = normalizeProviderPool(config, (input as any)?.providers);
      automationRunning = true;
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
        hooks.status('Idle', 'info');
      }
    },

    stopAutomation: function () {
      automationRunning = false;
      notifyFlutter('log', { text: 'Automation stopped.', level: 'warn' });
    },

    getBookworks: function () {
      notifyBookworks();
      return runtime.bookworks.list();
    },

    setBookworks: function (entries: any[]) {
      runtime.bookworks.setAll(entries);
      notifyBookworks();
    },

    deleteBookwork: function (code: string) {
      runtime.bookworks.deleteOne(code);
      notifyBookworks();
    },

    clearBookworks: function () {
      runtime.bookworks.clear();
      notifyBookworks();
    },

    updateBookworkInfo: function (code: string, info: string) {
      const entry = runtime.bookworks.find(code);
      if (entry) entry.info = String(info || '');
      notifyBookworks();
    }
  };
})();
