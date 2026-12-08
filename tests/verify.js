const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function runSyntaxChecks() {
  const jsFiles = [
    'background.js',
    'src/page-adblock.js',
    'src/content-bridge.js',
    'src/logo-replacer.js',
    'src/speed-controller.js',
    'src/universal-page-shield.js',
    'src/universal-cosmetic.js',
    'src/universal-video-controller.js',
    'src/audio-boost.js',
    'popup/popup.js',
    'scripts/generate-icons.js',
    'scripts/build-package.js'
  ];

  for (const rel of jsFiles) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing JS file: ${rel}`);
    execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  }
  console.log(`[PASS] Syntax checks (${jsFiles.length} JS files)`);
}

function runManifestAndDnrChecks() {
  const manifestPath = path.join(ROOT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.strictEqual(manifest.manifest_version, 3, 'manifest_version must be 3');
  assert.ok(manifest.background?.service_worker, 'Missing background.service_worker');
  assert.ok(manifest.action?.default_popup, 'Missing action.default_popup');
  assert.ok(Array.isArray(manifest.permissions) && manifest.permissions.includes('sidePanel'), 'Missing sidePanel permission');
  assert.ok(manifest.side_panel?.default_path, 'Missing side_panel.default_path');

  const sidePanelPath = String(manifest.side_panel.default_path).split('?')[0];
  const referencedFiles = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    sidePanelPath,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.declarative_net_request?.rule_resources || []).map((r) => r.path),
    ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
  ];

  for (const rel of referencedFiles) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Referenced file missing: ${rel}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 0, `Referenced file is empty: ${rel}`);
  }

  const expectedIcons = [
    { rel: 'icons/icon16.png', size: 16 },
    { rel: 'icons/icon48.png', size: 48 },
    { rel: 'icons/icon128.png', size: 128 }
  ];
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  for (const icon of expectedIcons) {
    const buf = fs.readFileSync(path.join(ROOT, icon.rel));
    assert.ok(buf.subarray(0, 8).equals(pngSig), `Invalid PNG signature: ${icon.rel}`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.strictEqual(width, icon.size, `${icon.rel} width mismatch`);
    assert.strictEqual(height, icon.size, `${icon.rel} height mismatch`);
  }

  const rulesets = manifest.declarative_net_request?.rule_resources || [];
  assert.ok(rulesets.length >= 2, 'Expected both youtube_ads_rules and universal_ads_rules');
  let totalRules = 0;

  for (const rs of rulesets) {
    const rulesPath = path.join(ROOT, rs.path);
    const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    assert.ok(Array.isArray(rules) && rules.length >= 10, `Expected at least 10 DNR rules in ${rs.path}`);
    const seenIds = new Set();
    for (const rule of rules) {
      assert.ok(Number.isInteger(rule.id) && rule.id > 0, `Invalid rule id: ${rule.id}`);
      assert.ok(!seenIds.has(rule.id), `Duplicate rule id ${rule.id} in ${rs.path}`);
      seenIds.add(rule.id);
      assert.ok(rule.action && typeof rule.action.type === 'string', `Missing action.type on rule ${rule.id}`);
      assert.ok(rule.condition && typeof rule.condition.urlFilter === 'string', `Missing condition.urlFilter on rule ${rule.id}`);
    }
    totalRules += rules.length;
  }

  console.log(`[PASS] Manifest, PNG icons & DNR rules (${rulesets.length} rulesets, ${totalRules} total rules)`);
}

function runTrustedTypesAudit() {
  const srcDir = path.join(ROOT, 'src');
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js')).map((f) => path.join('src', f));
  files.push(path.join('popup', 'popup.js'));
  const forbidden = /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/;

  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!forbidden.test(content), `Forbidden DOM HTML API found in ${rel}`);
  }
  console.log('[PASS] Trusted Types static audit (no innerHTML/outerHTML/insertAdjacentHTML)');
}

function runDesignSystemAudit() {
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup/popup.html'), 'utf8');
  const popupCss = fs.readFileSync(path.join(ROOT, 'popup/popup.css'), 'utf8');
  const playerCss = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8');
  const universalCss = fs.readFileSync(path.join(ROOT, 'src/universal-styles.css'), 'utf8');

  for (const [name, css] of [
    ['popup/popup.css', popupCss],
    ['src/styles.css', playerCss],
    ['src/universal-styles.css', universalCss]
  ]) {
    assert.ok(!/(?:linear|radial|conic)-gradient\s*\(/i.test(css), `Gradient must not be used in ${name}`);
    assert.ok(!/font-weight:\s*(?:[6-9]\d{2}|bold|bolder)\b/i.test(css), `Bold font-weight must not be used in ${name}`);
  }

  const fontSizes = [...popupCss.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/gi)].map((m) => Number(m[1]));
  assert.ok(fontSizes.length > 0 && fontSizes.every((sz) => sz >= 13), 'All popup.css font sizes must be >= 13px');
  assert.ok(/::-webkit-scrollbar\s*\{[^}]*width:\s*[45]px/.test(popupCss), 'popup.css must define thin scrollbar');
  assert.ok(/@media\s*\(prefers-color-scheme:\s*dark\)/.test(popupCss), 'popup.css must adapt to browser dark mode');
  assert.ok(/<meta\s+name="color-scheme"\s+content="light dark"/i.test(popupHtml), 'popup.html must declare light dark color-scheme');
  assert.ok(popupHtml.includes('id="statsProgressFill"') && popupHtml.includes('id="speedProgressFill"'), 'popup.html must render progress bar elements');

  console.log('[PASS] Design system audit (flat surfaces, light/dark, no bold weights, >=13px fonts, thin scrollbar, progress UI)');
}

function runUnitTests() {
  const { pruneYouTubeData, SKIP_SUBTREE_KEYS } = require(path.join(ROOT, 'src/page-adblock.js'));
  assert.ok(SKIP_SUBTREE_KEYS.has('streamingData') && SKIP_SUBTREE_KEYS.has('adaptiveFormats') && SKIP_SUBTREE_KEYS.has('captions'));
  const { clampSpeed, formatSpeed } = require(path.join(ROOT, 'src/speed-controller.js'));
  const { sanitizeLogoText, sanitizeLogoColor, isOfficialPremiumText, parseRgbLuminance } = require(path.join(ROOT, 'src/logo-replacer.js'));

  const samplePlayer = {
    videoDetails: { videoId: 'abc123', title: 'Test Video' },
    streamingData: { formats: [{ itag: 18 }] },
    adPlacements: [{ adPlacementRenderer: {} }],
    playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
    adSlots: [{ adSlotRenderer: {} }],
    adBreakHeartbeatParams: 'xyz',
    playerResponse: {
      adPlacements: [1],
      playerAds: [2],
      videoDetails: { videoId: 'nested' }
    },
    player_response: JSON.stringify({
      videoDetails: { videoId: 'inner_vid' },
      adPlacements: [{ ad: 1 }],
      playerAds: [{ ad: 2 }]
    })
  };
  const { obj: prunedPlayer, removedCount } = pruneYouTubeData(samplePlayer);
  assert.strictEqual(prunedPlayer.adPlacements, undefined);
  assert.strictEqual(prunedPlayer.playerAds, undefined);
  assert.strictEqual(prunedPlayer.adSlots, undefined);
  assert.strictEqual(prunedPlayer.adBreakHeartbeatParams, undefined);
  assert.strictEqual(prunedPlayer.playerResponse.adPlacements, undefined);
  assert.strictEqual(prunedPlayer.playerResponse.playerAds, undefined);
  const innerParsed = JSON.parse(prunedPlayer.player_response);
  assert.strictEqual(innerParsed.adPlacements, undefined);
  assert.strictEqual(innerParsed.playerAds, undefined);
  assert.strictEqual(innerParsed.videoDetails.videoId, 'inner_vid');
  assert.strictEqual(prunedPlayer.videoDetails.videoId, 'abc123');
  assert.strictEqual(prunedPlayer.streamingData.formats[0].itag, 18);
  assert.ok(removedCount >= 8);

  const sampleShorts = {
    entries: [
      { command: { reelWatchEndpoint: { videoId: 'good1' } } },
      { command: { reelWatchEndpoint: { videoId: 'ad1', adClientParams: { isAd: true } } } },
      { command: { reelWatchEndpoint: { videoId: 'good2', adClientParams: { isAd: false } } } }
    ]
  };
  pruneYouTubeData(sampleShorts);
  assert.strictEqual(sampleShorts.entries.length, 2);
  assert.deepStrictEqual(
    sampleShorts.entries.map((e) => e.command.reelWatchEndpoint.videoId),
    ['good1', 'good2']
  );

  const sampleFeed = {
    contents: [
      { videoRenderer: { videoId: 'v1' } },
      { adSlotRenderer: { adSlotMetadata: {} } },
      { richItemRenderer: { content: { adSlotRenderer: {} } } },
      { promotedSparklesWebRenderer: {} },
      { mealbarPromoRenderer: {} },
      { videoRenderer: { videoId: 'v2' } }
    ],
    continuationItems: [
      { richItemRenderer: { content: { videoRenderer: { videoId: 'c1' } } } },
      { richItemRenderer: { content: { adSlotRenderer: {} } } }
    ],
    engagementPanels: [
      { engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-comments-section' } },
      { engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-ads' } }
    ],
    adBreakParams: 'secret_ad_break'
  };
  pruneYouTubeData(sampleFeed);
  assert.strictEqual(sampleFeed.contents.length, 2);
  assert.strictEqual(sampleFeed.continuationItems.length, 1);
  assert.strictEqual(sampleFeed.engagementPanels.length, 1);
  assert.strictEqual(sampleFeed.adBreakParams, undefined);
  assert.deepStrictEqual(
    sampleFeed.contents.map((c) => c.videoRenderer.videoId),
    ['v1', 'v2']
  );

  const circular = { adPlacements: [1], videoDetails: { title: 'safe' } };
  circular.self = circular;
  pruneYouTubeData(circular);
  assert.strictEqual(circular.adPlacements, undefined);
  assert.strictEqual(circular.videoDetails.title, 'safe');

  assert.strictEqual(clampSpeed(0.1), 0.25);
  assert.strictEqual(clampSpeed(12), 8);
  assert.strictEqual(clampSpeed('not-a-number'), 1);
  assert.strictEqual(clampSpeed(3.25), 3.25);
  assert.strictEqual(formatSpeed(1), '1x');
  assert.strictEqual(formatSpeed(2.5), '2.5x');
  assert.strictEqual(formatSpeed(8), '8x');
  assert.strictEqual(formatSpeed(99), '8x');

  assert.strictEqual(sanitizeLogoText(''), 'Premium');
  assert.strictEqual(sanitizeLogoText('   '), 'Premium');
  assert.strictEqual(sanitizeLogoText('  Siêu Cấp  '), 'Siêu Cấp');
  assert.strictEqual(sanitizeLogoText('A'.repeat(40)).length, 24);
  assert.strictEqual(sanitizeLogoColor('#ff0000'), '#ff0000');
  assert.strictEqual(sanitizeLogoColor('invalid'), '#FF0000');
  assert.strictEqual(isOfficialPremiumText('Premium'), true);
  assert.strictEqual(isOfficialPremiumText('   '), true);
  assert.strictEqual(isOfficialPremiumText('MyTube'), false);
  assert.strictEqual(isOfficialPremiumText('PREMIUM'), false);
  assert.ok(parseRgbLuminance('rgb(15, 15, 15)') < 20);
  assert.ok(parseRgbLuminance('rgb(255, 255, 255)') > 250);
  assert.strictEqual(parseRgbLuminance('rgba(0, 0, 0, 0)'), null);

  console.log('[PASS] Unit tests (pruneYouTubeData, speed helpers, logo helpers)');
}

// =========================================================================
// Lightweight DOM + Chrome API Mocks for VM Runtime Integration Testing
// =========================================================================
function createClassList() {
  const set = new Set();
  return {
    add(...tokens) { tokens.forEach((t) => set.add(t)); },
    remove(...tokens) { tokens.forEach((t) => set.delete(t)); },
    contains(token) { return set.has(token); },
    toggle(token, force) {
      if (force === undefined) {
        if (set.has(token)) { set.delete(token); return false; }
        set.add(token); return true;
      }
      if (force) { set.add(token); return true; }
      set.delete(token); return false;
    },
    toArray() { return [...set]; }
  };
}

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const eventObj = typeof evt === 'string' ? { type: evt } : evt;
      eventObj.target = eventObj.target || this;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      eventObj.stopPropagation = eventObj.stopPropagation || (() => {});
      const list = listeners.get(eventObj.type) || [];
      for (const fn of [...list]) {
        fn.call(this, eventObj);
      }
      return true;
    }
  };
}

function createMockElement(tagName, id = '') {
  const et = createEventTarget();
  const classList = createClassList();
  const attrs = new Map();
  const children = [];
  let text = '';

  const styleProps = new Map();
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id,
    classList,
    children,
    parentNode: null,
    dataset: {},
    style: {
      setProperty(prop, val) { styleProps.set(prop, val); },
      getPropertyValue(prop) { return styleProps.get(prop) || ''; },
      removeProperty(prop) { styleProps.delete(prop); }
    },
    value: '',
    min: '',
    max: '',
    step: '',
    type: '',
    title: '',
    isContentEditable: false,
    playbackRate: 1.0,
    preservesPitch: false,
    muted: false,
    paused: false,
    duration: 120,
    currentTime: 0,
    readyState: 4,
    src: 'blob:yt',
    get firstChild() { return children[0] || null; },
    get className() { return classList.toArray().join(' '); },
    set className(val) {
      classList.toArray().forEach((c) => classList.remove(c));
      String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classList.add(c));
    },
    get textContent() { return text; },
    set textContent(v) { text = String(v); },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'class') this.className = v;
      if (k === 'id') this.id = String(v);
    },
    hasAttribute(k) {
      if (k === 'id') return Boolean(this.id);
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      child.parentNode = this;
      children.push(child);
      return child;
    },
    insertBefore(newNode, refNode) {
      newNode.parentNode = this;
      const idx = refNode ? children.indexOf(refNode) : -1;
      if (idx >= 0) children.splice(idx, 0, newNode);
      else children.push(newNode);
      return newNode;
    },
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      function walk(node) {
        for (const ch of node.children) {
          if (parts.some((sel) => matchesSelectorChain(ch, sel))) {
            out.push(ch);
          }
          walk(ch);
        }
      }
      walk(this);
      return out;
    },
    click() {
      this.dispatchEvent({ type: 'click', target: this });
    },
    addEventListener: et.addEventListener,
    removeEventListener: et.removeEventListener,
    dispatchEvent: et.dispatchEvent
  };
  if (id) attrs.set('id', id);
  return el;
}

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  let rest = sel.trim();
  const attrMatches = rest.match(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g);
  if (attrMatches) {
    for (const am of attrMatches) {
      const m = am.match(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/);
      if (!el.hasAttribute(m[1])) return false;
      if (m[2] !== undefined && el.getAttribute(m[1]) !== m[2]) return false;
      rest = rest.replace(am, '');
    }
  }
  const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rest = rest.replace(idMatch[0], '');
  }
  const classMatches = rest.match(/\.[a-zA-Z0-9_-]+/g);
  if (classMatches) {
    for (const cm of classMatches) {
      if (!el.classList.contains(cm.slice(1))) return false;
    }
  }
  return true;
}

function matchesSelectorChain(el, chain) {
  const tokens = chain.trim().split(/\s+/);
  if (tokens.length === 1) return matchesSimpleSelector(el, tokens[0]);
  if (!matchesSimpleSelector(el, tokens[tokens.length - 1])) return false;
  let cur = el.parentNode;
  for (let i = tokens.length - 2; i >= 0; i--) {
    while (cur && !matchesSimpleSelector(cur, tokens[i])) {
      cur = cur.parentNode;
    }
    if (!cur) return false;
    cur = cur.parentNode;
  }
  return true;
}

function createMockDocument() {
  const et = createEventTarget();
  const documentElement = createMockElement('html');
  const body = createMockElement('body');
  documentElement.appendChild(body);

  return {
    readyState: 'complete',
    documentElement,
    body,
    createElement(tag) { return createMockElement(tag); },
    createElementNS(ns, tag) { return createMockElement(tag); },
    getElementById(id) {
      return documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return documentElement.querySelectorAll(sel);
    },
    addEventListener: et.addEventListener,
    removeEventListener: et.removeEventListener,
    dispatchEvent: et.dispatchEvent
  };
}

function createMockStorageArea(initial = {}, onChangedListeners = [], areaName = 'sync') {
  const store = { ...initial };
  return {
    _store: store,
    get(keys, cb) {
      const result = {};
      if (Array.isArray(keys)) {
        for (const k of keys) result[k] = store[k];
      } else if (keys && typeof keys === 'object') {
        for (const [k, def] of Object.entries(keys)) {
          result[k] = store[k] !== undefined ? store[k] : def;
        }
      } else if (typeof keys === 'string') {
        result[keys] = store[keys];
      } else {
        Object.assign(result, store);
      }
      if (typeof cb === 'function') {
        cb(result);
        return undefined;
      }
      return Promise.resolve(result);
    },
    set(items, cb) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: store[k], newValue: v };
        store[k] = v;
      }
      for (const fn of onChangedListeners) {
        fn(changes, areaName);
      }
      if (typeof cb === 'function') {
        cb();
        return undefined;
      }
      return Promise.resolve();
    }
  };
}

async function testPageAdblockRuntime() {
  const winEvents = createEventTarget();
  const document = createMockDocument();
  const adBlockedEvents = [];
  winEvents.addEventListener('ytp-ext-ad-blocked', (e) => adBlockedEvents.push(e.detail));

  class MockHeaders {
    constructor(init = {}) { this.map = new Map(Object.entries(init instanceof MockHeaders ? Object.fromEntries(init.map) : init)); }
    get(k) { return this.map.get(k.toLowerCase()) || null; }
    delete(k) { this.map.delete(k.toLowerCase()); }
  }
  class MockResponse {
    constructor(body, init = {}) {
      this._body = String(body);
      this.status = init.status || 200;
      this.statusText = init.statusText || 'OK';
      this.headers = init.headers || new MockHeaders({ 'content-type': 'application/json' });
      this.url = init.url || '';
    }
    clone() { return new MockResponse(this._body, { status: this.status, statusText: this.statusText, headers: this.headers, url: this.url }); }
    async text() { return this._body; }
    async json() { return JSON.parse(this._body); }
  }

  let xhrRawText = '';
  class MockXMLHttpRequest {
    open(method, url) { this._url = url; }
    get responseText() { return xhrRawText; }
    get response() { return xhrRawText; }
  }
  MockXMLHttpRequest.prototype.readyState = 4;
  MockXMLHttpRequest.prototype.responseType = '';

  function MockNode() {}
  const origMockAppendChild = function (n) { return n; };
  MockNode.prototype.appendChild = origMockAppendChild;
  MockNode.prototype.insertBefore = function (n) { return n; };

  class MockHTMLIFrameElement {
    constructor(win, sandboxAttr = null) {
      this._win = win;
      this._sandbox = sandboxAttr;
    }
    hasAttribute(name) { return name === 'sandbox' && this._sandbox !== null; }
    getAttribute(name) { return name === 'sandbox' ? this._sandbox : null; }
    get contentWindow() { return this._win; }
    get contentDocument() { return { defaultView: this._win }; }
  }

  const adObservers = [];
  class MockMutationObserver {
    constructor(cb) { this.cb = cb; adObservers.push(this); }
    observe() {}
    disconnect() {}
  }

  function CustomEvent(type, init = {}) {
    return { type, detail: init.detail };
  }

  const recordedTimeouts = [];
  function mockSetTimeout(fn, delay) {
    recordedTimeouts.push(delay);
    return setTimeout(fn, Math.min(delay || 0, 50));
  }

  const context = {
    console,
    URL,
    URLSearchParams,
    Headers: MockHeaders,
    Response: MockResponse,
    XMLHttpRequest: MockXMLHttpRequest,
    Node: MockNode,
    HTMLIFrameElement: MockHTMLIFrameElement,
    MutationObserver: MockMutationObserver,
    CustomEvent,
    Promise,
    Proxy,
    Reflect,
    WeakSet,
    WeakMap,
    Map,
    Set,
    setTimeout: mockSetTimeout,
    clearTimeout,
    queueMicrotask,
    JSON: { parse: JSON.parse, stringify: JSON.stringify },
    document,
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://www.youtube.com/watch?v=test123', search: '?v=test123' },
    ytcfg: { data_: { INNERTUBE_CONTEXT: { client: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } } } },
    addEventListener: winEvents.addEventListener.bind(winEvents),
    removeEventListener: winEvents.removeEventListener.bind(winEvents),
    dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
    fetch: async (input) => {
      const u = typeof input === 'string' ? input : (input instanceof URL ? input.href : input.url);
      if (u.includes('reel_watch_sequence')) {
        return new MockResponse(JSON.stringify({
          entries: [
            { command: { reelWatchEndpoint: { videoId: 's1' } } },
            { command: { reelWatchEndpoint: { videoId: 'sAd', adClientParams: { isAd: true } } } }
          ]
        }), { url: u });
      }
      return new MockResponse(JSON.stringify({
        videoDetails: { videoId: 'v123' },
        adPlacements: [{ ad: 1 }],
        playerAds: [{ ad: 2 }],
        adSlots: [{ ad: 3 }]
      }), { url: u });
    }
  };
  context.window = context;

  const code = fs.readFileSync(path.join(ROOT, 'src/page-adblock.js'), 'utf8');
  vm.runInNewContext(code, context);

  // 1. Global ytInitialPlayerResponse trap
  context.ytInitialPlayerResponse = {
    videoDetails: { videoId: 'init1' },
    adPlacements: [{ x: 1 }],
    playerAds: [{ y: 2 }]
  };
  assert.strictEqual(context.ytInitialPlayerResponse.adPlacements, undefined);
  assert.strictEqual(context.ytInitialPlayerResponse.playerAds, undefined);
  assert.strictEqual(context.ytInitialPlayerResponse.videoDetails.videoId, 'init1');

  // 2. JSON.parse pruning
  const parsedWithAds = context.JSON.parse('{"videoDetails":{"videoId":"p1"},"adPlacements":[1],"adSlots":[2]}');
  assert.strictEqual(parsedWithAds.adPlacements, undefined);
  assert.strictEqual(parsedWithAds.adSlots, undefined);
  assert.strictEqual(parsedWithAds.videoDetails.videoId, 'p1');

  // 3. Lazy zero-copy fetch.json() & fetch.text() with string & URL object
  const res1 = await context.fetch('/youtubei/v1/player?key=abc');
  const body1 = await res1.json();
  assert.strictEqual(body1.adPlacements, undefined);
  assert.strictEqual(body1.playerAds, undefined);
  assert.strictEqual(body1.adSlots, undefined);
  assert.strictEqual(body1.videoDetails.videoId, 'v123');

  const res2 = await context.fetch(new URL('https://www.youtube.com/youtubei/v1/reel/reel_watch_sequence'));
  const body2 = JSON.parse(await res2.text());
  assert.strictEqual(body2.entries.length, 1);
  assert.strictEqual(body2.entries[0].command.reelWatchEndpoint.videoId, 's1');

  // 3b. Artificial 17000ms anti-adblock native delay timer is accelerated to 17ms
  const nativeBoundFn = (function () {}).bind(null);
  context.setTimeout(nativeBoundFn, 17000);
  assert.strictEqual(recordedTimeouts[recordedTimeouts.length - 1], 17, '17000ms native anti-adblock timer must be accelerated to 17ms');
  context.setTimeout(() => {}, 500);
  assert.strictEqual(recordedTimeouts[recordedTimeouts.length - 1], 500, 'Normal user timers must remain untouched');

  // 4. XMLHttpRequest pruning
  const xhr = new context.XMLHttpRequest();
  xhr.open('POST', 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false');
  xhrRawText = JSON.stringify({ videoDetails: { videoId: 'xhr1' }, adPlacements: [1], adSlots: [2] });
  const xhrCleaned = JSON.parse(xhr.responseText);
  assert.strictEqual(xhrCleaned.adPlacements, undefined);
  assert.strictEqual(xhrCleaned.videoDetails.videoId, 'xhr1');

  // 5. JSON.stringify recovery mode without mutating original shared object
  const sharedClient = { clientName: 'WEB', userAgent: 'Mozilla/5.0 (Windows NT 10.0); channel' };
  const sharedContentCtx = { referer: 'https://www.youtube.com/watch?v=test123' };
  const payloadObj = {
    attestationRequest: true,
    context: { client: sharedClient },
    playbackContext: { contentPlaybackContext: sharedContentCtx }
  };
  const stringified = JSON.parse(context.JSON.stringify(payloadObj));
  assert.strictEqual(stringified.context.client.clientScreen, 'CHANNEL');
  assert.ok(stringified.playbackContext.contentPlaybackContext.referer.endsWith('#reloadxhr'));
  assert.strictEqual(sharedClient.clientScreen, undefined, 'sharedClient must NOT be mutated');
  assert.strictEqual(sharedContentCtx.referer, 'https://www.youtube.com/watch?v=test123', 'shared referer must NOT be mutated');

  // 6. Promise.prototype.then neutralization of onAbnormalityDetected
  let abnormalityCalled = false;
  function checkAbnormality() {
    // onAbnormalityDetected marker
    abnormalityCalled = true;
  }
  await context.Promise.resolve().then(checkAbnormality);
  assert.strictEqual(abnormalityCalled, false, 'onAbnormalityDetected callback must be neutralized');

  // 6b. Iframe bypass prevention hooks contentWindow without wrapping Node.prototype.appendChild
  assert.strictEqual(MockNode.prototype.appendChild, origMockAppendChild, 'Node.prototype.appendChild must remain native');
  const rawIframeFetch = () => {};
  const rawIframeJsonParse = () => {};
  const normalIframe = new MockHTMLIFrameElement({ fetch: rawIframeFetch, JSON: { parse: rawIframeJsonParse, stringify: JSON.stringify } });
  assert.strictEqual(normalIframe.contentWindow.fetch, context.fetch, 'Normal same-origin iframe fetch must be patched');
  assert.strictEqual(normalIframe.contentWindow.JSON.parse, context.JSON.parse, 'Normal same-origin iframe JSON.parse must be patched');

  const sandboxedIframe = new MockHTMLIFrameElement({ fetch: rawIframeFetch, JSON: { parse: rawIframeJsonParse } }, '');
  assert.strictEqual(sandboxedIframe.contentWindow.fetch, rawIframeFetch, 'Sandboxed iframe without allow-scripts must be skipped safely');

  // 7. DOM ad watcher deduplicates ad-blocked count across repeated ticks while ad is active
  const player = createMockElement('div', 'movie_player');
  player.classList.add('ad-showing');
  const adVideo = createMockElement('video');
  adVideo.classList.add('html5-main-video');
  adVideo.duration = 15;
  const skipBtn = createMockElement('button');
  skipBtn.classList.add('ytp-skip-ad-button');
  player.appendChild(adVideo);
  player.appendChild(skipBtn);
  document.body.appendChild(player);

  // Flush any prior batched ad-blocked events before testing DOM ad deduplication
  await new Promise((r) => setTimeout(r, 80));
  const countBeforeDomAd = adBlockedEvents.reduce((sum, e) => sum + e.count, 0);
  adObservers.forEach((obs) => obs.cb([]));
  await new Promise((r) => setTimeout(r, 80));
  adObservers.forEach((obs) => obs.cb([]));
  await new Promise((r) => setTimeout(r, 120));
  const countAfterDomAd = adBlockedEvents.reduce((sum, e) => sum + e.count, 0);
  assert.strictEqual(countAfterDomAd - countBeforeDomAd, 1, 'Active DOM ad must only be counted once across repeated ticks');

  // 8. Disabling via ytp-ext-config-update passes ads through untouched
  winEvents.dispatchEvent(CustomEvent('ytp-ext-config-update', { detail: { adblockEnabled: false } }));
  const unpruned = context.JSON.parse('{"adPlacements":[1],"videoDetails":{"videoId":"raw"}}');
  assert.ok(Array.isArray(unpruned.adPlacements));

  // Wait for batched ad-blocked event
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(adBlockedEvents.length > 0 && adBlockedEvents[0].count > 0, 'ytp-ext-ad-blocked event should fire');

  console.log('[PASS] Runtime integration test: page-adblock.js');
}

function testLogoReplacerRuntime() {
  const document = createMockDocument();
  const winEvents = createEventTarget();

  // Build mock masthead DOM (including YouTube's permanent light-mode darker-dark-theme flag!)
  document.documentElement.setAttribute('darker-dark-theme', '');
  const masthead = createMockElement('ytd-masthead', 'masthead');
  const renderer = createMockElement('ytd-topbar-logo-renderer');
  const anchor = createMockElement('a', 'logo');
  const nativeLogo = createMockElement('ytd-logo');
  const countryCode = createMockElement('span', 'country-code');
  countryCode.textContent = 'VN';
  anchor.appendChild(nativeLogo);
  anchor.appendChild(countryCode);
  renderer.appendChild(anchor);
  masthead.appendChild(renderer);
  document.body.appendChild(masthead);

  const onChangedListeners = [];
  const syncStorage = createMockStorageArea({
    logoEnabled: true,
    logoText: 'Premium',
    logoColor: '#FF0000',
    hideCountryCode: false
  }, onChangedListeners, 'sync');

  const observers = [];
  class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.targets = []; observers.push(this); }
    observe(target, opts) { this.targets.push({ target, opts }); }
    disconnect() {}
  }

  let computedBg = 'rgb(255, 255, 255)';
  const context = {
    console,
    document,
    MutationObserver: MockMutationObserver,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => fn(),
    getComputedStyle: () => ({ backgroundColor: computedBg }),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: winEvents.addEventListener.bind(winEvents),
    dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
    chrome: {
      runtime: { lastError: null },
      storage: {
        sync: syncStorage,
        onChanged: { addListener: (fn) => onChangedListeners.push(fn) }
      }
    }
  };
  context.window = context;

  const code = fs.readFileSync(path.join(ROOT, 'src/logo-replacer.js'), 'utf8');
  vm.runInNewContext(code, context);

  // 1. Check official Premium vector SVG & light mode color (#212121)
  assert.ok(nativeLogo.classList.contains('ytp-ext-logo-hidden'));
  let customLogo = anchor.querySelector('.ytp-ext-custom-logo');
  assert.ok(customLogo, 'Custom logo element must be inserted');
  assert.strictEqual(customLogo.dataset.mode, 'premium');
  const premiumSvg = customLogo.querySelector('.ytp-ext-premium-svg');
  assert.ok(premiumSvg, 'Official Premium SVG must be rendered for default text');
  assert.strictEqual(premiumSvg.getAttribute('viewBox'), '0 0 97 20');
  assert.strictEqual(premiumSvg.querySelector('.ytp-ext-logo-wordmark-paths').children.length, 7);
  assert.strictEqual(premiumSvg.querySelector('.ytp-ext-logo-bg').getAttribute('fill'), '#FF0000');
  assert.strictEqual(premiumSvg.querySelector('.ytp-ext-logo-wordmark-paths').getAttribute('fill'), '#212121');
  assert.strictEqual(customLogo.style.getPropertyValue('color'), '#212121');
  assert.strictEqual(document.documentElement.dataset.ytpTheme, 'light');
  assert.strictEqual(masthead.getAttribute('logo-type'), null, '#masthead logo-type must remain untouched');

  // 2. Switch to Dark mode via html[dark] -> color updates immediately to #FFFFFF
  document.documentElement.setAttribute('dark', '');
  computedBg = 'rgb(15, 15, 15)';
  observers.forEach((obs) => {
    if (obs.targets.some((t) => t.opts?.attributes)) obs.cb([]);
  });
  assert.strictEqual(customLogo.style.getPropertyValue('color'), '#FFFFFF');
  assert.strictEqual(premiumSvg.querySelector('.ytp-ext-logo-wordmark-paths').getAttribute('fill'), '#FFFFFF');
  assert.strictEqual(document.documentElement.dataset.ytpTheme, 'dark');

  // 3. Light html but dark masthead (e.g. theater/Shorts dark header) -> stays #FFFFFF
  document.documentElement.removeAttribute('dark');
  masthead.setAttribute('dark', '');
  observers.forEach((obs) => {
    if (obs.targets.some((t) => t.opts?.attributes)) obs.cb([]);
  });
  assert.strictEqual(customLogo.style.getPropertyValue('color'), '#FFFFFF');

  // Back to full light mode
  masthead.removeAttribute('dark');
  computedBg = 'rgb(255, 255, 255)';
  observers.forEach((obs) => {
    if (obs.targets.some((t) => t.opts?.attributes)) obs.cb([]);
  });
  assert.strictEqual(customLogo.style.getPropertyValue('color'), '#212121');

  // 4. Trigger live storage update to custom text -> switches to condensed custom SVG
  syncStorage.set({ logoText: 'MyVIP', logoColor: '#F59E0B', hideCountryCode: true });
  customLogo = anchor.querySelector('.ytp-ext-custom-logo');
  assert.strictEqual(customLogo.dataset.mode, 'custom');
  assert.strictEqual(customLogo.querySelector('.ytp-ext-logo-wordmark-text').textContent, 'MyVIP');
  assert.strictEqual(customLogo.querySelector('.ytp-ext-logo-bg').getAttribute('fill'), '#F59E0B');
  assert.strictEqual(document.documentElement.dataset.ytpHideCountry, 'on');

  // 5. Switch back to 'Premium' -> restores official 7-path vector SVG
  syncStorage.set({ logoText: 'Premium' });
  customLogo = anchor.querySelector('.ytp-ext-custom-logo');
  assert.strictEqual(customLogo.dataset.mode, 'premium');
  assert.ok(customLogo.querySelector('.ytp-ext-premium-svg'));

  // 6. Trigger disable
  syncStorage.set({ logoEnabled: false });
  assert.strictEqual(anchor.querySelector('.ytp-ext-custom-logo'), null);
  assert.ok(!nativeLogo.classList.contains('ytp-ext-logo-hidden'));

  console.log('[PASS] Runtime integration test: logo-replacer.js');
}

function testSpeedControllerRuntime() {
  const document = createMockDocument();
  const winEvents = createEventTarget();

  const player = createMockElement('div', 'movie_player');
  const video = createMockElement('video');
  video.className = 'html5-main-video';
  const settingsBtn = createMockElement('button');
  settingsBtn.className = 'ytp-button ytp-settings-button';
  settingsBtn.setAttribute('aria-expanded', 'true');

  // Build mock YouTube native Settings menu (.ytp-settings-menu) with Main + Playback speed panels
  const settingsMenu = createMockElement('div');
  settingsMenu.className = 'ytp-popup ytp-settings-menu';

  const mainPanel = createMockElement('div');
  mainPanel.className = 'ytp-panel';
  const mainPanelMenu = createMockElement('div');
  mainPanelMenu.className = 'ytp-panel-menu';
  const speedRow = createMockElement('div');
  speedRow.className = 'ytp-menuitem';
  const speedRowLabel = createMockElement('div');
  speedRowLabel.className = 'ytp-menuitem-label';
  speedRowLabel.textContent = 'Tốc độ phát';
  const speedRowContent = createMockElement('div');
  speedRowContent.className = 'ytp-menuitem-content';
  speedRowContent.textContent = 'Chuẩn';
  speedRow.appendChild(speedRowLabel);
  speedRow.appendChild(speedRowContent);
  mainPanelMenu.appendChild(speedRow);
  mainPanel.appendChild(mainPanelMenu);

  const speedPanel = createMockElement('div');
  speedPanel.className = 'ytp-panel';
  const speedHeader = createMockElement('div');
  speedHeader.className = 'ytp-panel-header';
  const speedTitle = createMockElement('div');
  speedTitle.className = 'ytp-panel-title';
  speedTitle.textContent = 'Tốc độ phát';
  speedHeader.appendChild(speedTitle);
  const speedPanelMenu = createMockElement('div');
  speedPanelMenu.className = 'ytp-panel-menu';

  for (const lbl of ['0.25', '0.5', '0.75', 'Chuẩn', '1.25', '1.5', '1.75', '2']) {
    const item = createMockElement('div');
    item.className = 'ytp-menuitem';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', lbl === 'Chuẩn' ? 'true' : 'false');
    const l = createMockElement('div');
    l.className = 'ytp-menuitem-label';
    l.textContent = lbl;
    item.appendChild(l);
    speedPanelMenu.appendChild(item);
  }
  speedPanel.appendChild(speedHeader);
  speedPanel.appendChild(speedPanelMenu);

  settingsMenu.appendChild(mainPanel);
  settingsMenu.appendChild(speedPanel);
  player.appendChild(video);
  player.appendChild(settingsBtn);
  player.appendChild(settingsMenu);
  document.body.appendChild(player);

  const onChangedListeners = [];
  const onMessageListeners = [];
  const syncStorage = createMockStorageArea({ speed: 1.0, rememberSpeed: true }, onChangedListeners, 'sync');

  const speedObservers = [];
  class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.observeCalls = 0; this.disconnectCalls = 0; this.lastOpts = null; speedObservers.push(this); }
    observe(target, opts) { this.observeCalls++; this.lastOpts = opts; }
    disconnect() { this.disconnectCalls++; }
  }

  const context = {
    console,
    document,
    MutationObserver: MockMutationObserver,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    requestAnimationFrame: (fn) => fn(),
    addEventListener: winEvents.addEventListener.bind(winEvents),
    dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
    chrome: {
      runtime: {
        lastError: null,
        onMessage: { addListener: (fn) => onMessageListeners.push(fn) }
      },
      storage: {
        sync: syncStorage,
        onChanged: { addListener: (fn) => onChangedListeners.push(fn) }
      }
    }
  };
  context.window = context;

  const code = fs.readFileSync(path.join(ROOT, 'src/speed-controller.js'), 'utf8');
  vm.runInNewContext(code, context);

  // Verify settingsObserver does NOT observe attributes (prevents animation lag/freeze) and disconnects during DOM writes
  const settingsObs = speedObservers[0];
  const visibilityObs = speedObservers[1];
  assert.ok(settingsObs.lastOpts && !settingsObs.lastOpts.attributes, 'settingsObserver must NOT watch style/class attributes');
  assert.ok(settingsObs.disconnectCalls >= 1, 'settingsObserver must disconnect while mutating settings DOM');
  assert.ok(visibilityObs.lastOpts && visibilityObs.lastOpts.attributes && !visibilityObs.lastOpts.subtree, 'visibilityObs must only watch root menu style (no subtree)');

  // Verify ONE single unified 8x speed control replaced the native speed menu while preserving .ytp-panel-header
  assert.ok(speedPanelMenu.classList.contains('ytp-ext-native-speed-hidden'), 'Native speed menu must be hidden to avoid duplicate sliders');
  assert.ok(!speedHeader.classList.contains('ytp-ext-native-speed-hidden'), 'Panel header with Back button must stay visible');
  const unified = speedPanel.querySelector('.ytp-ext-unified-speed');
  assert.ok(unified, 'Unified single-slider speed control must be mounted');
  assert.strictEqual(unified.querySelectorAll('.ytp-ext-unified-slider').length, 1, 'Must render exactly ONE slider');
  assert.ok(unified.querySelector('.ytp-ext-progress-track'), 'Must render progress track');
  assert.ok(unified.querySelector('.ytp-ext-progress-fill'), 'Must render progress fill');
  assert.ok(unified.querySelector('.ytp-ext-progress-thumb'), 'Must render progress thumb');
  const chips = unified.querySelectorAll('.ytp-ext-unified-chip');
  assert.strictEqual(chips.length, 8, 'Should render 8 preset chips (0.5x -> 8x)');

  // Regression test: user speeds up to 3x while settings is closed, then YouTube opens settings resetting label to 'Chuẩn'
  settingsMenu.style.display = 'none';
  visibilityObs.cb([]);
  onMessageListeners.forEach((fn) => fn({ type: 'SET_SPEED', speed: 3 }));
  assert.strictEqual(video.playbackRate, 3);
  speedRowContent.textContent = 'Chuẩn';
  settingsMenu.style.display = 'block';
  visibilityObs.cb([]);
  assert.strictEqual(speedRowContent.textContent, '3x', 'Opening settings after setting 3x must display 3x instead of Chuẩn');
  assert.strictEqual(unified.querySelector('.ytp-ext-unified-readout').textContent, '3x');

  // Switching back to 1x restores original 'Chuẩn' label on main settings row
  onMessageListeners.forEach((fn) => fn({ type: 'SET_SPEED', speed: 1 }));
  assert.strictEqual(speedRowContent.textContent, 'Chuẩn', 'Resetting to 1x must restore original Chuẩn label');

  // Click the '8x' chip inside Settings -> Playback speed
  const chip8x = chips[chips.length - 1];
  assert.strictEqual(chip8x.textContent, '8x');
  chip8x.click();
  assert.strictEqual(video.playbackRate, 8);
  assert.strictEqual(video.preservesPitch, true);
  assert.ok(chip8x.classList.contains('is-active'));
  assert.strictEqual(unified.querySelector('.ytp-ext-unified-readout').textContent, '8x');
  assert.strictEqual(unified.querySelector('.ytp-ext-progress-fill').style.getPropertyValue('transform'), 'scaleX(1.0000)');
  assert.strictEqual(unified.querySelector('.ytp-ext-progress-thumb').style.getPropertyValue('left'), '100.00%');
  assert.strictEqual(speedRowContent.textContent, '8x', 'Main settings row should display 8x');

  // Simulate YouTube resetting playbackRate on loadedmetadata -> ratechange should re-assert 8x
  video.dispatchEvent({ type: 'loadedmetadata' });
  video.playbackRate = 1.0;
  video.dispatchEvent({ type: 'ratechange' });
  assert.strictEqual(video.playbackRate, 8, 'Speed > 2x must be re-asserted after ratechange');

  // Click circle '-' and '+' buttons
  const circleBtns = unified.querySelectorAll('.ytp-ext-unified-circle-btn');
  circleBtns[0].click();
  assert.strictEqual(video.playbackRate, 7.75);
  circleBtns[1].click();
  assert.strictEqual(video.playbackRate, 8);

  // Send SET_SPEED = 4 via popup runtime message
  onMessageListeners.forEach((fn) => fn({ type: 'SET_SPEED', speed: 4 }));
  assert.strictEqual(video.playbackRate, 4);
  assert.strictEqual(unified.querySelector('.ytp-ext-unified-readout').textContent, '4x');

  // Send SET_SPEED = 8 before shortcut checks
  onMessageListeners.forEach((fn) => fn({ type: 'SET_SPEED', speed: 8 }));
  assert.strictEqual(video.playbackRate, 8);

  // Keyboard shortcuts: '[' decreases by 0.25, ']' increases, '\' toggles to 1x and back
  document.dispatchEvent({ type: 'keydown', key: '[' });
  assert.strictEqual(video.playbackRate, 7.75);
  document.dispatchEvent({ type: 'keydown', key: ']' });
  assert.strictEqual(video.playbackRate, 8);
  document.dispatchEvent({ type: 'keydown', key: '\\' });
  assert.strictEqual(video.playbackRate, 1);
  document.dispatchEvent({ type: 'keydown', key: '\\' });
  assert.strictEqual(video.playbackRate, 8);

  // Shortcuts inside <input> must be ignored
  const inputTarget = createMockElement('input');
  document.dispatchEvent({ type: 'keydown', key: '[', target: inputTarget });
  assert.strictEqual(video.playbackRate, 8, 'Keydown inside <input> must be ignored');

  // Verify ytp-ext-ad-ended immediately restores user speed after any fallback ad skip
  video.playbackRate = 16;
  winEvents.dispatchEvent({ type: 'ytp-ext-ad-ended' });
  assert.strictEqual(video.playbackRate, 8, 'ytp-ext-ad-ended must restore user speed immediately');

  // Verify GET_SPEED returns current live speed
  let liveSpeedResp = null;
  onMessageListeners.forEach((fn) => fn({ type: 'GET_SPEED' }, {}, (resp) => { liveSpeedResp = resp; }));
  assert.strictEqual(liveSpeedResp?.speed, 8);

  console.log('[PASS] Runtime integration test: speed-controller.js');
}

async function testBackgroundRuntime() {
  const onChangedListeners = [];
  const syncStorage = createMockStorageArea({}, onChangedListeners, 'sync');
  const localStorageArea = createMockStorageArea({}, onChangedListeners, 'local');
  const sessionStorageArea = createMockStorageArea({}, onChangedListeners, 'session');

  const lifecycle = {
    onInstalled: [],
    onStartup: [],
    onRemoved: [],
    onUpdated: [],
    onMessage: []
  };
  const dnrState = { enabled: [], dynamicRules: [] };
  const sidePanelState = { openPanelOnActionClick: null };
  const badges = new Map();

  const context = {
    console,
    Map,
    Set,
    chrome: {
      storage: {
        sync: syncStorage,
        local: localStorageArea,
        session: sessionStorageArea,
        onChanged: { addListener: (fn) => onChangedListeners.push(fn) }
      },
      declarativeNetRequest: {
        async updateEnabledRulesets({ enableRulesetIds = [], disableRulesetIds = [] }) {
          for (const id of disableRulesetIds) {
            dnrState.enabled = dnrState.enabled.filter((x) => x !== id);
          }
          for (const id of enableRulesetIds) {
            if (!dnrState.enabled.includes(id)) dnrState.enabled.push(id);
          }
        },
        async getDynamicRules() {
          return [...dnrState.dynamicRules];
        },
        async updateDynamicRules({ removeRuleIds = [], addRules = [] }) {
          dnrState.dynamicRules = dnrState.dynamicRules.filter((r) => !removeRuleIds.includes(r.id));
          dnrState.dynamicRules.push(...addRules);
        }
      },
      sidePanel: {
        async setPanelBehavior({ openPanelOnActionClick }) {
          sidePanelState.openPanelOnActionClick = Boolean(openPanelOnActionClick);
        }
      },
      action: {
        async setBadgeBackgroundColor() {},
        async setBadgeText({ tabId, text }) { badges.set(tabId, text); }
      },
      tabs: {
        onRemoved: { addListener: (fn) => lifecycle.onRemoved.push(fn) },
        onUpdated: { addListener: (fn) => lifecycle.onUpdated.push(fn) },
        async query() { return [{ id: 42 }]; }
      },
      runtime: {
        onInstalled: { addListener: (fn) => lifecycle.onInstalled.push(fn) },
        onStartup: { addListener: (fn) => lifecycle.onStartup.push(fn) },
        onMessage: { addListener: (fn) => lifecycle.onMessage.push(fn) }
      }
    }
  };

  const code = fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8');
  vm.runInNewContext(code, context);

  // 1. Trigger onInstalled
  for (const fn of lifecycle.onInstalled) await fn();
  assert.strictEqual(syncStorage._store.logoText, 'Premium');
  assert.strictEqual(syncStorage._store.adblockEnabled, true);
  assert.strictEqual(syncStorage._store.universalAdblockEnabled, true);
  assert.strictEqual(syncStorage._store.blockedCount, undefined, 'blockedCount must stay in local storage, not sync');
  assert.deepStrictEqual(dnrState.enabled, ['youtube_ads_rules', 'universal_ads_rules']);

  // Helper to send message
  function sendMessage(msg, sender = {}) {
    return new Promise((resolve) => {
      for (const fn of lifecycle.onMessage) {
        const isAsync = fn(msg, sender, resolve);
        if (isAsync) return;
      }
      resolve(undefined);
    });
  }

  // 2. AD_BLOCKED_EVENT -> updates session storage, local storage, badge
  const adRes = await sendMessage({ type: 'AD_BLOCKED_EVENT', count: 3 }, { tab: { id: 42 } });
  assert.strictEqual(adRes.totalBlocked, 3);
  assert.strictEqual(sessionStorageArea._store.tabCounts['42'], 3);
  assert.strictEqual(localStorageArea._store.blockedCount, 3);
  assert.strictEqual(badges.get(42), '3');

  // 2b. Concurrent AD_BLOCKED_EVENT calls must serialize cleanly without losing increments
  await Promise.all([
    sendMessage({ type: 'AD_BLOCKED_EVENT', count: 2 }, { tab: { id: 42 } }),
    sendMessage({ type: 'AD_BLOCKED_EVENT', count: 4 }, { tab: { id: 42 } })
  ]);
  const afterConcurrent = await sendMessage({ type: 'GET_STATS', tabId: 42 });
  assert.strictEqual(afterConcurrent.tabBlocked, 9);
  assert.strictEqual(afterConcurrent.totalBlocked, 9);
  assert.strictEqual(badges.get(42), '9');

  // 3. RESET_STATS clears tab & total counts and badge
  const resetRes = await sendMessage({ type: 'RESET_STATS' });
  assert.strictEqual(resetRes.ok, true);
  const stats = await sendMessage({ type: 'GET_STATS', tabId: 42 });
  assert.strictEqual(stats.tabBlocked, 0);
  assert.strictEqual(stats.totalBlocked, 0);
  assert.strictEqual(badges.get(42), '');

  // 4. Toggle adblockEnabled off -> disables both DNR rulesets; re-enable + add whitelist host -> adds dynamic allow rule
  await syncStorage.set({ adblockEnabled: false });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepStrictEqual(dnrState.enabled, []);
  await syncStorage.set({ adblockEnabled: true, disabledHosts: ['example-manga.vn'] });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepStrictEqual(dnrState.enabled, ['youtube_ads_rules', 'universal_ads_rules']);
  assert.strictEqual(dnrState.dynamicRules.length, 1);
  assert.strictEqual(dnrState.dynamicRules[0].action.type, 'allow');
  assert.deepStrictEqual([...dnrState.dynamicRules[0].condition.initiatorDomains], ['example-manga.vn']);

  // 5. Toggle uiMode -> updates sidePanel.setPanelBehavior
  assert.strictEqual(sidePanelState.openPanelOnActionClick, false);
  await syncStorage.set({ uiMode: 'sidebar' });
  assert.strictEqual(sidePanelState.openPanelOnActionClick, true);
  await syncStorage.set({ uiMode: 'popup' });
  assert.strictEqual(sidePanelState.openPanelOnActionClick, false);

  console.log('[PASS] Runtime integration test: background.js');
}

async function testUniversalAdblockRuntime() {
  const { isAdOrPopunderUrl, isVastAdRequest, pruneHlsAdSegments, EMPTY_VAST_XML } = require(
    path.join(ROOT, 'src/universal-page-shield.js')
  );
  const { normalizeHost, isHostDisabled, isLikelyAdBannerLink, isAntiAdblockText } = require(
    path.join(ROOT, 'src/universal-cosmetic.js')
  );

  // Unit checks for universal helpers
  assert.strictEqual(isAdOrPopunderUrl('https://popads.net/pop.js', 'https://truyen.example.com'), true);
  assert.strictEqual(isAdOrPopunderUrl('https://bet88.vip/promo', 'https://phim.example.com'), true);
  assert.strictEqual(isAdOrPopunderUrl('https://truyen.example.com/chap-12', 'https://truyen.example.com'), false);
  assert.strictEqual(isVastAdRequest('https://imasdk.googleapis.com/js/sdkloader/ima3.js'), true);
  assert.strictEqual(isVastAdRequest('https://cdn.site.test/ads/vast.xml?zone=1'), true);
  assert.strictEqual(isVastAdRequest('https://cdn.site.test/movie/ep1.m3u8'), false);

  const sampleM3u8 = [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:10',
    '#EXTINF:10.0,',
    'https://cdn.movie.test/seg1.ts',
    '#EXT-X-CUE-OUT:30',
    '#EXTINF:10.0,',
    'https://cdn.movie.test/ad_chunk1.ts',
    '#EXT-X-CUE-IN',
    '#EXTINF:10.0,',
    'https://cdn.movie.test/preroll/bet88_ad.ts',
    '#EXTINF:10.0,',
    'https://cdn.movie.test/seg2.ts'
  ].join('\n');
  const prunedM3u8 = pruneHlsAdSegments(sampleM3u8);
  assert.ok(prunedM3u8.removed >= 3);
  assert.ok(prunedM3u8.text.includes('seg1.ts') && prunedM3u8.text.includes('seg2.ts'));
  assert.ok(!prunedM3u8.text.includes('ad_chunk1.ts') && !prunedM3u8.text.includes('bet88_ad.ts'));

  assert.strictEqual(normalizeHost('WWW.NetTruyen.vn'), 'nettruyen.vn');
  assert.strictEqual(isHostDisabled('m.nettruyen.vn', ['nettruyen.vn']), true);
  assert.strictEqual(isHostDisabled('phimhay.vn', ['nettruyen.vn']), false);
  assert.strictEqual(isLikelyAdBannerLink('https://admicro.vn/banner.gif', 'https://truyen.vn'), true);
  assert.strictEqual(isAntiAdblockText('Vui lòng tắt trình chặn quảng cáo để tiếp tục đọc truyện!'), true);
  assert.strictEqual(isAntiAdblockText('Chương 152: Đại chiến'), false);

  // Runtime test 1: MAIN-world universal-page-shield.js (popunders, VAST XML, HLS pruning, anti-adblock shims)
  {
    const doc = createMockDocument();
    const winEvents = createEventTarget();
    const openedUrls = [];
    const blockedEvents = [];
    winEvents.addEventListener('uws-ext-ad-blocked', (e) => blockedEvents.push(e.detail.count));

    class MockResponse {
      constructor(body, init) {
        this._body = body;
        this.status = (init && init.status) || 200;
        this.url = (init && init.url) || '';
      }
      async text() { return this._body; }
    }

    const ctx = {
      console,
      URL,
      Event: class { constructor(t) { this.type = t; } },
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      Response: MockResponse,
      document: doc,
      location: { hostname: 'phimhay.example.com', origin: 'https://phimhay.example.com', href: 'https://phimhay.example.com/watch/1' },
      localStorage: { getItem: () => null },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 20)),
      clearTimeout,
      open: (u) => { openedUrls.push(u); return { closed: false }; },
      fetch: async (url) => new MockResponse(sampleM3u8, { status: 200, url: String(url) })
    };
    ctx.window = ctx;

    const shieldCode = fs.readFileSync(path.join(ROOT, 'src/universal-page-shield.js'), 'utf8');
    vm.runInNewContext(shieldCode, ctx);

    // Popunder to ad domain or unprompted cross-origin MUST be blocked; same-origin allowed
    assert.strictEqual(ctx.window.open('https://popads.net/click?z=1', '_blank'), null);
    assert.strictEqual(ctx.window.open('https://random-promo.xyz/win', '_blank'), null);
    assert.ok(ctx.window.open('/tap-2', '_blank') !== null);
    assert.deepStrictEqual(openedUrls, ['/tap-2']);

    // VAST ad tag fetch MUST return empty valid VAST XML
    const vastResp = await ctx.window.fetch('https://pubads.g.doubleclick.net/gampad/ads?vast=1');
    assert.strictEqual(await vastResp.text(), EMPTY_VAST_XML);

    // HLS .m3u8 fetch MUST strip ad segments
    const hlsResp = await ctx.window.fetch('https://cdn.movie.test/ep1.m3u8');
    const hlsOut = await hlsResp.text();
    assert.ok(hlsOut.includes('seg1.ts') && !hlsOut.includes('bet88_ad.ts'));

    // Anti-adblock shims active
    assert.strictEqual(ctx.window.canRunAds, true);
    assert.strictEqual(ctx.window.isAdBlockActive, false);
    assert.strictEqual(ctx.window.fuckAdBlock.check(), false);
  }

  // Runtime test 2: Isolated-world universal-cosmetic.js (catfish, manga GIF ad, transparent overlay, anti-adblock modal, skip-ad)
  {
    const doc = createMockDocument();
    const winEvents = createEventTarget();
    const reported = [];
    const onChangedListeners = [];
    const syncStorage = createMockStorageArea(
      {
        adblockEnabled: true,
        universalAdblockEnabled: true,
        blockPopups: true,
        blockVideoAds: true,
        cleanReadingMode: true,
        hideAntiAdblock: true,
        disabledHosts: []
      },
      onChangedListeners,
      'sync'
    );

    // Legitimate navigation + manga chapter image + same-origin anime poster + safe Discord social button (MUST NOT be hidden!)
    const nav = createMockElement('nav');
    const chapterImg = createMockElement('img');
    chapterImg.setAttribute('src', 'https://cdn.manga.test/ch1/page01.jpg');
    const animePosterLink = createMockElement('a');
    animePosterLink.href = 'https://truyen.example.com/phim/one-piece';
    animePosterLink.setAttribute('href', 'https://truyen.example.com/phim/one-piece');
    const animePosterImg = createMockElement('img');
    animePosterImg.setAttribute('src', 'https://truyen.example.com/posters/op.jpg');
    animePosterLink.appendChild(animePosterImg);
    const discordLink = createMockElement('a');
    discordLink.href = 'https://discord.gg/animevn';
    discordLink.setAttribute('href', 'https://discord.gg/animevn');
    discordLink.setAttribute('target', '_blank');
    const discordImg = createMockElement('img');
    discordImg.setAttribute('src', 'https://truyen.example.com/icons/discord.png');
    discordLink.appendChild(discordImg);
    doc.body.appendChild(nav);
    doc.body.appendChild(chapterImg);
    doc.body.appendChild(animePosterLink);
    doc.body.appendChild(discordLink);

    // Catfish ad + rotating-domain gambling GIF + same-origin /go/ redirect banner + onclick-only GIF + wing skyscraper + ad iframe + anti-adblock modal + transparent overlay + skip-ad
    const catfish = createMockElement('div');
    catfish.className = 'catfish-ad';
    const gifLink = createMockElement('a');
    gifLink.href = 'https://bet88.vip/go';
    gifLink.setAttribute('href', 'https://bet88.vip/go');
    const gifImg = createMockElement('img');
    gifLink.appendChild(gifImg);
    doc.body.appendChild(catfish);
    doc.body.appendChild(gifLink);

    // Rotating UNKNOWN gambling domain (e.g. random-brand-xyz.org) wrapped in target="_blank" with .gif banner
    const rotatingWrap = createMockElement('div');
    const rotatingLink = createMockElement('a');
    rotatingLink.href = 'https://random-promo-xyz.org/dang-ky';
    rotatingLink.setAttribute('href', 'https://random-promo-xyz.org/dang-ky');
    rotatingLink.setAttribute('target', '_blank');
    const rotatingImg = createMockElement('img');
    rotatingImg.setAttribute('src', 'https://cdn.static-img.test/728x90.gif');
    rotatingLink.appendChild(rotatingImg);
    const closeX = createMockElement('button');
    closeX.textContent = '×';
    rotatingWrap.appendChild(rotatingLink);
    rotatingWrap.appendChild(closeX);
    doc.body.appendChild(rotatingWrap);

    // Same-origin /go/ proxy banner (classic animevietsub trick)
    const proxyLink = createMockElement('a');
    proxyLink.href = 'https://truyen.example.com/go/partner88';
    proxyLink.setAttribute('href', 'https://truyen.example.com/go/partner88');
    const proxyImg = createMockElement('img');
    proxyImg.setAttribute('src', 'https://truyen.example.com/img/b1.webp');
    proxyLink.appendChild(proxyImg);
    doc.body.appendChild(proxyLink);

    // Standalone onclick-only GIF banner (no <a href> at all!)
    const onclickGif = createMockElement('img');
    onclickGif.setAttribute('src', 'https://cdn.static-img.test/khuyen-mai.gif');
    onclickGif.setAttribute('onclick', "window.open('https://abc.xyz')");
    doc.body.appendChild(onclickGif);

    // Left fixed skyscraper wing banner ("quảng cáo 2 bên cánh gà")
    const leftWing = createMockElement('div');
    const wingImg = createMockElement('img');
    wingImg.setAttribute('src', 'https://cdn.static-img.test/wing.webp');
    leftWing.appendChild(wingImg);
    leftWing.getBoundingClientRect = () => ({ left: 0, right: 160, top: 80, bottom: 680, width: 160, height: 600 });
    doc.body.appendChild(leftWing);

    const adIframe = createMockElement('iframe');
    adIframe.setAttribute('src', 'https://googleads.g.doubleclick.net/pagead/ads');
    doc.body.appendChild(adIframe);

    const antiModal = createMockElement('div');
    antiModal.textContent = 'Vui lòng tắt trình chặn quảng cáo để tiếp tục đọc truyện!';
    antiModal.getBoundingClientRect = () => ({ left: 200, right: 700, top: 150, bottom: 450, width: 500, height: 300 });
    doc.body.appendChild(antiModal);

    const clickOverlay = createMockElement('div');
    clickOverlay.getBoundingClientRect = () => ({ left: 0, right: 1200, top: 0, bottom: 700, width: 1200, height: 700 });
    doc.body.appendChild(clickOverlay);

    const skipBtn = createMockElement('button');
    skipBtn.className = 'jw-skip';
    skipBtn.textContent = 'Bỏ qua quảng cáo';
    let skipped = false;
    skipBtn.click = () => { skipped = true; };
    doc.body.appendChild(skipBtn);

    const styleMap = new Map([
      [leftWing, { display: 'block', visibility: 'visible', position: 'fixed', zIndex: '99', opacity: '1', backgroundColor: 'transparent' }],
      [antiModal, { display: 'block', visibility: 'visible', position: 'fixed', zIndex: '9999', opacity: '1', backgroundColor: 'rgb(0,0,0)' }],
      [clickOverlay, { display: 'block', visibility: 'visible', position: 'fixed', zIndex: '99999', opacity: '0', backgroundColor: 'rgba(0, 0, 0, 0)' }]
    ]);

    let earlyObserverCb = null;
    const ctx = {
      console,
      URL,
      WeakSet,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      document: doc,
      innerWidth: 1280,
      innerHeight: 720,
      location: { hostname: 'truyen.example.com', origin: 'https://truyen.example.com', href: 'https://truyen.example.com/ch1' },
      localStorage: { setItem() {}, getItem: () => null },
      getComputedStyle: (el) => styleMap.get(el) || { display: 'block', visibility: 'visible', position: 'static', zIndex: '0', opacity: '1', backgroundColor: 'rgb(255,255,255)' },
      MutationObserver: class {
        constructor(cb) { earlyObserverCb = cb; }
        observe() {}
        disconnect() {}
      },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 20)),
      clearTimeout,
      chrome: {
        runtime: {
          lastError: null,
          sendMessage(msg, cb) {
            if (msg && msg.type === 'AD_BLOCKED_EVENT') reported.push(msg.count);
            if (cb) cb({ ok: true });
          }
        },
        storage: {
          sync: syncStorage,
          onChanged: { addListener: (fn) => onChangedListeners.push(fn) }
        }
      }
    };
    ctx.window = ctx;

    const cosmeticCode = fs.readFileSync(path.join(ROOT, 'src/universal-cosmetic.js'), 'utf8');
    vm.runInNewContext(cosmeticCode, ctx);

    assert.strictEqual(doc.documentElement.dataset.uwsAdblock, 'on');
    assert.strictEqual(nav.classList.contains('uws-hidden-ad'), false, 'Navigation bar must NEVER be hidden');
    assert.strictEqual(chapterImg.classList.contains('uws-hidden-ad'), false, 'Manga chapter image must NEVER be hidden');
    assert.strictEqual(animePosterLink.classList.contains('uws-hidden-ad'), false, 'Same-origin anime poster card must NEVER be hidden');
    assert.strictEqual(discordLink.classList.contains('uws-hidden-ad'), false, 'Safe Discord social icon link must NEVER be hidden');
    assert.strictEqual(catfish.classList.contains('uws-hidden-ad'), true, 'Catfish ad must be hidden');
    assert.strictEqual(gifLink.classList.contains('uws-hidden-ad'), true, 'Gambling GIF link must be hidden');
    assert.strictEqual(rotatingLink.classList.contains('uws-hidden-ad'), true, 'Rotating unknown gambling domain GIF banner must be hidden');
    assert.strictEqual(rotatingWrap.classList.contains('uws-hidden-ad'), true, 'Empty wrapper with tiny X close button must collapse');
    assert.strictEqual(proxyLink.classList.contains('uws-hidden-ad'), true, 'Same-origin /go/ redirect banner must be hidden');
    assert.strictEqual(onclickGif.classList.contains('uws-hidden-ad'), true, 'Standalone onclick-only gambling GIF must be hidden');
    assert.strictEqual(leftWing.classList.contains('uws-hidden-ad'), true, 'Fixed left wing skyscraper banner must be hidden');
    assert.strictEqual(adIframe.classList.contains('uws-hidden-ad'), true, 'Third-party ad iframe must be hidden');
    assert.strictEqual(antiModal.classList.contains('uws-hidden-ad'), true, 'Anti-adblock modal must be hidden');
    assert.strictEqual(doc.documentElement.classList.contains('uws-scroll-unlocked'), true, 'Scroll lock must be unlocked');
    assert.strictEqual(clickOverlay.classList.contains('uws-hidden-ad'), true, 'Transparent clickjack overlay must be hidden');
    assert.strictEqual(skipped, true, 'Video Skip Ad button must be clicked automatically');
    assert.ok(reported.length > 0, 'Blocked items must be reported to background stats');

    // Zero-flash test: dynamically injected floating gambling popup MUST be hidden SYNCHRONOUSLY (0ms)
    // inside MutationObserver microtask BEFORE any setTimeout / browser paint!
    assert.strictEqual(typeof earlyObserverCb, 'function', 'Early MutationObserver must be registered immediately at document_start');
    const dynamicPopup = createMockElement('div');
    dynamicPopup.style.position = 'fixed';
    const dynLink = createMockElement('a');
    dynLink.href = 'https://brand-new-promo.xyz/join';
    dynLink.setAttribute('href', 'https://brand-new-promo.xyz/join');
    dynLink.setAttribute('target', '_blank');
    const dynImg = createMockElement('img');
    dynImg.setAttribute('src', 'https://cdn.static-img.test/popup.gif');
    dynLink.appendChild(dynImg);
    dynamicPopup.appendChild(dynLink);
    doc.body.appendChild(dynamicPopup);
    earlyObserverCb([{ addedNodes: [dynamicPopup] }]);
    assert.strictEqual(dynamicPopup.classList.contains('uws-hidden-ad'), true, 'Floating popup must be hidden synchronously (0ms pre-paint) with zero flash');

    // Whitelisting current host MUST turn data-uws-adblock off immediately
    await syncStorage.set({ disabledHosts: ['truyen.example.com'] });
    assert.strictEqual(doc.documentElement.dataset.uwsAdblock, 'off', 'Whitelisted host must disable universal adblock');
  }

  console.log('[PASS] Runtime integration test: universal-page-shield.js & universal-cosmetic.js');
}

function testUniversalVideoControllerRuntime() {
  const {
    clampSpeed,
    formatSpeed,
    computeSeekTarget,
    isEditableTarget,
    SEEK_STEP,
    INTRO_SKIP_SEC
  } = require(path.join(ROOT, 'src/universal-video-controller.js'));

  assert.strictEqual(clampSpeed(0.1), 0.25);
  assert.strictEqual(clampSpeed(15), 8);
  assert.strictEqual(formatSpeed(1.5), '1.5x');
  assert.strictEqual(computeSeekTarget(10, 120, -25), 0);
  assert.strictEqual(computeSeekTarget(100, 120, 50), 120);
  assert.strictEqual(computeSeekTarget(20, 1500, INTRO_SKIP_SEC), 20 + INTRO_SKIP_SEC);
  assert.strictEqual(isEditableTarget({ tagName: 'INPUT' }), true);
  assert.strictEqual(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.strictEqual(isEditableTarget({ tagName: 'VIDEO' }), false);

  const doc = createMockDocument();
  const winEvents = createEventTarget();
  const onChangedListeners = [];
  const onMessageListeners = [];
  const syncStorage = createMockStorageArea(
    { speed: 1.0, rememberSpeed: true, universalVideoControls: true },
    onChangedListeners,
    'sync'
  );

  const video = createMockElement('video');
  video.isConnected = true;
  video.currentTime = 30;
  video.duration = 1440;
  video.readyState = 4;
  video.getBoundingClientRect = () => ({ left: 40, top: 60, right: 840, bottom: 510, width: 800, height: 450 });
  doc.body.appendChild(video);

  const ctx = {
    console,
    WeakSet,
    document: doc,
    innerWidth: 1280,
    innerHeight: 720,
    location: { hostname: 'player.animevietsub.zone', href: 'https://player.animevietsub.zone/embed/ep1' },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    addEventListener: winEvents.addEventListener.bind(winEvents),
    removeEventListener: winEvents.removeEventListener.bind(winEvents),
    dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
    setTimeout: () => 0,
    clearTimeout: () => {},
    chrome: {
      runtime: {
        lastError: null,
        onMessage: { addListener: (fn) => onMessageListeners.push(fn) }
      },
      storage: {
        sync: syncStorage,
        onChanged: { addListener: (fn) => onChangedListeners.push(fn) }
      }
    }
  };
  ctx.window = ctx;

  const code = fs.readFileSync(path.join(ROOT, 'src/universal-video-controller.js'), 'utf8');
  vm.runInNewContext(code, ctx);

  // 1. HUD must mount on movie/anime video iframe
  const hud = doc.getElementById('uws-video-hud');
  assert.ok(hud, 'Universal video HUD must be created');
  assert.strictEqual(hud.style.display, 'flex');

  // 2. Clicking HUD seek buttons updates video.currentTime & shows OSD
  const ffBtn = doc.getElementById('uws-hud-ff-btn');
  const rwBtn = doc.getElementById('uws-hud-rw-btn');
  const introBtn = doc.getElementById('uws-hud-intro-btn');
  ffBtn.click();
  assert.strictEqual(video.currentTime, 30 + SEEK_STEP);
  rwBtn.click();
  assert.strictEqual(video.currentTime, 30);
  introBtn.click();
  assert.strictEqual(video.currentTime, 30 + INTRO_SKIP_SEC);
  const osd = doc.getElementById('uws-video-osd');
  assert.ok(osd && osd.textContent.includes('+85s'), 'OSD must show +85s Intro feedback');

  // 3. Open speed popover and click 4x preset chip
  const speedBtn = doc.getElementById('uws-hud-speed-btn');
  const popover = doc.getElementById('uws-video-popover');
  assert.strictEqual(popover.hidden, true);
  speedBtn.click();
  assert.strictEqual(popover.hidden, false);
  const chip4x = doc.querySelectorAll('#uws-video-popover .uws-pop-chip').find((c) => c.dataset.speed === '4');
  assert.ok(chip4x, '4x speed chip must exist');
  chip4x.click();
  assert.strictEqual(video.playbackRate, 4);
  assert.strictEqual(video.preservesPitch, true);
  assert.strictEqual(speedBtn.textContent, '⚡ 4x');

  // 4. Keyboard shortcuts (speed + seek + intro skip + ignore editable)
  doc.dispatchEvent({ type: 'keydown', key: '[' });
  assert.strictEqual(video.playbackRate, 3.75);
  doc.dispatchEvent({ type: 'keydown', key: ']' });
  assert.strictEqual(video.playbackRate, 4);
  doc.dispatchEvent({ type: 'keydown', key: '\\' });
  assert.strictEqual(video.playbackRate, 1);
  doc.dispatchEvent({ type: 'keydown', key: '\\' });
  assert.strictEqual(video.playbackRate, 4);
  doc.dispatchEvent({ type: 'keydown', key: 'l' });
  assert.strictEqual(video.currentTime, 30 + INTRO_SKIP_SEC + SEEK_STEP);
  doc.dispatchEvent({ type: 'keydown', key: 'j' });
  assert.strictEqual(video.currentTime, 30 + INTRO_SKIP_SEC);
  doc.dispatchEvent({ type: 'keydown', key: '>', shiftKey: true });
  assert.strictEqual(video.currentTime, 30 + INTRO_SKIP_SEC * 2);

  const inputEl = createMockElement('input');
  doc.dispatchEvent({ type: 'keydown', key: '[', target: inputEl });
  assert.strictEqual(video.playbackRate, 4, 'Shortcuts inside <input> must be ignored');

  // 5. Runtime messages SET_SPEED / SEEK_VIDEO / GET_SPEED from Popup
  let speedResp = null;
  onMessageListeners.forEach((fn) => fn({ type: 'SET_SPEED', speed: 2.5 }, {}, (r) => { speedResp = r; }));
  assert.strictEqual(video.playbackRate, 2.5);
  assert.strictEqual(speedResp?.speed, 2.5);

  let seekResp = null;
  onMessageListeners.forEach((fn) => fn({ type: 'SEEK_VIDEO', delta: -30 }, {}, (r) => { seekResp = r; }));
  assert.strictEqual(seekResp?.ok, true);
  assert.strictEqual(video.currentTime, INTRO_SKIP_SEC * 2);

  let getResp = null;
  onMessageListeners.forEach((fn) => fn({ type: 'GET_SPEED' }, {}, (r) => { getResp = r; }));
  assert.strictEqual(getResp?.speed, 2.5);
  assert.strictEqual(getResp?.hasVideo, true);

  // 6. Disabling universalVideoControls hides HUD immediately
  syncStorage.set({ universalVideoControls: false });
  assert.strictEqual(hud.style.display, 'none', 'HUD must hide when universalVideoControls is disabled');

  console.log('[PASS] Runtime integration test: universal-video-controller.js');
}

async function testAudioBoostRuntime() {
  const { clampBoost, isBoostableSource, BOOST_MAX } = require(path.join(ROOT, 'src/audio-boost.js'));
  assert.strictEqual(BOOST_MAX, 360);
  assert.strictEqual(clampBoost(50), 100);
  assert.strictEqual(clampBoost(500), 360);
  assert.strictEqual(clampBoost(254), 250);
  assert.strictEqual(clampBoost('abc'), 100);
  assert.strictEqual(isBoostableSource('blob:https://www.youtube.com/abc', 'https://www.youtube.com'), true);
  assert.strictEqual(isBoostableSource('https://phim.test/video.mp4', 'https://phim.test'), true);
  assert.strictEqual(isBoostableSource('https://cdn.other.test/v.mp4', 'https://phim.test'), false);
  assert.strictEqual(isBoostableSource('https://cdn.other.test/v.mp4', 'https://phim.test', 'anonymous'), true);

  function buildHarness({ resumeWorks }) {
    const doc = createMockDocument();
    const video = createMockElement('video');
    video.src = 'blob:https://www.youtube.com/stream-1';
    video.currentSrc = video.src;
    video.paused = false;
    video.readyState = 4;
    video.volume = 1;
    doc.body.appendChild(video);

    const log = { contexts: 0, sources: [] };
    let allowResume = resumeWorks;
    class MockParam {
      constructor(v) { this.value = v; }
      setTargetAtTime(v) { this.value = v; }
      cancelScheduledValues() {}
    }
    const node = (extra) => Object.assign({ connected: [], connect(n) { this.connected.push(n); } }, extra);
    class MockAudioContext {
      constructor() { log.contexts++; this.state = 'suspended'; this.currentTime = 0; this.destination = node({ id: 'dest' }); }
      resume() { if (allowResume) this.state = 'running'; return Promise.resolve(); }
      createMediaElementSource(el) { const n = node({ el }); log.sources.push(n); return n; }
      createGain() { return node({ gain: new MockParam(1) }); }
      createAnalyser() { return node({ fftSize: 2048, getFloatTimeDomainData(buf) { buf.fill(0.25); } }); }
      createDynamicsCompressor() {
        return node({ threshold: new MockParam(0), knee: new MockParam(0), ratio: new MockParam(1), attack: new MockParam(0), release: new MockParam(0) });
      }
    }
    const onMessageListeners = [];
    const ctx = {
      console,
      URL,
      WeakMap,
      WeakSet,
      Promise,
      Float32Array,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      document: doc,
      location: { origin: 'https://www.youtube.com', href: 'https://www.youtube.com/watch?v=x' },
      AudioContext: MockAudioContext,
      addEventListener() {},
      dispatchEvent() {},
      setTimeout: () => 0,
      clearTimeout: () => {},
      chrome: { runtime: { lastError: null, onMessage: { addListener: (fn) => onMessageListeners.push(fn) } } }
    };
    ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/audio-boost.js'), 'utf8'), ctx);
    const send = (msg) => new Promise((resolve) => {
      let async = false;
      onMessageListeners.forEach((fn) => { if (fn(msg, {}, resolve)) async = true; });
      if (!async) setTimeout(() => resolve(undefined), 5);
    });
    return { doc, video, log, send, ctx, enableResume: () => { allowResume = true; } };
  }

  // 1. Default 100%: native audio path untouched
  {
    const h = buildHarness({ resumeWorks: true });
    const info = await h.send({ type: 'GET_BOOST' });
    assert.strictEqual(info.percent, 100);
    const res100 = await h.send({ type: 'SET_BOOST', percent: 100 });
    assert.strictEqual(res100.status, 'native');
    assert.strictEqual(h.log.sources.length, 0, 'At 100% no MediaElementSource may be created');

    // 2. Boost to 250% -> gain 2.5; 500% clamps to 360% (3.6); back to 100% -> gain 1.0
    const res250 = await h.send({ type: 'SET_BOOST', percent: 250 });
    assert.strictEqual(res250.status, 'ok');
    assert.strictEqual(res250.percent, 250);
    assert.strictEqual(h.log.sources.length, 1);
    const gainNode = h.log.sources[0].connected[0];
    assert.strictEqual(gainNode.gain.value, 2.5, '250% must set gain 2.5');
    const resMax = await h.send({ type: 'SET_BOOST', percent: 500 });
    assert.strictEqual(resMax.percent, 360);
    assert.strictEqual(gainNode.gain.value, 3.6, 'Boost must be clamped to 360% (gain 3.6)');
    await h.send({ type: 'SET_BOOST', percent: 100 });
    assert.strictEqual(gainNode.gain.value, 1, 'Reset must return gain to 1.0');
    assert.strictEqual(h.log.sources.length, 1, 'MediaElementSource must be created once per video');
    assert.ok(h.doc.getElementById('uws-boost-osd'), 'Boost OSD badge must be shown');
    assert.strictEqual(h.ctx.__uwsAudioBoost.get(), 100);
  }

  // 3. Cross-origin progressive video without CORS is never routed (would become silent)
  {
    const h = buildHarness({ resumeWorks: true });
    h.video.src = 'https://cdn.other-host.test/movie.mp4';
    h.video.currentSrc = h.video.src;
    const res = await h.send({ type: 'SET_BOOST', percent: 300 });
    assert.strictEqual(res.status, 'unsupported');
    assert.strictEqual(h.log.sources.length, 0, 'Cross-origin media must not get a MediaElementSource');
  }

  // 4. AudioContext blocked by autoplay policy -> video NOT routed (keeps sound), applied on next user gesture
  {
    const h = buildHarness({ resumeWorks: false });
    const res = await h.send({ type: 'SET_BOOST', percent: 200 });
    assert.strictEqual(res.status, 'needs-gesture');
    assert.strictEqual(h.log.sources.length, 0, 'Video must keep native audio while AudioContext cannot start');
    h.enableResume();
    h.doc.dispatchEvent({ type: 'pointerdown' });
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(h.log.sources.length, 1, 'Boost must apply on the next user gesture');
    assert.strictEqual(h.log.sources[0].connected[0].gain.value, 2);
  }

  console.log('[PASS] Runtime integration test: audio-boost.js');
}

async function main() {
  runSyntaxChecks();
  runManifestAndDnrChecks();
  runTrustedTypesAudit();
  runDesignSystemAudit();
  runUnitTests();
  await testPageAdblockRuntime();
  await testUniversalAdblockRuntime();
  testUniversalVideoControllerRuntime();
  await testAudioBoostRuntime();
  testLogoReplacerRuntime();
  testSpeedControllerRuntime();
  await testBackgroundRuntime();
  console.log('ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
