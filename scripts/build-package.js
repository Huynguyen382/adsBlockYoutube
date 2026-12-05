const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const VERSION = manifest.version || '1.0.0';
const BASE_NAME = `YouTube-Premium-Shield-v${VERSION}`;

const RELEASE_DIR = path.join(ROOT, 'release');
const UNPACKED_DIR = path.join(RELEASE_DIR, 'unpacked');
const ZIP_PATH = path.join(RELEASE_DIR, `${BASE_NAME}.zip`);
const CRX_PATH = path.join(RELEASE_DIR, `${BASE_NAME}.crx`);
const PEM_PATH = path.join(RELEASE_DIR, 'YouTube-Premium-Shield.pem');

const INCLUDE_ITEMS = [
  'manifest.json',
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

function findChromiumBrowser() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function buildCleanUnpacked() {
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.rmSync(UNPACKED_DIR, { recursive: true, force: true });
  fs.mkdirSync(UNPACKED_DIR, { recursive: true });

  for (const item of INCLUDE_ITEMS) {
    const src = path.join(ROOT, item);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required runtime item: ${item}`);
    }
    copyRecursive(src, path.join(UNPACKED_DIR, item));
  }
  console.log(`[OK] Prepared clean unpacked folder: ${UNPACKED_DIR}`);
}

function buildZip() {
  if (fs.existsSync(ZIP_PATH)) fs.unlinkSync(ZIP_PATH);
  const srcEsc = UNPACKED_DIR.replace(/'/g, "''");
  const zipEsc = ZIP_PATH.replace(/'/g, "''");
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
  const stat = fs.statSync(ZIP_PATH);
  console.log(`[OK] Created ZIP package: ${ZIP_PATH} (${stat.size} bytes)`);
}

function buildCrx() {
  const browserPath = findChromiumBrowser();
  if (!browserPath) {
    throw new Error('No Chrome/Edge/Brave executable found to pack .crx');
  }

  const rawCrx = `${UNPACKED_DIR}.crx`;
  const rawPem = `${UNPACKED_DIR}.pem`;
  if (fs.existsSync(rawCrx)) fs.unlinkSync(rawCrx);
  if (fs.existsSync(rawPem)) fs.unlinkSync(rawPem);

  const args = [`--pack-extension=${UNPACKED_DIR}`];
  if (fs.existsSync(PEM_PATH)) {
    args.push(`--pack-extension-key=${PEM_PATH}`);
  }

  execFileSync(browserPath, args, { stdio: 'pipe', timeout: 30000 });

  if (!fs.existsSync(rawCrx)) {
    throw new Error('Browser did not output .crx file');
  }

  if (fs.existsSync(CRX_PATH)) fs.unlinkSync(CRX_PATH);
  fs.renameSync(rawCrx, CRX_PATH);

  if (fs.existsSync(rawPem) && !fs.existsSync(PEM_PATH)) {
    fs.renameSync(rawPem, PEM_PATH);
  } else if (fs.existsSync(rawPem)) {
    fs.unlinkSync(rawPem);
  }

  // Validate CRX3 magic header ("Cr24" + version 3)
  const header = fs.readFileSync(CRX_PATH).subarray(0, 8);
  const magic = header.subarray(0, 4).toString('ascii');
  const crxVersion = header.readUInt32LE(4);
  if (magic !== 'Cr24' || crxVersion !== 3) {
    throw new Error(`Invalid CRX header: magic=${magic}, version=${crxVersion}`);
  }

  const stat = fs.statSync(CRX_PATH);
  console.log(`[OK] Created signed CRX3 package: ${CRX_PATH} (${stat.size} bytes, CRX v${crxVersion})`);
  if (fs.existsSync(PEM_PATH)) {
    console.log(`[OK] Private key saved: ${PEM_PATH}`);
  }
}

buildCleanUnpacked();
buildZip();
buildCrx();
