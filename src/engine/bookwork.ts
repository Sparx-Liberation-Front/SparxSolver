import type { Bookwork } from './types';

export class BookworkStore {
  private entries: Bookwork[] = [];

  list(): Bookwork[] {
    return this.entries;
  }

  find(code: string): Bookwork | undefined {
    const key = String(code || '').trim().toLowerCase();
    return this.entries.find(entry => entry.code.trim().toLowerCase() === key);
  }

  upsert(input: Partial<Bookwork> & { code: string }): Bookwork | null {
    const code = String(input.code || '').trim();
    if (!code) return null;
    const existing = this.find(code);
    const next: Bookwork = {
      code: existing?.code || code,
      answer: String(input.answer ?? existing?.answer ?? ''),
      working: input.working || existing?.working || '',
      info: input.info || existing?.info || '',
      savedAt: input.savedAt || existing?.savedAt || new Date().toISOString()
    };
    if (existing) {
      Object.assign(existing, next);
      return existing;
    }
    this.entries.push(next);
    return next;
  }

  /** Replaces the whole store (used by the mobile UI sync). */
  setAll(entries: unknown): void {
    if (!Array.isArray(entries)) return;
    this.entries = entries
      .filter((entry: any) => entry && typeof entry.code === 'string' && entry.code.trim())
      .map((entry: any) => ({
        code: entry.code.trim(),
        answer: String(entry.answer ?? ''),
        working: String(entry.working ?? ''),
        info: String(entry.info ?? ''),
        savedAt: String(entry.savedAt ?? '')
      }));
  }

  /** Merges incoming entries into the store, keeping existing fields that are omitted. */
  mergeIncoming(entries: unknown): void {
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!entry || typeof entry.code !== 'string' || !entry.code.trim()) continue;
      this.upsert({
        code: entry.code,
        answer: String(entry.answer ?? ''),
        working: typeof entry.working === 'string' ? entry.working : '',
        info: typeof entry.info === 'string' ? entry.info : '',
        savedAt: typeof entry.savedAt === 'string' ? entry.savedAt : ''
      });
    }
  }

  deleteOne(code: string): void {
    const key = String(code || '').trim().toLowerCase();
    this.entries = this.entries.filter(entry => entry.code.trim().toLowerCase() !== key);
  }

  clear(): void {
    this.entries = [];
  }
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function mathMarkup(value: string): string {
  const escaped = escapeHtml(value);
  if (escaped.includes('$') || escaped.includes('\\(') || escaped.includes('\\[')) return escaped;
  if (/\\(frac|sqrt|times|cdot|pm|leq|geq|text)\b/.test(escaped)) return `$${escaped}$`;
  if (/=/.test(escaped) && !/^Check:/i.test(escaped)) return `$${escaped}$`;
  return escaped;
}

export function exportBookworkMarkdown(bookworks: Bookwork[]): string {
  return bookworks.map(entry => [
    `## Bookwork ${entry.code}`,
    entry.savedAt ? `**Saved:** ${entry.savedAt}` : '',
    `**Answer:** ${entry.answer}`,
    '',
    '### Working',
    entry.working || 'Working not captured.',
    entry.info ? `\n### Notes\n${entry.info}` : ''
  ].join('\n')).join('\n\n') + '\n';
}

export function exportBookworkHtml(bookworks: Bookwork[]): string {
  const sections = bookworks.map(entry => `
    <article>
      <h2>Bookwork ${escapeHtml(entry.code)}</h2>
      ${entry.savedAt ? `<p><strong>Saved:</strong> ${escapeHtml(entry.savedAt)}</p>` : ''}
      <p><strong>Answer:</strong> ${mathMarkup(entry.answer)}</p>
      <h3>Working</h3>
      <div>${(entry.working || 'Working not captured.').split(/\r?\n/).map(line => `<div>${mathMarkup(line)}</div>`).join('')}</div>
      ${entry.info ? `<h3>Notes</h3><p>${escapeHtml(entry.info).replace(/\n/g, '<br>')}</p>` : ''}
    </article>
  `).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Sparx bookwork</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css"><style>body{font-family:system-ui,sans-serif;max-width:800px;margin:40px auto;padding:0 20px}article{border-bottom:1px solid #ddd;padding:0 0 24px;margin-bottom:24px}.katex{font-size:1.05em}</style></head><body><main>${sections}</main><script src="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.js"><\/script><script src="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/contrib/auto-render.min.js"><\/script><script>renderMathInElement(document.body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false},{left:'\\\\(',right:'\\\\)',display:false},{left:'\\\\[',right:'\\\\]',display:true}],throwOnError:false});<\/script></body></html>`;
}
