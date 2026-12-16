'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const SAFARI_DIR = path.join(ROOT, 'safari');
const SRC_DIR = path.join(SAFARI_DIR, 'src');
const ENTRY_FILE = path.join(SRC_DIR, 'index.js');
const VERSION_JSON = path.join(SAFARI_DIR, 'version.json');
const OUTPUT_FILE = path.join(SAFARI_DIR, 'youtube-premium-shield.user.js');

function walkJsFiles(dir, baseDir = dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsFiles(full, baseDir, acc);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      acc.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return acc;
}

function buildSafariUserscript(options = {}) {
  const readable = Boolean(options.readable);
  const checkOnly = Boolean(options.check);

  const versionData = JSON.parse(fs.readFileSync(VERSION_JSON, 'utf8'));
  const version = String(versionData.version || '').trim();
  if (!/^[0-9]+(?:\.[0-9]+)*$/.test(version)) {
    throw new Error(`Invalid version in safari/version.json: "${version}"`);
  }

  // 1. Syntax-check every individual ES module under safari/src/
  const allSrcFiles = walkJsFiles(SRC_DIR);
  for (const rel of allSrcFiles) {
    execFileSync(process.execPath, ['--check', path.join(SRC_DIR, rel)], { stdio: 'pipe' });
  }

  const banner = [
    '// ==UserScript==',
    '// @name         YouTube Premium Shield (iPhone Safari)',
    '// @namespace    https://github.com/Huynguyen382/adsBlockYoutube',
    `// @version      ${version}`,
    '// @description  Tối ưu riêng cho Safari iPhone: Chặn quảng cáo YouTube đa tầng luôn bật (mạng + JSON + CSS + 0ms fallback + Shorts tài trợ), thanh 1x–8x, PiP & Hẹn giờ ngủ dưới video, vuốt xuống hoặc bấm logo Premium để PiP về Trang chủ, phát tắt màn hình, tìm kiếm kiểu app và báo cập nhật từ GitHub.',
    '// @author       Huynguyen382',
    '// @match        https://youtube.com/*',
    '// @match        https://www.youtube.com/*',
    '// @match        https://m.youtube.com/*',
    '// @match        https://youtu.be/*',
    '// @downloadURL  https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js',
    '// @updateURL    https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js',
    '// @run-at       document-start',
    '// @noframes',
    '// @grant        none',
    '// ==/UserScript==',
    '',
    '// AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.',
    '// Edit ES modules in safari/src/ and run: node scripts/build-safari-userscript.js'
  ].join('\n');

  // 2. Bundle & minify with esbuild targeting iPhone Safari 15+
  const result = esbuild.buildSync({
    entryPoints: [ENTRY_FILE],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['safari15'],
    minify: !readable,
    legalComments: 'none',
    metafile: true,
    charset: 'utf8',
    define: {
      __SCRIPT_VERSION__: JSON.stringify(version)
    },
    banner: { js: banner }
  });

  // 3. Orphan module detection via esbuild metafile
  const bundledInputs = new Set(
    Object.keys(result.metafile.inputs).map((p) => path.resolve(ROOT, p))
  );
  const orphans = allSrcFiles.filter((rel) => !bundledInputs.has(path.resolve(SRC_DIR, rel)));
  if (orphans.length > 0) {
    throw new Error(`Orphan module(s) in safari/src/ not imported into bundle graph: ${orphans.join(', ')}`);
  }

  // 4. Circular ESM import detection via esbuild metafile graph (strict DAG)
  const adj = new Map();
  for (const [inputKey, info] of Object.entries(result.metafile.inputs)) {
    const absFrom = path.resolve(ROOT, inputKey);
    const relFrom = path.relative(SRC_DIR, absFrom).replace(/\\/g, '/');
    const deps = [];
    for (const imp of info.imports || []) {
      if (!imp.path) continue;
      const absTo = path.resolve(ROOT, imp.path);
      if (absTo.startsWith(SRC_DIR)) {
        deps.push(path.relative(SRC_DIR, absTo).replace(/\\/g, '/'));
      }
    }
    adj.set(relFrom, deps);
  }
  const visiting = new Set();
  const visited = new Set();
  const stack = [];
  function dfsCycle(node) {
    visiting.add(node);
    stack.push(node);
    for (const next of adj.get(node) || []) {
      if (visiting.has(next)) {
        const idx = stack.indexOf(next);
        throw new Error(`Circular ESM import detected: ${stack.slice(idx).concat(next).join(' -> ')}`);
      }
      if (!visited.has(next)) dfsCycle(next);
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }
  for (const node of adj.keys()) {
    if (!visited.has(node)) dfsCycle(node);
  }

  const bundle = result.outputFiles[0].text.replace(/\r\n/g, '\n');

  if (checkOnly) {
    const tmpFile = path.join(os.tmpdir(), `ytp-shield-check-${process.pid}.js`);
    try {
      fs.writeFileSync(tmpFile, bundle, 'utf8');
      execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }

    if (!fs.existsSync(OUTPUT_FILE)) {
      throw new Error('Built userscript safari/youtube-premium-shield.user.js is missing. Run: node scripts/build-safari-userscript.js');
    }
    const existing = fs.readFileSync(OUTPUT_FILE, 'utf8').replace(/\r\n/g, '\n');
    if (existing !== bundle) {
      throw new Error('safari/youtube-premium-shield.user.js is out of sync with safari/src/. Run: node scripts/build-safari-userscript.js');
    }
    const bytes = Buffer.byteLength(bundle, 'utf8');
    console.log(`[OK] Check passed: safari/youtube-premium-shield.user.js v${version} is up-to-date (${bytes} bytes, ${allSrcFiles.length} ES modules verified).`);
    return { version, outputFile: OUTPUT_FILE, moduleCount: allSrcFiles.length, bytes };
  }

  fs.writeFileSync(OUTPUT_FILE, bundle, 'utf8');
  execFileSync(process.execPath, ['--check', OUTPUT_FILE], { stdio: 'pipe' });

  const bytes = Buffer.byteLength(bundle, 'utf8');
  console.log(`[OK] Built safari/youtube-premium-shield.user.js v${version} (${allSrcFiles.length} ES modules, ${bytes} bytes${readable ? ', readable' : ', minified'})`);
  return { version, outputFile: OUTPUT_FILE, moduleCount: allSrcFiles.length, bytes };
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  try {
    buildSafariUserscript({
      readable: args.has('--readable'),
      check: args.has('--check')
    });
  } catch (err) {
    console.error(`[ERR] ${err && err.message ? err.message : err}`);
    process.exit(1);
  }
}

module.exports = { buildSafariUserscript };
