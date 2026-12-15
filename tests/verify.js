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
    'src/safari-bg-play.js',
    'src/content-bridge.js',
    'src/logo-replacer.js',
    'src/speed-controller.js',
    'popup/popup.js',
    'safari/youtube-premium-shield.user.js',
    'scripts/generate-icons.js',
    'scripts/build-package.js',
    'scripts/build-safari.js'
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

  const referencedFiles = [
    manifest.background.service_worker,
    manifest.action.default_popup,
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

  const rulesPath = path.join(ROOT, 'rules/youtube_ads.json');
  const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  assert.ok(Array.isArray(rules) && rules.length >= 10, 'Expected at least 10 DNR rules');

  const seenIds = new Set();
  for (const rule of rules) {
    assert.ok(Number.isInteger(rule.id) && rule.id > 0, `Invalid rule id: ${rule.id}`);
    assert.ok(!seenIds.has(rule.id), `Duplicate rule id: ${rule.id}`);
    seenIds.add(rule.id);
    assert.ok(rule.action && typeof rule.action.type === 'string', `Missing action.type on rule ${rule.id}`);
    assert.ok(rule.condition && typeof rule.condition.urlFilter === 'string', `Missing condition.urlFilter on rule ${rule.id}`);
  }

  console.log(`[PASS] Manifest, PNG icons & DNR rules (${rules.length} rules)`);
}

function runTrustedTypesAudit() {
  const srcDir = path.join(ROOT, 'src');
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js'));
  const forbidden = /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/;

  for (const file of files) {
    const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
    assert.ok(!forbidden.test(content), `Forbidden DOM HTML API found in src/${file}`);
  }
  console.log('[PASS] Trusted Types static audit (no innerHTML/outerHTML/insertAdjacentHTML)');
}

function runUnitTests() {
  const { pruneYouTubeData, SKIP_SUBTREE_KEYS } = require(path.join(ROOT, 'src/page-adblock.js'));
  assert.ok(SKIP_SUBTREE_KEYS.has('streamingData') && SKIP_SUBTREE_KEYS.has('adaptiveFormats') && SKIP_SUBTREE_KEYS.has('captions'));
  const { clampSpeed, formatSpeed } = require(path.join(ROOT, 'src/speed-controller.js'));
  const { sanitizeLogoText, sanitizeLogoColor, isOfficialPremiumText, parseRgbLuminance } = require(path.join(ROOT, 'src/logo-replacer.js'));
  const { isSafariBrowser } = require(path.join(ROOT, 'src/safari-bg-play.js'));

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

  // Safari UA detection unit tests
  assert.strictEqual(
    isSafariBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Apple Computer, Inc.'),
    true
  );
  assert.strictEqual(
    isSafariBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15', 'Apple Computer, Inc.'),
    true
  );
  assert.strictEqual(
    isSafariBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', 'Google Inc.'),
    false
  );
  assert.strictEqual(
    isSafariBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1', 'Apple Computer, Inc.'),
    false
  );
  assert.strictEqual(
    isSafariBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0', 'Google Inc.'),
    false
  );

  console.log('[PASS] Unit tests (pruneYouTubeData, speed helpers, logo helpers, Safari UA detection)');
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
      eventObj.stopImmediatePropagation = eventObj.stopImmediatePropagation || (() => {});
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
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur) {
        if (parts.some((sel) => matchesSelectorChain(cur, sel))) return cur;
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
  MockNode.prototype.appendChild = function (n) { return n; };
  MockNode.prototype.insertBefore = function (n) { return n; };

  class MockMutationObserver {
    constructor(cb) { this.cb = cb; }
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

  // 7. Disabling via ytp-ext-config-update passes ads through untouched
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
    onCreated: [],
    onActivated: [],
    onUpdated: [],
    onMessage: []
  };
  const dnrState = { enabled: [] };
  const badges = new Map();
  let mockTabs = [
    { id: 42, url: 'https://m.youtube.com/watch?v=old1', active: false },
    { id: 45, url: 'https://m.youtube.com/shorts/short99', active: false },
    { id: 46, url: 'https://www.youtube.com/results?search_query=music', active: false },
    { id: 47, url: 'https://youtu.be/xyz123', active: false },
    { id: 43, url: 'https://www.google.com/search?q=test', active: false },
    { id: 44, url: 'https://accounts.google.com/signin', active: false }
  ];
  const removedTabIds = [];

  const context = {
    console,
    URL,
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
        }
      },
      action: {
        async setBadgeBackgroundColor() {},
        async setBadgeText({ tabId, text }) { badges.set(tabId, text); }
      },
      tabs: {
        onRemoved: { addListener: (fn) => lifecycle.onRemoved.push(fn) },
        onCreated: { addListener: (fn) => lifecycle.onCreated.push(fn) },
        onActivated: { addListener: (fn) => lifecycle.onActivated.push(fn) },
        onUpdated: { addListener: (fn) => lifecycle.onUpdated.push(fn) },
        async query() { return mockTabs.slice(); },
        async get(id) { return mockTabs.find((t) => t.id === id) || null; },
        async remove(ids) {
          const list = Array.isArray(ids) ? ids : [ids];
          list.forEach((id) => removedTabIds.push(id));
          mockTabs = mockTabs.filter((t) => !list.includes(t.id));
        }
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
  assert.deepStrictEqual(dnrState.enabled, ['youtube_ads_rules']);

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

  // 3. GET_STATS returns persisted per-tab & total counts
  const stats = await sendMessage({ type: 'GET_STATS', tabId: 42 });
  assert.strictEqual(stats.tabBlocked, 3);
  assert.strictEqual(stats.totalBlocked, 3);

  // 4. Toggle adblockEnabled off -> disables DNR ruleset
  await syncStorage.set({ adblockEnabled: false });
  assert.deepStrictEqual(dnrState.enabled, []);

  // 5. Single YouTube tab enforcement across ALL paths (/watch, /shorts, /results, youtu.be) + status='complete'
  const newYtTab = { id: 99, url: 'https://m.youtube.com/watch?v=new2', active: true };
  mockTabs.push(newYtTab);
  for (const fn of lifecycle.onUpdated) {
    await fn(99, { status: 'complete' }, newYtTab);
  }
  await new Promise((r) => setTimeout(r, 15));
  assert.deepStrictEqual(
    removedTabIds.slice().sort((a, b) => a - b),
    [42, 45, 46, 47],
    'ALL older YouTube tabs across every path (/watch, /shorts, /results, youtu.be) must be closed automatically'
  );
  assert.deepStrictEqual(
    mockTabs.map((t) => t.id),
    [43, 44, 99],
    'Non-YouTube tabs (Google, accounts.google.com) and the new YouTube tab must stay open'
  );

  // 5b. CLAIM_ACTIVE_YOUTUBE_TAB message from content-bridge closes older YouTube tab on another video link
  const ytTab2 = { id: 101, url: 'https://m.youtube.com/watch?v=another_video', active: true };
  mockTabs.push(ytTab2);
  const claimRes = await sendMessage({ type: 'CLAIM_ACTIVE_YOUTUBE_TAB', url: ytTab2.url }, { tab: ytTab2 });
  assert.strictEqual(claimRes.closedCount, 1, 'CLAIM_ACTIVE_YOUTUBE_TAB must close the previous YouTube watch tab');
  assert.deepStrictEqual(mockTabs.map((t) => t.id), [43, 44, 101]);

  // 6. Respect singleYoutubeTab = false
  await syncStorage.set({ singleYoutubeTab: false });
  const anotherYtTab = { id: 100, url: 'https://youtu.be/abc', active: true };
  mockTabs.push(anotherYtTab);
  for (const fn of lifecycle.onCreated) {
    await fn(anotherYtTab);
  }
  await new Promise((r) => setTimeout(r, 10));
  assert.strictEqual(mockTabs.some((t) => t.id === 101), true, 'Must NOT close YouTube tabs when singleYoutubeTab is disabled');

  console.log('[PASS] Runtime integration test: background.js');
}

async function testSafariBgPlayRuntime() {
  const code = fs.readFileSync(path.join(ROOT, 'src/safari-bg-play.js'), 'utf8');

  // 1. On Chrome desktop UA -> script must NOT touch document.hidden or visibilityState
  {
    const doc = createMockDocument();
    let realHidden = true;
    Object.defineProperty(doc, 'hidden', { configurable: true, get: () => realHidden });
    Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => (realHidden ? 'hidden' : 'visible') });
    const winEvents = createEventTarget();
    const ctx = {
      console,
      document: doc,
      navigator: {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        vendor: 'Google Inc.'
      },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout,
      setInterval: () => 0,
      localStorage: { getItem: () => null }
    };
    ctx.window = ctx;
    vm.runInNewContext(code, ctx);
    assert.strictEqual(doc.hidden, true, 'Chrome must NOT have document.hidden spoofed');
    assert.strictEqual(doc.visibilityState, 'hidden', 'Chrome must NOT have visibilityState spoofed');
  }

  // 2. On iPhone Safari UA -> spoofs visibility, blocks visibilitychange/pagehide, auto-resumes lock-screen pause, supports live toggle
  {
    const doc = createMockDocument();
    let realHidden = true;
    Object.defineProperty(doc, 'hidden', { configurable: true, get: () => realHidden });
    Object.defineProperty(doc, 'webkitHidden', { configurable: true, get: () => realHidden });
    Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => (realHidden ? 'hidden' : 'visible') });
    Object.defineProperty(doc, 'webkitVisibilityState', { configurable: true, get: () => (realHidden ? 'hidden' : 'visible') });
    doc.hasFocus = () => false;

    const video = createMockElement('video');
    video.className = 'video-stream';
    let playCalls = 0;
    video.play = () => {
      playCalls++;
      video.paused = false;
      return Promise.resolve();
    };
    video.pause = () => { video.paused = true; };
    doc.body.appendChild(video);

    const mediaHandlers = new Map();
    const winEvents = createEventTarget();
    let intervalFn = null;

    const ctx = {
      console,
      document: doc,
      WeakSet,
      Promise,
      navigator: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.',
        mediaSession: {
          setActionHandler(action, fn) { mediaHandlers.set(action, fn); }
        }
      },
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout,
      clearTimeout,
      setInterval: (fn) => { intervalFn = fn; return 1; },
      localStorage: { getItem: () => null }
    };
    ctx.window = ctx;

    vm.runInNewContext(code, ctx);

    // Visibility APIs spoofed for YouTube
    assert.strictEqual(doc.hidden, false);
    assert.strictEqual(doc.webkitHidden, false);
    assert.strictEqual(doc.visibilityState, 'visible');
    assert.strictEqual(doc.webkitVisibilityState, 'visible');
    assert.strictEqual(doc.hasFocus(), true);
    assert.ok(mediaHandlers.has('play') && mediaHandlers.has('pause'), 'MediaSession lockscreen handlers must be registered');

    // visibilitychange & pagehide stopImmediatePropagation called
    let stopped = false;
    doc.dispatchEvent({
      type: 'visibilitychange',
      stopImmediatePropagation() { stopped = true; }
    });
    assert.strictEqual(stopped, true, 'visibilitychange must be stopped on Safari');

    // Simulate iOS native pause right after screen lock -> auto-resumes via video.play()
    video.paused = true;
    video.ended = false;
    video.dispatchEvent({ type: 'pause' });
    await new Promise((r) => setTimeout(r, 180));
    assert.ok(playCalls >= 1 && video.paused === false, 'Lock-screen native pause on Safari must auto-resume');

    // Simulate fullscreen exit pause -> auto-resumes via video.play()
    const beforeFsPlayCalls = playCalls;
    video.dispatchEvent({ type: 'playing' });
    video.paused = true;
    video.dispatchEvent({ type: 'webkitendfullscreen' });
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(playCalls > beforeFsPlayCalls && video.paused === false, 'Fullscreen exit pause on iOS Safari must auto-resume');

    // Simulate home-swipe touchstart + entering iOS PiP -> stops YouTube webkitpresentationmodechanged listener & stays playing
    winEvents.dispatchEvent({ type: 'touchstart', target: doc.body });
    let pipEventStopped = false;
    video.webkitPresentationMode = 'picture-in-picture';
    video.dispatchEvent({
      type: 'webkitpresentationmodechanged',
      stopImmediatePropagation() { pipEventStopped = true; }
    });
    assert.strictEqual(pipEventStopped, true, 'PiP presentationmodechanged must be stopped so YouTube does not destroy player');

    // Simulate user entering PiP -> IMMEDIATELY exiting Safari (blur + visibilitychange) -> IMMEDIATELY tapping Pause in PiP
    // Even 50ms after exiting Safari, a native pause in PiP MUST stay paused and NOT auto-resume!
    winEvents.dispatchEvent({ type: 'blur', stopImmediatePropagation() {} });
    doc.dispatchEvent({ type: 'visibilitychange', stopImmediatePropagation() {} });
    await new Promise((r) => setTimeout(r, 50));
    const playCallsBeforeManualPipPause = playCalls;
    video.paused = true;
    video.dispatchEvent({ type: 'pause' });
    await new Promise((r) => setTimeout(r, 150));
    assert.strictEqual(video.paused, true, 'Manual pause inside floating PiP after exiting Safari must stay paused');
    assert.strictEqual(playCalls, playCallsBeforeManualPipPause, 'Manual pause inside PiP must NOT auto-resume');

    // Paused video + screen lock (NOT in PiP): visibility APIs MUST return real hidden/visible state
    // and MUST NOT block visibilitychange so YouTube suspends & recovers cleanly on unlock (no freeze/lag)!
    video.webkitPresentationMode = 'inline';
    video.paused = true;
    video.dispatchEvent({ type: 'pause' });
    let stoppedWhilePaused = false;
    doc.dispatchEvent({
      type: 'visibilitychange',
      stopImmediatePropagation() { stoppedWhilePaused = true; }
    });
    assert.strictEqual(stoppedWhilePaused, false, 'visibilitychange must NOT be blocked when video is paused and not in PiP');
    assert.strictEqual(doc.hidden, true, 'document.hidden must report true when video is paused and screen is locked');
    assert.strictEqual(doc.visibilityState, 'hidden', 'visibilityState must report hidden when video is paused and screen is locked');

    // _lact keep-alive refreshes timestamp while playing
    video.paused = false;
    video.dispatchEvent({ type: 'play' });
    assert.strictEqual(doc.hidden, false, 'document.hidden must resume spoofing once video plays again');
    assert.strictEqual(typeof intervalFn, 'function');
    intervalFn();
    assert.ok(typeof ctx._lact === 'number' && ctx._lact > 0, '_lact keep-alive must be updated');

    // Live toggle off via ytp-ext-config-update restores real hidden/visibilityState
    winEvents.dispatchEvent({ type: 'ytp-ext-config-update', detail: { safariBgPlay: false } });
    assert.strictEqual(doc.hidden, true);
    assert.strictEqual(doc.visibilityState, 'hidden');
    assert.strictEqual(doc.hasFocus(), false);
  }

  // 3. Userscript v2.0.0: single dark-mode Premium logo inside clickable button/anchor, Smart App Banner meta removal,
  //    inline below-video 1x/PiP bar, zero-freeze PiP survival across Safari exit & Home SPA navigation,
  //    swipe-down on video -> PiP + Home SPA, manual Pause inside PiP respected, and SHA-pinned GitHub update popup
  {
    const userScriptCode = fs.readFileSync(path.join(ROOT, 'safari/youtube-premium-shield.user.js'), 'utf8');
    const doc = createMockDocument();
    doc.head = createMockElement('head');
    const smartBannerMeta = createMockElement('meta');
    smartBannerMeta.setAttribute('name', 'apple-itunes-app');
    smartBannerMeta.setAttribute('content', 'app-id=544007664');
    doc.head.appendChild(smartBannerMeta);
    doc.documentElement.appendChild(doc.head);

    // Simulate leftover v1.4.x floating mini-bar to ensure v2.0.0 cleans it up
    const legacyMiniBar = createMockElement('div', 'ytp-safari-mini-bar');
    doc.body.appendChild(legacyMiniBar);

    const renderer = createMockElement('ytm-mobile-topbar-renderer');
    const header = createMockElement('header');
    header.className = 'mobile-topbar-header';
    const homeLogo = createMockElement('ytm-home-logo');
    const endpoint = createMockElement('a');
    endpoint.className = 'mobile-topbar-header-endpoint';
    const icon = createMockElement('c3-icon', 'home-icon');
    endpoint.appendChild(icon);
    homeLogo.appendChild(endpoint);
    header.appendChild(homeLogo);
    renderer.appendChild(header);
    doc.body.appendChild(renderer);

    const playerContainer = createMockElement('div', 'player-container-id');
    const moviePlayer = createMockElement('div', 'movie_player');
    let previewLoadCalls = 0;
    moviePlayer.loadVideoById = () => { previewLoadCalls++; };
    moviePlayer.stopVideo = () => { previewLoadCalls++; };
    const video = createMockElement('video');
    video.className = 'video-stream';
    video.paused = false;
    video.ended = false;
    video.isConnected = true;
    video.videoWidth = 1920;
    video.videoHeight = 1080;
    video.videoTracks = [{ selected: true }];
    video.webkitPresentationMode = 'inline';
    const modeCalls = [];
    const origSetMode = function (mode) {
      modeCalls.push(mode);
      this.webkitPresentationMode = mode;
    };
    let backingSrc = 'blob:https://m.youtube.com/pip-stream-1';
    let backingMuted = false;
    let backingCurrentTime = 30;
    function MockHTMLMediaElement() {}
    Object.defineProperties(MockHTMLMediaElement.prototype, {
      src: {
        configurable: true,
        enumerable: true,
        get() { return backingSrc; },
        set(v) { backingSrc = v; }
      },
      muted: {
        configurable: true,
        enumerable: true,
        get() { return backingMuted; },
        set(v) { backingMuted = v; }
      },
      currentTime: {
        configurable: true,
        enumerable: true,
        get() { return backingCurrentTime; },
        set(v) { backingCurrentTime = v; }
      }
    });
    function MockHTMLVideoElement() {}
    MockHTMLVideoElement.prototype = Object.create(MockHTMLMediaElement.prototype);
    MockHTMLVideoElement.prototype.webkitSetPresentationMode = origSetMode;
    Object.setPrototypeOf(video, MockHTMLVideoElement.prototype);
    delete video.src;
    delete video.muted;
    delete video.currentTime;
    video.currentSrc = 'blob:https://m.youtube.com/pip-stream-1';
    video.duration = 600;
    let playCalls = 0;
    video.play = () => {
      playCalls++;
      video.paused = false;
      return Promise.resolve();
    };
    moviePlayer.appendChild(video);
    playerContainer.appendChild(moviePlayer);
    doc.body.appendChild(playerContainer);

    let revokedUrls = [];
    class MockURL extends URL {}
    MockURL.revokeObjectURL = (u) => { revokedUrls.push(u); };

    const metaSection = createMockElement('ytm-slim-video-metadata-section-renderer');
    const titleEl = createMockElement('h2');
    titleEl.textContent = 'Video Title';
    metaSection.appendChild(titleEl);
    doc.body.appendChild(metaSection);

    const winEvents = createEventTarget();
    const audioSession = { type: 'auto' };
    let assignedHref = null;
    const mockLocation = {
      href: 'https://m.youtube.com/watch?v=abc123',
      pathname: '/watch',
      assign(url) { assignedHref = url; }
    };
    const mockHistory = {
      length: 2,
      pushState(_state, _title, nextUrl) {
        mockLocation.pathname = nextUrl;
        mockLocation.href = `https://m.youtube.com${nextUrl}`;
      },
      replaceState() {},
      back() {}
    };
    const fetchedUrls = [];
    const ctx = {
      console,
      Date,
      URL: MockURL,
      CustomEvent: class CustomEvent {
        constructor(type, opts) {
          this.type = type;
          this.detail = opts && opts.detail;
          this.bubbles = Boolean(opts && opts.bubbles);
        }
      },
      HTMLMediaElement: MockHTMLMediaElement,
      HTMLVideoElement: MockHTMLVideoElement,
      WeakSet,
      WeakMap,
      Set,
      Promise,
      document: doc,
      innerWidth: 390,
      innerHeight: 844,
      scrollY: 0,
      history: mockHistory,
      location: mockLocation,
      navigator: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.',
        audioSession
      },
      getComputedStyle: () => ({ color: 'rgb(241, 241, 241)', backgroundColor: 'rgb(15, 15, 15)' }),
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 25)),
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => {},
      sessionStorage: {
        _m: {},
        getItem(k) { return this._m[k] || null; },
        setItem(k, v) { this._m[k] = String(v); },
        removeItem(k) { delete this._m[k]; }
      },
      localStorage: {
        _m: {},
        getItem(k) { return this._m[k] || null; },
        setItem(k, v) { this._m[k] = String(v); }
      },
      fetch: async (url) => {
        const sUrl = String(url);
        fetchedUrls.push(sUrl);
        if (sUrl.includes('api.github.com/repos/')) {
          return {
            ok: true,
            url: sUrl,
            json: async () => ({ sha: 'abcdef1234567890' })
          };
        }
        if (sUrl.includes('raw.githubusercontent.com')) {
          return {
            ok: true,
            url: sUrl,
            text: async () => '// ==UserScript==\n// @version      9.9.9\n// ==/UserScript=='
          };
        }
        return { ok: true, url: sUrl, json: async () => ({}), text: async () => '{}' };
      }
    };
    ctx.window = ctx;
    vm.runInNewContext(userScriptCode, ctx);

    assert.strictEqual(audioSession.type, 'playback', 'iOS Safari audioSession must be set to playback');
    assert.strictEqual(doc.querySelectorAll('meta[name="apple-itunes-app"]').length, 0, 'Smart App Banner meta must be removed');
    assert.strictEqual(doc.getElementById('ytp-safari-mini-bar'), null, 'Legacy v1.4.x floating mini-bar must be removed');

    const svgs = doc.querySelectorAll('.ytp-safari-premium-svg');
    assert.strictEqual(svgs.length, 1, `Expected exactly 1 Premium SVG in mobile header, found ${svgs.length}`);
    assert.strictEqual(svgs[0].parentNode, endpoint, 'Premium SVG must be mounted INSIDE the clickable logo endpoint');
    assert.strictEqual(svgs[0].querySelector('.ytp-safari-wordmark').getAttribute('fill'), '#FFFFFF');

    // Watch bar must mount inline as first child of metadata section with ONLY 1x & PiP
    const watchBar = doc.getElementById('ytp-safari-watch-bar');
    assert.ok(watchBar, 'Inline watch control bar must be created');
    assert.strictEqual(watchBar.parentNode, metaSection, 'Watch bar must mount inside ytm-slim-video-metadata-section-renderer');
    assert.strictEqual(metaSection.firstChild, watchBar, 'Watch bar must appear above video title');
    assert.ok(watchBar.classList.contains('ytp-safari-bar-inline'));
    assert.strictEqual(doc.getElementById('ytp-safari-fs-btn'), null, 'Landscape rotate button must be removed');

    // Exiting Safari (visibilitychange/pagehide/blur) MUST NOT disable video.videoTracks (which kills iOS PiP!)
    winEvents.dispatchEvent({ type: 'blur', stopImmediatePropagation() {} });
    doc.dispatchEvent({ type: 'visibilitychange', stopImmediatePropagation() {} });
    assert.strictEqual(video.videoTracks[0].selected, true, 'Background transition must NEVER disable videoTracks');

    // Simulate Safari's ?ra=m replaceState on /watch (must NOT falsely block Home navigation!)
    ctx.history.replaceState({}, '', '/watch?v=abc123&ra=m');

    // Simulate m.youtube.com's official window 'navigate' SPA listener (ytmweb.c3_base)
    let spaNavigateCount = 0;
    let spaNavigateDetail = null;
    winEvents.addEventListener('navigate', (e) => {
      spaNavigateCount++;
      spaNavigateDetail = e && e.detail;
      if (spaNavigateDetail && spaNavigateDetail.href) {
        const nextPath = spaNavigateDetail.href.split('?')[0];
        ctx.history.pushState({}, '', spaNavigateDetail.href);
        mockLocation.pathname = nextPath;
      }
    });

    // Tapping clickable endpoint inside Premium logo while watching:
    // 1) enters PiP synchronously, 2) dispatches official m.youtube.com 'navigate' SPA event!
    let nativeEndpointClicked = false;
    endpoint.addEventListener('click', () => { nativeEndpointClicked = true; });
    endpoint.click();
    assert.strictEqual(modeCalls[modeCalls.length - 1], 'picture-in-picture');
    assert.strictEqual(nativeEndpointClicked, true, 'Tapping Premium logo must NOT block YouTube native click handler');
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(spaNavigateDetail && spaNavigateDetail.href === '/' && spaNavigateDetail.endpoint?.browseEndpoint?.browseId === 'FEwhat_to_watch', 'Must dispatch official m.youtube.com navigate SPA event to Home');
    assert.strictEqual(mockLocation.pathname, '/', 'SPA navigate event must transition pathname to Home /');
    assert.ok(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), 'Home PiP CSS keep-alive class must activate on Home');

    // YouTube SPA teardown & Home inline thumbnail auto-preview hijack attempts MUST be blocked safely:
    video.webkitSetPresentationMode('inline');
    assert.strictEqual(video.webkitPresentationMode, 'picture-in-picture', 'YouTube must NOT kick active PiP back to inline');
    ctx.URL.revokeObjectURL(video.src);
    assert.strictEqual(revokedUrls.length, 0, 'Active PiP blob URL must NOT be revoked on Home nav');
    moviePlayer.loadVideoById('HOME_PREVIEW_1');
    moviePlayer.stopVideo();
    assert.strictEqual(previewLoadCalls, 0, 'Home inline preview must NOT call movie_player.loadVideoById/stopVideo on active PiP');
    video.src = 'blob:https://m.youtube.com/home-preview-hijack';
    video.muted = true;
    video.currentTime = 0;
    assert.strictEqual(video.src, 'blob:https://m.youtube.com/pip-stream-1', 'Home inline preview must NOT overwrite active PiP video.src');
    assert.strictEqual(video.muted, false, 'Home muted preview must NOT mute active PiP audio');
    assert.strictEqual(video.currentTime, 30, 'Home preview/teardown must NOT rewind active PiP back to 0:00');

    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(assignedHref, null, 'Fallback must NOT force full-page location.assign when SPA pushState navigated');

    // Swipe DOWN on video player from /watch -> prevents Safari Pull-to-Refresh, enters PiP in touchend & navigates Home SPA!
    mockLocation.pathname = '/watch';
    mockLocation.href = 'https://m.youtube.com/watch?v=xyz789';
    video.webkitPresentationMode = 'inline';
    const modeCountBeforeSwipe = modeCalls.length;
    const spaCountBeforeSwipe = spaNavigateCount;
    let pullToRefreshPrevented = false;
    doc.dispatchEvent({ type: 'touchstart', target: video, touches: [{ clientX: 180, clientY: 120 }] });
    doc.dispatchEvent({
      type: 'touchmove',
      target: video,
      cancelable: true,
      touches: [{ clientX: 185, clientY: 215 }],
      preventDefault() { pullToRefreshPrevented = true; }
    });
    doc.dispatchEvent({ type: 'touchend', target: video, touches: [] });
    assert.strictEqual(pullToRefreshPrevented, true, 'Swiping down on video must prevent Safari Pull-to-Refresh reload');
    assert.ok(modeCalls.length > modeCountBeforeSwipe && modeCalls[modeCalls.length - 1] === 'picture-in-picture', 'Swiping down on video must enter PiP synchronously in touchend');
    video.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(spaNavigateCount > spaCountBeforeSwipe && mockLocation.pathname === '/', 'Swiping down on video must navigate to Home via SPA');

    // While on Home with active PiP, the 1-tap return-to-watch pill MUST appear
    assert.ok(doc.getElementById('ytp-safari-return-watch-btn'), 'Return-to-watch pill must appear on Home while PiP is active');

    // Tapping Expand (restore) on floating PiP while on Home (mode -> inline while STILL playing)
    // MUST restore /watch?v=xyz789 IMMEDIATELY at t=0ms instead of waiting 120ms!
    await new Promise((r) => setTimeout(r, 270));
    video.paused = false;
    video.webkitPresentationMode = 'inline';
    video.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    assert.strictEqual(mockLocation.pathname, '/watch', 'Expanding PiP from Home must immediately navigate back to /watch');
    assert.ok(mockLocation.href.includes('v=xyz789'), 'Expanding PiP from Home must restore the exact active videoId');
    assert.strictEqual(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), false, 'Home PiP overlay class must clear after restoring watch page');
    assert.strictEqual(doc.getElementById('ytp-safari-return-watch-btn'), null, 'Return-to-watch pill must disappear after returning to /watch');

    // Manual pause inside floating PiP after exiting Safari MUST still stay paused (never auto-resume)
    video.webkitPresentationMode = 'picture-in-picture';
    video.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    winEvents.dispatchEvent({ type: 'blur', stopImmediatePropagation() {} });
    doc.dispatchEvent({ type: 'visibilitychange', stopImmediatePropagation() {} });
    const playCallsBeforeManualPause = playCalls;
    video.paused = true;
    video.dispatchEvent({ type: 'pause' });
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(video.paused, true, 'Manual pause inside floating PiP must stay paused');
    assert.strictEqual(playCalls, playCallsBeforeManualPause, 'Manual pause inside PiP must NOT auto-resume');

    // Sleep Timer UI: preset 15/30/60 min + custom minutes input + lock-screen/PiP timeupdate stop
    const sleepBtn = doc.getElementById('ytp-safari-sleep-btn');
    assert.ok(sleepBtn, 'Sleep timer button must appear in inline watch bar');
    sleepBtn.click();
    const sleepSheet = doc.getElementById('ytp-safari-sleep-sheet');
    assert.ok(sleepSheet, 'Sleep timer bottom sheet must open on tap');
    const presetBtns = sleepSheet.querySelectorAll('.ytp-sleep-preset-btn');
    assert.deepStrictEqual(
      presetBtns.map((b) => b.dataset.minutes),
      ['15', '30', '60'],
      'Sleep timer must provide 15, 30, and 60 minute presets'
    );
    // Tap 30-min preset -> pill becomes active with live countdown
    presetBtns[1].click();
    assert.ok(sleepBtn.classList.contains('active'), 'Sleep pill must become active after choosing 30 min');
    assert.ok(/🌙\s+(?:29|30):\d\d/.test(sleepBtn.textContent), `Expected ~30:00 countdown, got: ${sleepBtn.textContent}`);

    // Reopen sheet and enter custom minutes (e.g. 45), then verify expiry pauses video cleanly
    sleepBtn.click();
    const customInput = doc.getElementById('ytp-safari-sleep-input');
    customInput.value = '45';
    doc.getElementById('ytp-safari-sleep-start').click();
    assert.ok(/🌙\s+(?:44|45):\d\d/.test(sleepBtn.textContent), `Expected ~45:00 countdown, got: ${sleepBtn.textContent}`);

    // Simulate Sleep Timer expiring via 'timeupdate' (exact lock-screen / PiP path) -> pauses video & shows toast!
    let sleepPauseCalls = 0;
    video.paused = false;
    video.pause = () => { sleepPauseCalls++; video.paused = true; };
    const origDateNow = Date.now;
    try {
      Date.now = () => origDateNow() + 46 * 60 * 1000;
      video.dispatchEvent({ type: 'timeupdate' });
    } finally {
      Date.now = origDateNow;
    }
    assert.strictEqual(sleepPauseCalls, 1, 'Expired sleep timer must pause active video on timeupdate');
    assert.strictEqual(video.paused, true, 'Video must be paused when sleep timer expires');
    assert.strictEqual(sleepBtn.classList.contains('active'), false, 'Sleep pill must reset after expiry');
    assert.ok(doc.getElementById('ytp-safari-sleep-toast'), 'Sleep timer expiry must display toast notification');

    // Also test manual Cancel button resets active timer cleanly
    sleepBtn.click();
    doc.querySelectorAll('.ytp-sleep-preset-btn')[0].click(); // 15 min
    assert.strictEqual(sleepBtn.classList.contains('active'), true);
    sleepBtn.click();
    doc.getElementById('ytp-safari-sleep-cancel').click();
    assert.strictEqual(sleepBtn.classList.contains('active'), false, 'Cancel button must turn off Sleep Timer');
    assert.strictEqual(sleepBtn.textContent, '🌙 Hẹn giờ');

    // Paused video + lock/unlock screen MUST NOT block YouTube visibilitychange (prevents post-unlock Safari freeze/lag!)
    video.webkitPresentationMode = 'inline';
    video.paused = true;
    let ytVisibilityEventsWhilePaused = 0;
    doc.addEventListener('visibilitychange', () => { ytVisibilityEventsWhilePaused++; });
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.strictEqual(ytVisibilityEventsWhilePaused, 1, 'Paused video must let visibilitychange reach YouTube cleanly on lock/unlock');

    // Auto-update checker uses commit SHA URL (zero Fastly 5-min lag!) and shows popup for v9.9.9
    assert.ok(fetchedUrls.some((u) => u.includes('/abcdef1234567890/safari/youtube-premium-shield.user.js')), 'Update checker must fetch SHA-pinned raw URL to bypass CDN cache');
    const updPopup = doc.getElementById('ytp-safari-update-popup');
    assert.ok(updPopup, 'Update notification popup must appear when newer version exists on GitHub');
    assert.ok(updPopup.querySelector('.ytp-upd-title').textContent.includes('v9.9.9'));
  }

  // 4. Post-unlock freeze regression (v2.1.2): paused video + long screen lock -> unlock must wake YouTube cleanly
  {
    const userScriptCode = fs.readFileSync(path.join(ROOT, 'safari/youtube-premium-shield.user.js'), 'utf8');

    class MockEventTarget {}
    MockEventTarget.prototype.addEventListener = function (type, fn, opts) {
      if (!this._ls) this._ls = new Map();
      if (!this._ls.has(type)) this._ls.set(type, []);
      const list = this._ls.get(type);
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      if (!list.some((e) => e.fn === fn && e.capture === capture)) list.push({ fn, capture });
    };
    MockEventTarget.prototype.removeEventListener = function (type, fn, opts) {
      const list = this._ls && this._ls.get(type);
      if (!list) return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const idx = list.findIndex((e) => e.fn === fn && e.capture === capture);
      if (idx >= 0) list.splice(idx, 1);
    };
    MockEventTarget.prototype.dispatchEvent = function (evt) {
      evt.target = evt.target || this;
      evt.stopImmediatePropagation = evt.stopImmediatePropagation || (() => { evt._stopped = true; });
      const list = (this._ls && this._ls.get(evt.type)) || [];
      for (const e of [...list].sort((a, b) => Number(b.capture) - Number(a.capture))) {
        if (evt._stopped) break;
        e.fn.call(this, evt);
      }
      return true;
    };
    MockEventTarget.prototype.listenerCount = function (type) {
      return ((this._ls && this._ls.get(type)) || []).length;
    };

    const doc = createMockDocument();
    doc.head = createMockElement('head');
    doc.documentElement.appendChild(doc.head);
    delete doc.addEventListener;
    delete doc.removeEventListener;
    delete doc.dispatchEvent;
    Object.setPrototypeOf(doc, MockEventTarget.prototype);
    let realHidden = false;
    const docProto = {};
    Object.defineProperty(docProto, 'hidden', { configurable: true, get: () => realHidden });
    Object.defineProperty(docProto, 'visibilityState', { configurable: true, get: () => (realHidden ? 'hidden' : 'visible') });
    Object.setPrototypeOf(docProto, MockEventTarget.prototype);
    Object.setPrototypeOf(doc, docProto);
    function MockDocument() {}
    MockDocument.prototype = docProto;

    const video = createMockElement('video');
    video.className = 'video-stream';
    video.paused = false;
    video.ended = false;
    video.isConnected = true;
    video.webkitPresentationMode = 'inline';
    video.play = () => { video.paused = false; return Promise.resolve(); };
    doc.body.appendChild(video);

    const winEvents = createEventTarget();
    const ctx = {
      console,
      Date,
      URL,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      EventTarget: MockEventTarget,
      Document: MockDocument,
      WeakSet,
      WeakMap,
      Map,
      Set,
      Promise,
      document: doc,
      innerWidth: 390,
      innerHeight: 844,
      scrollY: 0,
      history: { length: 1, pushState() {}, replaceState() {}, back() {} },
      location: { href: 'https://m.youtube.com/watch?v=abc123', pathname: '/watch', assign() {} },
      navigator: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.'
      },
      getComputedStyle: () => ({ color: 'rgb(241, 241, 241)', backgroundColor: 'rgb(15, 15, 15)' }),
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      localStorage: { getItem: () => null, setItem() {} },
      fetch: async () => ({ ok: false })
    };
    ctx.window = ctx;
    vm.runInNewContext(userScriptCode, ctx);

    // a) YouTube re-adding the same visibilitychange handler must NOT pile up duplicate wrappers,
    //    and removeEventListener must really detach it (stale handlers used to flood the page on unlock)
    const baseCount = doc.listenerCount('visibilitychange');
    let ytCalls = 0;
    const ytHandler = () => { ytCalls++; };
    for (let i = 0; i < 5; i++) doc.addEventListener('visibilitychange', ytHandler);
    assert.strictEqual(doc.listenerCount('visibilitychange'), baseCount + 1, 'Same YouTube listener must be registered only once');
    doc.removeEventListener('visibilitychange', ytHandler);
    assert.strictEqual(doc.listenerCount('visibilitychange'), baseCount, 'removeEventListener must detach the wrapped YouTube listener');

    // b) While playing: lock (hidden) event is suppressed, but unlock (visible) ALWAYS reaches YouTube
    doc.addEventListener('visibilitychange', ytHandler);
    realHidden = true;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.strictEqual(ytCalls, 0, 'Hide event must be suppressed while background playback is active');
    realHidden = false;
    doc.dispatchEvent({ type: 'visibilitychange' });
    assert.strictEqual(ytCalls, 1, 'Unlock (visible) event must ALWAYS reach YouTube, even while playing');

    // c) User pauses, locks for a long time -> stale shouldBePlaying must not keep faking "visible"
    lastPauseTest: {
      const origNow = Date.now;
      try {
        Date.now = () => origNow() + 5000;
        video.paused = true;
        video.dispatchEvent({ type: 'pause' });
        assert.strictEqual(video.paused, true, 'User pause outside the lock transition window must stay paused');
        Date.now = () => origNow() + 10 * 60 * 1000;
        realHidden = true;
        assert.strictEqual(doc.hidden, true, 'Long-paused video must report real hidden state while locked');
        doc.dispatchEvent({ type: 'visibilitychange' });
        assert.strictEqual(ytCalls, 2, 'Lock event must reach YouTube when video is paused');
        realHidden = false;
        const unlockEvt = { type: 'visibilitychange' };
        doc.dispatchEvent(unlockEvt);
        assert.strictEqual(unlockEvt._stopped, undefined, 'Unlock event must never be stopped');
        assert.strictEqual(ytCalls, 3, 'Unlock event must reach YouTube after long paused lock');
        assert.strictEqual(doc.hidden, false);
      } finally {
        Date.now = origNow;
      }
      break lastPauseTest;
    }
  }

  // 5. PiP on Home (v2.1.3): Home inline previews must NOT autoplay while PiP plays, and opening ANOTHER
  //    video from Home must stop the old floating PiP so only ONE video ever plays
  {
    const userScriptCode = fs.readFileSync(path.join(ROOT, 'safari/youtube-premium-shield.user.js'), 'utf8');
    const doc = createMockDocument();
    doc.head = createMockElement('head');
    doc.documentElement.appendChild(doc.head);

    const nativePlayCalls = [];
    function MockHTMLMediaElement() {}
    MockHTMLMediaElement.prototype.play = function () {
      nativePlayCalls.push(this);
      this.paused = false;
      return Promise.resolve();
    };
    MockHTMLMediaElement.prototype.pause = function () { this.paused = true; };
    function MockHTMLVideoElement() {}
    MockHTMLVideoElement.prototype = Object.create(MockHTMLMediaElement.prototype);
    MockHTMLVideoElement.prototype.webkitSetPresentationMode = function (mode) { this.webkitPresentationMode = mode; };

    function makeVideo(cls) {
      const v = createMockElement('video');
      v.className = cls;
      delete v.paused;
      Object.setPrototypeOf(v, MockHTMLVideoElement.prototype);
      v.paused = true;
      v.ended = false;
      v.isConnected = true;
      v.webkitPresentationMode = 'inline';
      return v;
    }
    const pipVideo = makeVideo('video-stream');
    pipVideo.paused = false;
    pipVideo.webkitPresentationMode = 'picture-in-picture';
    const previewVideo = makeVideo('inline-preview-video');
    const newWatchVideo = makeVideo('new-watch-video');
    doc.body.appendChild(pipVideo);
    doc.body.appendChild(previewVideo);

    const winEvents = createEventTarget();
    const mockLocation = { href: 'https://m.youtube.com/', pathname: '/', assign() {} };
    const ctx = {
      console,
      Date,
      URL,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      HTMLMediaElement: MockHTMLMediaElement,
      HTMLVideoElement: MockHTMLVideoElement,
      WeakSet,
      WeakMap,
      Map,
      Set,
      Promise,
      document: doc,
      innerWidth: 390,
      innerHeight: 844,
      scrollY: 0,
      history: { length: 1, pushState() {}, replaceState() {}, back() {} },
      location: mockLocation,
      navigator: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.'
      },
      getComputedStyle: () => ({ color: 'rgb(241, 241, 241)', backgroundColor: 'rgb(15, 15, 15)' }),
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      localStorage: { getItem: () => null, setItem() {} },
      fetch: async () => ({ ok: false })
    };
    ctx.window = ctx;
    vm.runInNewContext(userScriptCode, ctx);

    // a) Home inline preview play() while PiP is playing -> rejected, preview stays paused, PiP keeps playing
    let previewRejected = false;
    await ctx.HTMLMediaElement.prototype.play.call(previewVideo).catch((err) => {
      previewRejected = err && err.name === 'NotAllowedError';
    });
    assert.strictEqual(previewRejected, true, 'Home inline preview play() must be rejected while PiP is playing');
    assert.strictEqual(previewVideo.paused, true, 'Home inline preview must stay paused while PiP is playing');
    assert.strictEqual(pipVideo.paused, false, 'PiP video must keep playing');

    // b) Preview that started via autoplay attribute is paused right away by the capture 'play' listener
    previewVideo.paused = false;
    doc.dispatchEvent({ type: 'play', target: previewVideo });
    assert.strictEqual(previewVideo.paused, true, 'Autoplaying Home preview must be paused immediately while PiP plays');
    assert.strictEqual(pipVideo.paused, false, 'PiP video must keep playing after stopping the preview');

    // c) PiP video itself is never blocked
    pipVideo.paused = true;
    await ctx.HTMLMediaElement.prototype.play.call(pipVideo);
    assert.strictEqual(pipVideo.paused, false, 'PiP video play() must never be blocked');

    // d) User taps ANOTHER video card on Home -> old PiP paused & closed before the new video opens
    const card = createMockElement('a');
    card.setAttribute('href', '/watch?v=newVid42');
    doc.body.appendChild(card);
    winEvents.dispatchEvent({ type: 'click', target: card });
    assert.strictEqual(pipVideo.paused, true, 'Old PiP video must be paused when user opens another video from Home');
    assert.strictEqual(pipVideo.webkitPresentationMode, 'inline', 'Old PiP window must be closed when user opens another video');

    // e) New video plays normally on /watch (no longer blocked)
    mockLocation.pathname = '/watch';
    mockLocation.href = 'https://m.youtube.com/watch?v=newVid42';
    doc.body.appendChild(newWatchVideo);
    await ctx.HTMLMediaElement.prototype.play.call(newWatchVideo);
    assert.strictEqual(newWatchVideo.paused, false, 'Newly selected video must play normally');

    // f) Fallback: if a different video starts on /watch while an old PiP is still floating, old PiP is stopped
    pipVideo.paused = false;
    pipVideo.webkitPresentationMode = 'picture-in-picture';
    doc.dispatchEvent({ type: 'play', target: newWatchVideo });
    assert.strictEqual(pipVideo.paused, true, 'Old PiP must be paused when another video starts on /watch');
    assert.strictEqual(pipVideo.webkitPresentationMode, 'inline', 'Old PiP must exit when another video starts on /watch');
    assert.strictEqual(newWatchVideo.paused, false, 'Newly opened video must keep playing');
  }

  // 6. Post-lock resume recovery (v2.2.3): user pauses, locks the screen for a while, unlocks and taps Play.
  //    If iOS tore down the media pipeline and playback does not start, the script escalates:
  //    re-seek + playVideo -> loadVideoById at the same second -> reload the watch page as last resort.
  for (const scenario of ['stuck', 'healthy']) {
    const userScriptCode = fs.readFileSync(path.join(ROOT, 'safari/youtube-premium-shield.user.js'), 'utf8');
    const doc = createMockDocument();
    doc.head = createMockElement('head');
    doc.documentElement.appendChild(doc.head);
    let realHidden = false;
    const docProto = {};
    Object.defineProperty(docProto, 'hidden', { configurable: true, get: () => realHidden });
    Object.defineProperty(docProto, 'visibilityState', { configurable: true, get: () => (realHidden ? 'hidden' : 'visible') });
    function MockDocument() {}
    MockDocument.prototype = docProto;

    const playerContainer = createMockElement('div', 'player-container-id');
    const moviePlayer = createMockElement('div', 'movie_player');
    const apiCalls = [];
    moviePlayer.seekTo = (t) => { apiCalls.push(['seekTo', t]); };
    moviePlayer.playVideo = () => { apiCalls.push(['playVideo']); };
    moviePlayer.loadVideoById = (id, t) => { apiCalls.push(['loadVideoById', id, t]); };
    const video = createMockElement('video');
    video.className = 'video-stream';
    video.paused = true;
    video.ended = false;
    video.isConnected = true;
    video.readyState = 1;
    video.currentTime = 125;
    video.webkitPresentationMode = 'inline';
    video.play = () => {
      if (scenario === 'healthy') {
        video.paused = false;
        video.readyState = 4;
      }
      return Promise.resolve();
    };
    const playBtn = createMockElement('button');
    playBtn.className = 'icon-button player-control-play-pause-icon';
    playBtn.setAttribute('aria-label', 'Phát video');
    moviePlayer.appendChild(video);
    moviePlayer.appendChild(playBtn);
    playerContainer.appendChild(moviePlayer);
    doc.body.appendChild(playerContainer);

    const timerQueue = [];
    const flushTimers = () => {
      const batch = timerQueue.splice(0, timerQueue.length);
      batch.forEach((fn) => { try { fn(); } catch (e) {} });
    };
    let replacedUrl = null;
    const winEvents = createEventTarget();
    const ctx = {
      console,
      Date,
      URL,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      Document: MockDocument,
      WeakSet,
      WeakMap,
      Map,
      Set,
      Promise,
      document: doc,
      innerWidth: 390,
      innerHeight: 844,
      scrollY: 0,
      history: { length: 1, pushState() {}, replaceState() {}, back() {} },
      location: {
        href: 'https://m.youtube.com/watch?v=abc123',
        pathname: '/watch',
        assign() {},
        replace(u) { replacedUrl = u; }
      },
      navigator: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        vendor: 'Apple Computer, Inc.'
      },
      getComputedStyle: () => ({ color: 'rgb(241, 241, 241)', backgroundColor: 'rgb(15, 15, 15)' }),
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: (fn) => { timerQueue.push(fn); return timerQueue.length; },
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      localStorage: { getItem: () => null, setItem() {} },
      fetch: async () => ({ ok: false })
    };
    ctx.window = ctx;
    vm.runInNewContext(userScriptCode, ctx);
    timerQueue.length = 0; // drop boot-time timers

    // a) Tapping Play WITHOUT a prior lock must not trigger any recovery
    winEvents.dispatchEvent({ type: 'click', target: playBtn });
    flushTimers(); flushTimers(); flushTimers();
    assert.strictEqual(apiCalls.length, 0, 'No recovery may run without a preceding paused screen lock');

    // b) Paused video -> lock screen for 10 minutes -> unlock
    const origNow = Date.now;
    let offset = 0;
    Date.now = () => origNow() + offset;
    try {
      realHidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      offset = 10 * 60 * 1000;
      realHidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });

      // c) User taps Play
      winEvents.dispatchEvent({ type: 'click', target: playBtn });
      video.play();
      if (scenario === 'healthy') video.currentTime += 1.2; // playback really advances
      flushTimers(); // 1.2s verification
      if (scenario === 'healthy') {
        assert.strictEqual(apiCalls.length, 0, 'Healthy resume after unlock must not be disturbed');
        flushTimers(); flushTimers();
        assert.strictEqual(replacedUrl, null);
        continue;
      }
      assert.ok(apiCalls.some((c) => c[0] === 'seekTo' && c[1] === 125), 'Step 1 must re-seek to the paused second');
      assert.ok(apiCalls.some((c) => c[0] === 'playVideo'), 'Step 1 must ask the YouTube player to play');
      flushTimers(); // 1.6s
      assert.ok(apiCalls.some((c) => c[0] === 'loadVideoById' && c[1] === 'abc123' && c[2] === 125), 'Step 2 must reload the same video at the same second');
      flushTimers(); // 3s
      assert.strictEqual(replacedUrl, '/watch?v=abc123&t=125s', 'Last resort must reload the watch page at the exact second');
    } finally {
      Date.now = origNow;
    }
  }

  // 7. v2.3.0 Gói 1 + Gói 2 regressions:
  //    - Single-instance guard prevents duplicate copy execution
  //    - 2nd PiP-to-Home cycle still restores ytp-safari-pip-home-active & return pill (lastPipHomeOverlayState reset)
  //    - Paused swipe-down does NOT block Pull-to-Refresh or navigate Home, and touchmove is detached at rest
  //    - Upgraded adblock prunes richItemRenderer.content, engagementPanels, fetch.text() & fallback skips .ad-showing
  //    - Resume recovery arms when video paused MID-LOCK, and never force-reloads when offline
  //    - Lightweight safari/version.json updater skips api.github.com and opens update in new tab without dismissing
  {
    const userScriptCode = fs.readFileSync(path.join(ROOT, 'safari/youtube-premium-shield.user.js'), 'utf8');
    const doc = createMockDocument();
    doc.head = createMockElement('head');
    doc.documentElement.appendChild(doc.head);
    let realHidden = false;
    const docProto = {};
    Object.defineProperty(docProto, 'hidden', { configurable: true, get: () => realHidden });
    Object.defineProperty(docProto, 'visibilityState', { configurable: true, get: () => (realHidden ? 'hidden' : 'visible') });
    function MockDocument() {}
    MockDocument.prototype = docProto;

    const playerContainer = createMockElement('div', 'player-container-id');
    const moviePlayer = createMockElement('div', 'movie_player');
    const skipBtn = createMockElement('button');
    skipBtn.className = 'ytp-ad-skip-button';
    let skipClicks = 0;
    skipBtn.click = () => { skipClicks++; };
    const video = createMockElement('video');
    video.className = 'video-stream';
    video.paused = false;
    video.ended = false;
    video.isConnected = true;
    video.muted = false;
    video.duration = 30;
    video.currentTime = 5;
    video.readyState = 4;
    video.webkitPresentationMode = 'inline';
    video.webkitSetPresentationMode = (m) => { video.webkitPresentationMode = m; };
    video.play = () => Promise.resolve();
    const playBtn = createMockElement('button');
    playBtn.className = 'icon-button player-control-play-pause-icon';
    playBtn.setAttribute('aria-label', 'Phát video');
    moviePlayer.appendChild(video);
    moviePlayer.appendChild(playBtn);
    moviePlayer.appendChild(skipBtn);
    playerContainer.appendChild(moviePlayer);
    doc.body.appendChild(playerContainer);

    const fetchedUrls = [];
    let openedUrl = null;
    let assignedUrl = null;
    let replacedUrl = null;
    const mockLocation = {
      href: 'https://m.youtube.com/watch?v=vid_first',
      pathname: '/watch',
      assign(u) { assignedUrl = u; },
      replace(u) { replacedUrl = u; }
    };
    const mockNav = {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      vendor: 'Apple Computer, Inc.',
      onLine: true
    };
    const winEvents = createEventTarget();
    winEvents.addEventListener('navigate', (e) => {
      const detail = e && e.detail;
      if (detail && detail.href) {
        mockLocation.pathname = detail.href.split('?')[0];
        mockLocation.href = 'https://m.youtube.com' + detail.href;
        ctx.history.pushState({}, '', detail.href);
      }
    });

    const localStore = {};
    const scrollToCalls = [];
    let closeCalls = 0;
    const ctx = {
      console,
      Date,
      URL,
      DOMException: class extends Error { constructor(m, n) { super(m); this.name = n; } },
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      Document: MockDocument,
      WeakSet,
      WeakMap,
      Map,
      Set,
      Promise,
      document: doc,
      innerWidth: 390,
      innerHeight: 844,
      scrollY: 0,
      scrollTo(x, y) { this.scrollY = y; scrollToCalls.push(y); },
      history: { length: 1, pushState() {}, replaceState() {}, back() {} },
      location: mockLocation,
      navigator: mockNav,
      open(u) { openedUrl = u; return {}; },
      close() { closeCalls++; },
      getComputedStyle: () => ({ color: 'rgb(241, 241, 241)', backgroundColor: 'rgb(15, 15, 15)' }),
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEvents.addEventListener.bind(winEvents),
      dispatchEvent: winEvents.dispatchEvent.bind(winEvents),
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 20)),
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => {},
      sessionStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
      localStorage: { getItem(k) { return localStore[k] || null; }, setItem(k, v) { localStore[k] = String(v); } },
      fetch: async (url) => {
        const sUrl = String(url);
        fetchedUrls.push(sUrl);
        if (sUrl.includes('safari/version.json')) {
          return {
            ok: true,
            url: sUrl,
            json: async () => ({
              version: '9.9.9',
              rawUrl: 'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js'
            })
          };
        }
        if (sUrl.includes('suggestqueries-clients6.youtube.com/complete/search')) {
          const payload = ')]}\'\n["nhac",[["nhac remix 2026",0],["nhac chill nhe nhang",0]]]';
          return {
            ok: true,
            url: sUrl,
            text: async () => payload
          };
        }
        if (sUrl.includes('/youtubei/v1/browse')) {
          const payload = {
            contents: [
              { richItemRenderer: { content: { adSlotRenderer: { id: 'ad1' } } } },
              { richItemRenderer: { content: { videoRenderer: { videoId: 'ok1' } } } }
            ],
            engagementPanels: [
              { engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-ads' } },
              { engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-comments' } }
            ]
          };
          return {
            ok: true,
            url: sUrl,
            text: async () => ")]}'\n" + JSON.stringify(payload),
            json: async () => payload,
            clone() { return this; }
          };
        }
        return { ok: false, url: sUrl };
      }
    };
    ctx.window = ctx;
    vm.runInNewContext(userScriptCode, ctx);

    // 7a. Single-instance guard: running a second copy must not throw or overwrite version
    const activeVerBefore = ctx.__ytpSafariShieldActiveVersion;
    assert.strictEqual(activeVerBefore, '2.3.8', 'Active version marker must be set to 2.3.8');
    vm.runInNewContext(userScriptCode, ctx);
    assert.strictEqual(ctx.__ytpSafariShieldActiveVersion, '2.3.8');

    // 7b. Paused swipe-down must NOT prevent Pull-to-Refresh or navigate Home
    video.paused = true;
    let ptrPreventedWhilePaused = false;
    doc.dispatchEvent({ type: 'touchstart', target: video, touches: [{ clientX: 180, clientY: 120 }] });
    doc.dispatchEvent({
      type: 'touchmove',
      target: video,
      cancelable: true,
      touches: [{ clientX: 182, clientY: 220 }],
      preventDefault() { ptrPreventedWhilePaused = true; }
    });
    doc.dispatchEvent({ type: 'touchend', target: video, touches: [] });
    assert.strictEqual(ptrPreventedWhilePaused, false, 'Paused video swipe-down must NOT block iOS Pull-to-Refresh');
    assert.strictEqual(mockLocation.pathname, '/watch', 'Paused video swipe-down must NOT navigate away to Home');

    // 7c. 2nd PiP-to-Home cycle after releasePipProtection MUST re-apply Home PiP overlay class & return pill
    video.paused = false;
    // Cycle 1: swipe down -> PiP + Home
    doc.dispatchEvent({ type: 'touchstart', target: video, touches: [{ clientX: 180, clientY: 120 }] });
    doc.dispatchEvent({ type: 'touchmove', target: video, cancelable: true, touches: [{ clientX: 182, clientY: 220 }], preventDefault() {} });
    doc.dispatchEvent({ type: 'touchend', target: video, touches: [] });
    video.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(mockLocation.pathname, '/');
    assert.ok(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), 'Cycle 1 must activate Home PiP class');
    // Return to /watch via pill (triggers releasePipProtection)
    const pill1 = doc.getElementById('ytp-safari-return-watch-btn');
    assert.ok(pill1, 'Cycle 1 must render return-to-watch pill');
    pill1.click();
    assert.strictEqual(mockLocation.pathname, '/watch');
    assert.strictEqual(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), false);
    // Cycle 2: swipe down -> PiP + Home again!
    video.paused = false;
    video.webkitPresentationMode = 'inline';
    doc.dispatchEvent({ type: 'touchstart', target: video, touches: [{ clientX: 180, clientY: 120 }] });
    doc.dispatchEvent({ type: 'touchmove', target: video, cancelable: true, touches: [{ clientX: 182, clientY: 220 }], preventDefault() {} });
    doc.dispatchEvent({ type: 'touchend', target: video, touches: [] });
    video.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(mockLocation.pathname, '/');
    assert.ok(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), 'Cycle 2 must STILL activate Home PiP class (lastPipHomeOverlayState reset fix)');
    assert.ok(doc.getElementById('ytp-safari-return-watch-btn'), 'Cycle 2 must STILL render return-to-watch pill');

    // 7d. Upgraded Adblock: fetch.text() prunes richItemRenderer.content.adSlotRenderer & engagement-panel-ads
    const browseResp = await ctx.fetch('https://m.youtube.com/youtubei/v1/browse');
    const cleanedText = await browseResp.text();
    assert.ok(cleanedText.startsWith(")]}'\n"), 'Sanitized text must preserve XSSI prefix');
    const cleanedObj = JSON.parse(cleanedText.slice(5));
    assert.strictEqual(cleanedObj.contents.length, 1, 'richItemRenderer.content.adSlotRenderer must be pruned');
    assert.strictEqual(cleanedObj.contents[0].richItemRenderer.content.videoRenderer.videoId, 'ok1');
    assert.strictEqual(cleanedObj.engagementPanels.length, 1, 'engagement-panel-ads must be pruned');

    // 7e. Fallback Ad-Skipper: mutes, jumps to end & clicks skip button when .ad-showing appears, then restores muted
    moviePlayer.classList.add('ad-showing');
    video.muted = false;
    video.currentTime = 2;
    video.dispatchEvent({ type: 'timeupdate' });
    assert.strictEqual(video.muted, true, 'Fallback ad-skipper must mute active ad');
    assert.ok(video.currentTime >= 29.8, 'Fallback ad-skipper must seek to end of ad');
    assert.strictEqual(skipClicks, 1, 'Fallback ad-skipper must click skip button');
    moviePlayer.classList.remove('ad-showing');
    video.dispatchEvent({ type: 'timeupdate' });
    assert.strictEqual(video.muted, false, 'Fallback ad-skipper must restore original muted state after ad ends');

    // 7f. Lightweight safari/version.json updater: skips api.github.com and opens new tab without dismissing
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(fetchedUrls.some((u) => u.includes('safari/version.json')), 'Updater must check lightweight safari/version.json first');
    assert.strictEqual(fetchedUrls.some((u) => u.includes('api.github.com')), false, 'Lightweight version.json hit must NOT call api.github.com');
    const updNowBtn = doc.getElementById('ytp-safari-update-now');
    assert.ok(updNowBtn, 'Update popup must appear from lightweight version.json');
    updNowBtn.click();
    assert.ok(openedUrl && openedUrl.includes('youtube-premium-shield.user.js'), 'Update Now must open script URL in a new tab');
    const savedUpdMeta = JSON.parse(localStore.__ytp_safari_update_meta_v1 || '{}');
    assert.strictEqual(savedUpdMeta.dismissedVersion, undefined, 'Clicking Update Now must NOT mark version as dismissed');

    // 7g. Resume recovery v2: video playing at lock -> paused mid-lock -> offline guard prevents reload
    mockLocation.pathname = '/watch';
    mockLocation.href = 'https://m.youtube.com/watch?v=vid_midlock';
    video.webkitPresentationMode = 'inline';
    video.paused = false;
    video.readyState = 1;
    video.currentTime = 50;
    const origNow = Date.now;
    let offset = 0;
    Date.now = () => origNow() + offset;
    try {
      realHidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      // Video gets paused mid-lock (e.g. incoming call or sleep timer)
      video.paused = true;
      offset = 5 * 60 * 1000;
      realHidden = false;
      mockNav.onLine = false; // offline when waking up
      doc.dispatchEvent({ type: 'visibilitychange' });
      winEvents.dispatchEvent({ type: 'click', target: playBtn });
      await new Promise((r) => setTimeout(r, 120));
      assert.strictEqual(replacedUrl, null, 'Resume recovery must NOT force-reload watch page when offline');
    } finally {
      Date.now = origNow;
    }
    // 7h. Single-YouTube-Tab userscript coordinator + same-tab internal link guard
    const ytAnchor = createMockElement('a');
    ytAnchor.setAttribute('href', 'https://m.youtube.com/watch?v=next_vid');
    ytAnchor.setAttribute('target', '_blank');
    doc.body.appendChild(ytAnchor);
    doc.dispatchEvent({ type: 'click', target: ytAnchor });
    assert.strictEqual(ytAnchor.getAttribute('target'), null, 'Internal YouTube links must strip target="_blank" to stay in one tab');

    const extAnchor = createMockElement('a');
    extAnchor.setAttribute('href', 'https://example.com/article');
    extAnchor.setAttribute('target', '_blank');
    doc.body.appendChild(extAnchor);
    doc.dispatchEvent({ type: 'click', target: extAnchor });
    assert.strictEqual(extAnchor.getAttribute('target'), '_blank', 'External links must keep target="_blank"');

    // Receiving a tab claim from another YouTube tab pauses active video, exits PiP & attempts window.close()
    video.paused = false;
    video.webkitPresentationMode = 'picture-in-picture';
    let pausedByTabYield = false;
    video.pause = () => { pausedByTabYield = true; video.paused = true; };
    const closeBefore = closeCalls;
    winEvents.dispatchEvent({
      type: 'storage',
      key: '__ytp_safari_active_tab_v1',
      newValue: JSON.stringify({ type: 'CLAIM_YT_TAB', tabId: 'newer_other_tab_999', ts: Date.now() })
    });
    assert.strictEqual(pausedByTabYield, true, 'Older YouTube tab must pause when a newer YouTube tab becomes active');
    assert.strictEqual(video.webkitPresentationMode, 'inline', 'Older YouTube tab must exit PiP when superseded');
    assert.strictEqual(closeCalls, closeBefore + 1, 'Older YouTube tab must attempt window.close()');

    // window.open() for a YouTube URL must navigate in the SAME tab instead of opening a duplicate tab
    assignedUrl = null;
    ctx.open('https://m.youtube.com/watch?v=same_tab_vid', '_blank');
    assert.strictEqual(assignedUrl, 'https://m.youtube.com/watch?v=same_tab_vid', 'window.open() on YouTube URL must redirect in same tab');

    // 7i. Auto-scroll Safari mobile toolbar/banner hide, pinned topbar & top-of-logo scroll lock (v2.3.4)
    assert.ok(doc.documentElement.classList.contains('ytp-safari-banner-lock'), 'iOS Safari must enable top scroll-lock class');
    const injectedCssEl = doc.getElementById('ytp-shield-safari-css-v21');
    assert.ok(
      injectedCssEl && injectedCssEl.textContent.includes('ytm-mobile-topbar-renderer') && injectedCssEl.textContent.includes('translateY(0) !important'),
      'Scroll-lock CSS must pin Premium logo & search topbar visible at top: 0'
    );
    assert.ok(scrollToCalls.some((y) => y >= 104), 'Boot must auto-scroll down >=104px to collapse Safari mobile toolbar & banner');
    // User scrolls up above logo floor (scrollY = 12) -> snaps back to 104
    ctx.scrollY = 12;
    const countBeforeSnap = scrollToCalls.length;
    winEvents.dispatchEvent({ type: 'scroll' });
    assert.strictEqual(ctx.scrollY, 104, 'Scrolling up past logo floor must lock back at 104px');
    assert.ok(scrollToCalls.length > countBeforeSnap, 'Scroll lock must invoke window.scrollTo(0, 104)');
    // User scrolls normally below floor (scrollY = 400) -> untouched
    ctx.scrollY = 400;
    const countBeforeNormal = scrollToCalls.length;
    winEvents.dispatchEvent({ type: 'scroll' });
    assert.strictEqual(ctx.scrollY, 400, 'Normal downward scrolling must not be interrupted');
    assert.strictEqual(scrollToCalls.length, countBeforeNormal);

    // 7j. Non-PiP inline background audio watchdog resumes late native iOS pause (e.g. 2500ms after lock)
    mockLocation.pathname = '/watch';
    mockLocation.href = 'https://m.youtube.com/watch?v=bg_nonpip';
    video.webkitPresentationMode = 'inline';
    video.paused = false;
    video.ended = false;
    let nonPipResumeCount = 0;
    video.play = () => { nonPipResumeCount++; video.paused = false; return Promise.resolve(); };
    video.dispatchEvent({ type: 'play' });
    const origNowBg = Date.now;
    let bgOffset = 0;
    Date.now = () => origNowBg() + bgOffset;
    try {
      realHidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      // Simulate iOS pausing inline video 2.5s after lock (outside old 1.5s window, inside new 4.5s window)
      bgOffset = 2500;
      video.paused = true;
      video.dispatchEvent({ type: 'pause' });
      await new Promise((r) => setTimeout(r, 40));
      assert.ok(nonPipResumeCount >= 1, 'Non-PiP inline background pause at 2.5s must auto-resume');
      assert.strictEqual(video.paused, false, 'Video must resume playing in background without PiP');
    } finally {
      realHidden = false;
      Date.now = origNowBg;
    }

    // 7k. v2.3.7 bug fixes: native PiP within 4s of releasing old PiP still protects PiP + Space/K pause works on /watch PiP
    video.webkitPresentationMode = 'picture-in-picture';
    video.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    // Even immediately after prior releasePipProtection(true), entering PiP natively resets pipReleasedAt -> Home overlay activates on '/'
    mockLocation.pathname = '/';
    ctx.history.pushState({}, '', '/');
    assert.ok(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), 'Native PiP entry must reset pipReleasedAt immediately');
    // Back on /watch in PiP: Space key pause must NOT be blocked
    mockLocation.pathname = '/watch';
    ctx.history.pushState({}, '', '/watch?v=space_pause');
    let pausedOnWatchPip = false;
    video.pause = () => { pausedOnWatchPip = true; video.paused = true; };
    winEvents.dispatchEvent({ type: 'keydown', key: ' ', target: doc.body });
    video.pause();
    assert.strictEqual(pausedOnWatchPip, true, 'Space key pause during /watch PiP must be allowed');

    // 7l. YouTube Shorts optimization: pick visible viewport <video>, disable scroll lock, no false Home PiP overlay
    video.webkitPresentationMode = 'inline';
    video.paused = true;
    video.getBoundingClientRect = () => ({ top: -900, bottom: -100, width: 390, height: 800 });
    const shortVideo = createMockElement('video');
    shortVideo.className = 'video-stream';
    shortVideo.paused = false;
    shortVideo.ended = false;
    shortVideo.isConnected = true;
    shortVideo.playbackRate = 1;
    shortVideo.webkitPresentationMode = 'inline';
    shortVideo.getBoundingClientRect = () => ({ top: 0, bottom: 800, width: 390, height: 800 });
    doc.body.appendChild(shortVideo);

    mockLocation.pathname = '/shorts/short_vis_2';
    mockLocation.href = 'https://m.youtube.com/shorts/short_vis_2';
    ctx.history.replaceState({}, '', '/shorts/short_vis_2');
    assert.strictEqual(doc.documentElement.classList.contains('ytp-safari-banner-lock'), false, 'Shorts must NOT activate banner scroll lock');
    const shortsBar = doc.getElementById('ytp-safari-watch-bar');
    assert.ok(shortsBar && shortsBar.classList.contains('ytp-safari-bar-floating'), 'Shorts must show compact floating control bar');
    // Tap speed pill -> pick 2x -> must apply to the visible Shorts <video>, not the offscreen first <video>
    doc.getElementById('ytp-safari-speed-btn').click();
    const chip2x = Array.from(doc.querySelectorAll('.ytp-ss-chip')).find((b) => b.textContent === '2x');
    assert.ok(chip2x, '2x speed chip must exist');
    chip2x.click();
    assert.strictEqual(shortVideo.playbackRate, 2, 'Speed change on Shorts must target the currently visible Short <video>');
    // Entering PiP on Shorts must NOT falsely enable Home PiP overlay
    shortVideo.webkitPresentationMode = 'picture-in-picture';
    shortVideo.dispatchEvent({ type: 'webkitpresentationmodechanged' });
    assert.strictEqual(doc.documentElement.classList.contains('ytp-safari-pip-home-active'), false, 'PiP on /shorts must NOT activate Home PiP overlay');

    // 7m. v2.3.8: Mid-scroll topbar search button stays clickable (.out cleared) & opens App-style Search Overlay with SPA nav
    const cssText = doc.getElementById('ytp-shield-safari-css-v21').textContent;
    assert.ok(cssText.includes('pointer-events:auto!important') && cssText.includes('#ytp-safari-search-overlay'), 'Topbar pointer-events fix and search overlay styles must be injected');
    mockLocation.pathname = '/';
    mockLocation.href = 'https://m.youtube.com/';
    ctx.history.pushState({}, '', '/');
    ctx.scrollY = 480;
    const topbar = createMockElement('ytm-mobile-topbar-renderer');
    topbar.className = 'mobile-topbar-header out';
    const searchBtn = createMockElement('button');
    searchBtn.className = 'icon-button topbar-menu-button-search';
    searchBtn.setAttribute('aria-label', 'Tìm kiếm trên YouTube');
    topbar.appendChild(searchBtn);
    doc.body.appendChild(topbar);
    doc.dispatchEvent({ type: 'click', target: searchBtn, preventDefault() {}, stopPropagation() {} });
    assert.strictEqual(topbar.classList.contains('out'), false, 'Clicking search mid-scroll must clear .out on topbar');
    const searchOverlay = doc.getElementById('ytp-safari-search-overlay');
    const searchInput = doc.getElementById('ytp-safari-search-input');
    assert.ok(searchOverlay && searchInput, 'Clicking topbar search button must open App-style Search Overlay');
    assert.strictEqual(doc.documentElement.classList.contains('ytp-safari-banner-lock'), false, 'Banner scroll lock must suspend while Search Overlay is open');
    const scrollCountWhileOpen = scrollToCalls.length;
    ctx.scrollY = 0;
    winEvents.dispatchEvent({ type: 'touchstart', target: searchInput });
    assert.strictEqual(scrollToCalls.length, scrollCountWhileOpen, 'Scroll/touch lock must not fire scrollTo while Search Overlay is open');
    searchInput.value = 'nhac';
    searchInput.dispatchEvent({ type: 'input', target: searchInput });
    await new Promise((r) => setTimeout(r, 220));
    const rows = Array.from(doc.querySelectorAll('.ytp-search-row'));
    assert.strictEqual(rows.length, 2, 'Live YouTube suggestions must render as App-style rows');
    const boldSpans = Array.from(doc.querySelectorAll('.ytp-search-bold'));
    assert.ok(boldSpans.some((s) => s.textContent === ' remix 2026'), 'Suggestion suffix must be highlighted bold like YouTube iOS App');
    const fillBtns = Array.from(doc.querySelectorAll('.ytp-search-fill'));
    assert.strictEqual(fillBtns.length, 2, 'Each suggestion row must expose ↖ fill button');
    fillBtns[1].dispatchEvent({ type: 'click', target: fillBtns[1], stopPropagation() {} });
    assert.strictEqual(searchInput.value, 'nhac chill nhe nhang ', 'Clicking ↖ must populate search input for refinement');
    rows[0].dispatchEvent({ type: 'click', target: rows[0] });
    assert.strictEqual(doc.getElementById('ytp-safari-search-overlay'), null, 'Submitting a suggestion must close search overlay');
    assert.strictEqual(doc.documentElement.classList.contains('ytp-safari-banner-lock'), true, 'Closing Search Overlay must restore banner scroll lock');
    assert.strictEqual(mockLocation.pathname, '/results', 'Search must navigate via SPA to /results');
    assert.ok(mockLocation.href.includes('search_query=nhac%20remix%202026'), 'SPA URL must carry encoded search_query');
    const savedHist = JSON.parse(ctx.localStorage.getItem('__ytp_safari_search_hist_v1') || '[]');
    assert.strictEqual(savedHist[0], 'nhac remix 2026', 'Submitted query must be persisted in recent search history');

    // Second search on /results when SPA nav ignores navigate must fall back to location.assign
    const prevHrefBefore2nd = mockLocation.href;
    mockLocation.pathname = '/results';
    mockLocation.href = 'https://m.youtube.com/results?search_query=old_kw';
    const origWinDispatch = ctx.dispatchEvent;
    ctx.dispatchEvent = (ev) => { if (ev && ev.type === 'navigate') return true; return origWinDispatch(ev); };
    assignedUrl = null;
    doc.dispatchEvent({ type: 'click', target: searchBtn, preventDefault() {}, stopPropagation() {} });
    const input2 = doc.getElementById('ytp-safari-search-input');
    input2.value = 'new_kw';
    input2.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {} });
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(assignedUrl, '/results?search_query=new_kw', '2nd search on /results must fallback to location.assign if SPA nav does not change URL');
    ctx.dispatchEvent = origWinDispatch;
    mockLocation.href = prevHrefBefore2nd;
  }

  console.log('[PASS] Runtime integration test: safari-bg-play.js');
}

async function main() {
  runSyntaxChecks();
  runManifestAndDnrChecks();
  runTrustedTypesAudit();
  runUnitTests();
  await testPageAdblockRuntime();
  await testSafariBgPlayRuntime();
  testLogoReplacerRuntime();
  testSpeedControllerRuntime();
  await testBackgroundRuntime();
  console.log('ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
