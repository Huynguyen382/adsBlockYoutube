const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const baseManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const VERSION = baseManifest.version || '1.0.0';

const SAFARI_RELEASE_DIR = path.join(ROOT, 'release', 'safari');
const WEB_EXT_DIR = path.join(SAFARI_RELEASE_DIR, 'web-extension');
const USERSCRIPT_SRC = path.join(ROOT, 'safari', 'youtube-premium-shield.user.js');
const USERSCRIPT_OUT = path.join(SAFARI_RELEASE_DIR, 'youtube-premium-shield.user.js');
const ZIP_OUT = path.join(SAFARI_RELEASE_DIR, `YouTube-Premium-Shield-Safari-iOS-v${VERSION}.zip`);

const INCLUDE_ITEMS = [
  'background.js',
  'icons',
  'popup',
  'rules',
  'src'
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function buildSafariManifest(manifest) {
  // Ensure maximum compatibility with Safari on iOS 15.4+ & macOS (non-persistent background scripts)
  const safariManifest = JSON.parse(JSON.stringify(manifest));
  safariManifest.background = {
    scripts: ['background.js'],
    persistent: false
  };
  return safariManifest;
}

function buildZip(sourceDir, zipFilePath) {
  if (fs.existsSync(zipFilePath)) fs.unlinkSync(zipFilePath);
  const srcEsc = sourceDir.replace(/'/g, "''");
  const zipEsc = zipFilePath.replace(/'/g, "''");
  const psScript = [
    'Add-Type -AssemblyName System.IO.Compression;',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
    `$src = '${srcEsc}';`,
    `$zip = [System.IO.Compression.ZipFile]::Open('${zipEsc}', [System.IO.Compression.ZipArchiveMode]::Create);`,
    'try {',
    '  Get-ChildItem -Path $src -Recurse -File | ForEach-Object {',
    '    $rel = $_.FullName.Substring($src.Length + 1).Replace("\\", "/");',
    '    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null;',
    '  }',
    '} finally { $zip.Dispose(); }'
  ].join(' ');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'pipe' });
}

function main() {
  fs.rmSync(SAFARI_RELEASE_DIR, { recursive: true, force: true });
  fs.mkdirSync(WEB_EXT_DIR, { recursive: true });

  for (const item of INCLUDE_ITEMS) {
    const src = path.join(ROOT, item);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required item: ${item}`);
    }
    copyRecursive(src, path.join(WEB_EXT_DIR, item));
  }

  const safariManifest = buildSafariManifest(baseManifest);
  fs.writeFileSync(
    path.join(WEB_EXT_DIR, 'manifest.json'),
    JSON.stringify(safariManifest, null, 2) + '\n',
    'utf8'
  );

  if (!fs.existsSync(USERSCRIPT_SRC)) {
    throw new Error('Missing safari/youtube-premium-shield.user.js');
  }
  fs.copyFileSync(USERSCRIPT_SRC, USERSCRIPT_OUT);

  if (process.platform === 'win32') {
    buildZip(WEB_EXT_DIR, ZIP_OUT);
    const stat = fs.statSync(ZIP_OUT);
    console.log(`[OK] Safari Web Extension ZIP: ${ZIP_OUT} (${stat.size} bytes)`);
  }

  console.log(`[OK] Safari Web Extension folder: ${WEB_EXT_DIR}`);
  console.log(`[OK] Safari iOS Userscript file: ${USERSCRIPT_OUT}`);
}

main();
