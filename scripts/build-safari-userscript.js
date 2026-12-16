'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SAFARI_DIR = path.join(ROOT, 'safari');
const SRC_DIR = path.join(SAFARI_DIR, 'src');
const VERSION_JSON = path.join(SAFARI_DIR, 'version.json');
const OUTPUT_FILE = path.join(SAFARI_DIR, 'youtube-premium-shield.user.js');

const MODULE_ORDER = [
  'core/constants.js',
  'core/helpers.js',
  'core/state.js',
  'core/video.js',
  'modules/banner-lock.js',
  'modules/sleep-timer.js',
  'modules/pip-guard.js',
  'modules/updater.js',
  'modules/single-tab.js',
  'modules/bg-play.js',
  'modules/adblock.js',
  'modules/ui-controls.js',
  'modules/search-overlay.js',
  'modules/styles.js',
  'boot.js'
];

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'yield', 'await', 'instanceof'
]);
const CONTROL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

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

function assertNoOrphanModules() {
  const orderedSet = new Set(MODULE_ORDER);
  const actualFiles = walkJsFiles(SRC_DIR);
  const orphans = actualFiles.filter((f) => !orderedSet.has(f));
  if (orphans.length > 0) {
    throw new Error(`Orphan module(s) in safari/src/ not listed in MODULE_ORDER: ${orphans.join(', ')}`);
  }
}

/**
 * Safe tokenizer-based JS compactor:
 * - Preserves string ('...', "..."), multiline template (`...${...}...`), and /regex/ literals verbatim.
 * - Handles `++`/`--` before `/` (division) and `if (...) /regex/` (regex) accurately.
 * - Strips // and /* ... * / comments, blank lines, and leading indentation ONLY outside literals.
 */
function compactJs(source) {
  const src = source.replace(/\r\n/g, '\n');
  const len = src.length;
  let out = '';
  let i = 0;
  let atLineStart = true;
  let prevSig = ''; // ''|'ident'|'kw'|'num'|'close'|'post'|'other'
  let lastWord = '';
  const parenStack = [];
  const templateBraceStack = [];

  const isIdentStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
  const isIdentPart = (c) => isIdentStart(c) || (c >= '0' && c <= '9');

  const canStartRegex = () => prevSig === '' || prevSig === 'kw' || prevSig === 'other';

  const emitNewline = () => {
    if (atLineStart) return;
    let end = out.length;
    while (end > 0 && (out[end - 1] === ' ' || out[end - 1] === '\t')) end--;
    if (end !== out.length) out = out.slice(0, end);
    if (out.length > 0 && out[out.length - 1] !== '\n') out += '\n';
    atLineStart = true;
  };

  function scanTemplateChunk() {
    while (i < len) {
      const ch = src[i];
      if (ch === '\\') {
        out += src.slice(i, Math.min(i + 2, len));
        i += 2;
        atLineStart = false;
        continue;
      }
      if (ch === '`') {
        out += '`';
        i++;
        atLineStart = false;
        prevSig = 'close';
        return;
      }
      if (ch === '$' && src[i + 1] === '{') {
        out += '${';
        i += 2;
        atLineStart = false;
        templateBraceStack.push(0);
        prevSig = 'other';
        return;
      }
      out += ch;
      i++;
      atLineStart = false;
    }
  }

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      let hasNewline = false;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') hasNewline = true;
        i++;
      }
      i += 2;
      if (hasNewline) emitNewline();
      else if (!atLineStart) out += ' ';
      continue;
    }

    // String literal ('...' or "...")
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      out += ch;
      atLineStart = false;
      i++;
      while (i < len) {
        const c = src[i];
        if (c === '\\') {
          out += src.slice(i, Math.min(i + 2, len));
          i += 2;
          continue;
        }
        out += c;
        i++;
        if (c === quote) break;
      }
      prevSig = 'close';
      continue;
    }

    // Template literal (`...`) — preserved verbatim including multiline content
    if (ch === '`') {
      out += '`';
      atLineStart = false;
      i++;
      scanTemplateChunk();
      continue;
    }

    // Regex literal vs division operator
    if (ch === '/' && canStartRegex()) {
      out += '/';
      atLineStart = false;
      i++;
      let inClass = false;
      while (i < len) {
        const c = src[i];
        if (c === '\\') {
          out += src.slice(i, Math.min(i + 2, len));
          i += 2;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        out += c;
        i++;
        if (c === '/' && !inClass) break;
      }
      while (i < len && isIdentPart(src[i])) {
        out += src[i];
        i++;
      }
      prevSig = 'close';
      continue;
    }

    // Template expression brace tracking
    if (templateBraceStack.length > 0) {
      if (ch === '{') {
        templateBraceStack[templateBraceStack.length - 1]++;
        out += '{';
        atLineStart = false;
        i++;
        prevSig = 'other';
        continue;
      }
      if (ch === '}') {
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop();
          out += '}';
          atLineStart = false;
          i++;
          scanTemplateChunk();
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1]--;
        out += '}';
        atLineStart = false;
        i++;
        prevSig = 'other';
        continue;
      }
    }

    // Identifier / keyword
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      const word = src.slice(start, i);
      out += word;
      atLineStart = false;
      lastWord = word;
      prevSig = (REGEX_PREV_KEYWORDS.has(word) || CONTROL_PAREN_KEYWORDS.has(word)) ? 'kw' : 'ident';
      continue;
    }

    // Number
    if (ch >= '0' && ch <= '9') {
      const start = i;
      i++;
      while (i < len && (isIdentPart(src[i]) || src[i] === '.')) i++;
      out += src.slice(start, i);
      atLineStart = false;
      prevSig = 'num';
      continue;
    }

    // Whitespace (only outside strings/templates/regexes)
    if (ch === '\n') {
      emitNewline();
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      if (!atLineStart) out += ch;
      i++;
      continue;
    }

    // ++ and -- (postfix before `/` is division, NOT regex)
    if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      out += ch + next;
      atLineStart = false;
      i += 2;
      prevSig = 'post';
      continue;
    }

    // Track control-statement parens: `if (...) /regex/`, `while (...) /regex/`, etc.
    if (ch === '(') {
      parenStack.push(prevSig === 'kw' && CONTROL_PAREN_KEYWORDS.has(lastWord));
      out += '(';
      atLineStart = false;
      i++;
      prevSig = 'other';
      continue;
    }
    if (ch === ')') {
      const isCtrl = parenStack.length > 0 ? parenStack.pop() : false;
      out += ')';
      atLineStart = false;
      i++;
      prevSig = isCtrl ? 'kw' : 'close';
      continue;
    }

    // Other punctuation / operators
    out += ch;
    atLineStart = false;
    i++;
    prevSig = ch === ']' ? 'close' : 'other';
  }

  // Trim trailing spaces/newlines at EOF (outside templates)
  let end = out.length;
  while (end > 0 && (out[end - 1] === ' ' || out[end - 1] === '\t' || out[end - 1] === '\n')) end--;
  return out.slice(0, end);
}

function indentBlock(content, spaces = 2) {
  const pad = ' '.repeat(spaces);
  return content
    .replace(/\r\n/g, '\n')
    .trimEnd()
    .split('\n')
    .map((line) => (line.length > 0 ? pad + line : ''))
    .join('\n');
}

function buildSafariUserscript(options = {}) {
  const readable = Boolean(options.readable);
  const checkOnly = Boolean(options.check);

  assertNoOrphanModules();

  const versionData = JSON.parse(fs.readFileSync(VERSION_JSON, 'utf8'));
  const version = String(versionData.version || '').trim();
  if (!/^[0-9]+(?:\.[0-9]+)*$/.test(version)) {
    throw new Error(`Invalid version in safari/version.json: "${version}"`);
  }

  const header = [
    '// ==UserScript==',
    '// @name         YouTube Premium Shield (iPhone Safari)',
    '// @namespace    https://github.com/Huynguyen382/adsBlockYoutube',
    `// @version      ${version}`,
    '// @description  Tối ưu riêng cho Safari iPhone: Chặn quảng cáo YouTube đa tầng luôn bật (mạng + JSON + CSS + 0ms fallback), thanh 1x–8x, PiP & Hẹn giờ ngủ dưới video, vuốt xuống hoặc bấm logo Premium để PiP về Trang chủ, phát tắt màn hình, tìm kiếm kiểu app và báo cập nhật từ GitHub.',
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
    '// Edit modules in safari/src/ and run: node scripts/build-safari-userscript.js',
    '',
    '(function () {',
    "  'use strict';",
    '  try {',
    '    if (window.top && window.self && window.self !== window.top) return;',
    "    if (window.location && window.location.hostname === 'music.youtube.com') return;",
    '    if (window.__ytpSafariShieldActiveVersion) return;',
    `    window.__ytpSafariShieldActiveVersion = '${version}';`,
    '  } catch (e) {',
    '    return;',
    '  }'
  ].join('\n');

  const sections = [];
  for (const relPath of MODULE_ORDER) {
    const absPath = path.join(SRC_DIR, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing module: safari/src/${relPath}`);
    }
    // Syntax-check every individual module independently
    execFileSync(process.execPath, ['--check', absPath], { stdio: 'pipe' });

    const raw = fs.readFileSync(absPath, 'utf8').replace(/__SCRIPT_VERSION__/g, version);
    if (readable) {
      sections.push(`\n  // === [module: ${relPath}] ===\n${indentBlock(raw, 2)}`);
    } else {
      sections.push(compactJs(raw));
    }
  }

  const bundle = readable
    ? `${header}\n${sections.join('\n')}\n})();\n`
    : `${header}\n${sections.join('\n')}\n})();\n`;

  if (checkOnly) {
    // Verify generated bundle syntax via temp file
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
    const existing = fs.readFileSync(OUTPUT_FILE, 'utf8');
    if (existing !== bundle) {
      throw new Error('safari/youtube-premium-shield.user.js is out of sync with safari/src/. Run: node scripts/build-safari-userscript.js');
    }
    console.log(`[OK] Check passed: safari/youtube-premium-shield.user.js v${version} is up-to-date (${Buffer.byteLength(bundle, 'utf8')} bytes, ${MODULE_ORDER.length} modules verified).`);
    return { version, outputFile: OUTPUT_FILE, moduleCount: MODULE_ORDER.length, bytes: Buffer.byteLength(bundle, 'utf8') };
  }

  fs.writeFileSync(OUTPUT_FILE, bundle, 'utf8');
  execFileSync(process.execPath, ['--check', OUTPUT_FILE], { stdio: 'pipe' });

  const lineCount = bundle.split('\n').length - 1;
  const bytes = Buffer.byteLength(bundle, 'utf8');
  console.log(`[OK] Built safari/youtube-premium-shield.user.js v${version} (${MODULE_ORDER.length} modules, ${lineCount} lines, ${bytes} bytes${readable ? ', readable' : ', compacted'})`);
  return { version, outputFile: OUTPUT_FILE, moduleCount: MODULE_ORDER.length, lineCount, bytes };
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

module.exports = { buildSafariUserscript, compactJs, MODULE_ORDER };
