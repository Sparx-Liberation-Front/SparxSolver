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
import zlib from 'node:zlib';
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
const VERSION = process.env.SPARX_VERSION || pkg.version || '2.0.0';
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

  const logoPath = path.join(ROOT, 'extension', 'public', 'logo.png');
  writeFile(path.join(appStage, 'SparxSolver.ico'), encodeIco(readPng(logoPath), [16, 32, 48, 64, 128, 256]));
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
  const logo = readPng(path.join(ROOT, 'extension', 'public', 'logo.png'));
  writeFile(
    path.join(pkgRoot, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps', 'sparxsolver.png'),
    encodePng(resizeImage(logo, 256, 256))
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
  const logo = readPng(path.join(ROOT, 'extension', 'public', 'logo.png'));
  writeFile(path.join(resources, 'SparxSolver.icns'), encodeIcns(logo));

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
  <key>CFBundleIconFile</key><string>SparxSolver</string>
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

// ---- Image helpers: read logo.png and build .ico / .icns / PNG icons ----

function readPng(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) fail(`Not a PNG file: ${file}`);
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idat = [];
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || interlace !== 0) {
        fail('logo.png must be an 8-bit non-interlaced RGB or RGBA PNG.');
      }
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (!width || !height) fail(`Invalid PNG: ${file}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = Buffer.from(raw.subarray(pos, pos + stride));
    pos += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      if (filter === 1) row[i] = (row[i] + a) & 255;
      else if (filter === 2) row[i] = (row[i] + b) & 255;
      else if (filter === 3) row[i] = (row[i] + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        row[i] = (row[i] + pr) & 255;
      }
    }
    for (let x = 0; x < width; x++) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      pixels[dst] = row[src];
      pixels[dst + 1] = row[src + 1];
      pixels[dst + 2] = row[src + 2];
      pixels[dst + 3] = channels === 4 ? row[src + 3] : 255;
    }
    prev = row;
  }
  return { width, height, pixels };
}

function resizeImage(image, width, height) {
  const out = Buffer.alloc(width * height * 4);
  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  for (let y = 0; y < height; y++) {
    const sy = ((y + 0.5) * image.height) / height - 0.5;
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = ((x + 0.5) * image.width) / width - 0.5;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      let r = 0, g = 0, b = 0, a = 0;
      for (const [dx, wx] of [[0, 1 - fx], [1, fx]]) {
        for (const [dy, wy] of [[0, 1 - fy], [1, fy]]) {
          const weight = wx * wy;
          if (weight === 0) continue;
          const px = clamp(x0 + dx, image.width - 1);
          const py = clamp(y0 + dy, image.height - 1);
          const idx = (py * image.width + px) * 4;
          r += image.pixels[idx] * weight;
          g += image.pixels[idx + 1] * weight;
          b += image.pixels[idx + 2] * weight;
          a += image.pixels[idx + 3] * weight;
        }
      }
      const dst = (y * width + x) * 4;
      out[dst] = Math.round(r);
      out[dst + 1] = Math.round(g);
      out[dst + 2] = Math.round(b);
      out[dst + 3] = Math.round(a);
    }
  }
  return { width, height, pixels: out };
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(image) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(image.width, 0);
  ihdr.writeUInt32BE(image.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = image.width * 4;
  const raw = Buffer.alloc((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) {
    raw[y * (stride + 1)] = 0;
    image.pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeIco(image, sizes) {
  const images = sizes.map(size => {
    const resized = resizeImage(image, size, size);
    const maskRowBytes = Math.floor((size + 31) / 32) * 4;
    const pixels = Buffer.alloc(size * size * 4);
    const mask = Buffer.alloc(maskRowBytes * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const src = ((size - 1 - y) * size + x) * 4;
        const dst = (y * size + x) * 4;
        pixels[dst] = resized.pixels[src + 2];
        pixels[dst + 1] = resized.pixels[src + 1];
        pixels[dst + 2] = resized.pixels[src];
        pixels[dst + 3] = resized.pixels[src + 3];
        if (resized.pixels[src + 3] < 128) {
          mask[y * maskRowBytes + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    const dib = Buffer.alloc(40);
    dib.writeUInt32LE(40, 0);
    dib.writeInt32LE(size, 4);
    dib.writeInt32LE(size * 2, 8);
    dib.writeUInt16LE(1, 12);
    dib.writeUInt16LE(32, 14);
    dib.writeUInt32LE(0, 16);
    dib.writeUInt32LE(0, 20);
    return Buffer.concat([dib, pixels, mask]);
  });
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((data, index) => {
    const size = sizes[index];
    const entry = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt8(0, entry + 2);
    header.writeUInt8(0, entry + 3);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images]);
}

function encodeIcns(image) {
  const entries = [
    ['icp4', 16], ['icp5', 32], ['icp6', 64],
    ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]
  ];
  const chunks = entries.map(([type, size]) => {
    const png = encodePng(resizeImage(image, size, size));
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const header = Buffer.alloc(8);
  header.write('icns', 0, 'ascii');
  header.writeUInt32BE(8 + chunks.reduce((total, chunk) => total + chunk.length, 0), 4);
  return Buffer.concat([header, ...chunks]);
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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch(error => fail(error?.stack || String(error)));
}

export { readPng, resizeImage, encodePng, encodeIco, encodeIcns };
