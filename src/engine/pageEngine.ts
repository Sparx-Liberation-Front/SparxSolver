import type { PageEngineApi } from './types';

/**
 * The shared page automation engine.
 *
 * This function MUST stay completely self-contained (no references to module
 * scope or imports) so it can run in two places from one source:
 *   - Mobile: imported and called directly inside the Flutter WebView bridge.
 *   - Desktop: serialised with `.toString()` and injected into Playwright pages.
 */
export function sparxPageEngine(): PageEngineApi {
  function sleep(ms: number): Promise<void> {
    return new Promise<void>(resolve => setTimeout(resolve, ms));
  }

  function readNodeText(node: Element): string {
    const annotation = node.querySelector('.katex-mathml annotation');
    if (annotation && annotation.textContent) return annotation.textContent.trim();
    return (((node as HTMLElement).innerText || '').trim()).replace(/\n/g, ' ');
  }

  function describeElement(node: Element, selector: string): any {
    const id = node.getAttribute('data-ai-id') || '';
    return {
      selector: id ? `[data-ai-id="${id}"]` : selector,
      data_ai_id: id,
      tag: node.tagName.toLowerCase(),
      role: node.getAttribute('role') || '',
      text: readNodeText(node).slice(0, 120),
      ariaLabel: node.getAttribute('aria-label') || '',
      slot: node.getAttribute('data-slot') || ''
    };
  }

  function normalise(value: string): string {
    return String(value)
      .replace(/\s+/g, '')
      .replace(/[\u2212\u2013\u2014\u2015\u2796\u2010\u2011]/g, '-')
      .replace(/^\{/, '')
      .replace(/\}$/, '')
      .replace(/\\frac\{(\d+)\}\{(\d+)\}/g, '$1/$2');
  }

  function stripLatex(value: string): string {
    return String(value)
      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1/$2')
      .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
      .replace(/\\left|\\right|\\cdot|\\times/g, '')
      .replace(/[{}\\]/g, '')
      .replace(/\s+/g, '');
  }

  function isEditable(node: Element | null): boolean {
    if (!node) return false;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (el.isContentEditable) return true;
    if (tag === 'textarea') return true;
    if (tag === 'input') {
      const type = ((el as HTMLInputElement).type || '').toLowerCase();
      return ['text', 'number', 'search', ''].indexOf(type) >= 0;
    }
    return false;
  }

  function triggerFullClick(el: HTMLElement): void {
    try { el.focus(); } catch (e) {}

    try {
      if (typeof Touch !== 'undefined' && typeof TouchEvent !== 'undefined') {
        const touch = new Touch({ identifier: Date.now(), target: el, clientX: 0, clientY: 0 });
        ['touchstart', 'touchend'].forEach(type => {
          el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: [touch], targetTouches: [touch], changedTouches: [touch] }));
        });
      }
    } catch (e) {}

    ['pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click'].forEach(type => {
      try { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window })); } catch (e) {}
    });

    if (typeof el.click === 'function') {
      try { el.click(); } catch (e) {}
    }
  }

  function setNativeValue(target: HTMLElement, text: string): void {
    const tag = target.tagName.toLowerCase();
    try { target.focus(); } catch (e) {}

    if (target.isContentEditable && tag !== 'input' && tag !== 'textarea') {
      try {
        document.execCommand('selectAll');
        document.execCommand('insertText', false, text);
      } catch (e) {}
      if (((target.innerText || '').trim()) !== text) target.textContent = text;
      target.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      target.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return;
    }

    const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const tracker = (target as any)._valueTracker;
    if (tracker) tracker.setValue('');
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(target, text); else (target as any).value = text;

    for (let i = 0; i < text.length; i++) {
      try { target.dispatchEvent(new KeyboardEvent('keydown', { key: text[i], bubbles: true })); } catch (e) {}
      try { target.dispatchEvent(new KeyboardEvent('keypress', { key: text[i], bubbles: true })); } catch (e) {}
      try { target.dispatchEvent(new KeyboardEvent('keyup', { key: text[i], bubbles: true })); } catch (e) {}
    }

    target.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    target.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  function collectElements(scope: Element | Document, preserveExistingIds: boolean): any[] {
    let idCounter = preserveExistingIds ? Date.now() : 1;
    const results: any[] = [];
    const seen: any[] = [];
    const selector = 'button, [role="button"], [tabindex="0"], [tabindex="-1"], input, textarea, a, [role="option"], [contenteditable="true"]';
    const nodes = scope.querySelectorAll(selector);

    nodes.forEach(node => {
      if (seen.indexOf(node) >= 0) return;
      seen.push(node);
      let id = preserveExistingIds ? node.getAttribute('data-ai-id') : '';
      if (!id) {
        id = preserveExistingIds ? `__new_${idCounter++}` : String(idCounter++);
        node.setAttribute('data-ai-id', id);
      }
      const text = readNodeText(node);
      const ariaLabel = node.getAttribute('aria-label') || '';
      const slot = node.getAttribute('data-slot') || '';
      const role = node.getAttribute('role') || '';
      const tag = node.tagName.toLowerCase();
      const textInput = isEditable(node);
      if (text || ariaLabel || slot || textInput) {
        results.push({
          data_ai_id: id,
          selector: `[data-ai-id="${id}"]`,
          tag: tag,
          role: role,
          text: text,
          ariaLabel: ariaLabel,
          slot: slot,
          isTextInput: textInput
        });
      }
    });

    return results;
  }

  function scan(selector?: string): any {
    let scope: Element = document.body;
    if (selector) {
      const found = document.querySelector(selector);
      if (!found) return { htmlSnippet: '', interactiveElements: [], error: `Selector ${selector} not found.` };
      scope = found;
    }
    return {
      htmlSnippet: (scope.innerHTML || '').substring(0, 4000),
      interactiveElements: collectElements(scope, false)
    };
  }

  async function click(selector: string): Promise<any> {
    let el = document.querySelector(selector) as HTMLElement | null;
    if (!el) {
      const wanted = ['answer', 'submit', 'continue', 'check'];
      const candidates = Array.from(document.querySelectorAll('button, [role="button"], a'));
      const match = candidates.find(node => wanted.indexOf((((node as HTMLElement).innerText || '').trim()).toLowerCase()) >= 0);
      if (match) el = match as HTMLElement;
    }
    if (!el) return { error: `Selector ${selector} not found.` };
    const clicked = describeElement(el, selector);

    const btnParent = el.closest('button, [role="button"]') as HTMLElement | null;
    triggerFullClick(el);
    if (btnParent && btnParent !== el) triggerFullClick(btnParent);

    await sleep(600);
    const freshElements = collectElements(document, true);
    return {
      status: 'Clicked successfully.',
      clicked,
      note: 'Some new elements appeared and have been assigned __new_ IDs (listed below). IMPORTANT: __new_ IDs are ONLY valid for playwright_click (e.g. to select a dropdown option). NEVER pass a __new_ ID to playwright_fill - that will hit a button instead of the answer slot and corrupt the input. For playwright_fill, always use the numeric IDs from the last get_screenshot_and_html call.',
      interactiveElements: freshElements
    };
  }

  function collectTiles(): any[] {
    const candidates = document.querySelectorAll('button, [role="button"], [tabindex="0"], [tabindex="-1"]');
    const seen: any[] = [];
    const tiles: any[] = [];
    let idCounter = Date.now();
    candidates.forEach(node => {
      if (seen.indexOf(node) >= 0) return;
      seen.push(node);
      const annotation = node.querySelector('.katex-mathml annotation');
      const text = annotation && annotation.textContent
        ? annotation.textContent.trim()
        : ((((node as HTMLElement).innerText || '').trim()).replace(/\s+/g, ' '));
      if (!text) return;
      const existingId = node.getAttribute('data-ai-id');
      const id = existingId || `__t_${idCounter++}`;
      if (!existingId) node.setAttribute('data-ai-id', id);
      tiles.push({ el: node as HTMLElement, text: text, selector: `[data-ai-id="${id}"]` });
    });
    return tiles;
  }

  async function fill(selector: string, value: string): Promise<any> {
    const val = String(value == null ? '' : value).trim();
    if (!val) return { error: 'No value was provided to fill.' };
    if (selector.indexOf('__new_') >= 0 || selector.indexOf('__t_') >= 0) {
      return { error: 'Invalid selector: __new_ and __t_ IDs point to buttons or keypad tiles, not answer slots. Call get_screenshot_and_html first to get the numeric data-ai-id for the answer slot, then call playwright_fill again.' };
    }

    const el = document.querySelector(selector) as HTMLElement | null;
    if (!el) return { error: `Selector ${selector} not found.` };
    const filled = { ...describeElement(el, selector), value: val };

    if (isEditable(el)) {
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== el) { try { active.blur(); } catch (e) {} }
      await sleep(150);
      triggerFullClick(el);
      await sleep(150);
      setNativeValue(el, val);
      await sleep(150);
      try { el.dispatchEvent(new Event('blur', { bubbles: true })); } catch (e) {}
      return { status: `Typed "${val}" directly into editable element.`, filled };
    }

    // Target is an answer slot: click it to open the keypad or tile drawer.
    triggerFullClick(el);
    await sleep(700);

    const focused = document.activeElement as HTMLElement | null;
    if (focused && isEditable(focused)) {
      setNativeValue(focused, val);
      await sleep(200);
      try { focused.dispatchEvent(new Event('blur', { bubbles: true })); } catch (e) {}
      return { status: `Typed "${val}" into focused editable after clicking slot.`, filled };
    }

    const tiles = collectTiles();
    const clearTile = tiles.find(t => {
      const txt = t.text.toLowerCase();
      return txt === 'clear' || txt === 'delete' || txt === 'backspace' || txt === 'c' || txt === '⌫' || txt === 'del';
    });
    if (clearTile) {
      triggerFullClick(clearTile.el);
      await sleep(150);
    }

    const normVal = normalise(val);
    const exact = tiles.find(t => normalise(t.text) === normVal);
    if (exact) {
      triggerFullClick(exact.el);
      await sleep(300);
      return { status: `Filled "${val}" by clicking tile "${exact.text}".`, filled };
    }

    let allMatched = true;
    for (let i = 0; i < val.length; i++) {
      const normChar = normalise(val[i]);
      const charTile = tiles.find(t => normalise(t.text) === normChar);
      if (charTile) {
        triggerFullClick(charTile.el);
        await sleep(180);
      } else {
        allMatched = false;
      }
    }
    if (allMatched) {
      return { status: `Filled "${val}" character-by-character using keypad buttons.`, filled };
    }

    const normValStripped = stripLatex(normVal);
    const fuzzy = tiles.find(t => stripLatex(normalise(t.text)) === normValStripped) ||
      tiles.find(t => normValStripped && stripLatex(normalise(t.text)).indexOf(normValStripped) >= 0 && normValStripped.length > 1) ||
      tiles.find(t => stripLatex(normalise(t.text)).length > 1 && normValStripped.indexOf(stripLatex(normalise(t.text))) >= 0);
    if (fuzzy) {
      triggerFullClick(fuzzy.el);
      await sleep(300);
      return { status: `Filled "${val}" by ID-based tile click.`, filled };
    }

    return { error: `Could not find a matching tile or keypad button for "${val}".` };
  }

  async function evaluate(script: string): Promise<any> {
    try {
      const indirectEval = eval;
      const result = indirectEval(script);
      return { result: String(result) };
    } catch (e: any) {
      return { error: e && e.message ? e.message : String(e) };
    }
  }

  return { scan: scan, click: click, fill: fill, evaluate: evaluate };
}

/** Expression used to install the engine into a Playwright page. */
export function pageEngineExpression(): string {
  // Bundlers/transpilers may add `keepNames` helpers (__name) around nested
  // functions. Provide the helper in the injected scope so the serialised
  // function stays completely self-contained.
  return `(function () {
    function __name(fn, name) { try { Object.defineProperty(fn, 'name', { value: name, configurable: true }); } catch (e) {} return fn; }
    return (${sparxPageEngine.toString()})();
  })()`;
}

/** Reference to the injected desktop engine (typed loosely to avoid DOM types in Node). */
export function desktopEngine(): PageEngineApi {
  return (globalThis as any).__SparxPageEngine;
}
