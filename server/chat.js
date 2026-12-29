// Keep these presets in sync with src/engine/settings.ts
const PROVIDER_PRESETS = {
  gemini: { label: "Google Gemini", defaultModel: "gemini-4-hydrogen", baseUrl: "https://generativelanguage.googleapis.com/v1beta", requiresKey: true, keyPlaceholder: "AIza... (one key per line)" },
  openai: { label: "OpenAI", defaultModel: "gpt-6.2-sol", baseUrl: "https://api.openai.com/v1", requiresKey: true, keyPlaceholder: "sk-... (one key per line)" },
  anthropic: { label: "Anthropic Claude", defaultModel: "claude-sonnet-5-6", baseUrl: "https://api.anthropic.com/v1", requiresKey: true, keyPlaceholder: "sk-ant-... (one key per line)" },
  openrouter: { label: "OpenRouter", defaultModel: "openrouter/free", baseUrl: "https://openrouter.ai/api/v1", requiresKey: true, keyPlaceholder: "sk-or-... (one key per line)" },
  groq: { label: "Groq", defaultModel: "llama-3.3-70b-versatile", baseUrl: "https://api.groq.com/openai/v1", requiresKey: true, keyPlaceholder: "gsk_... (one key per line)" },
  mistral: { label: "Mistral AI", defaultModel: "mistral-large-latest", baseUrl: "https://api.mistral.ai/v1", requiresKey: true, keyPlaceholder: "API key (one per line)" },
  deepseek: { label: "DeepSeek", defaultModel: "deepseek-flash", baseUrl: "https://api.deepseek.com", requiresKey: true, keyPlaceholder: "sk-... (one key per line)" },
  ollama: { label: "Ollama (local)", defaultModel: "qwen3", baseUrl: "http://localhost:11434/v1", requiresKey: false, keyPlaceholder: "Not needed for Ollama" },
  custom: { label: "Custom (OpenAI-compatible)", defaultModel: "", baseUrl: "", requiresKey: false, keyPlaceholder: "API key (if required)" }
};

const defaultSettings = {
  minDelaySeconds: 30,
  maxDelaySeconds: 180,
  requestTimeoutSeconds: 60,
  retryDelaySeconds: 2,
  maxRequestAttempts: 3,
  debugMode: false
};
const numericSettingKeys = ["minDelaySeconds", "maxDelaySeconds", "requestTimeoutSeconds", "retryDelaySeconds", "maxRequestAttempts"];

const apiKeysEl = document.getElementById("apiKeys");
const toggleKeys = document.getElementById("toggleKeys");
const providerEl = document.getElementById("provider");
const modelEl = document.getElementById("model");
const baseUrlEl = document.getElementById("baseUrl");
const sendScreenshotsEl = document.getElementById("sendScreenshots");
const debugModeEl = document.getElementById("debugMode");
const statusIndicator = document.getElementById("statusIndicator");
const chatLogEl = document.getElementById("chatLog");
const typingEl = document.getElementById("typingIndicator");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const sendChatBtn = document.getElementById("sendChat");
const modeChatBtn = document.getElementById("modeChat");
const modeAutoBtn = document.getElementById("modeAuto");
const resetChatBtn = document.getElementById("resetChat");
const bookworkEl = document.getElementById("bookwork");
const linkedProvidersEl = document.getElementById("linkedProviders");
const modelsStatusEl = document.getElementById("modelsStatus");
const modelListEl = document.getElementById("modelList");
const modelSearchEl = document.getElementById("modelSearch");
const modelPriceFilterEl = document.getElementById("modelPriceFilter");
const loadModelsBtn = document.getElementById("loadModels");

let currentMode = "chat";
let automationRunning = false;
let sending = false;
const toolCards = new Map();

const PROVIDER_SHORT_LABELS = {
  gemini: "Gemini", openai: "OpenAI", anthropic: "Claude", openrouter: "OpenRouter",
  groq: "Groq", mistral: "Mistral", deepseek: "DeepSeek", ollama: "Ollama", custom: "Custom"
};
const PROFILE_STORAGE_KEY = "sparxProviderProfiles";

let providerProfiles = {};
let selectedModels = [];
let availableModels = [];
let modelsRequestSeq = 0;

Object.entries(PROVIDER_PRESETS).forEach(([id, preset]) => {
  const option = document.createElement("option");
  option.value = id;
  option.textContent = preset.label;
  providerEl.appendChild(option);
});
let activeProviderId = providerEl.value;

function currentPreset() {
  return PROVIDER_PRESETS[activeProviderId] || PROVIDER_PRESETS.gemini;
}

function applyProviderUi() {
  const preset = currentPreset();
  modelEl.placeholder = preset.defaultModel || "Model name";
  baseUrlEl.placeholder = preset.baseUrl || "https://example.com/v1";
  apiKeysEl.placeholder = preset.keyPlaceholder;
}

function firstApiKey() {
  return apiKeysEl.value.split("\n").map(key => key.trim()).filter(Boolean)[0] || "";
}

function getProviderConfigFromForm() {
  const model = modelEl.value.trim() || selectedModels[0] || "";
  return {
    provider: activeProviderId,
    model,
    baseUrl: baseUrlEl.value.trim(),
    apiKeys: apiKeysEl.value.split("\n").map(key => key.trim()).filter(Boolean),
    sendScreenshots: sendScreenshotsEl.checked,
    fallbackModels: selectedModels.filter(id => id && id !== model)
  };
}

function parseKeyList(raw) {
  return String(raw || "").split(/[\r\n,]+/).map(key => key.trim()).filter(Boolean);
}

function profileToProviderConfig(id) {
  const preset = PROVIDER_PRESETS[id];
  const profile = providerProfiles[id];
  if (!preset || !profile) return null;
  const apiKeys = parseKeyList(profile.apiKeys);
  if (preset.requiresKey && apiKeys.length === 0) return null;
  const baseUrl = (profile.baseUrl || preset.baseUrl || "").trim();
  if (!baseUrl) return null;
  const selected = Array.isArray(profile.selectedModels) ? profile.selectedModels.filter(Boolean) : [];
  const model = (profile.model || selected[0] || preset.defaultModel || "").trim();
  if (!model) return null;
  return {
    provider: id,
    model,
    baseUrl,
    apiKeys,
    sendScreenshots: profile.sendScreenshots !== false,
    fallbackModels: selected.filter(entry => entry && entry !== model)
  };
}

// Rotation pool: the active provider first, then every other saved provider
// that has a key, base URL, and model. The agent tries every key/model pair of
// each provider and moves to the next provider when all of them fail.
function getAllProviderConfigs() {
  const active = getProviderConfigFromForm();
  const list = [active];
  const seen = new Set([`${active.provider}|${active.baseUrl}|${active.model}|${active.apiKeys.join("\u0001")}`]);
  Object.keys(PROVIDER_PRESETS).forEach(id => {
    if (id === activeProviderId) return;
    const config = profileToProviderConfig(id);
    if (!config) return;
    const signature = `${config.provider}|${config.baseUrl}|${config.model}|${config.apiKeys.join("\u0001")}`;
    if (seen.has(signature)) return;
    seen.add(signature);
    list.push(config);
  });
  return list;
}

function validateProviderForm() {
  const config = getProviderConfigFromForm();
  const preset = currentPreset();
  if (!config.model) return "Please tick or enter a model name first.";
  if (!config.baseUrl) return "Please enter the provider base URL first.";
  if (preset.requiresKey && config.apiKeys.length === 0) return `Please enter at least one API key for ${preset.label} first.`;
  return null;
}

function readProfiles() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeProfiles() {
  try { localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(providerProfiles)); } catch (e) {}
}

function saveProfileFor(id) {
  if (!id || !PROVIDER_PRESETS[id]) return;
  providerProfiles[id] = {
    apiKeys: apiKeysEl.value,
    model: modelEl.value.trim(),
    baseUrl: baseUrlEl.value.trim(),
    selectedModels: selectedModels.slice(),
    sendScreenshots: sendScreenshotsEl.checked
  };
  writeProfiles();
  renderLinkedProviders();
}

function saveCurrentProfile() {
  saveProfileFor(activeProviderId);
}

function loadProfileFor(id) {
  const preset = PROVIDER_PRESETS[id] || PROVIDER_PRESETS.gemini;
  const profile = providerProfiles[id];
  if (profile) {
    apiKeysEl.value = profile.apiKeys || "";
    modelEl.value = profile.model || preset.defaultModel || "";
    baseUrlEl.value = profile.baseUrl || preset.baseUrl || "";
    selectedModels = Array.isArray(profile.selectedModels) && profile.selectedModels.length > 0
      ? profile.selectedModels.slice()
      : (profile.model ? [profile.model] : (preset.defaultModel ? [preset.defaultModel] : []));
    sendScreenshotsEl.checked = profile.sendScreenshots !== false;
  } else {
    apiKeysEl.value = "";
    modelEl.value = preset.defaultModel || "";
    baseUrlEl.value = preset.baseUrl || "";
    selectedModels = preset.defaultModel ? [preset.defaultModel] : [];
    sendScreenshotsEl.checked = true;
  }
  applyProviderUi();
  renderModelList();
}

function renderLinkedProviders() {
  const ids = Object.keys(PROVIDER_PRESETS).filter(id => {
    const profile = providerProfiles[id];
    return profile && ((profile.apiKeys || "").trim().length > 0 || (profile.model || "").trim().length > 0);
  });
  if (ids.length === 0) {
    linkedProvidersEl.innerHTML = "";
    return;
  }
  linkedProvidersEl.innerHTML = `<span class="settings-help" style="width:100%;margin:0 0 2px;">Saved providers (click to switch):</span>` +
    ids.map(id => `<button type="button" class="provider-chip ${id === activeProviderId ? "active" : ""}" data-provider="${id}">${escapeHtml(PROVIDER_SHORT_LABELS[id] || PROVIDER_PRESETS[id].label)}</button>`).join("");
  linkedProvidersEl.querySelectorAll(".provider-chip").forEach(btn => {
    btn.onclick = () => switchProvider(btn.dataset.provider);
  });
}

function rememberActiveProvider() {
  try { localStorage.setItem("sparxActiveProvider", activeProviderId); } catch (e) {}
}

function switchProvider(id) {
  if (!PROVIDER_PRESETS[id] || id === activeProviderId) return;
  saveProfileFor(activeProviderId);
  providerEl.value = id;
  activeProviderId = id;
  rememberActiveProvider();
  loadProfileFor(id);
  refreshModels();
}

providerEl.onchange = () => {
  if (providerEl.value === activeProviderId) return;
  saveProfileFor(activeProviderId);
  activeProviderId = providerEl.value;
  rememberActiveProvider();
  loadProfileFor(activeProviderId);
  refreshModels();
};

function badgeClass(tag) {
  if (tag === "Good for Sparx") return "badge-good";
  if (tag === "Not ideal" || tag === "No tools") return "badge-bad";
  if (tag === "Uses lots of quota" || tag === "Medium quota use") return "badge-warn";
  if (tag === "Powerful") return "badge-power";
  if (tag === "Vision") return "badge-vision";
  if (tag === "Free") return "badge-free";
  return "";
}

function renderModelList() {
  const query = (modelSearchEl.value || "").trim().toLowerCase();
  const priceFilter = modelPriceFilterEl ? modelPriceFilterEl.value : "all";
  const known = new Set(availableModels.map(model => model.id));
  const list = availableModels.slice();
  selectedModels.forEach(id => {
    if (!known.has(id)) {
      const isOpenRouterFree = id.toLowerCase() === "openrouter/free";
      list.unshift({
        id,
        name: isOpenRouterFree ? "OpenRouter Free" : id,
        free: isOpenRouterFree || id.toLowerCase().endsWith(":free"),
        tags: isOpenRouterFree ? ["Free", "Good for Sparx"] : ["Custom"],
        note: isOpenRouterFree ? "OpenRouter automatic free router: picks an available free model." : "Custom model id typed by hand.",
        power: "medium",
        quota: "medium"
      });
    }
  });
  const filtered = list.filter(model => {
    if (priceFilter === "free" && !model.free) return false;
    if (priceFilter === "paid" && model.free) return false;
    if (!query) return true;
    const haystack = `${model.id} ${model.name} ${(model.tags || []).join(" ")} ${model.note || ""}`.toLowerCase();
    return haystack.includes(query);
  });
  if (filtered.length === 0) {
    modelListEl.innerHTML = `<div class="settings-help" style="padding:8px;">No models match these filters. Press Refresh or change the filter.</div>`;
    return;
  }
  const scrollTop = modelListEl.scrollTop;
  modelListEl.innerHTML = filtered.map(model => {
    const checked = selectedModels.includes(model.id);
    const primary = selectedModels[0] === model.id;
    return `<label class="model-row ${checked ? "is-checked" : ""} ${primary ? "is-primary" : ""}">
      <input type="checkbox" data-model-id="${escapeHtml(model.id)}" ${checked ? "checked" : ""}>
      <span class="model-info">
        <span class="model-title">${escapeHtml(model.name)} ${primary ? '<span class="badge badge-primary">Primary</span>' : ""}</span>
        <code class="model-id">${escapeHtml(model.id)}</code>
        <span class="badges">${(model.tags || []).map(tag => `<span class="badge ${badgeClass(tag)}">${escapeHtml(tag)}</span>`).join("")}</span>
        <span class="model-note">${escapeHtml(model.note || "")}</span>
      </span>
    </label>`;
  }).join("");
  modelListEl.scrollTop = scrollTop;
  modelListEl.querySelectorAll('input[type="checkbox"]').forEach(box => {
    box.onchange = () => {
      const id = box.dataset.modelId;
      if (box.checked) {
        if (!selectedModels.includes(id)) selectedModels.push(id);
      } else {
        selectedModels = selectedModels.filter(entry => entry !== id);
      }
      modelEl.value = selectedModels[0] || "";
      saveCurrentProfile();
      renderModelList();
    };
  });
}

async function refreshModels() {
  const seq = ++modelsRequestSeq;
  const provider = activeProviderId;
  const preset = PROVIDER_PRESETS[provider];
  const baseUrl = baseUrlEl.value.trim() || preset.baseUrl;
  modelsStatusEl.textContent = "Loading models from the provider...";
  const params = new URLSearchParams({ provider, baseUrl, apiKey: firstApiKey() });
  try {
    const res = await fetch(`/models?${params.toString()}`);
    const data = await res.json();
    if (seq !== modelsRequestSeq) return;
    availableModels = Array.isArray(data.models) ? data.models : [];
    if (data.source === "api") {
      modelsStatusEl.textContent = `Loaded ${availableModels.length} live models from the provider. Tick the ones you want to use.`;
    } else if (data.error) {
      modelsStatusEl.textContent = `Showing suggested models (live list unavailable: ${data.error}).`;
    } else {
      modelsStatusEl.textContent = "Showing suggested models. Tick the ones you want to use.";
    }
    renderModelList();
  } catch (e) {
    if (seq !== modelsRequestSeq) return;
    modelsStatusEl.textContent = "Could not load models. Press Refresh to try again.";
    renderModelList();
  }
}

modelSearchEl.addEventListener("input", () => renderModelList());
if (modelPriceFilterEl) modelPriceFilterEl.addEventListener("change", () => renderModelList());
loadModelsBtn.onclick = () => {
  saveCurrentProfile();
  refreshModels();
};
apiKeysEl.addEventListener("input", () => saveCurrentProfile());
apiKeysEl.addEventListener("change", () => refreshModels());
baseUrlEl.addEventListener("input", () => saveCurrentProfile());
baseUrlEl.addEventListener("change", () => refreshModels());
modelEl.addEventListener("input", () => saveCurrentProfile());
sendScreenshotsEl.addEventListener("change", () => saveCurrentProfile());

function getSettingsFromForm() {
  const settings = {};
  numericSettingKeys.forEach(key => {
    const raw = Number(document.getElementById(key).value);
    settings[key] = Number.isFinite(raw) ? Math.max(0, raw) : defaultSettings[key];
  });
  settings.debugMode = debugModeEl.checked;
  return settings;
}

function setSettingsForm(settings) {
  numericSettingKeys.forEach(key => {
    document.getElementById(key).value = settings[key] ?? defaultSettings[key];
  });
  debugModeEl.checked = settings.debugMode === true;
}

toggleKeys.onchange = () => {
  apiKeysEl.classList.toggle("censored", !toggleKeys.checked);
};

document.getElementById("saveSettings").onclick = async () => {
  const settings = getSettingsFromForm();
  const saved = document.getElementById("settingsSaved");
  saveCurrentProfile();
  try {
    const response = await fetch("/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings)
    });
    if (!response.ok) throw new Error("Server rejected settings");
    const serverSettings = (await response.json()).settings;
    setSettingsForm(serverSettings);
    saved.textContent = "Saved";
    setTimeout(() => { saved.textContent = ""; }, 2000);
  } catch (error) {
    saved.textContent = "Could not save";
  }
};

// ---- Helpers ----

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderKatex(root) {
  if (!window.renderMathInElement) return;
  try {
    window.renderMathInElement(root, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true }
      ],
      throwOnError: false
    });
  } catch (e) {
    console.error("KaTeX rendering error:", e);
  }
}

function mathMarkup(value) {
  const text = escapeHtml(value);
  if (text.includes("$") || text.includes("\\(") || text.includes("\\[")) return text;
  if (/\\(frac|sqrt|times|cdot|pm|leq|geq|text)\b/.test(text)) return `$${text}$`;
  if (/=/.test(text) && !/^Check:/i.test(text)) return `$${text}$`;
  return text;
}

// ---- Chat ----

function scrollChat() {
  chatLogEl.scrollTop = chatLogEl.scrollHeight;
}

function appendMessage(className, text) {
  const div = document.createElement("div");
  div.className = `msg ${className}`;
  div.textContent = text;
  chatLogEl.appendChild(div);
  scrollChat();
  return div;
}

function appendMathMessage(className, text) {
  const div = document.createElement("div");
  div.className = `msg ${className}`;
  div.innerHTML = escapeHtml(text);
  chatLogEl.appendChild(div);
  renderKatex(div);
  scrollChat();
  return div;
}

// ---- Compact tool cards ----

function clipText(value, max) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function selectorLabel(selector) {
  const text = String(selector || "").trim();
  const match = /^\[data-ai-id=["']?([^"'\]]+)["']?\]$/.exec(text);
  return match ? `#${match[1]}` : text;
}

function prettifyKey(key) {
  const text = String(key).replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatToolValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return clipText(JSON.stringify(value), 400);
  return clipText(value, 400);
}

function toolTitle(name, args, end) {
  const a = args || {};
  const result = end && end.details && end.details.result;
  const info = result && typeof result === "object" ? (result.clicked || result.filled) : null;
  switch (name) {
    case "playwright_click": {
      if (info) {
        const label = clipText(info.text || info.ariaLabel || "", 36);
        const id = info.data_ai_id ? `#${info.data_ai_id}` : selectorLabel(info.selector || a.selector);
        return label ? `Clicked "${label}" (${id})` : `Clicked ${id}`;
      }
      return `Clicked ${selectorLabel(a.selector)}`;
    }
    case "playwright_fill": {
      const id = info && info.data_ai_id ? `#${info.data_ai_id}` : selectorLabel(a.selector);
      return `Filled ${id} with "${clipText(a.value, 40)}"`;
    }
    case "playwright_batch": {
      const n = Array.isArray(a.actions) ? a.actions.length : 0;
      const ran = result && typeof result === "object" && Number.isFinite(result.executed) ? result.executed : null;
      return ran !== null ? `Ran ${ran}/${n} action${n === 1 ? "" : "s"}` : `Ran ${n} action${n === 1 ? "" : "s"}`;
    }
    case "get_screenshot_and_html":
      return a.selector ? `Took screenshot of ${selectorLabel(a.selector)}` : "Took screenshot and scanned page";
    case "calculator_evaluate":
      return `Calculated ${clipText(a.expression, 44)}`;
    case "calculator_graph":
      return `Graphed ${clipText(a.expression, 44)}`;
    case "code_sandbox":
      return `Ran ${a.language || "javascript"} code`;
    case "calculate_answer":
      return `Saved answer ${clipText(a.final_answer, 36)}`;
    case "get_bookwork_answer":
      return `Looked up bookwork ${clipText(a.bookwork_code, 16)}`;
    case "set_mode":
      return `Mode: ${clipText(a.mode, 16)}`;
    case "task_done":
      return a.bookwork_code ? `Marked task done (${clipText(a.bookwork_code, 16)})` : "Marked task done";
    default:
      return name;
  }
}

function toolErrorText(end) {
  const details = end && end.details;
  if (!details) return "";
  const result = details.result;
  if (result && typeof result === "object") {
    if (result.error) return String(result.error);
    if (Array.isArray(result.results)) {
      const failed = result.results.find(entry => entry && entry.ok === false);
      if (failed) return String(failed.error || (failed.result && failed.result.error) || "");
    }
  }
  if (typeof details.resultText === "string") return details.resultText;
  return "";
}

function buildBatchSteps(args, data) {
  const actions = Array.isArray(args.actions) ? args.actions : [];
  const results = data && Array.isArray(data.results) ? data.results : [];
  if (actions.length === 0) return "";
  const rows = actions.map((action, index) => {
    const entry = results[index] || {};
    const type = String(action.type || entry.type || "");
    const res = entry.result && typeof entry.result === "object" ? entry.result : null;
    const info = res ? (res.clicked || res.filled || null) : null;
    let target = "";
    if (type === "click" || type === "fill") {
      if (info) {
        target = info.data_ai_id ? `#${info.data_ai_id}` : (info.selector || selectorLabel(action.selector));
        if (info.text) target += ` "${clipText(info.text, 24)}"`;
      } else {
        target = selectorLabel(action.selector);
      }
      if (type === "fill") target += ` = "${clipText(action.value, 24)}"`;
    } else if (type === "wait") {
      target = `${action.wait_ms ?? action.ms ?? action.delay_ms ?? action.value ?? ""} ms`;
    }
    let result = "—";
    const failed = entry.ok === false;
    if (failed) result = clipText(entry.error || (res && res.error) || "Failed", 60);
    else if (entry.ok === true) result = type === "wait" ? "Waited" : "OK";
    return `<tr><td>${index + 1}</td><td>${escapeHtml(type || "—")}</td><td>${escapeHtml(target || "—")}</td><td class="${failed ? "tool-fail" : ""}">${escapeHtml(result)}</td></tr>`;
  }).join("");
  return `<table class="tool-table tool-steps"><thead><tr><th>#</th><th>Action</th><th>Target / value</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function buildToolPanel(name, args, end) {
  const details = end.details || {};
  const result = details.result;
  const data = result && typeof result === "object" ? result : null;
  const info = data ? (data.clicked || data.filled || null) : null;
  const a = args || {};
  const rows = [];
  rows.push(["Tool", name]);
  rows.push(["Status", end.ok ? "Success" : "Failed"]);

  if (info) {
    rows.push(["Element", `${info.tag || "—"}${info.role ? ` (${info.role})` : ""}`]);
    if (info.text) rows.push(["Text", clipText(info.text, 160)]);
    if (info.ariaLabel && info.ariaLabel !== info.text) rows.push(["Aria label", clipText(info.ariaLabel, 160)]);
    rows.push(["Data AI ID", info.data_ai_id || "—"]);
    if (info.slot) rows.push(["Slot", info.slot]);
    rows.push(["Selector", info.selector || a.selector || "—"]);
    if (data.filled && data.filled.value !== undefined) rows.push(["Value", clipText(data.filled.value, 200)]);
  } else if (a.selector) {
    rows.push(["Selector", a.selector]);
  }
  if (name === "playwright_fill" && a.value !== undefined && !(data && data.filled)) {
    rows.push(["Value", clipText(a.value, 200)]);
  }

  if (name !== "playwright_click" && name !== "playwright_fill" && name !== "playwright_batch") {
    for (const [key, value] of Object.entries(a)) {
      if (value === null || value === undefined || value === "") continue;
      rows.push([prettifyKey(key), formatToolValue(value)]);
    }
  }

  const handledKeys = new Set(["clicked", "filled", "interactiveElements", "htmlSnippet", "note", "error", "status"]);
  if (data) {
    if (data.error) rows.push(["Error", clipText(data.error, 400)]);
    if (data.status) rows.push(["Result", clipText(data.status, 400)]);
    if (name === "playwright_batch") {
      const total = data.total ?? (Array.isArray(a.actions) ? a.actions.length : 0);
      const ran = data.executed ?? 0;
      const batchText = data.stopped_at !== undefined && data.stopped_at !== null
        ? `Stopped at step ${data.stopped_at} of ${total}`
        : `Ran ${ran} of ${total} actions`;
      rows.push(["Result", batchText]);
    }
    for (const [key, value] of Object.entries(data)) {
      if (handledKeys.has(key)) continue;
      if (name === "playwright_batch" && ["ok", "executed", "total", "stopped_at", "results"].includes(key)) continue;
      if (key === "interactiveElementCount") {
        rows.push([name === "playwright_click" ? "Elements after click" : "Interactive elements", value]);
        continue;
      }
      if (value === null || value === undefined || value === "" || typeof value === "object") continue;
      rows.push([prettifyKey(key), clipText(value, 400)]);
    }
  } else if (typeof details.resultText === "string" && details.resultText) {
    rows.push(["Output", clipText(details.resultText, 500)]);
  }
  if (details.note) rows.push(["Note", clipText(details.note, 400)]);
  if (details.imageCount) rows.push(["Screenshots", details.imageCount]);

  const table = `<table class="tool-table"><tbody>${rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(formatToolValue(value))}</td></tr>`).join("")}</tbody></table>`;
  return `${table}${name === "playwright_batch" ? buildBatchSteps(a, data) : ""}`;
}

function addToolCard(id, name, args) {
  const card = document.createElement("details");
  card.className = "tool-card running";
  const summary = document.createElement("summary");
  summary.className = "tool-row";
  summary.innerHTML = `<span class="tool-icon" aria-hidden="true"></span><span class="tool-label">${escapeHtml(toolTitle(name, args))}</span><span class="tool-chevron" aria-hidden="true">›</span>`;
  const panel = document.createElement("div");
  panel.className = "tool-panel";
  card.append(summary, panel);
  chatLogEl.appendChild(card);
  toolCards.set(id, { el: card, panel, label: summary.querySelector(".tool-label"), icon: summary.querySelector(".tool-icon"), args: args || {}, name });
  scrollChat();
}

function finishToolCard(id, ok, summary, details) {
  const card = toolCards.get(id);
  if (!card) {
    appendMathMessage(`system ${ok ? "" : "error"}`, `Tool result: ${summary}`);
    return;
  }
  const end = { ok, details: details || {} };
  card.el.classList.remove("running");
  card.el.classList.add(ok ? "ok" : "error");
  card.icon.textContent = ok ? "✓" : "✗";
  const errorText = ok ? "" : toolErrorText(end);
  card.label.textContent = toolTitle(card.name, card.args, end) + (errorText ? ` — ${clipText(errorText, 70)}` : "");
  card.panel.innerHTML = buildToolPanel(card.name, card.args, end);
  scrollChat();
}

function updateStatusPill(text, level) {
  statusIndicator.textContent = `Status: ${text}`;
  statusIndicator.className = `status-${level || "info"}`;
}

function setModeUi(mode) {
  currentMode = mode;
  const auto = mode === "autopilot";
  modeChatBtn.classList.toggle("active", !auto);
  modeAutoBtn.classList.toggle("active", auto);
  modeAutoBtn.textContent = auto ? "Stop autopilot" : "Autopilot";
}

function updateComposer() {
  sendChatBtn.disabled = sending;
  typingEl.hidden = !sending;
}

function handleEvent(data) {
  if (!data || !data.type) return;
  if (data.type === "log") {
    const level = data.level === "error" || data.level === "warn" ? data.level : (data.level === "success" ? "success" : "");
    appendMathMessage(`system ${level}`, data.text);
  } else if (data.type === "status") {
    updateStatusPill(data.text, data.level);
  } else if (data.type === "mode") {
    setModeUi(data.mode);
    if (data.mode === "chat") automationRunning = false;
  } else if (data.type === "chat_user") {
    appendMessage("user", data.text);
  } else if (data.type === "chat_assistant") {
    appendMathMessage("assistant", data.text);
  } else if (data.type === "chat_reset") {
    chatLogEl.innerHTML = "";
    toolCards.clear();
    appendMessage("system", "Chat cleared.");
  } else if (data.type === "tool_start") {
    addToolCard(data.id, data.name, data.args);
  } else if (data.type === "tool_end") {
    finishToolCard(data.id, data.ok, data.summary, data.details);
  }
}

const eventSource = new EventSource("/events");
eventSource.onmessage = event => {
  try { handleEvent(JSON.parse(event.data)); } catch (e) {}
};

async function pollStatus() {
  try {
    const res = await fetch("/status");
    const data = await res.json();
    automationRunning = !!data.running;
    updateStatusPill(data.status?.text || "Idle", data.status?.level || "info");
    setModeUi(data.running || data.mode === "autopilot" ? "autopilot" : "chat");
  } catch (e) {
    updateStatusPill("Server Offline", "warn");
  }
}

async function stopAutopilot() {
  try { await fetch("/stop"); } catch (e) {}
  automationRunning = false;
  setModeUi("chat");
  pollStatus();
}

modeChatBtn.onclick = () => {
  if (automationRunning || currentMode === "autopilot") stopAutopilot();
};

modeAutoBtn.onclick = async () => {
  if (automationRunning || currentMode === "autopilot") {
    await stopAutopilot();
    return;
  }
  const validation = validateProviderForm();
  if (validation) {
    appendMathMessage("system warn", validation);
    return;
  }
  const providerConfig = getProviderConfigFromForm();
  modeAutoBtn.disabled = true;
  try {
    const res = await fetch("/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: providerConfig, providers: getAllProviderConfigs(), settings: getSettingsFromForm() })
    });
    if (!res.ok) {
      appendMathMessage("system error", `Could not start autopilot: ${await res.text()}`);
      return;
    }
    saveCurrentProfile();
    setModeUi("autopilot");
    pollStatus();
  } catch (err) {
    appendMathMessage("system error", `Could not reach the server: ${err.message}`);
  } finally {
    modeAutoBtn.disabled = false;
  }
};

chatForm.onsubmit = async event => {
  event.preventDefault();
  const message = chatInput.value.trim();
  if (!message || sending) return;
  const validation = validateProviderForm();
  if (validation) {
    appendMathMessage("system warn", validation);
    return;
  }
  sending = true;
  updateComposer();
  chatInput.value = "";
  saveCurrentProfile();
  try {
    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        provider: getProviderConfigFromForm(),
        providers: getAllProviderConfigs(),
        settings: getSettingsFromForm()
      })
    });
    if (!res.ok) {
      let errorText = await res.text();
      try {
        const parsed = JSON.parse(errorText);
        errorText = parsed.error || errorText;
      } catch (e) {}
      appendMathMessage("system error", errorText);
    }
  } catch (err) {
    appendMathMessage("system error", `Could not reach the server: ${err.message}`);
  } finally {
    sending = false;
    updateComposer();
    pollStatus();
  }
};

chatInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    chatForm.requestSubmit();
  }
});

resetChatBtn.onclick = async () => {
  try {
    const res = await fetch("/chat/reset", { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      appendMathMessage("system warn", data.error || "Could not clear chat.");
    }
  } catch (e) {
    appendMathMessage("system warn", "Could not reach the server.");
  }
};

async function loadChat() {
  try {
    const res = await fetch("/chat/history");
    if (!res.ok) return;
    const data = await res.json();
    toolCards.clear();
    chatLogEl.innerHTML = "";
    const messages = data.messages || [];
    if (messages.length === 0) {
      appendMessage("system", "Ask the agent anything, or tell it to go autopilot. Tool calls appear here live.");
    } else {
      messages.forEach(entry => {
        if (entry.role === "user") appendMessage("user", entry.text);
        else appendMathMessage("assistant", entry.text);
      });
    }
    automationRunning = !!data.running;
    setModeUi(data.running || data.mode === "autopilot" ? "autopilot" : "chat");
  } catch (e) {}
}

// ---- Bookwork ----

let openBookworkCode = null;
const bookworkDrafts = {};
let lastBookworkJson = "";

function normaliseBookwork(value, code) {
  if (typeof value === "string") {
    return { code: code || "", answer: value, working: "", info: "", savedAt: "" };
  }
  return {
    code: value.code || code || "",
    answer: value.answer || "",
    working: value.working || "",
    info: value.info || "",
    savedAt: value.savedAt || ""
  };
}

function renderBookworkUI(bookworks) {
  const entries = (bookworks || []).map(entry => normaliseBookwork(entry, entry.code));
  lastBookworkJson = JSON.stringify(entries);
  if (entries.length === 0) {
    openBookworkCode = null;
    bookworkEl.innerHTML = "No bookwork detected yet.";
    return;
  }

  bookworkEl.innerHTML = entries.map(entry => {
    const code = entry.code;
    const isOpen = code === openBookworkCode;
    const steps = entry.working.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const savedLabel = entry.savedAt ? new Date(entry.savedAt).toLocaleString() : "Time not recorded";
    const infoValue = bookworkDrafts[code] !== undefined ? bookworkDrafts[code] : entry.info;
    return `
      <article class="bw-item ${isOpen ? "is-open" : ""}" data-code="${escapeHtml(code)}">
        <div class="bw-heading">
          <strong>Code ${escapeHtml(code)}</strong>
          <button class="clear-single-bw danger-button" data-code="${escapeHtml(code)}" type="button">Delete</button>
        </div>
        <div class="bw-answer">${mathMarkup(entry.answer)}</div>
        <small class="bw-small">Saved ${escapeHtml(savedLabel)}</small>
        ${isOpen ? `
          <div class="bw-working">
            <strong>Working</strong>
            ${steps.length ? steps.map(step => `<div class="working-step">${mathMarkup(step)}</div>`).join("") : "<div class=\"working-step\">Working was not captured for this older entry.</div>"}
          </div>
          <textarea class="bw-info" data-code="${escapeHtml(code)}" placeholder="Add a note or extra information...">${escapeHtml(infoValue)}</textarea>
          <div class="bw-controls">
            <button class="save-info" data-code="${escapeHtml(code)}" type="button">Save info</button>
            <button class="close-info secondary-button" data-code="${escapeHtml(code)}" type="button">Close</button>
          </div>
        ` : "<small class=\"bw-small\">Click to view working and add notes</small>"}
      </article>
    `;
  }).join("");

  renderKatex(bookworkEl);

  bookworkEl.querySelectorAll(".bw-item").forEach(item => {
    item.onclick = event => {
      if (event.target.closest("button, textarea")) return;
      openBookworkCode = item.dataset.code;
      renderBookworkUI(JSON.parse(lastBookworkJson));
    };
  });
  bookworkEl.querySelectorAll(".bw-info").forEach(area => {
    area.oninput = () => { bookworkDrafts[area.dataset.code] = area.value; };
  });
  bookworkEl.querySelectorAll(".clear-single-bw").forEach(btn => {
    btn.onclick = async event => {
      event.stopPropagation();
      const code = event.currentTarget.dataset.code;
      delete bookworkDrafts[code];
      if (openBookworkCode === code) openBookworkCode = null;
      try { await fetch(`/bookwork/${encodeURIComponent(code)}`, { method: "DELETE" }); } catch (e) {}
      loadBookwork(true);
    };
  });
  bookworkEl.querySelectorAll(".save-info").forEach(btn => {
    btn.onclick = async event => {
      event.stopPropagation();
      const code = event.currentTarget.dataset.code;
      const area = bookworkEl.querySelector(`.bw-info[data-code="${CSS.escape(code)}"]`);
      const info = area ? area.value : "";
      try {
        const res = await fetch(`/bookwork/${encodeURIComponent(code)}/info`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ info })
        });
        if (res.ok) {
          const data = await res.json();
          delete bookworkDrafts[code];
          renderBookworkUI(data.bookworks || []);
        }
      } catch (e) {}
    };
  });
  bookworkEl.querySelectorAll(".close-info").forEach(btn => {
    btn.onclick = event => {
      event.stopPropagation();
      openBookworkCode = null;
      renderBookworkUI(JSON.parse(lastBookworkJson));
    };
  });
}

async function loadBookwork(force) {
  try {
    const res = await fetch("/bookwork");
    if (!res.ok) return;
    const data = await res.json();
    const entries = (data.bookworks || []).map(entry => normaliseBookwork(entry, entry.code));
    const json = JSON.stringify(entries);
    if (!force && json === lastBookworkJson) return;
    // Do not overwrite the list while the user is typing a note.
    if (bookworkEl.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA") return;
    renderBookworkUI(entries);
  } catch (e) {}
}

document.getElementById("exportMarkdown").onclick = () => {
  window.open("/bookwork/export/markdown", "_blank");
};

document.getElementById("exportHtml").onclick = () => {
  window.open("/bookwork/export/html", "_blank");
};

document.getElementById("clearAllBw").onclick = async () => {
  openBookworkCode = null;
  Object.keys(bookworkDrafts).forEach(key => delete bookworkDrafts[key]);
  try { await fetch("/bookwork", { method: "DELETE" }); } catch (e) {}
  loadBookwork(true);
};

// ---- Init ----

providerProfiles = readProfiles();
// Migrate the old single-provider config if present.
try {
  const legacyRaw = localStorage.getItem("sparxProviderConfig");
  if (legacyRaw) {
    const legacy = JSON.parse(legacyRaw);
    if (legacy && legacy.provider && PROVIDER_PRESETS[legacy.provider] && !providerProfiles[legacy.provider]) {
      providerProfiles[legacy.provider] = {
        apiKeys: Array.isArray(legacy.apiKeys) ? legacy.apiKeys.join("\n") : (legacy.apiKeys || ""),
        model: legacy.model || "",
        baseUrl: legacy.baseUrl || "",
        selectedModels: legacy.model
          ? [legacy.model, ...(Array.isArray(legacy.fallbackModels) ? legacy.fallbackModels : [])].filter((id, index, list) => id && list.indexOf(id) === index)
          : [],
        sendScreenshots: legacy.sendScreenshots !== false
      };
      writeProfiles();
    }
  }
} catch (e) {}
let savedActive = "";
try { savedActive = localStorage.getItem("sparxActiveProvider") || ""; } catch (e) {}
if (savedActive && PROVIDER_PRESETS[savedActive]) activeProviderId = savedActive;
else activeProviderId = "openrouter";
providerEl.value = activeProviderId;
loadProfileFor(activeProviderId);
renderLinkedProviders();
refreshModels();
(async () => {
  try {
    const res = await fetch("/settings");
    if (res.ok) setSettingsForm((await res.json()).settings || defaultSettings);
  } catch (e) {
    setSettingsForm(defaultSettings);
  }
})();
loadChat();
pollStatus();
loadBookwork(true);
setInterval(pollStatus, 1000);
setInterval(() => loadBookwork(false), 2000);
