import type {
  AgentSettings,
  AgentMode,
  AgentEvent,
  Bookwork,
  ImagePart,
  ScanResult,
  ClickResult,
  FillResult,
  EvaluateResult,
  ToolContentBlock
} from '../types';
import { BookworkStore } from '../bookwork';
import { CalculatorEngine } from '../tools/calculator';
import { runSandbox } from '../tools/sandbox';

export interface PageAdapter {
  isAvailable(): boolean;
  scan(selector?: string): Promise<ScanResult>;
  click(selector: string): Promise<ClickResult>;
  fill(selector: string, value: string): Promise<FillResult>;
  evaluate(script: string): Promise<EvaluateResult>;
  capture(selector?: string): Promise<{ fullPage?: ImagePart; graphCrops?: ImagePart[] } | null>;
  readText(): Promise<string>;
}

export interface RuntimeHooks {
  status(text: string, level?: string): void;
  log(text: string, level?: string): void;
  isRunning(): boolean;
  onBookworksChanged?(): void;
  /** Live events for chat UIs (tool calls, assistant text, mode changes). */
  onEvent?(event: AgentEvent): void;
  onModeChange?(mode: AgentMode, instructions?: string): void;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function textBlock(value: unknown): ToolContentBlock {
  return { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) };
}

/**
 * Shared implementation of every Sparx MCP tool. Both the desktop Playwright
 * adapter and the mobile WebView adapter feed the same runtime, so all tool
 * behaviour is identical on every platform.
 */
export class ToolRuntime {
  readonly bookworks = new BookworkStore();
  readonly calculator = new CalculatorEngine();
  mode: AgentMode = 'chat';
  autopilotInstructions = '';
  isDone = false;
  previousMemory = '';
  currentCalculation: { working: string; answer: string } | null = null;
  private isBookworkCheck = false;
  private bookworkLookup: { code: string; found: boolean } | null = null;
  private hasCalculatedForCurrentQuestion = false;

  constructor(
    readonly adapter: PageAdapter,
    private getSettings: () => AgentSettings,
    private hooks: RuntimeHooks
  ) {}

  switchMode(mode: AgentMode, instructions?: string): void {
    this.mode = mode;
    if (typeof instructions === 'string' && instructions.trim()) {
      this.autopilotInstructions = instructions.trim();
    }
    this.hooks.onEvent?.({ type: 'mode', mode });
    this.hooks.onModeChange?.(mode, this.autopilotInstructions);
    this.hooks.log(`Agent mode: ${mode}${this.autopilotInstructions ? ` (instructions: ${this.autopilotInstructions})` : ''}`, 'info');
  }

  beginQuestion(): void {
    this.isDone = false;
    this.currentCalculation = null;
    this.isBookworkCheck = false;
    this.bookworkLookup = null;
    this.hasCalculatedForCurrentQuestion = false;
  }

  pageAvailable(): boolean {
    return this.adapter.isAvailable();
  }

  async executeTool(name: string, args: Record<string, any>): Promise<ToolContentBlock[]> {
    const input = args || {};
    try {
      if (name === 'get_screenshot_and_html') return await this.getScreenshotAndHtml(input.selector, input.include_screenshot !== false);
      if (name === 'playwright_click') return [textBlock(await this.adapter.click(String(input.selector || '')))];
      if (name === 'playwright_fill') return [textBlock(await this.adapter.fill(String(input.selector || ''), String(input.value ?? '')))];
      if (name === 'playwright_batch') return await this.playwrightBatch(input);
      if (name === 'set_mode') return this.setMode(input);
      if (name === 'calculator_evaluate') {
        return [textBlock(this.calculator.evaluate({
          expression: String(input.expression ?? ''),
          angle_mode: input.angle_mode,
          exact: input.exact
        }))];
      }
      if (name === 'calculator_graph') {
        return [textBlock(this.calculator.graph({
          expression: String(input.expression ?? ''),
          x_min: input.x_min,
          x_max: input.x_max,
          samples: input.samples,
          width: input.width,
          height: input.height,
          angle_mode: input.angle_mode,
          variable: input.variable
        }))];
      }
      if (name === 'code_sandbox') return [textBlock(await this.codeSandbox(input))];
      if (name === 'calculate_answer') return this.calculateAnswer(input);
      if (name === 'get_bookwork_answer') return this.getBookworkAnswer(input);
      if (name === 'task_done') return this.taskDone(input);
      return [textBlock({ error: `Unknown tool "${name}".` })];
    } catch (error: any) {
      this.hooks.log(`Tool ${name} failed: ${error?.message || error}`, 'error');
      return [textBlock({ error: error?.message || String(error) })];
    }
  }

  private async getScreenshotAndHtml(selectorValue: unknown, includeScreenshot: boolean): Promise<ToolContentBlock[]> {
    const selector = typeof selectorValue === 'string' && selectorValue.trim() ? selectorValue.trim() : undefined;
    const scan = await this.adapter.scan(selector);
    if (scan.error) return [textBlock({ error: scan.error })];

    const blocks: ToolContentBlock[] = [
      textBlock({ interactiveElements: scan.interactiveElements, htmlSnippet: scan.htmlSnippet })
    ];
    if (!includeScreenshot) {
      blocks.push(textBlock('Screenshot skipped because include_screenshot is false.'));
      return blocks;
    }
    const capture = await this.adapter.capture(selector);

    if (capture && capture.fullPage) {
      const crops = capture.graphCrops || [];
      const visualText = crops.length > 0
        ? ' The full page screenshot is followed by high-resolution crops of each visible graph. For graph questions, use the crop to read labels and tick spacing.'
        : ' No separate graph element was detected, so inspect the full page screenshot carefully for a graph drawn in regular HTML.';
      blocks.push(textBlock(`Here is the current screenshot of the page, along with a list of interactive elements and their extracted LaTeX/text.${visualText}`));
      blocks.push({ type: 'image', data: capture.fullPage.data, mimeType: capture.fullPage.mimeType });
      crops.forEach((crop, index) => {
        blocks.push(textBlock(`Graph crop ${index + 1}: inspect this image at higher resolution. First transcribe its axes, scale, and key coordinates.`));
        blocks.push({ type: 'image', data: crop.data, mimeType: crop.mimeType });
      });
    } else {
      blocks.push(textBlock('No screenshot is available in this environment. Use the interactiveElements list, the extracted LaTeX/text, and htmlSnippet to choose selectors and solve the question.'));
    }
    return blocks;
  }

  private async playwrightBatch(input: Record<string, any>): Promise<ToolContentBlock[]> {
    const rawActions = Array.isArray(input.actions) ? input.actions : [];
    const actions = rawActions.slice(0, 40);
    if (actions.length === 0) {
      return [textBlock({ error: 'actions must be a non-empty array of click, fill, or wait actions.' })];
    }
    const defaultDelayRaw = Number(input.delay_ms);
    const defaultDelay = Number.isFinite(defaultDelayRaw) ? Math.min(10000, Math.max(0, Math.round(defaultDelayRaw))) : 150;
    const results: Record<string, any>[] = [];
    let allOk = true;
    let stoppedAt: number | null = null;

    for (let index = 0; index < actions.length; index++) {
      const action = actions[index] || {};
      const type = String(action.type || '').toLowerCase();
      const entry: Record<string, any> = { index: index + 1, type };
      const actionDelayRaw = Number(action.delay_ms);
      const hasActionDelay = action.delay_ms !== undefined && action.delay_ms !== null && Number.isFinite(actionDelayRaw);
      try {
        if (type === 'click') {
          const selector = String(action.selector || '');
          if (!selector) throw new Error('selector is required for click.');
          const result = await this.adapter.click(selector);
          entry.ok = !result?.error;
          entry.result = result;
        } else if (type === 'fill') {
          const selector = String(action.selector || '');
          if (!selector) throw new Error('selector is required for fill.');
          const result = await this.adapter.fill(selector, String(action.value ?? ''));
          entry.ok = !result?.error;
          entry.result = result;
        } else if (type === 'wait') {
          const waitRaw = Number(action.wait_ms ?? action.ms ?? action.delay_ms ?? action.value);
          const waitMs = Number.isFinite(waitRaw) ? Math.min(60000, Math.max(0, Math.round(waitRaw))) : defaultDelay;
          await sleep(waitMs);
          entry.ok = true;
          entry.waited_ms = waitMs;
          results.push(entry);
          continue;
        } else {
          throw new Error(`Unknown batch action "${type}". Use click, fill, or wait.`);
        }
        if (!entry.ok) {
          allOk = false;
          entry.error = typeof entry.result?.error === 'string' ? entry.result.error : 'Action failed.';
        }
      } catch (error: any) {
        allOk = false;
        entry.ok = false;
        entry.error = error?.message || String(error);
      }
      results.push(entry);
      if (!entry.ok) {
        stoppedAt = index + 1;
        break;
      }
      const delayMs = hasActionDelay ? Math.min(10000, Math.max(0, Math.round(actionDelayRaw))) : defaultDelay;
      if (delayMs > 0) await sleep(delayMs);
    }

    if (stoppedAt !== null) {
      this.hooks.log(`Batch action failed at step ${stoppedAt}; stopped remaining steps.`, 'warn');
    }
    return [textBlock({ ok: allOk, executed: results.length, total: actions.length, stopped_at: stoppedAt ?? undefined, results })];
  }

  private setMode(input: Record<string, any>): ToolContentBlock[] {
    const mode: AgentMode = String(input.mode || '').toLowerCase() === 'autopilot' ? 'autopilot' : 'chat';
    this.switchMode(mode, typeof input.instructions === 'string' ? input.instructions : undefined);
    return [textBlock({
      status: mode === 'autopilot'
        ? 'Mode set to autopilot. The app is starting autopilot now. Reply briefly to the user and stop calling tools.'
        : 'Mode set to chat.',
      mode,
      instructions: this.autopilotInstructions || undefined
    })];
  }

  private async codeSandbox(input: Record<string, any>): Promise<Record<string, any>> {
    const variables: Record<string, any> = {
      ans: this.calculator.getAnsPlain(),
      ...this.calculator.getPlainScope()
    };
    const result = await runSandbox({
      code: String(input.code ?? ''),
      language: input.language === undefined ? 'javascript' : String(input.language),
      timeoutMs: input.timeout_ms,
      variables
    });
    if (result.ok && typeof result.numericValue === 'number' && Number.isFinite(result.numericValue)) {
      this.calculator.setAns(result.numericValue);
    }
    return {
      ...result,
      ans: this.calculator.getAnsPlain()
    };
  }

  private async calculateAnswer(input: Record<string, any>): Promise<ToolContentBlock[]> {
    const working = String(input.step_by_step_working || '');
    const final = String(input.final_answer || '');
    const settings = this.getSettings();

    const parsedMin = parseInt(String(input.min_human_delay_seconds ?? '60'), 10);
    const parsedMax = parseInt(String(input.max_human_delay_seconds ?? '120'), 10);
    const requestedMin = Math.max(0, Number.isFinite(parsedMin) ? parsedMin : 60);
    const requestedMax = Math.max(requestedMin, Number.isFinite(parsedMax) ? parsedMax : 120);
    const minSec = Math.min(settings.maxDelaySeconds, Math.max(settings.minDelaySeconds, requestedMin));
    const maxSec = Math.min(settings.maxDelaySeconds, Math.max(minSec, requestedMax));

    this.hooks.log(`Calculation:\nWorking: ${working}\nFinal Answer: ${final}`, 'info');

    if (!this.hasCalculatedForCurrentQuestion) {
      this.hasCalculatedForCurrentQuestion = true;
      let delaySec: number;
      if (settings.debugMode) {
        const debugDelay = Math.floor(Math.random() * 3) + 1;
        delaySec = Math.max(0, Math.min(debugDelay, settings.maxDelaySeconds));
        this.hooks.log(`Debug mode is on: shortened the human wait to ${delaySec}s (requested ${minSec}-${maxSec}s).`, 'info');
      } else {
        delaySec = Math.floor(Math.random() * (maxSec - minSec + 1)) + minSec;
        this.hooks.log(`AI calculated answer. Simulating average human solving time of ${delaySec}s (range ${minSec}-${maxSec}s).`, 'info');
      }
      for (let remaining = delaySec; remaining > 0; remaining--) {
        if (!this.hooks.isRunning()) break;
        this.hooks.status(`Simulating human thinking time... (${remaining}s remaining)`, 'info');
        await sleep(1000);
      }
      this.hooks.status(`Finished thinking (${delaySec}s). Executing answer entry...`, 'action');
    } else {
      this.hooks.log('Delay already applied for this question - skipping additional wait.', 'info');
    }

    this.currentCalculation = { working, answer: final };
    return [textBlock({ status: 'Calculation saved and verified. Now proceed to enter this exact answer using the correct button IDs.' })];
  }

  private getBookworkAnswer(input: Record<string, any>): ToolContentBlock[] {
    this.isBookworkCheck = true;
    const code = String(input.bookwork_code || '').trim();
    const entry = this.bookworks.find(code);
    if (entry) {
      this.bookworkLookup = { code, found: true };
      this.hooks.log(`Bookwork lookup: code="${code}" -> answer="${entry.answer}"`, 'info');
      return [textBlock({ found: true, bookwork_code: entry.code, answer: entry.answer })];
    }
    this.bookworkLookup = { code, found: false };
    this.hooks.log(`Bookwork lookup: code="${code}" - not found in store (${this.bookworks.list().length} entries).`, 'warn');
    return [textBlock({
      found: false,
      message: `No saved answer for bookwork code "${code}". You must solve it from the screen instead.`,
      all_saved_codes: this.bookworks.list().map(entry => entry.code)
    })];
  }

  private async readVisibleBookworkCode(): Promise<string> {
    const text = await this.adapter.readText().catch(() => '');
    const patterns = [
      /bookwork\s*(?:code)?\s*[:#-]?\s*([0-9]{1,3}[A-Za-z]?)/i,
      /(?:code|bookwork)\s+([0-9]{1,3}[A-Za-z]?)/i
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) return match[1].trim();
    }
    return '';
  }

  private async taskDone(input: Record<string, any>): Promise<ToolContentBlock[]> {
    this.previousMemory = String(input.memory_for_next_part || '');

    let bwCode = String(input.bookwork_code || '').trim();
    let bwAnswer = String(input.answer || '').trim();

    if (!this.isBookworkCheck) {
      if (!bwCode) bwCode = await this.readVisibleBookworkCode();
      if (!bwAnswer && this.currentCalculation) bwAnswer = this.currentCalculation.answer;
    } else if (this.bookworkLookup && this.bookworkLookup.found) {
      if (!bwCode) bwCode = this.bookworkLookup.code;
      if (!bwAnswer) {
        const entry = this.bookworks.find(this.bookworkLookup.code);
        if (entry) bwAnswer = entry.answer;
      }
    }

    if (this.bookworkLookup && !this.bookworkLookup.found) {
      this.isDone = false;
      const error = `Bookwork code "${this.bookworkLookup.code}" was not found in saved bookwork. Do not finish this check; solve/save the answer first or call get_screenshot_and_html again to identify the correct code.`;
      this.hooks.log('Refused task_done because bookwork verification failed.', 'warn');
      return [textBlock({ error })];
    }
    if (!this.isBookworkCheck && (!bwCode || !bwAnswer)) {
      this.isDone = false;
      const error = 'Bookwork was not saved. This normal question requires a non-empty bookwork_code and answer. Call get_screenshot_and_html, identify the code, then call task_done again with both values.';
      this.hooks.log('Refused task_done because bookwork code or answer was missing.', 'warn');
      return [textBlock({ error })];
    }

    this.isDone = true;
    if (bwCode && bwAnswer) {
      const working = this.currentCalculation ? this.currentCalculation.working : '';
      this.bookworks.upsert({
        code: bwCode,
        answer: bwAnswer,
        working: working || undefined,
        savedAt: new Date().toISOString()
      });
      this.hooks.log(`Saved Bookwork Code ${bwCode}: ${bwAnswer}`, 'info');
      if (this.hooks.onBookworksChanged) this.hooks.onBookworksChanged();
    }

    this.hasCalculatedForCurrentQuestion = false;
    this.hooks.log(`Task completed. Reason: ${input.message || 'Done'}`, 'info');
    if (this.previousMemory) {
      this.hooks.log(`Saved memory for next part: ${this.previousMemory}`, 'info');
    } else {
      this.hooks.log('No memory saved. Question fully finished.', 'info');
    }
    return [textBlock({ status: 'Task acknowledged as done. Bookwork was verified and saved.' })];
  }

  /** Format an entry for UI lists. */
  listBookworks(): Bookwork[] {
    return this.bookworks.list();
  }
}
