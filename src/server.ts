import express from 'express';
import path from 'path';
import fs from 'fs';
import { promises as fsPromises } from 'fs';
import cors from 'cors';
import type { BrowserContext } from 'playwright';
import { toNodeHandler, localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import { PlaywrightPageAdapter } from './desktop/playwrightAdapter';
import { ToolRuntime, type RuntimeHooks } from './engine/agent/runtime';
import { runAutomationLoop, ChatSession } from './engine/agent/agent';
import { createSparxMcpHandler } from './engine/mcp/server';
import { exportBookworkHtml, exportBookworkMarkdown } from './engine/bookwork';
import type { AgentEvent } from './engine/types';
import { listProviderModels } from './engine/models';
import { getDataDir } from './paths';
import {
  defaultAgentSettings,
  isProviderId,
  normalizeAgentSettings,
  normalizeProviderConfig,
  normalizeProviderPool,
  providerPresets,
  validateProviderConfig,
  type AgentSettings,
  type ProviderConfig
} from './engine/settings';

const PORT = Number(process.env.PORT) || 3000;
const MCP_URL = `http://127.0.0.1:${PORT}/mcp`;

const app = express();
app.use(cors());
app.use(express.json());

const serverDir = path.resolve(process.cwd(), 'server');
const fallbackServerDir = path.resolve(__dirname, '../server');
app.use(express.static(serverDir));
if (serverDir !== fallbackServerDir) {
  app.use(express.static(fallbackServerDir));
}

// Serve the bundled KaTeX assets to the local app page.
const katexDirs = [
  path.resolve(process.cwd(), 'extension/public/katex'),
  path.resolve(__dirname, '../extension/public/katex')
];
for (const dir of katexDirs) {
  if (fs.existsSync(dir)) {
    app.use('/katex', express.static(dir));
    break;
  }
}

app.get('/', (req, res) => {
  const indexFile = path.join(serverDir, 'index.html');
  if (fs.existsSync(indexFile)) {
    res.sendFile(indexFile);
  } else {
    res.sendFile(path.join(fallbackServerDir, 'index.html'));
  }
});

let browserContext: BrowserContext | null = null;
let automationRunning = false;
let chatBusy = false;
let agentSettings: AgentSettings = { ...defaultAgentSettings };
let currentStatus = { text: 'Idle', level: 'info' };
let currentConfig: ProviderConfig | null = null;
let currentProviders: ProviderConfig[] = [];

// Live event bus for the chat UIs (extension side panel and server page).
type StampedEvent = AgentEvent & { seq: number };
const eventBuffer: StampedEvent[] = [];
const sseClients = new Set<express.Response>();
let eventSeq = 0;

function emit(event: AgentEvent) {
  const stamped: StampedEvent = { ...event, seq: ++eventSeq };
  eventBuffer.push(stamped);
  if (eventBuffer.length > 500) eventBuffer.shift();
  const payload = `id: ${stamped.seq}\ndata: ${JSON.stringify(stamped)}\n\n`;
  for (const client of sseClients) {
    try { client.write(payload); } catch (e) { sseClients.delete(client); }
  }
}

export function setContext(context: BrowserContext) {
  browserContext = context;
}

function updateStatus(text: string, level: string = 'info') {
  currentStatus = { text, level };
  console.log(`[Status] ${text}`);
}

const runtimeHooks: RuntimeHooks = {
  status: (text, level = 'info') => {
    updateStatus(text, level);
    emit({ type: 'status', text, level });
  },
  log: (text, level = 'info') => {
    if (level === 'error' || level === 'warn') console.warn(`[Agent] ${text}`);
    else console.log(`[Agent] ${text}`);
    emit({ type: 'log', text, level });
  },
  isRunning: () => automationRunning || chatBusy,
  onEvent: emit,
  onModeChange: mode => {
    if (mode === 'chat') {
      automationRunning = false;
      updateStatus('Idle', 'info');
    } else {
      updateStatus('Autopilot running', 'action');
    }
  }
};

const pageAdapter = new PlaywrightPageAdapter(() => browserContext);
const runtime = new ToolRuntime(pageAdapter, () => agentSettings, runtimeHooks);
const chatSession = new ChatSession();
const mcpHandler = createSparxMcpHandler(runtime);
const nodeMcpHandler = toNodeHandler(mcpHandler, { onerror: error => console.error('[MCP]', error) });
const validateMcpHost = localhostHostValidation();
const validateMcpOrigin = localhostOriginValidation();

// The app hosts the Sparx MCP server itself. External MCP clients can also
// connect to this endpoint; the built-in agent connects to it over loopback.
app.all('/mcp', (req, res) => {
  if (!validateMcpHost(req as any, res as any)) return;
  if (!validateMcpOrigin(req as any, res as any)) return;
  void nodeMcpHandler(req as any, res as any, req.body);
});

function startAutopilot(config: ProviderConfig, instructions?: string, providers?: ProviderConfig[]): boolean {
  if (automationRunning) return false;
  currentConfig = config;
  currentProviders = providers && providers.length > 0 ? providers : [config];
  if (typeof instructions === 'string' && instructions.trim()) {
    runtime.autopilotInstructions = instructions.trim();
  }
  const poolNote = currentProviders.length > 1 ? ` (rotation pool: ${currentProviders.length} providers)` : '';
  console.log(`[Server] Starting autopilot with ${config.provider} / ${config.model}${poolNote}...`);
  automationRunning = true;
  runAutomationLoop({
    runtime,
    config,
    providers: currentProviders,
    getSettings: () => agentSettings,
    hooks: runtimeHooks,
    mcpUrl: MCP_URL
  })
    .catch(error => console.error('[Server] Automation loop error:', error))
    .finally(() => { automationRunning = false; });
  return true;
}

app.post('/start', (req, res) => {
  console.log('[Server] Received /start POST request.');
  if (chatBusy) {
    res.status(409).send('The agent is still replying in chat. Wait for the reply first.');
    return;
  }
  const config = normalizeProviderConfig(req.body?.provider ?? req.body);
  agentSettings = normalizeAgentSettings(req.body?.settings || {}, agentSettings);

  const validationError = validateProviderConfig(config);
  if (validationError) {
    console.log(`[Server] Invalid provider config: ${validationError}`);
    res.status(400).send(validationError);
    return;
  }

  if (automationRunning) {
    console.log('[Server] Automation is already running.');
    res.send('Already running');
    return;
  }

  const providers = normalizeProviderPool(config, req.body?.providers);
  const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions : undefined;
  startAutopilot(config, instructions, providers);
  res.send('Started');
});

app.get('/stop', (req, res) => {
  console.log('[Server] Received /stop request.');
  automationRunning = false;
  if (runtime.mode === 'autopilot') runtime.switchMode('chat');
  res.send('Stopped');
});

app.post('/chat', async (req, res) => {
  if (automationRunning) {
    res.status(409).json({ error: 'Autopilot is running. Switch to chat or stop autopilot first.' });
    return;
  }
  if (chatBusy) {
    res.status(409).json({ error: 'The agent is still replying. Wait for the reply first.' });
    return;
  }
  const message = String(req.body?.message ?? '').trim();
  if (!message) {
    res.status(400).json({ error: 'Message is empty.' });
    return;
  }
  const config = normalizeProviderConfig(req.body?.provider ?? currentConfig ?? {});
  agentSettings = normalizeAgentSettings(req.body?.settings || {}, agentSettings);
  const validationError = validateProviderConfig(config);
  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }
  const providers = normalizeProviderPool(config, req.body?.providers);
  currentConfig = config;
  currentProviders = providers;

  chatBusy = true;
  emit({ type: 'chat_user', text: message });
  try {
    const result = await chatSession.sendUserMessage({
      runtime,
      config,
      providers,
      getSettings: () => agentSettings,
      hooks: runtimeHooks,
      mcpUrl: MCP_URL
    }, message);
    res.json({ ok: true, mode: result.mode });
  } catch (error: any) {
    console.error('[Server] Chat error:', error);
    res.status(500).json({ error: error?.message || String(error) });
  } finally {
    chatBusy = false;
  }

  // The model may have called set_mode('autopilot') during the chat turn.
  if (runtime.mode === 'autopilot' && !automationRunning) {
    startAutopilot(config, undefined, currentProviders);
  }
});

app.get('/chat/history', (req, res) => {
  res.json({
    messages: chatSession.getHistory(),
    mode: runtime.mode,
    running: automationRunning,
    chatBusy,
    instructions: runtime.autopilotInstructions || undefined
  });
});

app.post('/chat/reset', (req, res) => {
  if (chatBusy) {
    res.status(409).json({ error: 'The agent is still replying.' });
    return;
  }
  chatSession.clear();
  emit({ type: 'chat_reset' });
  res.json({ ok: true });
});

app.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const sinceRaw = Number(req.query.since ?? req.headers['last-event-id']);
  if (Number.isFinite(sinceRaw) && sinceRaw > 0) {
    for (const event of eventBuffer) {
      if (event.seq > sinceRaw) res.write(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
    }
  }
  sseClients.add(res);
  const heartbeat = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (e) {}
  }, 15000);
  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.get('/settings', (req, res) => {
  res.json({ settings: agentSettings });
});

app.get('/models', async (req, res) => {
  const providerRaw = String(req.query.provider || 'gemini');
  const provider = isProviderId(providerRaw) ? providerRaw : 'gemini';
  const preset = providerPresets[provider];
  const baseUrl = typeof req.query.baseUrl === 'string' && req.query.baseUrl.trim()
    ? req.query.baseUrl.trim()
    : preset.baseUrl;
  const apiKey = typeof req.query.apiKey === 'string' ? req.query.apiKey.trim() : '';
  try {
    const result = await listProviderModels(provider, baseUrl, apiKey);
    res.json(result);
  } catch (error: any) {
    console.error('[Server] Model list error:', error);
    res.status(500).json({ error: error?.message || String(error), models: [], source: 'curated' });
  }
});

app.post('/settings', (req, res) => {
  agentSettings = normalizeAgentSettings(req.body || {}, agentSettings);
  console.log('[Server] AI settings updated:', agentSettings);
  res.json({ settings: agentSettings });
});

app.get('/status', (req, res) => {
  res.json({
    running: automationRunning,
    chatBusy,
    mode: runtime.mode,
    status: currentStatus,
    hasProvider: currentConfig !== null,
    mcpEndpoint: `/mcp`
  });
});

app.get('/bookwork', (req, res) => {
  res.json({ bookworks: runtime.bookworks.list() });
});

app.post('/bookwork', (req, res) => {
  if (Array.isArray(req.body?.bookworks)) {
    runtime.bookworks.mergeIncoming(req.body.bookworks);
    console.log(`[Server] Bookwork store updated via POST. Total entries: ${runtime.bookworks.list().length}`);
  }
  res.json({ bookworks: runtime.bookworks.list() });
});

app.delete('/bookwork', (req, res) => {
  runtime.bookworks.clear();
  console.log('[Server] Bookwork store cleared.');
  res.json({ status: 'cleared_all' });
});

app.delete('/bookwork/:code', (req, res) => {
  runtime.bookworks.deleteOne(req.params.code);
  console.log(`[Server] Bookwork code "${req.params.code}" deleted. Remaining: ${runtime.bookworks.list().length}`);
  res.json({ status: 'cleared_single', code: req.params.code });
});

app.post('/bookwork/:code/info', (req, res) => {
  const entry = runtime.bookworks.find(req.params.code);
  if (!entry) {
    res.status(404).json({ error: 'Bookwork not found.' });
    return;
  }
  entry.info = String(req.body?.info ?? '');
  res.json({ bookworks: runtime.bookworks.list() });
});

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function exportTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '');
}

async function saveBookworkExport(filename: string, content: string): Promise<string> {
  const downloadsDir = path.join(getDataDir(), 'Downloads');
  await fsPromises.mkdir(downloadsDir, { recursive: true });
  const outputPath = path.join(downloadsDir, filename);
  await fsPromises.writeFile(outputPath, content, 'utf8');
  return outputPath;
}

function exportConfirmation(filename: string, outputPath: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Bookwork export saved</title><style>body{font-family:system-ui,sans-serif;max-width:680px;margin:48px auto;padding:0 24px;color:#172033}code{display:block;padding:12px;background:#eef2f7;border-radius:6px;word-break:break-all}</style></head><body><h1>Export saved</h1><p><strong>${escapeHtml(filename)}</strong> was written to your Downloads folder.</p><code>${escapeHtml(outputPath)}</code><p>You can close this tab.</p></body></html>`;
}

app.get('/bookwork/export/markdown', async (req, res) => {
  try {
    const filename = `sparx-bookwork-${exportTimestamp()}.md`;
    const outputPath = await saveBookworkExport(filename, exportBookworkMarkdown(runtime.bookworks.list()));
    res.type('text/html').send(exportConfirmation(filename, outputPath));
  } catch (error) {
    console.error('[Server] Markdown export failed:', error);
    res.status(500).send('Could not save the Markdown export.');
  }
});

app.get('/bookwork/export/html', async (req, res) => {
  try {
    const filename = `sparx-bookwork-${exportTimestamp()}.html`;
    const outputPath = await saveBookworkExport(filename, exportBookworkHtml(runtime.bookworks.list()));
    res.type('text/html').send(exportConfirmation(filename, outputPath));
  } catch (error) {
    console.error('[Server] HTML export failed:', error);
    res.status(500).send('Could not save the HTML export.');
  }
});

const exportDirectory = path.join(getDataDir(), 'Downloads');
fsPromises.mkdir(exportDirectory, { recursive: true })
  .then(() => console.log(`[Server] Bookwork exports will be saved to: ${exportDirectory}`))
  .catch(error => console.error('[Server] Could not create the Downloads directory:', error));

app.listen(PORT, () => {
  console.log(`Running at http://localhost:${PORT}`);
  console.log(`[MCP] Sparx MCP server hosted at ${MCP_URL}`);
});
