import os from 'os';
import path from 'path';
import fs from 'fs';

/**
 * True when the app runs from an installed bundle that ships its own Node,
 * node_modules, and Playwright browsers next to dist_server/.
 */
export function isPackaged(): boolean {
  if (process.env.SPARX_PACKAGED === '1') return true;
  return fs.existsSync(path.resolve(__dirname, '../ms-playwright'));
}

/**
 * Writable data directory. Developer runs keep using the repository folder;
 * installed builds keep user data in the per-user application data folder so
 * the install directory can stay read-only.
 */
export function getDataDir(): string {
  if (process.env.SPARX_DATA_DIR) return path.resolve(process.env.SPARX_DATA_DIR);
  if (!isPackaged()) return path.resolve(process.cwd());
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'SparxSolver');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'SparxSolver');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'sparxsolver');
}
