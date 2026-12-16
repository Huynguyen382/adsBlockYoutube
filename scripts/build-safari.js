'use strict';

const fs = require('fs');
const path = require('path');
const { buildSafariUserscript } = require('./build-safari-userscript');

const ROOT = path.resolve(__dirname, '..');
const SAFARI_RELEASE_DIR = path.join(ROOT, 'release', 'safari');
const USERSCRIPT_SRC = path.join(ROOT, 'safari', 'youtube-premium-shield.user.js');
const USERSCRIPT_OUT = path.join(SAFARI_RELEASE_DIR, 'youtube-premium-shield.user.js');

function main() {
  const result = buildSafariUserscript();
  fs.rmSync(SAFARI_RELEASE_DIR, { recursive: true, force: true });
  fs.mkdirSync(SAFARI_RELEASE_DIR, { recursive: true });
  fs.copyFileSync(USERSCRIPT_SRC, USERSCRIPT_OUT);
  console.log(`[OK] Release iPhone Safari Userscript v${result.version}: ${USERSCRIPT_OUT} (${result.bytes} bytes)`);
}

main();
