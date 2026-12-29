import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-browser-release-sync';

type QuickJSModule = Awaited<ReturnType<typeof newQuickJSWASMModuleFromVariant>>;

let modulePromise: Promise<QuickJSModule> | null = null;

function loadQuickJS(): Promise<QuickJSModule> {
  if (!modulePromise) {
    modulePromise = newQuickJSWASMModuleFromVariant(variant as any).catch(error => {
      modulePromise = null;
      throw error;
    });
  }
  return modulePromise;
}

export interface SandboxInput {
  code: string;
  language?: string;
  timeoutMs?: number;
  variables?: Record<string, any>;
}

export interface SandboxResult {
  ok: boolean;
  language: string;
  value?: string;
  numericValue?: number;
  logs?: string[];
  error?: string;
  timedOut?: boolean;
}

const RESERVED_NAMES = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'implements',
  'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'package', 'private', 'protected',
  'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var',
  'void', 'while', 'with', 'yield', 'eval', 'arguments', 'console', 'Math', 'JSON', 'Infinity',
  'NaN', 'undefined', '__logs', '__fmt', '__value'
]);

function safeClone(value: any): any {
  if (value === undefined || value === null) return null;
  if (typeof value === 'function' || typeof value === 'symbol') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return Number(value);
  try {
    const text = JSON.stringify(value);
    if (!text || text.length > 20000) return null;
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function buildVariableDeclarations(variables: Record<string, any>): string {
  const declarations: string[] = [];
  let count = 0;
  for (const name of Object.keys(variables)) {
    if (count >= 50) break;
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) || RESERVED_NAMES.has(name)) continue;
    const value = safeClone(variables[name]);
    if (value === undefined) continue;
    declarations.push(`const ${name} = ${JSON.stringify(value)};`);
    count++;
  }
  return declarations.join('\n');
}

function buildWrapper(userCode: string, variables: Record<string, any>): string {
  const declarations = buildVariableDeclarations(variables);
  return `(function () {
    const __logs = [];
    const __fmt = function (v) {
      try {
        if (typeof v === 'string') return v;
        if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) return String(v);
        if (typeof v === 'bigint') return v.toString();
        if (typeof v === 'function') return String(v);
        const text = JSON.stringify(v);
        if (text === undefined) return String(v);
        return text.length > 4000 ? text.slice(0, 4000) + '...' : text;
      } catch (e) {
        return String(v);
      }
    };
    const console = {
      log: function () { if (__logs.length < 200) __logs.push(Array.prototype.map.call(arguments, __fmt).join(' ')); },
      info: function () { if (__logs.length < 200) __logs.push(Array.prototype.map.call(arguments, __fmt).join(' ')); },
      warn: function () { if (__logs.length < 200) __logs.push('WARN: ' + Array.prototype.map.call(arguments, __fmt).join(' ')); },
      error: function () { if (__logs.length < 200) __logs.push('ERROR: ' + Array.prototype.map.call(arguments, __fmt).join(' ')); }
    };
    ${declarations}
    let __value = undefined;
    try {
      __value = eval(${JSON.stringify(userCode)});
      const __plainValue = (typeof __value === 'number' && isFinite(__value)) ? __value
        : (typeof __value === 'boolean' || __value === null ? __value : null);
      return JSON.stringify({
        ok: true,
        value: __fmt(__value),
        numericValue: __plainValue,
        logs: __logs
      });
    } catch (e) {
      const message = (e && e.message) ? ((e.name ? e.name + ': ' : '') + e.message) : String(e);
      return JSON.stringify({ ok: false, error: message, logs: __logs });
    }
  })()`;
}

function formatDumpError(dumped: any): string {
  if (!dumped) return 'Unknown sandbox error';
  if (typeof dumped === 'string') return dumped;
  const message = dumped.message || dumped.stack || JSON.stringify(dumped);
  return dumped.name && !String(message).startsWith(String(dumped.name)) ? `${dumped.name}: ${message}` : String(message);
}

/**
 * Runs a short JavaScript program in an isolated QuickJS WebAssembly sandbox.
 * Works in desktop Node and the mobile WebView from the same code. There is no
 * network, DOM, or file access, with CPU time and memory limits.
 */
export async function runSandbox(input: SandboxInput): Promise<SandboxResult> {
  const language = String(input.language || 'javascript').trim().toLowerCase();
  if (language !== 'javascript' && language !== 'js') {
    return {
      ok: false,
      language,
      error: `Unsupported sandbox language "${input.language}". Supported: javascript.`
    };
  }

  const code = String(input.code ?? '');
  if (!code.trim()) {
    return { ok: false, language: 'javascript', error: 'No code was provided.' };
  }
  if (code.length > 20000) {
    return { ok: false, language: 'javascript', error: 'Code is too long (maximum 20000 characters).' };
  }

  const requestedTimeout = Number(input.timeoutMs);
  const timeoutMs = Math.min(10000, Math.max(50, Number.isFinite(requestedTimeout) ? Math.round(requestedTimeout) : 2000));

  let QuickJS: QuickJSModule;
  try {
    QuickJS = await loadQuickJS();
  } catch (error: any) {
    return {
      ok: false,
      language: 'javascript',
      error: `Code sandbox could not start in this environment: ${error?.message || error}`
    };
  }

  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = Date.now() + timeoutMs;
  runtime.setInterruptHandler(() => Date.now() > deadline);

  const vm = runtime.newContext();
  try {
    const wrapper = buildWrapper(code, input.variables || {});
    const result = vm.evalCode(wrapper, 'sandbox.js');
    if (result.error) {
      const dumped = vm.dump(result.error);
      result.error.dispose();
      const message = formatDumpError(dumped);
      const timedOut = Date.now() >= deadline || /interrupted/i.test(message);
      return {
        ok: false,
        language: 'javascript',
        timedOut,
        logs: [],
        error: timedOut ? `Sandbox timed out after ${timeoutMs} ms.` : message
      };
    }

    let raw: any;
    try {
      raw = vm.dump(result.value);
    } finally {
      result.value.dispose();
    }

    let parsed: any;
    try {
      parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (e) {
      parsed = { ok: false, error: String(raw) };
    }

    if (!parsed || parsed.ok !== true) {
      return {
        ok: false,
        language: 'javascript',
        logs: Array.isArray(parsed?.logs) ? parsed.logs.slice(0, 200) : [],
        error: String(parsed?.error || 'Sandbox execution failed.')
      };
    }

    let value = String(parsed.value ?? '');
    if (value.length > 8000) value = value.slice(0, 8000) + '... (truncated)';
    let logs: string[] = Array.isArray(parsed.logs) ? parsed.logs.slice(0, 200) : [];
    let totalLogLength = 0;
    const trimmedLogs: string[] = [];
    for (const line of logs) {
      const text = String(line);
      if (totalLogLength + text.length > 4000) {
        trimmedLogs.push('... (logs truncated)');
        break;
      }
      trimmedLogs.push(text);
      totalLogLength += text.length;
    }
    logs = trimmedLogs;

    const numericValue = typeof parsed.numericValue === 'number' && Number.isFinite(parsed.numericValue)
      ? parsed.numericValue
      : undefined;

    return {
      ok: true,
      language: 'javascript',
      value,
      numericValue,
      logs
    };
  } catch (error: any) {
    return {
      ok: false,
      language: 'javascript',
      logs: [],
      error: error?.message || String(error)
    };
  } finally {
    try { vm.dispose(); } catch (e) {}
    try { runtime.dispose(); } catch (e) {}
  }
}
