#!/usr/bin/env node
// Builds a self-contained SparxSolver desktop installer for the current OS.
// Everything (Node.js runtime, app bundles, node_modules, Playwright Chromium)
// is packed inside the SparxSolver install directory. Nothing is installed
// system-wide.
//
// Usage: node installer/build.mjs
// Env:
//   SPARX_VERSION   version string (default: package.json version)
//   NODE_VERSION    bundled Node.js version (default: 22.17.0)
//   GITHUB_REPOSITORY  owner/repo for the Scoop manifest URL

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INSTALLER_DIR = path.join(ROOT, 'installer');
const CACHE_DIR = path.join(INSTALLER_DIR, 'cache');
const STAGE_DIR = path.join(INSTALLER_DIR, 'stage');
const DIST_DIR = path.join(INSTALLER_DIR, 'dist');
const NODE_VERSION = process.env.NODE_VERSION || '22.17.0';
const PLATFORM = process.platform; // win32 | darwin | linux
const ARCH = process.arch; // x64 | arm64

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = process.env.SPARX_VERSION || pkg.version || '1.0.0';
const REPO = process.env.GITHUB_REPOSITORY || 'Sparx-Liberation-Front/SparxSolver';

function log(msg) {
  console.log(`[installer] ${msg}`);
}

function fail(msg) {
  console.error(`[installer] ERROR: ${msg}`);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  log(`$ ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (result.error) fail(`Could not run ${cmd}: ${result.error.message}`);
  if (result.status !== 0) fail(`${cmd} exited with code ${result.status}`);
}

function runNpm(args, opts = {}) {
  const npm = PLATFORM === 'win32' ? 'npm.cmd' : 'npm';
  run(npm, args, { shell: PLATFORM === 'win32', ...opts });
}

function copyDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, dereference: true });
}

function writeFile(file, content, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (mode) fs.chmodSync(file, mode);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) fail(`Download failed (${res.status}): ${url}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

function buildBundles() {
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    runNpm(['install', '--no-audit', '--no-fund'], { cwd: ROOT });
  }
  if (!fs.existsSync(path.join(ROOT, 'extension', 'node_modules'))) {
    runNpm(['install', '--no-audit', '--no-fund'], { cwd: path.join(ROOT, 'extension') });
  }
  runNpm(['run', 'build:all'], { cwd: ROOT });
  runNpm(['run', 'build'], { cwd: path.join(ROOT, 'extension') });
}

async function prepareStage() {
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(STAGE_DIR, { recursive: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  const payload = path.join(STAGE_DIR, 'payload');
  log('Staging app payload');
  copyDir(path.join(ROOT, 'dist_server'), path.join(payload, 'dist_server'));
  copyDir(path.join(ROOT, 'server'), path.join(payload, 'server'));
  copyDir(path.join(ROOT, 'extension', 'dist'), path.join(payload, 'extension', 'dist'));
  copyDir(path.join(ROOT, 'extension', 'public', 'katex'), path.join(payload, 'extension', 'public', 'katex'));
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(payload, 'package.json'));

  log('Installing production dependencies into payload');
  runNpm(['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: payload });

  log('Downloading bundled Chromium for Playwright');
  const browsersDir = path.join(payload, 'ms-playwright');
  run(process.execPath, [path.join(payload, 'node_modules', 'playwright', 'cli.js'), 'install', 'chromium', '--no-shell'], {
    cwd: payload,
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersDir }
  });

  log('Fetching portable Node.js runtime');
  const osName = PLATFORM === 'win32' ? 'win' : PLATFORM === 'darwin' ? 'darwin' : 'linux';
  const archiveExt = PLATFORM === 'win32' ? 'zip' : 'tar.gz';
  const dirName = `node-v${NODE_VERSION}-${osName}-${ARCH}`;
  const archivePath = path.join(CACHE_DIR, `${dirName}.${archiveExt}`);
  const extractedDir = path.join(CACHE_DIR, dirName);
  if (!fs.existsSync(extractedDir)) {
    await download(`https://nodejs.org/dist/v${NODE_VERSION}/${dirName}.${archiveExt}`, archivePath);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const systemTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const tarCmd = PLATFORM === 'win32' && fs.existsSync(systemTar) ? systemTar : 'tar';
    run(tarCmd, ['-xf', archivePath, '-C', CACHE_DIR]);
  }
  if (!fs.existsSync(extractedDir)) fail(`Node.js archive did not contain ${dirName}`);

  const runtimeDir = path.join(STAGE_DIR, 'runtime', 'node');
  copyDir(extractedDir, runtimeDir);

  return { payload, runtimeDir };
}

function buildWindows({ payload, runtimeDir }) {
  log('Packaging Windows NSIS installer');
  const appStage = path.join(STAGE_DIR, 'win', 'install');
  copyDir(payload, path.join(appStage, 'app'));
  copyDir(runtimeDir, path.join(appStage, 'runtime', 'node'));

  writeFile(path.join(appStage, 'SparxSolver.ico'), makeIcon());
  writeFile(
    path.join(appStage, 'SparxSolver.cmd'),
    `@echo off\r\ncd /d "%~dp0app"\r\n"%~dp0runtime\\node\\node.exe" "%~dp0app\\dist_server\\index.js" %*\r\n`
  );

  const outFile = path.join(DIST_DIR, 'sparxsolver-installer-windows.exe');
  const nsi = path.join(INSTALLER_DIR, 'windows', 'installer.nsi');

  let makensis = process.env.MAKENSIS || '';
  const candidates = [
    'C:\\Program Files (x86)\\NSIS\\makensis.exe',
    'C:\\Program Files\\NSIS\\makensis.exe'
  ];
  if (!makensis) {
    const onPath = spawnSync('makensis', ['/VERSION'], { shell: true, stdio: 'ignore' });
    if (onPath.status === 0) makensis = 'makensis';
  }
  if (!makensis) {
    makensis = candidates.find(candidate => fs.existsSync(candidate)) || '';
  }
  if (!makensis) fail('makensis not found. Install NSIS (choco install nsis) and retry.');

  run(makensis, [`/DVERSION=${VERSION}`, `/DSTAGE=${appStage}`, `/DOUTFILE=${outFile}`, nsi]);

  // Scoop manifest for the same NSIS installer.
  const fileName = 'sparxsolver-installer-windows.exe';
  const url = `https://github.com/${REPO}/releases/download/v${VERSION}/${fileName}`;
  const manifest = {
    version: VERSION,
    description: 'SparxSolver desktop app',
    homepage: `https://github.com/${REPO}`,
    license: 'ISC',
    architecture: {
      '64bit': { url, hash: sha256(outFile) }
    },
    installer: {
      file: fileName,
      args: ['/S', '/D=$dir']
    },
    uninstaller: {
      file: 'Uninstall.exe',
      args: ['/S']
    },
    bin: 'SparxSolver.cmd',
    checkver: { github: `https://github.com/${REPO}` },
    autoupdate: {
      architecture: {
        '64bit': { url: `https://github.com/${REPO}/releases/download/v$version/${fileName}` }
      }
    }
  };
  writeFile(path.join(DIST_DIR, 'sparxsolver.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  log(`Built ${outFile}`);
}

function buildLinux({ payload, runtimeDir }) {
  log('Packaging Linux .deb installer');
  const pkgRoot = path.join(STAGE_DIR, 'linux', 'pkg');
  const optDir = path.join(pkgRoot, 'opt', 'sparxsolver');
  copyDir(payload, path.join(optDir, 'app'));
  copyDir(runtimeDir, path.join(optDir, 'runtime', 'node'));

  const launcher = `#!/bin/sh
APP_DIR="/opt/sparxsolver/app"
cd "$APP_DIR" || exit 1
exec "/opt/sparxsolver/runtime/node/bin/node" "$APP_DIR/dist_server/index.js" "$@"
`;
  writeFile(path.join(optDir, 'sparxsolver'), launcher, 0o755);
  writeFile(
    path.join(pkgRoot, 'usr', 'bin', 'sparxsolver'),
    '#!/bin/sh\nexec /opt/sparxsolver/sparxsolver "$@"\n',
    0o755
  );
  writeFile(
    path.join(pkgRoot, 'usr', 'bin', 'sparxsolver-uninstall'),
    `#!/bin/sh
# Removes SparxSolver and its user data.
rm -rf "$HOME/.local/share/sparxsolver" "$HOME/.config/sparxsolver"
if [ "$(id -u)" -eq 0 ]; then
  dpkg -r sparxsolver
elif command -v sudo >/dev/null 2>&1; then
  sudo dpkg -r sparxsolver
else
  echo "Run this uninstaller with root privileges."
  exit 1
fi
`,
    0o755
  );
  writeFile(
    path.join(pkgRoot, 'usr', 'share', 'applications', 'sparxsolver.desktop'),
    `[Desktop Entry]
Type=Application
Name=SparxSolver
Comment=Automated homework assistant for Sparx Maths and Sparx Science
Exec=/opt/sparxsolver/sparxsolver
Icon=sparxsolver
Terminal=false
Categories=Utility;Education;
`
  );
  copyDir(
    path.join(ROOT, 'server', 'sparx.png'),
    path.join(pkgRoot, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps', 'sparxsolver.png')
  );

  const debArch = ARCH === 'arm64' ? 'arm64' : ARCH === 'ia32' ? 'i386' : 'amd64';
  writeFile(
    path.join(pkgRoot, 'DEBIAN', 'control'),
    `Package: sparxsolver
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${debArch}
Maintainer: Sparx Liberation Front <noreply@users.noreply.github.com>
Description: SparxSolver desktop app
 Automated homework assistant for Sparx Maths and Sparx Science.
`
  );
  writeFile(
    path.join(pkgRoot, 'DEBIAN', 'postinst'),
    `#!/bin/sh
chmod +x /opt/sparxsolver/sparxsolver /usr/bin/sparxsolver /usr/bin/sparxsolver-uninstall 2>/dev/null || true
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
exit 0
`,
    0o755
  );

  const outFile = path.join(DIST_DIR, 'sparxsolver-installer-linux.deb');
  run('dpkg-deb', ['--build', '--root-owner-group', pkgRoot, outFile]);
  log(`Built ${outFile}`);
}

function buildMacos({ payload, runtimeDir }) {
  log('Packaging macOS .pkg installer');
  const appDir = path.join(STAGE_DIR, 'macos', 'root', 'Applications', 'SparxSolver.app');
  const contents = path.join(appDir, 'Contents');
  const resources = path.join(contents, 'Resources');
  copyDir(payload, path.join(resources, 'app'));
  copyDir(runtimeDir, path.join(resources, 'runtime', 'node'));

  writeFile(
    path.join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>SparxSolver</string>
  <key>CFBundleIdentifier</key><string>com.sparxsolver.app</string>
  <key>CFBundleName</key><string>SparxSolver</string>
  <key>CFBundleDisplayName</key><string>SparxSolver</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`
  );

  writeFile(
    path.join(contents, 'MacOS', 'SparxSolver'),
    `#!/bin/bash
CONTENTS="$(cd "$(dirname "$0")/.." && pwd)"
APP="$CONTENTS/Resources/app"
cd "$APP" || exit 1
exec "$CONTENTS/Resources/runtime/node/bin/node" "$APP/dist_server/index.js" "$@"
`,
    0o755
  );

  writeFile(
    path.join(resources, 'uninstall.sh'),
    `#!/bin/bash
USER_HOME="$HOME"
if [ "$(id -u)" -ne 0 ]; then
  if command -v osascript >/dev/null 2>&1; then
    osascript -e "do shell script \\"rm -rf '/Applications/SparxSolver.app' '/usr/local/bin/sparxsolver' '/usr/local/bin/sparxsolver-uninstall' '$USER_HOME/Library/Application Support/SparxSolver'\\" with administrator privileges"
    echo "SparxSolver was removed."
    exit 0
  fi
  echo "Run this uninstaller with sudo."
  exit 1
fi
rm -rf "/Applications/SparxSolver.app" /usr/local/bin/sparxsolver /usr/local/bin/sparxsolver-uninstall
if [ -n "$SUDO_USER" ]; then
  rm -rf "/Users/$SUDO_USER/Library/Application Support/SparxSolver"
fi
echo "SparxSolver was removed."
`,
    0o755
  );

  const scriptsDir = path.join(STAGE_DIR, 'macos', 'scripts');
  writeFile(
    path.join(scriptsDir, 'postinstall'),
    `#!/bin/bash
set -e
APP="/Applications/SparxSolver.app"
chmod +x "$APP/Contents/MacOS/SparxSolver" "$APP/Contents/Resources/uninstall.sh"
mkdir -p /usr/local/bin
ln -sf "$APP/Contents/MacOS/SparxSolver" /usr/local/bin/sparxsolver
ln -sf "$APP/Contents/Resources/uninstall.sh" /usr/local/bin/sparxsolver-uninstall
exit 0
`,
    0o755
  );

  const outFile = path.join(DIST_DIR, 'sparxsolver-installer-macos.pkg');
  run('pkgbuild', [
    '--root', path.join(STAGE_DIR, 'macos', 'root'),
    '--identifier', 'com.sparxsolver.installer',
    '--version', VERSION,
    '--scripts', scriptsDir,
    '--ownership', 'recommended',
    '--install-location', '/',
    outFile
  ]);
  log(`Built ${outFile}`);
}

// Simple 32x32 Windows icon: purple tile with a white pixel "S".
function makeIcon() {
  const size = 32;
  const pixels = Buffer.alloc(size * size * 4);
  const glyph = [
    '0111110',
    '1100011',
    '1100000',
    '0110000',
    '0011110',
    '0000111',
    '0000011',
    '1100011',
    '0111110'
  ];
  const scale = 2;
  const offsetX = 9;
  const offsetY = 7;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // BGRA, bottom-up rows are handled below.
      let r = 0x6c, g = 0x63, b = 0xff, a = 255;
      const gx = Math.floor((x - offsetX) / scale);
      const gy = Math.floor((y - offsetY) / scale);
      if (
        gx >= 0 && gy >= 0 && gy < glyph.length && gx < glyph[0].length &&
        glyph[gy][gx] === '1'
      ) {
        r = 255; g = 255; b = 255;
      }
      const dst = ((size - 1 - y) * size + x) * 4;
      pixels[dst] = b;
      pixels[dst + 1] = g;
      pixels[dst + 2] = r;
      pixels[dst + 3] = a;
    }
  }
  const AND_MASK = Buffer.alloc((size * size) / 8);
  const iconHeader = Buffer.alloc(6 + 16);
  iconHeader.writeUInt16LE(0, 0);
  iconHeader.writeUInt16LE(1, 2);
  iconHeader.writeUInt16LE(1, 4);
  iconHeader.writeUInt8(size, 6);
  iconHeader.writeUInt8(size, 7);
  iconHeader.writeUInt8(0, 8);
  iconHeader.writeUInt8(0, 9);
  iconHeader.writeUInt16LE(1, 10);
  iconHeader.writeUInt16LE(32, 12);
  const imageSize = 40 + pixels.length + AND_MASK.length;
  iconHeader.writeUInt32LE(imageSize, 14);
  iconHeader.writeUInt32LE(22, 18);

  const dib = Buffer.alloc(40);
  dib.writeUInt32LE(40, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8);
  dib.writeUInt16LE(1, 12);
  dib.writeUInt16LE(32, 14);
  dib.writeUInt32LE(0, 16);
  dib.writeUInt32LE(0, 20);
  return Buffer.concat([iconHeader, dib, pixels, AND_MASK]);
}

async function main() {
  log(`SparxSolver installer ${VERSION} for ${PLATFORM}/${ARCH}`);
  buildBundles();
  const staged = await prepareStage();

  if (PLATFORM === 'win32') buildWindows(staged);
  else if (PLATFORM === 'darwin') buildMacos(staged);
  else if (PLATFORM === 'linux') buildLinux(staged);
  else fail(`Unsupported platform: ${PLATFORM}`);

  log('Done. Output files:');
  for (const name of fs.readdirSync(DIST_DIR)) {
    log(`  installer/dist/${name}`);
  }
}

main().catch(error => fail(error?.stack || String(error)));
