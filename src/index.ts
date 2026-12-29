// Some packaged runtimes report an older Node version to Playwright; normalise it.
try {
  delete (process.versions as any).node;
  (process.versions as any).node = '20.0.0';
} catch (e) {
  try {
    Object.defineProperty(process.versions, 'node', { value: '20.0.0', configurable: true, writable: true });
  } catch (err) {}
}

import path from 'path';
import fs from 'fs';
import { setContext } from './server';
import { getDataDir } from './paths';

(async () => {
  // Installed builds ship Chromium in <app>/ms-playwright.
  const bundledBrowsers = path.resolve(__dirname, '../ms-playwright');
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(bundledBrowsers)) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers;
  }

  const { chromium } = require('playwright');

  let extensionPath = path.resolve(__dirname, '../extension/dist');
  if (!fs.existsSync(extensionPath)) {
    extensionPath = path.resolve(process.cwd(), 'extension/dist');
  }

  const dataDir = getDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  const browserDataDir = path.join(dataDir, 'browser-data');

  const context = await chromium.launchPersistentContext(browserDataDir, {
    headless: false,
    viewport: null,
    args: [
      '--start-maximized',
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`
    ]
  });

  setContext(context);

  console.log('[SparxSolver] Application started! Server running at http://localhost:3000');
  console.log('[SparxSolver] MCP server hosted at http://127.0.0.1:3000/mcp');
  console.log('[SparxSolver] Keep this terminal window open. Closing it will exit the application.');

  context.on('close', () => {
    console.log('[SparxSolver] Browser window closed. Shutting down application...');
    process.exit(0);
  });

  await new Promise(resolve => setTimeout(resolve, 1000));

  const page = await context.newPage();
  await page.goto('http://localhost:3000');
  // Close the empty tab the browser opens at launch so only real pages remain.
  for (const other of context.pages()) {
    if (other === page) continue;
    const url = other.url();
    if (url === 'about:blank' || url === 'chrome://newtab/') {
      await other.close().catch(() => {});
    }
  }

  const cleanup = async () => {
    console.log('[SparxSolver] Shutting down...');
    try { await context.close(); } catch (e) {}
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
})();
