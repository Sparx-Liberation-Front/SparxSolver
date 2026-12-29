import type { BrowserContext, Page } from 'playwright';
import type { PageAdapter } from '../engine/agent/runtime';
import type { ImagePart, ScanResult, ClickResult, FillResult, EvaluateResult } from '../engine/types';
import { pageEngineExpression } from '../engine/pageEngine';

/** Desktop page adapter: drives the shared page engine inside Playwright. */
export class PlaywrightPageAdapter implements PageAdapter {
  constructor(private getContext: () => BrowserContext | null) {}

  private resolvePage(): Page | null {
    const context = this.getContext();
    if (!context) return null;
    const pages = context.pages();
    const sparxPage = pages.find(page => page.url().includes('sparx'));
    return sparxPage || (pages.length > 0 ? pages[0] : null);
  }

  private async requirePage(): Promise<Page> {
    const page = this.resolvePage();
    if (!page) throw new Error('Browser page lost.');
    return page;
  }

  isAvailable(): boolean {
    return this.resolvePage() !== null;
  }

  private async ensureEngine(page: Page): Promise<void> {
    const installed = await page.evaluate(() => typeof (globalThis as any).__SparxPageEngine !== 'undefined');
    if (!installed) {
      await page.evaluate(`globalThis.__SparxPageEngine = ${pageEngineExpression()};`);
    }
  }

  async scan(selector?: string): Promise<ScanResult> {
    const page = await this.requirePage();
    await this.ensureEngine(page);
    return page.evaluate((sel) => (globalThis as any).__SparxPageEngine.scan(sel), selector);
  }

  async click(selector: string): Promise<ClickResult> {
    const page = await this.requirePage();
    await this.ensureEngine(page);
    return page.evaluate((sel) => (globalThis as any).__SparxPageEngine.click(sel), selector);
  }

  async fill(selector: string, value: string): Promise<FillResult> {
    const page = await this.requirePage();
    await this.ensureEngine(page);
    return page.evaluate(({ sel, val }) => (globalThis as any).__SparxPageEngine.fill(sel, val), { sel: selector, val: value });
  }

  async evaluate(script: string): Promise<EvaluateResult> {
    const page = await this.requirePage();
    await this.ensureEngine(page);
    return page.evaluate((code) => (globalThis as any).__SparxPageEngine.evaluate(code), script);
  }

  async readText(): Promise<string> {
    const page = await this.requirePage();
    return page.locator('body').innerText().catch(() => '');
  }

  async capture(selector?: string): Promise<{ fullPage?: ImagePart; graphCrops?: ImagePart[] } | null> {
    const page = await this.requirePage();
    const fullPage = await page.screenshot({ type: 'png', fullPage: true });
    const target = selector ? page.locator(selector).first() : page.locator('body').first();
    if (await target.count() === 0) {
      return { fullPage: { data: fullPage.toString('base64'), mimeType: 'image/png' }, graphCrops: [] };
    }

    const graphCrops: ImagePart[] = [];
    const graphTargets = target.locator('canvas, svg, img, [role="img"], [aria-label*="graph" i], [aria-label*="chart" i]');
    const count = Math.min(await graphTargets.count(), 3);
    for (let index = 0; index < count; index++) {
      const graph = graphTargets.nth(index);
      const box = await graph.boundingBox();
      if (box && box.width >= 120 && box.height >= 100) {
        const shot = await graph.screenshot({ type: 'png' });
        graphCrops.push({ data: shot.toString('base64'), mimeType: 'image/png' });
      }
    }
    return {
      fullPage: { data: fullPage.toString('base64'), mimeType: 'image/png' },
      graphCrops
    };
  }
}
