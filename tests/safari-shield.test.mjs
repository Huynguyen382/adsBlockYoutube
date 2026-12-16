import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.resolve(__dirname, '../safari/youtube-premium-shield.user.js');
const VERSION_JSON_PATH = path.resolve(__dirname, '../safari/version.json');
const BUILD_SCRIPT_PATH = path.resolve(__dirname, '../scripts/build-safari-userscript.js');
const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

// ============================================================================
// Lightweight CSS Selector Matcher (supports tag, #id, .cls, [attr], :not(), descendant, comma)
// ============================================================================
function matchSimpleSelector(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  sel = sel.trim();
  if (!sel || sel === '*') return true;

  // Handle :not(...)
  const notMatches = [];
  const withoutNot = sel.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    notMatches.push(inner.trim());
    return '';
  });
  for (const neg of notMatches) {
    if (matchSimpleSelector(el, neg)) return false;
  }

  // Extract attribute selectors [...]
  const attrs = [];
  const withoutAttrs = withoutNot.replace(/\[([^\]]+)\]/g, (_, inner) => {
    attrs.push(inner.trim());
    return '';
  });

  for (const a of attrs) {
    const m = a.match(/^([a-zA-Z0-9_:-]+)(?:(\^=|\*=|\$=|=)["']?([^"']*)["']?)?$/);
    if (!m) return false;
    const [, name, op, val] = m;
    if (!op) {
      if (!el.hasAttribute(name)) return false;
    } else {
      const actual = el.getAttribute(name);
      if (actual === null) return false;
      if (op === '=' && actual !== val) return false;
      if (op === '*=' && !actual.includes(val)) return false;
      if (op === '^=' && !actual.startsWith(val)) return false;
      if (op === '$=' && !actual.endsWith(val)) return false;
    }
  }

  // Extract tag, #id, .class
  const tokens = withoutAttrs.match(/^[a-zA-Z0-9_-]+|[#.][a-zA-Z0-9_-]+/g) || [];
  const rebuilt = tokens.join('');
  if (rebuilt !== withoutAttrs.trim()) return false;

  for (const tok of tokens) {
    if (tok.startsWith('#')) {
      if (el.id !== tok.slice(1)) return false;
    } else if (tok.startsWith('.')) {
      if (!el.classList.contains(tok.slice(1))) return false;
    } else {
      if (el.tagName !== tok.toUpperCase()) return false;
    }
  }
  return true;
}

function matchCompoundSelector(el, selector) {
  const parts = selector.trim().split(/\s+/);
  if (!parts.length) return false;
  if (!matchSimpleSelector(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchSimpleSelector(cur, parts[i])) {
        found = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

function matchesSelector(el, selectorList) {
  if (!el || el.nodeType !== 1 || typeof selectorList !== 'string') return false;
  return selectorList.split(',').some((s) => matchCompoundSelector(el, s));
}

// ============================================================================
// Realistic Mock iPhone Safari DOM / WebKit Environment
// ============================================================================
function createMockEnv(opts = {}) {
  const {
    url: initialUrl = 'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    userAgent = IPHONE_SAFARI_UA,
    isIframe = false,
    readyState: initialReadyState = 'complete',
    fetchHandler = null,
    localStorageInit = {},
    sessionStorageInit = {},
    darkMode = false,
  } = opts;

  // --- Controllable Fake Clock & Timers ---
  let fakeNow = 1_700_000_000_000;
  let nextTimerId = 1;
  const timers = new Map(); // id -> { fn, at, interval, cancelled }

  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNow);
      else super(...args);
    }
    static now() {
      return fakeNow;
    }
  };

  function mockSetTimeout(fn, delay = 0, ...args) {
    const id = nextTimerId++;
    timers.set(id, {
      id,
      fn: () => fn(...args),
      at: fakeNow + Math.max(0, Number(delay) || 0),
      interval: null,
      cancelled: false,
    });
    return id;
  }

  function mockClearTimeout(id) {
    const t = timers.get(id);
    if (t) {
      t.cancelled = true;
      timers.delete(id);
    }
  }

  function mockSetInterval(fn, delay = 0, ...args) {
    const id = nextTimerId++;
    const ms = Math.max(1, Number(delay) || 1);
    timers.set(id, {
      id,
      fn: () => fn(...args),
      at: fakeNow + ms,
      interval: ms,
      cancelled: false,
    });
    return id;
  }

  function mockClearInterval(id) {
    mockClearTimeout(id);
  }

  function advanceTime(ms, { runTimers = true } = {}) {
    const target = fakeNow + ms;
    if (!runTimers) {
      fakeNow = target;
      return;
    }
    let guard = 0;
    while (guard++ < 5000) {
      let earliest = null;
      for (const t of timers.values()) {
        if (!t.cancelled && t.at <= target) {
          if (!earliest || t.at < earliest.at || (t.at === earliest.at && t.id < earliest.id)) {
            earliest = t;
          }
        }
      }
      if (!earliest) break;
      fakeNow = earliest.at;
      if (earliest.interval !== null) {
        earliest.at = fakeNow + earliest.interval;
      } else {
        timers.delete(earliest.id);
      }
      earliest.fn();
    }
    fakeNow = target;
  }

  async function flushMicrotasks(rounds = 8) {
    for (let i = 0; i < rounds; i++) {
      await Promise.resolve();
    }
  }

  // --- Events ---
  class MockEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.composed = Boolean(init.composed);
      this.defaultPrevented = false;
      this._stopped = false;
      this._immediateStopped = false;
      this.target = null;
      this.currentTarget = null;
      Object.assign(this, init);
    }
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    }
    stopPropagation() {
      this._stopped = true;
    }
    stopImmediatePropagation() {
      this._stopped = true;
      this._immediateStopped = true;
    }
  }

  class MockCustomEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.detail = init.detail !== undefined ? init.detail : null;
    }
  }

  class MockMouseEvent extends MockEvent {}

  class MockEventTarget {
    constructor() {
      this._listeners = new Map();
    }
    addEventListener(type, fn, opts) {
      if (typeof fn !== 'function') return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const once = Boolean(opts && typeof opts === 'object' && opts.once);
      let list = this._listeners.get(type);
      if (!list) {
        list = [];
        this._listeners.set(type, list);
      }
      if (!list.some((x) => x.fn === fn && x.capture === capture)) {
        list.push({ fn, capture, once });
      }
    }
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.findIndex((x) => x.fn === fn && x.capture === capture);
      if (idx !== -1) list.splice(idx, 1);
    }
    _fireLocal(event, phase) {
      const list = this._listeners.get(event.type);
      if (!list || !list.length) return;
      const snapshot = list.slice();
      for (const entry of snapshot) {
        if (event._immediateStopped) break;
        if (phase === 'capture' && !entry.capture) continue;
        if (phase === 'bubble' && entry.capture) continue;
        if (entry.once) {
          this.removeEventListener(event.type, entry.fn, entry.capture);
        }
        event.currentTarget = this;
        entry.fn.call(this, event);
      }
    }
    dispatchEvent(event) {
      if (!event.target) event.target = this;
      // Build path: window -> document -> ... -> parent -> target
      const ancestors = [];
      let cur = this.parentNode || null;
      while (cur) {
        ancestors.unshift(cur);
        cur = cur.parentNode || null;
      }
      if (this !== win && this !== doc && !ancestors.includes(doc) && this.isConnected) {
        ancestors.unshift(doc);
      }
      if (this !== win && !ancestors.includes(win) && (this === doc || ancestors.includes(doc))) {
        ancestors.unshift(win);
      }

      // Capture phase
      for (const anc of ancestors) {
        if (event._stopped) break;
        anc._fireLocal(event, 'capture');
      }
      // Target phase (both capture & bubble)
      if (!event._stopped) {
        this._fireLocal(event, 'target');
      }
      // Bubble phase
      if (event.bubbles && !event._stopped) {
        for (let i = ancestors.length - 1; i >= 0; i--) {
          if (event._stopped) break;
          ancestors[i]._fireLocal(event, 'bubble');
        }
      }
      return !event.defaultPrevented;
    }
  }

  // --- MutationObserver ---
  const activeObservers = [];
  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._records = [];
      this._targets = [];
    }
    observe(target, options = {}) {
      this._targets.push({ target, options });
      if (!activeObservers.includes(this)) activeObservers.push(this);
    }
    disconnect() {
      this._targets = [];
      const i = activeObservers.indexOf(this);
      if (i !== -1) activeObservers.splice(i, 1);
    }
    takeRecords() {
      const r = this._records.slice();
      this._records.length = 0;
      return r;
    }
    _trigger(records = []) {
      this._cb(records, this);
    }
  }

  // --- DOM Nodes ---
  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    add(...cls) {
      cls.forEach((c) => c && this._set.add(c));
    }
    remove(...cls) {
      cls.forEach((c) => this._set.delete(c));
    }
    contains(c) {
      return this._set.has(c);
    }
    toggle(c, force) {
      if (force === undefined) {
        if (this._set.has(c)) { this._set.delete(c); return false; }
        this._set.add(c); return true;
      }
      if (force) { this._set.add(c); return true; }
      this._set.delete(c); return false;
    }
    toString() {
      return Array.from(this._set).join(' ');
    }
  }

  class MockStyle {
    constructor() {
      this._props = new Map();
      return new Proxy(this, {
        get(target, prop) {
          if (prop in target) return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
          return target._props.get(String(prop)) || '';
        },
        set(target, prop, val) {
          if (prop === '_props') { target._props = val; return true; }
          target._props.set(String(prop), String(val));
          return true;
        },
      });
    }
    setProperty(k, v) {
      this._props.set(String(k), String(v));
    }
    getPropertyValue(k) {
      return this._props.get(String(k)) || '';
    }
  }

  class MockNode extends MockEventTarget {
    constructor(nodeType = 1) {
      super();
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = this.childNodes.indexOf(ref);
      if (idx === -1) return this.appendChild(child);
      child.parentNode = this;
      this.childNodes.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
  }

  class MockElement extends MockNode {
    constructor(tagName) {
      super(1);
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this._attrs = new Map();
      this.classList = new MockClassList(this);
      this.style = new MockStyle();
      const elRef = this;
      this.dataset = new Proxy({}, {
        get(_t, prop) {
          if (typeof prop !== 'string') return undefined;
          const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          const v = elRef._attrs.get(attr);
          return v === undefined ? undefined : v;
        },
        set(_t, prop, val) {
          if (typeof prop === 'string') {
            const attr = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
            elRef._attrs.set(attr, String(val));
          }
          return true;
        },
      });
      this.textContent = '';
      this.value = '';
      this.hidden = false;
      this.tabIndex = -1;
      this.scrollHeight = 1200;
      this._rect = { top: 0, bottom: 300, left: 0, right: 390, width: 390, height: 300 };
    }
    get id() {
      return this._attrs.get('id') || '';
    }
    set id(v) {
      this._attrs.set('id', String(v));
    }
    get className() {
      return this.classList.toString();
    }
    set className(v) {
      this.classList._syncFromString(v);
    }
    getAttribute(name) {
      const k = String(name).toLowerCase();
      if (k === 'class') return this.className;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    setAttribute(name, val) {
      const k = String(name).toLowerCase();
      const s = String(val);
      if (k === 'class') this.className = s;
      else this._attrs.set(k, s);
      if (k === 'src' && '_src' in this) this._src = s;
    }
    removeAttribute(name) {
      const k = String(name).toLowerCase();
      this._attrs.delete(k);
      if (k === 'src' && '_src' in this) this._src = '';
    }
    hasAttribute(name) {
      return this._attrs.has(String(name).toLowerCase());
    }
    matches(sel) {
      return matchesSelector(this, sel);
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    _walk(out) {
      for (const ch of this.childNodes) {
        if (ch.nodeType === 1) {
          out.push(ch);
          ch._walk(out);
        }
      }
    }
    querySelectorAll(sel) {
      const all = [];
      this._walk(all);
      return all.filter((n) => matchesSelector(n, sel));
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    focus() {}
    click() {
      this.dispatchEvent(new MockMouseEvent('click', { bubbles: true, cancelable: true }));
    }
  }

  class MockHTMLElement extends MockElement {}

  class MockHTMLMediaElement extends MockHTMLElement {
    constructor(tag = 'MEDIA') {
      super(tag);
      this._src = 'blob:https://m.youtube.com/fake-video-stream';
      this._srcObject = null;
      this._muted = false;
      this._currentTime = 10;
      this._playbackRate = 1;
      this.loop = false;
      this.paused = true;
      this.ended = false;
      this.duration = 120;
      this.readyState = 4;
      this.networkState = 1;
      this.playsInline = false;
      this.preservesPitch = true;
      this.webkitPreservesPitch = true;
      this._playCalls = 0;
      this._pauseCalls = 0;
    }
    get src() { return this._src; }
    set src(v) { this._src = String(v || ''); this._attrs.set('src', this._src); }
    get currentSrc() { return this._src; }
    get srcObject() { return this._srcObject; }
    set srcObject(v) { this._srcObject = v; }
    get muted() { return this._muted; }
    set muted(v) { this._muted = Boolean(v); }
    get currentTime() { return this._currentTime; }
    set currentTime(v) { this._currentTime = Number(v); }
    get playbackRate() { return this._playbackRate; }
    set playbackRate(v) {
      this._playbackRate = Number(v);
      this.dispatchEvent(new MockEvent('ratechange', { bubbles: false }));
    }
    play() {
      this._playCalls++;
      this.paused = false;
      this.dispatchEvent(new MockEvent('play', { bubbles: true }));
      this.dispatchEvent(new MockEvent('playing', { bubbles: true }));
      return Promise.resolve();
    }
    pause() {
      this._pauseCalls++;
      this.paused = true;
      this.dispatchEvent(new MockEvent('pause', { bubbles: true }));
    }
    load() {}
  }

  class MockHTMLVideoElement extends MockHTMLMediaElement {
    constructor() {
      super('VIDEO');
      this.webkitPresentationMode = 'inline';
      this.disablePictureInPicture = false;
      this.disableRemotePlayback = false;
    }
    webkitSetPresentationMode(mode) {
      this.webkitPresentationMode = mode;
      this.dispatchEvent(new MockEvent('webkitpresentationmodechanged', { bubbles: true }));
    }
    requestPictureInPicture() {
      doc.pictureInPictureElement = this;
      this.dispatchEvent(new MockEvent('enterpictureinpicture', { bubbles: true }));
      return Promise.resolve({});
    }
  }

  // --- Document & HTMLDocument (2-level prototype chain!) ---
  let realHidden = false;
  let realVisibilityState = 'visible';
  let rawOnVisChange = null;
  let rawOnWebkitVisChange = null;

  class MockDocument extends MockNode {
    constructor() {
      super(9);
      this.readyState = initialReadyState;
      this.pictureInPictureElement = null;
      this.pictureInPictureEnabled = true;
      this.fullscreenElement = null;
      this.webkitFullscreenElement = null;
    }
    get hidden() { return realHidden; }
    get webkitHidden() { return realHidden; }
    get visibilityState() { return realVisibilityState; }
    get webkitVisibilityState() { return realVisibilityState; }
    get onvisibilitychange() { return rawOnVisChange; }
    set onvisibilitychange(fn) { rawOnVisChange = typeof fn === 'function' ? fn : null; }
    get onwebkitvisibilitychange() { return rawOnWebkitVisChange; }
    set onwebkitvisibilitychange(fn) { rawOnWebkitVisChange = typeof fn === 'function' ? fn : null; }
    hasFocus() { return !realHidden; }
    exitPictureInPicture() {
      const el = this.pictureInPictureElement;
      this.pictureInPictureElement = null;
      if (el) el.dispatchEvent(new MockEvent('leavepictureinpicture', { bubbles: true }));
      return Promise.resolve();
    }
    createElement(tag) {
      const t = String(tag).toLowerCase();
      if (t === 'video') return new MockHTMLVideoElement();
      if (t === 'audio') return new MockHTMLMediaElement('AUDIO');
      return new MockHTMLElement(t);
    }
    createElementNS(_ns, tag) {
      return new MockElement(tag);
    }
    getElementById(id) {
      const all = [];
      if (this.documentElement) {
        all.push(this.documentElement);
        this.documentElement._walk(all);
      }
      return all.find((n) => n.id === id) || null;
    }
    querySelectorAll(sel) {
      const all = [];
      if (this.documentElement) {
        all.push(this.documentElement);
        this.documentElement._walk(all);
      }
      return all.filter((n) => matchesSelector(n, sel));
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  class MockHTMLDocument extends MockDocument {}

  const doc = new MockHTMLDocument();
  doc.documentElement = new MockHTMLElement('html');
  doc.documentElement.lang = 'vi';
  doc.documentElement.parentNode = doc;
  doc.childNodes.push(doc.documentElement);
  doc.head = new MockHTMLElement('head');
  doc.body = new MockHTMLElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  // --- Location & History ---
  let parsedUrl = new URL(initialUrl);
  const locationCalls = { assign: [], replace: [] };
  const locationObj = {
    get href() { return parsedUrl.href; },
    set href(v) { parsedUrl = new URL(String(v), parsedUrl.href); locationCalls.assign.push(parsedUrl.href); },
    get pathname() { return parsedUrl.pathname; },
    get search() { return parsedUrl.search; },
    get hostname() { return parsedUrl.hostname; },
    get protocol() { return parsedUrl.protocol; },
    get origin() { return parsedUrl.origin; },
    assign(v) { parsedUrl = new URL(String(v), parsedUrl.href); locationCalls.assign.push(parsedUrl.href); },
    replace(v) { parsedUrl = new URL(String(v), parsedUrl.href); locationCalls.replace.push(parsedUrl.href); },
  };

  const historyObj = {
    pushState(_s, _t, u) {
      if (u != null) parsedUrl = new URL(String(u), parsedUrl.href);
    },
    replaceState(_s, _t, u) {
      if (u != null) parsedUrl = new URL(String(u), parsedUrl.href);
    },
  };

  // --- Storage ---
  function createStorage(initObj) {
    const map = new Map(Object.entries(initObj));
    return {
      getItem(k) { return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { map.set(String(k), String(v)); },
      removeItem(k) { map.delete(String(k)); },
      clear() { map.clear(); },
      get length() { return map.size; },
    };
  }
  const localStorage = createStorage(localStorageInit);
  const sessionStorage = createStorage(sessionStorageInit);

  // --- BroadcastChannel ---
  const bcChannels = new Map();
  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      if (!bcChannels.has(name)) bcChannels.set(name, new Set());
      bcChannels.get(name).add(this);
    }
    postMessage(data) {
      for (const ch of bcChannels.get(this.name) || []) {
        if (ch !== this && typeof ch.onmessage === 'function') ch.onmessage({ data });
      }
    }
    close() {
      const s = bcChannels.get(this.name);
      if (s) s.delete(this);
    }
  }

  // --- XMLHttpRequest ---
  class MockXMLHttpRequest extends MockEventTarget {
    constructor() {
      super();
      this._url = '';
      this._responseText = '';
      this._response = '';
      this._headers = {};
      this._readyState = 0;
      this._status = 0;
      this._networkSent = false;
      this.responseURL = '';
      this.onreadystatechange = null;
      this.onload = null;
      this.onloadend = null;
    }
    dispatchEvent(ev) {
      const cb = this[`on${ev.type}`];
      if (typeof cb === 'function') cb.call(this, ev);
      return super.dispatchEvent(ev);
    }
    get readyState() { return this._readyState; }
    set readyState(v) { this._readyState = v; }
    get status() { return this._status; }
    set status(v) { this._status = v; }
    open(_method, u) {
      this._url = String(u || '');
      this.responseURL = this._url;
      this._readyState = 1;
    }
    send() {
      this._networkSent = true;
      this._readyState = 4;
      this._status = 200;
    }
    abort() {
      this._aborted = true;
    }
    getResponseHeader(name) {
      return this._headers[String(name).toLowerCase()] || null;
    }
    getAllResponseHeaders() {
      return Object.entries(this._headers).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    }
    get responseText() { return this._responseText; }
    get response() { return this._response; }
  }

  // --- Spies & Window ---
  const scrollToCalls = [];
  const openCalls = [];
  const closeCalls = [];
  const fetchCalls = [];
  let rawOnPageHide = null, rawOnBlur = null, rawOnFreeze = null;

  class MockWindow extends MockEventTarget {
    get onpagehide() { return rawOnPageHide; }
    set onpagehide(fn) { rawOnPageHide = typeof fn === 'function' ? fn : null; }
    get onblur() { return rawOnBlur; }
    set onblur(fn) { rawOnBlur = typeof fn === 'function' ? fn : null; }
    get onfreeze() { return rawOnFreeze; }
    set onfreeze(fn) { rawOnFreeze = typeof fn === 'function' ? fn : null; }
  }

  const win = new MockWindow();
  win.window = win;
  win.self = win;
  win.top = isIframe ? {} : win;
  win.document = doc;
  win.location = locationObj;
  win.history = historyObj;
  win.localStorage = localStorage;
  win.sessionStorage = sessionStorage;
  win.scrollY = 0;
  win.pageYOffset = 0;
  win.innerHeight = 844;
  win.scrollTo = (x, y) => {
    scrollToCalls.push({ x, y });
    win.scrollY = y;
    win.pageYOffset = y;
  };
  win.open = (...args) => {
    openCalls.push(args);
    return { closed: false };
  };
  win.close = () => { closeCalls.push(fakeNow); };
  win.requestAnimationFrame = (cb) => mockSetTimeout(() => cb(fakeNow), 16);
  win.getComputedStyle = (el) => ({
    color: darkMode ? 'rgb(255, 255, 255)' : 'rgb(15, 15, 15)',
    backgroundColor: (el && el.style && el.style.backgroundColor) || (darkMode ? 'rgb(15, 15, 15)' : 'rgb(255, 255, 255)'),
  });
  win.matchMedia = () => ({ matches: darkMode, addEventListener() {} });

  const mediaSessionHandlers = {};
  const sendBeaconCalls = [];
  const navigatorObj = {
    userAgent,
    onLine: true,
    audioSession: { type: 'auto' },
    sendBeacon(url, data) {
      sendBeaconCalls.push({ url, data });
      return true;
    },
    mediaSession: {
      playbackState: 'none',
      setActionHandler(action, fn) {
        mediaSessionHandlers[action] = fn;
      },
    },
  };
  win.navigator = navigatorObj;

  win.fetch = async (input, init) => {
    const reqUrl = typeof input === 'string' ? input : (input && input.href) || (input && input.url) || '';
    fetchCalls.push({ url: reqUrl, init });
    if (fetchHandler) return fetchHandler(reqUrl, init);
    return {
      ok: true,
      status: 200,
      url: reqUrl,
      headers: { get: () => 'application/json' },
      async json() { return {}; },
      async text() { return '{}'; },
      clone() { return this; },
    };
  };

  // --- VM Context ---
  const sandbox = {
    window: win,
    self: win.self,
    top: win.top,
    document: doc,
    navigator: navigatorObj,
    location: locationObj,
    history: historyObj,
    localStorage,
    sessionStorage,
    EventTarget: MockEventTarget,
    Node: MockNode,
    Element: MockElement,
    HTMLElement: MockHTMLElement,
    HTMLMediaElement: MockHTMLMediaElement,
    HTMLVideoElement: MockHTMLVideoElement,
    Document: MockDocument,
    HTMLDocument: MockHTMLDocument,
    Event: MockEvent,
    PointerEvent: MockEvent,
    CustomEvent: MockCustomEvent,
    MouseEvent: MockMouseEvent,
    MutationObserver: MockMutationObserver,
    BroadcastChannel: MockBroadcastChannel,
    XMLHttpRequest: MockXMLHttpRequest,
    Response: globalThis.Response,
    URL,
    AbortController: globalThis.AbortController,
    DOMException: globalThis.DOMException || Error,
    Date: FakeDate,
    setTimeout: mockSetTimeout,
    clearTimeout: mockClearTimeout,
    setInterval: mockSetInterval,
    clearInterval: mockClearInterval,
    requestAnimationFrame: win.requestAnimationFrame,
    fetch: win.fetch,
    console,
    Math,
    JSON: { parse: JSON.parse, stringify: JSON.stringify },
  };
  win.setTimeout = mockSetTimeout;
  win.clearTimeout = mockClearTimeout;
  win.setInterval = mockSetInterval;
  win.clearInterval = mockClearInterval;

  const ctx = vm.createContext(sandbox);

  function loadScript(code) {
    vm.runInContext(code, ctx, { filename: 'youtube-premium-shield.user.js' });
  }

  return {
    ctx,
    win,
    doc,
    navigator: navigatorObj,
    localStorage,
    sessionStorage,
    locationCalls,
    scrollToCalls,
    openCalls,
    closeCalls,
    fetchCalls,
    sendBeaconCalls,
    mediaSessionHandlers,
    timers,
    activeObservers,
    MockEvent,
    MockCustomEvent,
    MockMouseEvent,
    MockXMLHttpRequest,
    loadScript,
    advanceTime,
    flushMicrotasks,
    setRealHidden(hidden) {
      realHidden = Boolean(hidden);
      realVisibilityState = realHidden ? 'hidden' : 'visible';
    },
    invokeRawOnVisChange(ev) {
      if (rawOnVisChange) rawOnVisChange.call(doc, ev || new MockEvent('visibilitychange'));
    },
    setUrl(u) {
      parsedUrl = new URL(u, parsedUrl.href);
    },
  };
}

// ============================================================================
// Test Runner
// ============================================================================
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const scriptCode = fs.readFileSync(SCRIPT_PATH, 'utf8');

// ----------------------------------------------------------------------------
// 1. Syntax check & clean boot / early exits
// ----------------------------------------------------------------------------
test('1a. Syntax check via node --check passes cleanly', () => {
  execFileSync(process.execPath, ['--check', SCRIPT_PATH], { stdio: 'pipe' });
});

test('1b. Clean boot on iPhone Safari UA sets version, audioSession, watch bar, style', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=dQw4w9WgXcQ' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player');
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  assert.equal(env.win.__ytpSafariShieldActiveVersion, '2.4.2', 'active version should be 2.4.2');
  assert.equal(env.navigator.audioSession.type, 'playback', 'audioSession should be playback');
  assert.ok(env.doc.getElementById('ytp-safari-watch-bar'), 'watch bar should be created on /watch');
  assert.ok(env.doc.head.querySelector('style'), 'CSS style tag should be injected');
});

test('1c. Early exit on music.youtube.com leaves all globals/prototypes untouched (ESM zero-side-effect)', () => {
  const env = createMockEnv({ url: 'https://music.youtube.com/watch?v=abc123' });
  const origParse = env.ctx.JSON.parse;
  const origFetch = env.win.fetch;
  const origXhrOpen = env.MockXMLHttpRequest.prototype.open;
  const origMsHandler = env.navigator.mediaSession.setActionHandler;
  env.loadScript(scriptCode);

  assert.equal(env.win.__ytpSafariShieldActiveVersion, undefined, 'should NOT boot on music.youtube.com');
  assert.equal(env.ctx.JSON.parse, origParse, 'should NOT patch JSON.parse on music.youtube.com');
  assert.equal(env.win.fetch, origFetch, 'should NOT patch window.fetch on music.youtube.com');
  assert.equal(env.MockXMLHttpRequest.prototype.open, origXhrOpen, 'should NOT patch XHR.open on music.youtube.com');
  assert.equal(env.navigator.mediaSession.setActionHandler, origMsHandler, 'should NOT patch mediaSession on music.youtube.com');
});

test('1d. Early exit inside embedded iframe leaves all globals/prototypes untouched (ESM zero-side-effect)', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/live_chat?v=abc', isIframe: true });
  const origParse = env.ctx.JSON.parse;
  const origFetch = env.win.fetch;
  const origXhrOpen = env.MockXMLHttpRequest.prototype.open;
  const origMsHandler = env.navigator.mediaSession.setActionHandler;
  env.loadScript(scriptCode);

  assert.equal(env.win.__ytpSafariShieldActiveVersion, undefined, 'should NOT boot inside iframe');
  assert.equal(env.ctx.JSON.parse, origParse, 'should NOT patch JSON.parse inside iframe');
  assert.equal(env.win.fetch, origFetch, 'should NOT patch window.fetch inside iframe');
  assert.equal(env.MockXMLHttpRequest.prototype.open, origXhrOpen, 'should NOT patch XHR.open inside iframe');
  assert.equal(env.navigator.mediaSession.setActionHandler, origMsHandler, 'should NOT patch mediaSession inside iframe');
});

test('1e. Single-source-of-truth version sync (safari/version.json === @version === 2.4.2)', () => {
  const verJson = JSON.parse(fs.readFileSync(VERSION_JSON_PATH, 'utf8'));
  assert.equal(verJson.version, '2.4.2', 'safari/version.json must be 2.4.2');
  const headerMatch = scriptCode.match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/);
  assert.ok(headerMatch, '@version header must exist');
  assert.equal(headerMatch[1], verJson.version, '@version header must match safari/version.json');
  assert.equal(scriptCode.includes('__SCRIPT_VERSION__'), false, 'no unreplaced __SCRIPT_VERSION__ placeholder');
});

// ----------------------------------------------------------------------------
// 2. safeAsync: checkForGitHubUpdate & fetchSearchSuggestions
// ----------------------------------------------------------------------------
test('2a. checkForGitHubUpdate falls back to UPDATE_RAW_URL on version.json network rejection without throwing', async () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=test1',
    fetchHandler: async (u) => {
      if (u.includes('version.json')) throw new Error('Simulated network failure');
      if (u.includes('api.github.com')) throw new Error('Should NOT call api.github.com!');
      if (u.includes('youtube-premium-shield.user.js')) {
        return {
          ok: true,
          status: 200,
          url: u,
          headers: { get: () => 'text/plain' },
          async text() { return '// ==UserScript==\n// @version 9.9.9\n// ==/UserScript=='; },
          async json() { return {}; },
          clone() { return this; },
        };
      }
      return { ok: false, status: 404, url: u, headers: { get: () => '' }, async text() { return ''; }, async json() { return {}; }, clone() { return this; } };
    },
  });
  env.loadScript(scriptCode);

  // Trigger the 3000ms startup update check
  env.advanceTime(3100);
  await env.flushMicrotasks(15);

  const calledApi = env.fetchCalls.some((c) => c.url.includes('api.github.com'));
  assert.equal(calledApi, false, 'must NOT call rate-limited api.github.com');
  const calledRaw = env.fetchCalls.some((c) => c.url.includes('raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/') && c.url.includes('youtube-premium-shield.user.js'));
  assert.equal(calledRaw, true, 'must fall back to UPDATE_RAW_URL');
  assert.ok(env.doc.getElementById('ytp-safari-update-popup'), 'update popup should appear for v9.9.9');
});

test('2b. checkForGitHubUpdate rejects unsafe d.rawUrl (javascript: and foreign domain)', async () => {
  for (const badUrl of ['javascript:alert(1)', 'https://evil.example.com/hack.user.js']) {
    const env = createMockEnv({
      url: 'https://m.youtube.com/watch?v=test2',
      fetchHandler: async (u) => {
        if (u.includes('version.json')) {
          return {
            ok: true,
            status: 200,
            url: u,
            headers: { get: () => 'application/json' },
            async json() { return { version: '9.9.9', rawUrl: badUrl }; },
            async text() { return JSON.stringify({ version: '9.9.9', rawUrl: badUrl }); },
            clone() { return this; },
          };
        }
        return { ok: false, status: 404, url: u, headers: { get: () => '' }, async text() { return ''; }, async json() { return {}; }, clone() { return this; } };
      },
    });
    env.loadScript(scriptCode);
    env.advanceTime(3100);
    await env.flushMicrotasks(15);

    const nowBtn = env.doc.getElementById('ytp-safari-update-now');
    assert.ok(nowBtn, `update popup should still appear for ${badUrl}`);
    nowBtn.click();

    const openedTarget = env.openCalls[0]?.[0] || env.locationCalls.assign[0] || '';
    assert.ok(
      openedTarget.startsWith('https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/'),
      `expected safe GitHub raw URL instead of ${openedTarget} (for input ${badUrl})`
    );
  }
});

test('2c. fetchSearchSuggestions returns [] on network rejection without unhandled rejection', async () => {
  let unhandled = null;
  const onUnhandled = (err) => { unhandled = err; };
  process.once('unhandledRejection', onUnhandled);

  try {
    const env = createMockEnv({
      url: 'https://m.youtube.com/',
      fetchHandler: async (u) => {
        if (u.includes('suggestqueries')) throw new Error('Offline');
        return { ok: false, status: 500, url: u, headers: { get: () => '' }, async text() { return ''; }, async json() { return {}; }, clone() { return this; } };
      },
    });
    // Add topbar search button
    const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
    const sbtn = env.doc.createElement('button');
    sbtn.setAttribute('aria-label', 'Search YouTube');
    hdr.appendChild(sbtn);
    env.doc.body.appendChild(hdr);

    env.loadScript(scriptCode);
    sbtn.click();

    const input = env.doc.getElementById('ytp-safari-search-input');
    assert.ok(input, 'search overlay input should open');
    input.value = 'lofi hip hop';
    input.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
    env.advanceTime(200);
    await env.flushMicrotasks(15);

    assert.equal(unhandled, null, 'must NOT trigger unhandledRejection on suggest network error');
    assert.ok(env.doc.getElementById('ytp-safari-search-overlay'), 'overlay should remain stable');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

// ----------------------------------------------------------------------------
// 3. pruneData(): ads, backgroundable, Object.freeze, HTML safety
// ----------------------------------------------------------------------------
test('3a. pruneData strips all ad keys/renderers/richSectionRenderer/Shorts ads and sets backgroundable', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=prune1' });
  env.loadScript(scriptCode);

  const payload = {
    adPlacements: [{ adPlacementRenderer: {} }],
    playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
    adSlots: [{ adSlotRenderer: {} }],
    playabilityStatus: { status: 'OK' },
    contents: [
      { videoRenderer: { videoId: 'keep1' } },
      { adSlotRenderer: { id: 'drop1' } },
      { richItemRenderer: { content: { adSlotRenderer: { id: 'drop2' } } } },
      { richItemRenderer: { content: { videoRenderer: { videoId: 'keep2' } } } },
      { richSectionRenderer: { content: { brandVideoShelfRenderer: { id: 'drop3' } } } },
      { richSectionRenderer: { content: { richShelfRenderer: { title: 'keep3' } } } },
    ],
    entries: [
      { command: { reelWatchEndpoint: { videoId: 'short_keep' } } },
      { adSlotRenderer: { id: 'short_drop1' } },
      { item: { adSlotRenderer: { id: 'short_drop2' } } },
      { command: { reelWatchEndpoint: { videoId: 'short_ad', adClientParams: { isAd: true } } } },
    ],
  };

  const parsed = env.ctx.JSON.parse(JSON.stringify(payload));
  assert.equal('adPlacements' in parsed, false, 'adPlacements stripped');
  assert.equal('playerAds' in parsed, false, 'playerAds stripped');
  assert.equal('adSlots' in parsed, false, 'adSlots stripped');
  assert.equal(parsed.playabilityStatus.backgroundable, true, 'backgroundable set to true');
  assert.equal(parsed.contents.length, 3, 'only 3 non-ad feed items kept (richItemRenderer & richSectionRenderer ads removed)');
  assert.equal(parsed.entries.length, 1, 'only 1 non-ad Shorts entry kept');
  assert.equal(parsed.entries[0].command.reelWatchEndpoint.videoId, 'short_keep');
});

test('3b. pruneData does NOT throw on Object.freeze() objects', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=freeze1' });
  env.loadScript(scriptCode);

  const frozen = Object.freeze({
    adPlacements: Object.freeze([{ id: 1 }]),
    playabilityStatus: Object.freeze({ status: 'OK' }),
    contents: Object.freeze([{ adSlotRenderer: {} }]),
  });

  assert.doesNotThrow(() => {
    env.win.ytInitialPlayerResponse = frozen;
  }, 'assigning frozen ytInitialPlayerResponse must not throw');
});

test('3c. fetch/XHR does NOT double-parse or crash on HTML responses', async () => {
  const htmlDoc = '<!DOCTYPE html><html><body><script>var x = "adPlacements";</script></body></html>';
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=html1',
    fetchHandler: async (u) => ({
      ok: true,
      status: 200,
      url: u,
      headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) },
      async text() { return htmlDoc; },
      async json() { throw new SyntaxError('Unexpected token <'); },
      clone() { return this; },
    }),
  });
  env.loadScript(scriptCode);

  const resp = await env.win.fetch('https://m.youtube.com/watch?v=html1');
  const txt = await resp.text();
  assert.equal(txt, htmlDoc, 'HTML response should pass through untouched without crashing');

  // XHR with HTML response
  const xhr = new env.MockXMLHttpRequest();
  xhr.open('GET', 'https://m.youtube.com/watch?v=html1');
  xhr.send();
  xhr._headers['content-type'] = 'text/html';
  xhr._responseText = htmlDoc;
  xhr._response = htmlDoc;
  assert.equal(xhr.responseText, htmlDoc, 'XHR HTML responseText should pass through cleanly');
});

// ----------------------------------------------------------------------------
// 4. document.onvisibilitychange prototype chain patch
// ----------------------------------------------------------------------------
test('4. document.onvisibilitychange prototype chain patch intercepts & blocks hide events when bgPlay active', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=vis1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  let called = 0;
  env.doc.onvisibilitychange = () => { called++; };

  // Simulate background hide while video is playing
  env.setRealHidden(true);
  env.invokeRawOnVisChange(new env.MockEvent('visibilitychange'));
  assert.equal(called, 0, 'document.onvisibilitychange handler MUST be blocked when hiding during active bgPlay');

  // When video is paused and grace period has elapsed, handler SHOULD fire
  video.pause();
  env.advanceTime(5000);
  env.invokeRawOnVisChange(new env.MockEvent('visibilitychange'));
  assert.equal(called, 1, 'document.onvisibilitychange handler should fire when bgPlay is NOT active');
});

// ----------------------------------------------------------------------------
// 5. getActiveVideo() does NOT call getBoundingClientRect() from document.hidden
// ----------------------------------------------------------------------------
test('5. getActiveVideo() does NOT call getBoundingClientRect() when queried via document.hidden', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/shorts/short123' });
  const v1 = env.doc.createElement('video');
  const v2 = env.doc.createElement('video');
  let rectCalls = 0;
  v1.getBoundingClientRect = () => { rectCalls++; return { top: 0, bottom: 500, left: 0, right: 390, width: 390, height: 500 }; };
  v2.getBoundingClientRect = () => { rectCalls++; return { top: 600, bottom: 1100, left: 0, right: 390, width: 390, height: 500 }; };
  env.doc.body.appendChild(v1);
  env.doc.body.appendChild(v2);

  env.loadScript(scriptCode);
  v1.play();
  rectCalls = 0;

  env.setRealHidden(true);
  assert.equal(env.doc.hidden, false, 'document.hidden should be spoofed to false while playing');
  assert.equal(env.doc.visibilityState, 'visible', 'document.visibilityState should be spoofed to visible');
  assert.equal(rectCalls, 0, 'getBoundingClientRect MUST NOT be called from document.hidden / visibilityState getters');
});

// ----------------------------------------------------------------------------
// 6. PiP lifecycle & case-insensitive setAttribute('SRC', '')
// ----------------------------------------------------------------------------
test('6. PiP lifecycle: webkitpresentationmodechanged & leavepictureinpicture release protection; case-insensitive SRC blocked', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=pip1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.src = 'blob:https://m.youtube.com/original-stream';
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Enter PiP via button
  const pipBtn = env.doc.getElementById('ytp-safari-pip-btn');
  assert.ok(pipBtn, 'PiP button should exist');
  pipBtn.click();
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'video entered PiP');
  assert.equal(video.classList.contains('ytp-safari-pip-video'), true, 'pip class added');

  // Attempt case-insensitive setAttribute('SRC', '') and removeAttribute('SRC') while PiP protected
  video.setAttribute('SRC', '');
  assert.equal(video.src, 'blob:https://m.youtube.com/original-stream', 'setAttribute("SRC", "") MUST be blocked during PiP protection');
  video.removeAttribute('SrC');
  assert.equal(video.src, 'blob:https://m.youtube.com/original-stream', 'removeAttribute("SrC") MUST be blocked during PiP protection');

  // Exit PiP via webkitpresentationmodechanged -> inline (advance past 1200ms home nav guard)
  env.advanceTime(1500);
  video.webkitPresentationMode = 'inline';
  video.dispatchEvent(new env.MockEvent('webkitpresentationmodechanged', { bubbles: true }));
  assert.equal(video.classList.contains('ytp-safari-pip-video'), false, 'webkitpresentationmodechanged inline should release protectedPipVideo');

  // Now enter PiP again and exit via standard leavepictureinpicture
  video.webkitPresentationMode = 'picture-in-picture';
  video.dispatchEvent(new env.MockEvent('webkitpresentationmodechanged', { bubbles: true }));
  assert.equal(video.classList.contains('ytp-safari-pip-video'), true, 'pip class re-added');

  env.advanceTime(1500);
  video.webkitPresentationMode = 'inline';
  env.doc.pictureInPictureElement = null;
  video.dispatchEvent(new env.MockEvent('leavepictureinpicture', { bubbles: true }));
  assert.equal(video.classList.contains('ytp-safari-pip-video'), false, 'standard leavepictureinpicture MUST release protectedPipVideo');
});

// ----------------------------------------------------------------------------
// 7. window.open guard
// ----------------------------------------------------------------------------
test('7. window.open("") does NOT reload current tab; YouTube URL navigates in-tab when singleTab on & not in PiP', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=open1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  // Empty / whitespace URL must NOT call location.assign
  env.win.open('');
  env.win.open('   ');
  assert.equal(env.locationCalls.assign.length, 0, 'window.open("") must NOT reload/navigate current tab');
  assert.equal(env.openCalls.length, 2, 'empty window.open should delegate to original window.open');

  // YouTube URL navigates in-tab when singleTab is enabled and not in PiP
  const ret = env.win.open('https://m.youtube.com/watch?v=abc');
  assert.equal(ret, env.win, 'same-tab YouTube window.open should return window');
  assert.equal(env.locationCalls.assign.length, 1, 'should navigate in-tab via location.assign');
  assert.equal(env.locationCalls.assign[0], 'https://m.youtube.com/watch?v=abc');
});

// ----------------------------------------------------------------------------
// 8. MediaSession pause wrapper
// ----------------------------------------------------------------------------
test('8. MediaSession pause wrapper marks intentional pause even when YouTube overwrites setActionHandler("pause")', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=ms1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Simulate YouTube overwriting navigator.mediaSession.setActionHandler('pause', ytFn)
  let ytPauseCalled = 0;
  env.navigator.mediaSession.setActionHandler('pause', () => {
    ytPauseCalled++;
    video.pause();
  });

  // Go to background so bgPlay watchdog/guard is active
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));

  const playCallsBefore = video._playCalls;
  // User taps Pause on Lock Screen / AirPods -> invokes registered MediaSession pause handler
  assert.equal(typeof env.mediaSessionHandlers.pause, 'function', 'pause handler must be registered');
  env.mediaSessionHandlers.pause();

  assert.equal(ytPauseCalled, 1, 'YouTube pause handler should still be delegated to');
  assert.equal(video.paused, true, 'video should be paused');

  // Advance timers well past all bgWatchdog & safeResumeVideo delays
  env.advanceTime(3000);
  assert.equal(video.paused, true, 'bgPlay MUST NOT force-resume after intentional MediaSession pause');
  assert.equal(video._playCalls, playCallsBefore, 'video.play() must NOT be called after MediaSession pause');
});

// ----------------------------------------------------------------------------
// 9. runFallbackAdSkipper()
// ----------------------------------------------------------------------------
test('9a. runFallbackAdSkipper does NOT seek main video when ad DOM markers are absent', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=adskip1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player', 'ad-showing'); // stale ad-showing class, NO ad DOM markers!
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.duration = 600;
  video.currentTime = 42;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();
  video.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(video.currentTime, 42, 'MUST NOT seek main video to end when ad DOM markers are absent');
});

test('9b. runFallbackAdSkipper skips & restores muted/loop/rate when ad markers + ad-showing are present', () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=adskip2',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ adblockEnabled: true, bgPlayEnabled: true, speed: 1.5 }) },
  });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player', 'ad-showing');
  const adOverlay = env.doc.createElement('div');
  adOverlay.classList.add('ytp-ad-player-overlay');
  const skipBtn = env.doc.createElement('button');
  skipBtn.classList.add('ytp-ad-skip-button');
  let skipClicked = 0;
  skipBtn.addEventListener('click', () => { skipClicked++; });
  mp.appendChild(adOverlay);
  mp.appendChild(skipBtn);

  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.duration = 30;
  video.currentTime = 2;
  video.muted = false;
  video.loop = true;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();
  video.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(video.muted, true, 'ad should be muted');
  assert.equal(video.loop, false, 'ad loop should be disabled');
  assert.ok(video.currentTime >= 29.8, `ad should seek near end (got ${video.currentTime})`);
  assert.ok(skipClicked >= 1, 'skip button should be clicked');

  // Ad ends -> remove ad-showing and markers, set playbackRate to 1 to verify restore to 1.5
  mp.classList.remove('ad-showing');
  adOverlay.remove();
  skipBtn.remove();
  video._playbackRate = 1;
  video.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(video.muted, false, 'muted should be restored');
  assert.equal(video.loop, true, 'loop should be restored');
  assert.equal(video.playbackRate, 1.5, 'playbackRate should be restored to cfg.speed');
});

// ----------------------------------------------------------------------------
// 10. Sleep timer: wall-clock expiry via timeupdate
// ----------------------------------------------------------------------------
test('10. Sleep timer: wall-clock expiry via timeupdate pauses video and clears timer', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=sleep1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Open sleep sheet and click 15-minute preset
  const sleepBtn = env.doc.getElementById('ytp-safari-sleep-btn');
  assert.ok(sleepBtn, 'sleep button should exist');
  sleepBtn.click();
  const preset15 = env.doc.querySelector('.ytp-sleep-preset-btn[data-minutes="15"]');
  assert.ok(preset15, '15 min preset should exist');
  preset15.click();

  assert.ok(env.sessionStorage.getItem('__ytp_safari_sleep_end_v1'), 'sleep end saved to sessionStorage');
  assert.equal(video.paused, false);

  // Advance wall-clock WITHOUT running timers (simulates iOS lock screen throttling JS timers!)
  env.advanceTime(15 * 60 * 1000 + 500, { runTimers: false });

  // Fire timeupdate on video
  video.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(video.paused, true, 'video MUST be paused when wall-clock passes sleepEndAt on timeupdate');
  assert.equal(env.sessionStorage.getItem('__ytp_safari_sleep_end_v1'), null, 'sleep timer must be cleared from sessionStorage');
  assert.equal(env.doc.getElementById('ytp-safari-sleep-btn').textContent, '🌙 Hẹn giờ', 'sleep button UI reset');
});

// ----------------------------------------------------------------------------
// 11. Banner scroll lock: touchstart does NOT call window.scrollTo
// ----------------------------------------------------------------------------
test('11. Banner scroll lock: touchstart does NOT call window.scrollTo (no mis-tap)', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=banner1' });
  env.loadScript(scriptCode);

  // Clear any boot-time scrollTo calls
  env.scrollToCalls.length = 0;
  env.win.scrollY = 0;
  env.win.pageYOffset = 0;

  env.win.dispatchEvent(new env.MockEvent('touchstart', { bubbles: true }));
  assert.equal(env.scrollToCalls.length, 0, 'touchstart MUST NOT call window.scrollTo');
});

// ----------------------------------------------------------------------------
// 12. Search overlay: debounce cleanup & LRU/FIFO suggestCache
// ----------------------------------------------------------------------------
test('12a. Search overlay: closing overlay clears pending debounce timer', async () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/',
    fetchHandler: async (u) => ({
      ok: true,
      status: 200,
      url: u,
      headers: { get: () => 'application/json' },
      async text() { return '["abc",[["abc song"]]]'; },
      async json() { return ['abc', [['abc song']]]; },
      clone() { return this; },
    }),
  });
  const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
  const sbtn = env.doc.createElement('button');
  sbtn.setAttribute('aria-label', 'Search');
  hdr.appendChild(sbtn);
  env.doc.body.appendChild(hdr);

  env.loadScript(scriptCode);
  sbtn.click();

  const input = env.doc.getElementById('ytp-safari-search-input');
  env.fetchCalls.length = 0;
  input.value = 'debounced query';
  input.dispatchEvent(new env.MockEvent('input', { bubbles: true }));

  // Close overlay BEFORE the 130ms debounce fires
  const backBtn = env.doc.querySelector('.ytp-search-back');
  assert.ok(backBtn, 'back button should exist');
  backBtn.click();
  assert.equal(env.doc.getElementById('ytp-safari-search-overlay'), null, 'overlay closed');

  env.advanceTime(500);
  await env.flushMicrotasks(10);

  const suggestFetches = env.fetchCalls.filter((c) => c.url.includes('suggestqueries'));
  assert.equal(suggestFetches.length, 0, 'pending debounce timer MUST be cleared when overlay closes');
});

test('12b. Search overlay: suggestCache evicts oldest entry (LRU/FIFO) instead of wiping all 40 entries', async () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/',
    fetchHandler: async (u) => {
      if (u.includes('suggestqueries')) {
        const q = new URL(u).searchParams.get('q') || 'x';
        return {
          ok: true,
          status: 200,
          url: u,
          headers: { get: () => 'application/json' },
          async text() { return JSON.stringify([q, [[`${q} result`]]]); },
          async json() { return [q, [[`${q} result`]]]; },
          clone() { return this; },
        };
      }
      return { ok: false, status: 404, url: u, headers: { get: () => '' }, async text() { return ''; }, async json() { return {}; }, clone() { return this; } };
    },
  });
  const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
  const sbtn = env.doc.createElement('button');
  sbtn.setAttribute('aria-label', 'Search');
  hdr.appendChild(sbtn);
  env.doc.body.appendChild(hdr);

  env.loadScript(scriptCode);
  sbtn.click();
  const input = env.doc.getElementById('ytp-safari-search-input');

  async function typeQuery(q) {
    input.value = q;
    input.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
    env.advanceTime(150);
    await env.flushMicrotasks(10);
  }

  // Fill 41 distinct queries (cache limit = 40 -> q1 should be evicted, q2..q41 remain cached)
  for (let i = 1; i <= 41; i++) {
    await typeQuery(`query_${i}`);
  }

  const countBefore = env.fetchCalls.filter((c) => c.url.includes('suggestqueries')).length;
  assert.equal(countBefore, 41, 'should have fetched 41 unique queries');

  // Query q2 again -> MUST hit cache (0 new fetches)
  await typeQuery('query_2');
  const countAfterQ2 = env.fetchCalls.filter((c) => c.url.includes('suggestqueries')).length;
  assert.equal(countAfterQ2, 41, 'query_2 MUST still be in suggestCache (not wiped!)');

  // Query q1 again -> was oldest, so evicted -> 1 new fetch
  await typeQuery('query_1');
  const countAfterQ1 = env.fetchCalls.filter((c) => c.url.includes('suggestqueries')).length;
  assert.equal(countAfterQ1, 42, 'oldest entry query_1 should have been evicted');
});

// ----------------------------------------------------------------------------
// 13. Control sheet: NO Adblock toggle (Always-On) & Premium Logo toggle persisted
// ----------------------------------------------------------------------------
test('13. Control sheet has NO Adblock toggle (Always-On) and persists Premium Logo toggle to localStorage', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=ctrl1' });
  env.loadScript(scriptCode);

  const speedBtn = env.doc.getElementById('ytp-safari-speed-btn');
  assert.ok(speedBtn, 'speed pill should exist on /watch');
  speedBtn.click();

  const sheet = env.doc.getElementById('ytp-safari-sheet');
  assert.ok(sheet, 'control sheet should open');

  const buttons = sheet.querySelectorAll('button');
  const adblockBtn = buttons.find((b) => /adblock|chặn qc|quảng cáo/i.test(b.textContent) || /adblock/i.test(b.id));
  const logoBtn = buttons.find((b) => /logo|premium/i.test(b.textContent) || /logo/i.test(b.id));

  assert.equal(adblockBtn, undefined, 'control sheet MUST NOT include an Adblock toggle button (Always-On Adblock)');
  assert.ok(logoBtn, 'control sheet MUST include a Premium Logo toggle button');

  // Toggle Logo OFF
  logoBtn.click();
  const saved = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(saved.logoEnabled, false, 'logoEnabled=false must persist to localStorage');

  // Toggle Logo back ON
  logoBtn.click();
  const saved2 = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(saved2.logoEnabled, true, 'logoEnabled=true must persist to localStorage');
});

// ----------------------------------------------------------------------------
// 14. { once: true } listener preserved when suppressed during bgPlay
// ----------------------------------------------------------------------------
test('14. EventTarget { once: true } visibilitychange listener is preserved when suppressed by bgPlay', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=once1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  let calls = 0;
  env.doc.addEventListener('visibilitychange', () => { calls++; }, { once: true });

  // Suppressed while playing in background -> should NOT fire and should NOT be consumed
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 0, 'suppressed during active bgPlay');

  // Stop playing via intentional MediaSession pause & wait past grace -> next visibilitychange SHOULD fire once and then detach
  env.mediaSessionHandlers.pause();
  env.advanceTime(5000);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 1, 'once listener should fire once when no longer suppressed');

  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 1, 'once listener must not fire a second time');
});

// ----------------------------------------------------------------------------
// 15. PiP home click detector excludes menus/channels, stops PiP on video link
// ----------------------------------------------------------------------------
test('15. PiP home click detector ignores 3-dot menu & channel link, stops PiP on /watch link', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipclick1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Enter PiP and navigate to Home
  env.doc.getElementById('ytp-safari-pip-btn').click();
  env.win.history.pushState({}, '', '/');
  assert.equal(video.webkitPresentationMode, 'picture-in-picture');

  // Click a 3-dot menu button inside a media item -> must NOT stop PiP
  const card = env.doc.createElement('ytm-media-item');
  const menuBtn = env.doc.createElement('button');
  const channelLink = env.doc.createElement('a');
  channelLink.setAttribute('href', '/@somechannel');
  const watchLink = env.doc.createElement('a');
  watchLink.setAttribute('href', '/watch?v=nextvideo');
  card.appendChild(menuBtn);
  card.appendChild(channelLink);
  card.appendChild(watchLink);
  env.doc.body.appendChild(card);

  menuBtn.click();
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'clicking 3-dot menu must NOT kill PiP');
  assert.equal(video.paused, false, 'video must stay playing on menu click');

  channelLink.click();
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'clicking channel link must NOT kill PiP');
  assert.equal(video.paused, false, 'video must stay playing on channel link click');

  // Click actual /watch link -> MUST stop floating PiP
  watchLink.click();
  assert.equal(video.paused, true, 'clicking /watch link on home MUST stop floating PiP video');
  assert.equal(video.webkitPresentationMode, 'inline', 'clicking /watch link MUST exit PiP');
});

// ----------------------------------------------------------------------------
// 16. Startup MutationObserver does NOT observe documentElement with subtree: true
// ----------------------------------------------------------------------------
test('16. Startup MutationObserver avoids documentElement subtree:true', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=obs1', readyState: 'loading' });
  env.loadScript(scriptCode);

  for (const obs of env.activeObservers) {
    for (const t of obs._targets) {
      if (t.target === env.doc.documentElement) {
        assert.notEqual(t.options.subtree, true, 'startup observer must NOT observe documentElement with subtree: true');
      }
    }
  }
});

// ----------------------------------------------------------------------------
// 17. Post-lock recovery does NOT self-abort on stale "Pause" aria-label
// ----------------------------------------------------------------------------
test('17. scheduleResumeRecovery does NOT self-abort when play button has stale "Pause" aria-label', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=recov1&list=PL123' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player');
  let mpPlayCalls = 0;
  mp.playVideo = () => { mpPlayCalls++; };
  mp.seekTo = () => {};

  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.currentTime = 25;
  mp.appendChild(video);

  const playBtn = env.doc.createElement('button');
  playBtn.classList.add('ytp-play-button');
  playBtn.setAttribute('aria-label', 'Pause'); // stale label while iOS paused in background!
  mp.appendChild(playBtn);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Simulate locking screen for 20 seconds and iOS pausing video natively
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  video.paused = true;
  env.advanceTime(20_000, { runTimers: false });

  // Wake screen -> arms recovery (away >= 15s & paused)
  env.setRealHidden(false);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));

  const playCallsBefore = video._playCalls;
  // User taps play button with stale "Pause" aria-label to recover
  playBtn.click();

  // Advance 650ms for first recovery attempt
  env.advanceTime(650);
  assert.ok(
    mpPlayCalls >= 1 || video._playCalls > playCallsBefore,
    'scheduleResumeRecovery MUST NOT self-abort on stale "Pause" aria-label when video is already paused'
  );
});

// ----------------------------------------------------------------------------
// 18. EventTarget wrapper cache separates { once: true } vs { once: false }
// ----------------------------------------------------------------------------
test('18. EventTarget re-registering same fn with different once flag respects new once behavior', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=once2' });
  env.loadScript(scriptCode);

  let calls = 0;
  const handler = () => { calls++; };

  // First register with { once: true }, trigger once
  env.doc.addEventListener('visibilitychange', handler, { once: true });
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 1, 'once:true fires once');
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 1, 'once:true detached after first call');

  // Re-register SAME handler with { once: false } (persistent!)
  env.doc.addEventListener('visibilitychange', handler, { once: false });
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 3, 're-registered once:false handler MUST fire persistently (not inherit stale once:true wrapper)');

  // removeEventListener must cleanly detach it
  env.doc.removeEventListener('visibilitychange', handler, false);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 3, 'removeEventListener must detach re-registered handler');
});

// ----------------------------------------------------------------------------
// 19. Always-On Adblock ignores legacy adblockEnabled: false in localStorage
// ----------------------------------------------------------------------------
test('19. Always-On Adblock enforces ad pruning even if localStorage has adblockEnabled: false', () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=alwayson1',
    localStorageInit: {
      __ytp_safari_shield_v1: JSON.stringify({ adblockEnabled: false, bgPlayEnabled: true, logoEnabled: true }),
    },
  });
  env.loadScript(scriptCode);

  const parsed = env.ctx.JSON.parse(JSON.stringify({
    adPlacements: [{ id: 1 }],
    playerAds: [{ id: 2 }],
    adSlots: [{ id: 3 }],
    playabilityStatus: { status: 'OK' },
  }));
  assert.equal('adPlacements' in parsed, false, 'adPlacements must be stripped even with adblockEnabled:false in storage');
  assert.equal('playerAds' in parsed, false, 'playerAds must be stripped unconditionally');
  assert.equal('adSlots' in parsed, false, 'adSlots must be stripped unconditionally');
});

// ----------------------------------------------------------------------------
// 20. Direct network-layer blocking in fetch & XMLHttpRequest
// ----------------------------------------------------------------------------
test('20. Direct network-layer blocking short-circuits ad/tracking endpoints in fetch & XHR', async () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=netblock1' });
  env.loadScript(scriptCode);

  const blockedUrls = [
    'https://m.youtube.com/youtubei/v1/player/ad_break?key=abc',
    'https://m.youtube.com/get_midroll_info?v=123',
    'https://m.youtube.com/pagead/adview?ai=xyz',
    'https://m.youtube.com/api/stats/ads?docid=123',
    'https://m.youtube.com/ptracking?video_id=123',
    'https://m.youtube.com/pcs/activeview?x=1',
  ];

  env.fetchCalls.length = 0;
  for (const u of blockedUrls) {
    const resp = await env.win.fetch(u);
    assert.equal(resp.status, 200, `blocked fetch ${u} should return status 200`);
    const txt = await resp.text();
    assert.equal(txt, '{}', `blocked fetch ${u} should return "{}"`);
  }
  assert.equal(env.fetchCalls.length, 0, 'origFetch MUST NOT be called for blocked ad/tracking endpoints');

  // XHR short-circuit
  for (const u of blockedUrls.slice(0, 3)) {
    const xhr = new env.MockXMLHttpRequest();
    let loadFired = 0;
    let onLoadFired = 0;
    xhr.addEventListener('load', () => { loadFired++; });
    xhr.onload = () => { onLoadFired++; };
    assert.doesNotThrow(() => {
      xhr.open('POST', u);
      xhr.send('body');
    }, `blocked XHR ${u} must not throw`);
    env.advanceTime(10);
    assert.equal(xhr._networkSent, false, `XHR send() must short-circuit without hitting network for ${u}`);
    assert.equal(xhr.readyState, 4, `blocked XHR ${u} should reach readyState 4`);
    assert.equal(xhr.status, 200, `blocked XHR ${u} should report status 200`);
    assert.equal(xhr.responseText, '{}', `blocked XHR ${u} should return "{}"`);
    assert.equal(loadFired, 1, `blocked XHR ${u} should dispatch load event once`);
    assert.equal(onLoadFired, 1, `blocked XHR ${u} xhr.onload MUST fire exactly once (no double-fire)`);
  }
});

// ----------------------------------------------------------------------------
// 21. Anti-Adblock enforcement, modern mobile ad renderers, empty itemSectionRenderer, ytplayer trap
// ----------------------------------------------------------------------------
test('21. pruneData strips anti-adblock enforcement, mobile ad renderers, newly-empty itemSectionRenderer, and traps ytplayer', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=modernad1' });
  env.loadScript(scriptCode);

  const payload = {
    auxiliaryUi: {
      messageRenderers: {
        bkaEnforcementMessageViewModel: { title: 'Ad blockers violate YouTube ToS' },
        enforcementMessageViewModel: { title: 'Allow YouTube ads' },
      },
    },
    contents: [
      { adLayoutRenderer: { id: 'm1' } },
      { compactPromotedItemRenderer: { id: 'm2' } },
      { carouselAdRenderer: { id: 'm3' } },
      { promotedSparklesTextCtav2Renderer: { id: 'm4' } },
      { feedAdMetadataViewModel: { id: 'm5' } },
      // itemSectionRenderer with ONLY ads -> becomes empty after filtering -> MUST be dropped!
      {
        itemSectionRenderer: {
          contents: [{ adSlotRenderer: { id: 'only-ad' } }],
        },
      },
      // itemSectionRenderer that was ALREADY empty -> MUST be preserved!
      {
        itemSectionRenderer: {
          contents: [],
        },
      },
      // Normal video item -> MUST be preserved!
      { videoRenderer: { videoId: 'keep_me' } },
    ],
  };

  const parsed = env.ctx.JSON.parse(JSON.stringify(payload));
  assert.equal('bkaEnforcementMessageViewModel' in parsed.auxiliaryUi.messageRenderers, false, 'bkaEnforcementMessageViewModel stripped');
  assert.equal('enforcementMessageViewModel' in parsed.auxiliaryUi.messageRenderers, false, 'enforcementMessageViewModel stripped');
  assert.equal(parsed.contents.length, 2, 'only originally-empty itemSectionRenderer and normal videoRenderer kept');
  assert.ok(parsed.contents[0].itemSectionRenderer, 'originally-empty itemSectionRenderer preserved');
  assert.equal(parsed.contents[1].videoRenderer.videoId, 'keep_me');

  // window.ytplayer trap
  env.win.ytplayer = {
    config: {
      args: {
        raw_player_response: {
          adPlacements: [{ id: 'ytp-ad' }],
          playabilityStatus: { status: 'OK' },
        },
      },
    },
  };
  assert.equal('adPlacements' in env.win.ytplayer.config.args.raw_player_response, false, 'window.ytplayer raw_player_response adPlacements stripped');
  assert.equal(env.win.ytplayer.config.args.raw_player_response.playabilityStatus.backgroundable, true, 'window.ytplayer raw_player_response backgroundable set');
});

// ----------------------------------------------------------------------------
// 22. Complete iPhone mobile CSS cosmetic ad hiding
// ----------------------------------------------------------------------------
test('22. Injected CSS includes all modern iPhone mobile ad cosmetic selectors', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=css1' });
  env.loadScript(scriptCode);

  const style = env.doc.head.querySelector('style');
  assert.ok(style, 'style element injected');
  for (const sel of [
    'ytm-ad-slot-renderer',
    'ytm-in-feed-ad-layout-renderer',
    'ytm-statement-banner-renderer',
    'ytm-brand-video-shelf-renderer',
    'ytm-brand-video-singleton-renderer',
    'ytm-enforcement-message-view-model',
  ]) {
    assert.ok(style.textContent.includes(sel), `CSS must include ${sel}`);
  }
});

// ----------------------------------------------------------------------------
// 23. 0ms #movie_player observer + PiP mute bypass + SSAI 8x fast-forward
// ----------------------------------------------------------------------------
test('23. 0ms #movie_player class observer mutes during PiP lock (allowAdMute) and fast-forwards SSAI ads at 8x', () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=ssai1',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ bgPlayEnabled: true, speed: 1.25 }) },
  });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player');
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.duration = 30;
  video.currentTime = 5;
  video.muted = false;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Verify dedicated #movie_player attribute observer exists
  const mpObs = env.activeObservers.find((o) =>
    o._targets.some((t) => t.target === mp && t.options.attributes === true && Array.isArray(t.options.attributeFilter) && t.options.attributeFilter.includes('class'))
  );
  assert.ok(mpObs, 'dedicated MutationObserver on #movie_player watching class attribute must be active');

  // Enter PiP and navigate to Home so isPipStreamLocked(video) is true!
  env.doc.getElementById('ytp-safari-pip-btn').click();
  env.win.history.pushState({}, '', '/');
  assert.equal(video.webkitPresentationMode, 'picture-in-picture');

  // External mute attempt while PiP stream-locked is blocked
  video.muted = true;
  assert.equal(video.muted, false, 'external mute must still be blocked during PiP lock');

  // Now mid-roll ad appears on #movie_player -> trigger 0ms observer!
  mp.classList.add('ad-showing');
  const adMarker = env.doc.createElement('div');
  adMarker.classList.add('ytp-ad-player-overlay');
  mp.appendChild(adMarker);
  mpObs._trigger([{ type: 'attributes', attributeName: 'class', target: mp }]);

  assert.equal(video.muted, true, 'allowAdMute MUST bypass PiP lock so mid-roll ad is muted');
  assert.equal(video.playbackRate, 8, 'SSAI fast-forward MUST set playbackRate to 8 during ad');

  // Ad clears -> trigger observer -> muted & playbackRate restored
  mp.classList.remove('ad-showing');
  adMarker.remove();
  mpObs._trigger([{ type: 'attributes', attributeName: 'class', target: mp }]);

  assert.equal(video.muted, false, 'muted must restore after ad');
  assert.equal(video.playbackRate, 1.25, 'playbackRate must restore to saved cfg.speed (1.25)');
});

// ----------------------------------------------------------------------------
// 24. ratechange speed-reset bug fix
// ----------------------------------------------------------------------------
test('24. ratechange ignores YouTube auto-reset to 1x on video load, but saves intentional user native speed change', () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=rate1',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ bgPlayEnabled: true, speed: 1.75 }) },
  });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  // Simulate video loadedmetadata + immediate YouTube reset to 1x (no user tap, within 2500ms)
  video.dispatchEvent(new env.MockEvent('loadedmetadata'));
  video.playbackRate = 1;

  const savedAfterAutoReset = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(savedAfterAutoReset.speed, 1.75, 'auto-reset to 1x on video load MUST NOT overwrite saved cfg.speed (1.75)');

  // Non-menu tap (description div AND plain Like <button>) must NOT allow ratechange to overwrite cfg.speed
  env.advanceTime(3000);
  const likeBtn = env.doc.createElement('button');
  likeBtn.setAttribute('aria-label', 'Like this video');
  env.doc.body.appendChild(likeBtn);
  likeBtn.click();
  video.playbackRate = 1.25;
  const savedAfterNonMenu = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(savedAfterNonMenu.speed, 1.75, 'ratechange after plain button tap must NOT overwrite saved cfg.speed');

  // Now advance past 500ms script-rate cooldown, tap a player menu control, then change speed to 1.5x
  env.advanceTime(600);
  const menuBtn = env.doc.createElement('div');
  menuBtn.setAttribute('role', 'menuitem');
  env.doc.body.appendChild(menuBtn);
  menuBtn.click();
  video.playbackRate = 1.5;

  const savedAfterUserChange = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(savedAfterUserChange.speed, 1.5, 'intentional user native speed change after menu tap SHOULD update saved cfg.speed to 1.5');
});

// ----------------------------------------------------------------------------
// 25. Windowed armDomObserver(4500) disconnects body observer when idle
// ----------------------------------------------------------------------------
test('25. Windowed DOM observer disconnects document.body subtree observer after 4.5s idle', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=idle1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  const hasBodySubtreeObs = () => env.activeObservers.some((o) =>
    o._targets.some((t) => (t.target === env.doc.body || t.target === env.doc.documentElement) && t.options.subtree === true)
  );
  assert.equal(hasBodySubtreeObs(), true, 'body subtree observer should be armed right after boot');

  // Advance 5 seconds -> windowed observer must auto-disconnect
  env.advanceTime(5000);
  assert.equal(hasBodySubtreeObs(), false, 'body subtree observer MUST disconnect automatically after 4.5s idle');

  // Meanwhile #movie_player class observer stays active
  const hasMpObs = env.activeObservers.some((o) =>
    o._targets.some((t) => t.target === mp && t.options.attributes === true)
  );
  assert.equal(hasMpObs, true, '#movie_player class observer must remain active after body observer disconnects');
});

// ----------------------------------------------------------------------------
// 26. Late-mounted <video> & #movie_player hooked via global capture listeners
// ----------------------------------------------------------------------------
test('26. Late-mounted <video> and #movie_player (>4.5s after idle disconnect) are hooked on loadedmetadata/play', () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=late1',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ bgPlayEnabled: true, speed: 1.5 }) },
  });
  // Boot with NO video or #movie_player yet
  env.loadScript(scriptCode);

  // Advance past 4.5s so armDomObserver(4500) has disconnected
  env.advanceTime(5500);

  // Now dynamically mount #movie_player + <video> (simulating slow 4G / late Shorts render)
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player');
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  // Dispatch loadedmetadata (in capture phase, fires on document even if bubbles: false!)
  video.dispatchEvent(new env.MockEvent('loadedmetadata', { bubbles: false }));

  assert.equal(video.playsInline, true, 'late-mounted video must be hooked (playsInline=true)');
  assert.equal(video.playbackRate, 1.5, 'late-mounted video must receive saved cfg.speed');
  const hasMpObs = env.activeObservers.some((o) =>
    o._targets.some((t) => t.target === mp && t.options.attributes === true && Array.isArray(t.options.attributeFilter) && t.options.attributeFilter.includes('class'))
  );
  assert.equal(hasMpObs, true, 'bindAdPlayerObserver() must attach to late-mounted #movie_player');
});

// ----------------------------------------------------------------------------
// 27. Deep 2-step window.ytplayer trap (config + bootstrapPlayerResponse)
// ----------------------------------------------------------------------------
test('27. Deep 2-step window.ytplayer trap prunes config and bootstrapPlayerResponse assigned after init', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=ytpdeep1' });
  env.loadScript(scriptCode);

  // Step 1: YouTube initializes empty ytplayer object
  env.win.ytplayer = {};
  // Step 2: YouTube assigns config later
  env.win.ytplayer.config = {
    args: {
      raw_player_response: {
        adPlacements: [{ id: 'deep1' }],
        playabilityStatus: { status: 'OK' },
      },
    },
  };
  // Step 3: YouTube assigns bootstrapPlayerResponse later
  env.win.ytplayer.bootstrapPlayerResponse = {
    playerAds: [{ id: 'deep2' }],
    playabilityStatus: { status: 'OK' },
  };

  assert.equal('adPlacements' in env.win.ytplayer.config.args.raw_player_response, false, '2-step ytplayer.config raw_player_response adPlacements stripped');
  assert.equal(env.win.ytplayer.config.args.raw_player_response.playabilityStatus.backgroundable, true, '2-step ytplayer.config backgroundable=true');
  assert.equal('playerAds' in env.win.ytplayer.bootstrapPlayerResponse, false, '2-step ytplayer.bootstrapPlayerResponse playerAds stripped');
  assert.equal(env.win.ytplayer.bootstrapPlayerResponse.playabilityStatus.backgroundable, true, '2-step ytplayer.bootstrapPlayerResponse backgroundable=true');
});

// ----------------------------------------------------------------------------
// 28. navigator.sendBeacon blocks ad/tracking URLs, passes normal URLs
// ----------------------------------------------------------------------------
test('28. navigator.sendBeacon blocks ad/tracking URLs and allows normal playback beacons', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=beacon1' });
  env.loadScript(scriptCode);

  const r1 = env.navigator.sendBeacon('https://m.youtube.com/api/stats/ads?docid=1', 'x');
  const r2 = env.navigator.sendBeacon('https://m.youtube.com/ptracking?v=1', 'y');
  const r3 = env.navigator.sendBeacon('https://m.youtube.com/pcs/activeview?z=1', 'z');
  assert.equal(r1, true);
  assert.equal(r2, true);
  assert.equal(r3, true);
  assert.equal(env.sendBeaconCalls.length, 0, 'ad/tracking beacons must be blocked without sending');

  const r4 = env.navigator.sendBeacon('https://m.youtube.com/api/stats/playback?v=1', 'ok');
  assert.equal(r4, true);
  assert.equal(env.sendBeaconCalls.length, 1, 'normal playback beacon must pass through');
});

// ----------------------------------------------------------------------------
// 29. Blocked XHR abort() suppresses synthetic events, headers mocked & cleaned on reuse
// ----------------------------------------------------------------------------
test('29. Blocked XHR abort() suppresses events, mocks getResponseHeader/getAllResponseHeaders, and cleans up on reuse', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=xhrabort1' });
  env.loadScript(scriptCode);

  // Case A: abort() immediately after blocked send() suppresses synthetic events
  const xhr1 = new env.MockXMLHttpRequest();
  let fired = 0;
  xhr1.addEventListener('load', () => { fired++; });
  xhr1.addEventListener('readystatechange', () => { fired++; });
  xhr1.open('POST', 'https://m.youtube.com/youtubei/v1/player/ad_break');
  xhr1.send('{}');
  xhr1.abort();
  env.advanceTime(20);
  assert.equal(fired, 0, 'abort() on blocked XHR MUST suppress synthetic readystatechange/load events');

  // Case B: getResponseHeader / getAllResponseHeaders on blocked XHR + clean reuse
  const xhr2 = new env.MockXMLHttpRequest();
  xhr2.open('POST', 'https://m.youtube.com/pagead/adview');
  xhr2.send();
  assert.equal(xhr2.getResponseHeader('Content-Type'), 'application/json', 'blocked XHR Content-Type header should be application/json');
  assert.equal(xhr2.getResponseHeader('X-Unknown'), null, 'blocked XHR unknown header should be null');
  assert.ok(xhr2.getAllResponseHeaders().toLowerCase().includes('content-type: application/json'), 'getAllResponseHeaders should include content-type');

  // Reuse xhr2 for a normal non-blocked URL
  xhr2.open('GET', 'https://m.youtube.com/youtubei/v1/next');
  xhr2.send();
  assert.equal(xhr2._networkSent, true, 'reused XHR for non-blocked URL must hit network normally');
  assert.equal(xhr2.getResponseHeader('Content-Type'), null, 'synthetic getResponseHeader override must be cleaned on reuse');
});

// ----------------------------------------------------------------------------
// 30. 0ms runFallbackAdSkipper fires immediately on loadedmetadata
// ----------------------------------------------------------------------------
test('30. 0ms fallback ad-skipper triggers immediately on loadedmetadata event', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=metaad1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player', 'ad-showing');
  const adOverlay = env.doc.createElement('div');
  adOverlay.classList.add('ytp-ad-player-overlay');
  mp.appendChild(adOverlay);

  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.duration = 15;
  video.currentTime = 0;
  video.muted = false;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  // Fire loadedmetadata (before any timeupdate!)
  video.dispatchEvent(new env.MockEvent('loadedmetadata', { bubbles: false }));
  assert.equal(video.muted, true, 'ad should be muted immediately on loadedmetadata');
  assert.equal(video.playbackRate, 8, 'ad should fast-forward at 8x immediately on loadedmetadata');
  assert.ok(video.currentTime >= 14.8, `ad should seek near end immediately on loadedmetadata (got ${video.currentTime})`);
});

// ----------------------------------------------------------------------------
// 31. Expanded AD_BLOCK_URL_REGEX (host-anchored, zero false positives, 204 for initplayback)
// ----------------------------------------------------------------------------
test('31. Expanded AD_BLOCK_URL_REGEX blocks ad URLs (204 for initplayback) with zero false positives', async () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=expad1' });
  env.loadScript(scriptCode);

  const shouldBlockJson = [
    'https://googleads.g.doubleclick.net/pagead/id',
    'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
    'https://www.googleadservices.com/pagead/conversion',
    'https://adservice.google.com/adsid/integrator.js',
    'https://s0.2mdn.net/instream/video/client.js',
    'https://www.googletagmanager.com/gtag/js?id=G-123',
    'https://www.google-analytics.com/g/collect?v=2',
    'https://m.youtube.com/api/stats/qoe?adformat=15_2_1',
    'https://m.youtube.com/get_video_info?video_id=abc&ad_type=1',
    'https://www.google.com/pagead/1p-user-list/',
  ];

  env.fetchCalls.length = 0;
  for (const u of shouldBlockJson) {
    const resp = await env.win.fetch(u);
    assert.equal(resp.status, 200, `blocked URL ${u} should return 200`);
    assert.equal(await resp.text(), '{}', `blocked URL ${u} should return "{}"`);
  }

  // googlevideo initplayback with oad= MUST return 204 empty (not JSON '{}'!)
  const oadResp = await env.win.fetch('https://rr1---sn.googlevideo.com/initplayback?source=youtube&oad=1');
  assert.equal(oadResp.status, 204, 'googlevideo initplayback?oad= should return 204 No Content');
  assert.equal(env.fetchCalls.length, 0, 'none of the blocked ad URLs may hit origFetch');

  // Zero false positives: query-param mention of doubleclick, video_id=ad123, adaptive=1, normal initplayback
  const shouldAllow = [
    'https://rr1---sn.googlevideo.com/initplayback?source=youtube&expire=999999',
    'https://m.youtube.com/results?search_query=doubleclick.net+ads',
    'https://m.youtube.com/get_video_info?video_id=ad123&adaptive=1',
  ];
  for (const u of shouldAllow) {
    await env.win.fetch(u);
  }
  assert.equal(env.fetchCalls.length, shouldAllow.length, 'non-ad URLs must NOT be false-positive blocked');
});

// ----------------------------------------------------------------------------
// 32. 3-step window.ytplayer.config.args trap
// ----------------------------------------------------------------------------
test('32. 3-step window.ytplayer.config.args trap prunes raw_player_response', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=ytp3step' });
  env.loadScript(scriptCode);

  env.win.ytplayer = {};
  env.win.ytplayer.config = {};
  env.win.ytplayer.config.args = {
    raw_player_response: {
      adPlacements: [{ id: 'step3-ad' }],
      playabilityStatus: { status: 'OK' },
    },
  };

  assert.equal('adPlacements' in env.win.ytplayer.config.args.raw_player_response, false, '3-step ytplayer.config.args adPlacements stripped');
  assert.equal(env.win.ytplayer.config.args.raw_player_response.playabilityStatus.backgroundable, true, '3-step ytplayer.config.args backgroundable=true');
});

// ----------------------------------------------------------------------------
// 33. MediaSession setActionHandler('pause', null) retains safe pause handler
// ----------------------------------------------------------------------------
test('33. MediaSession setActionHandler("pause", null) retains safe pause handler when bgPlay enabled', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=msnull1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // YouTube attempts to clear the pause action handler
  env.navigator.mediaSession.setActionHandler('pause', null);
  assert.equal(typeof env.mediaSessionHandlers.pause, 'function', 'pause handler MUST remain a function when bgPlay is enabled');

  // Go to background and invoke pause handler -> must pause and NOT force-resume
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  const playCallsBefore = video._playCalls;
  env.mediaSessionHandlers.pause();
  env.advanceTime(3000);

  assert.equal(video.paused, true, 'retained pause handler must pause video');
  assert.equal(video._playCalls, playCallsBefore, 'bgPlay must NOT force-resume after retained MediaSession pause');
});

// ----------------------------------------------------------------------------
// 34. handleLogoTap when video is paused lets YouTube navigate natively
// ----------------------------------------------------------------------------
test('34. handleLogoTap when paused does NOT preventDefault or start competing Home timers', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=logopause1' });
  const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
  const logoHost = env.doc.createElement('ytm-home-logo');
  const logoBtn = env.doc.createElement('button');
  logoHost.appendChild(logoBtn);
  hdr.appendChild(logoHost);
  env.doc.body.appendChild(hdr);

  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.paused = true;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  const ev = new env.MockMouseEvent('click', { bubbles: true, cancelable: true });
  logoBtn.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, false, 'logo tap when paused must NOT call preventDefault()');

  env.advanceTime(3500);
  assert.equal(env.locationCalls.assign.length, 0, 'logo tap when paused must NOT trigger fallback location.assign("/")');
});

// ----------------------------------------------------------------------------
// 35. Control sheet update button is disabled while checking and re-enabled in finally
// ----------------------------------------------------------------------------
test('35. Control sheet update button disables during check and re-enables in finally', async () => {
  let resolveFetch;
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=updbtn1',
    fetchHandler: () => new Promise((res) => { resolveFetch = res; }),
  });
  env.loadScript(scriptCode);

  env.doc.getElementById('ytp-safari-speed-btn').click();
  const updBtn = env.doc.querySelector('.ytp-ss-update-btn');
  assert.ok(updBtn, 'update button should exist in control sheet');

  updBtn.click();
  assert.equal(updBtn.disabled, true, 'update button must be disabled while fetch is in-flight');

  // Resolve with up-to-date version
  resolveFetch({
    ok: true,
    status: 200,
    url: 'version.json',
    headers: { get: () => 'application/json' },
    async json() { return { version: '2.4.2' }; },
    async text() { return '{"version":"2.4.2"}'; },
    clone() { return this; },
  });
  await env.flushMicrotasks(15);
  assert.equal(updBtn.disabled, false, 'update button must be re-enabled in finally');
});

// ----------------------------------------------------------------------------
// 36. Bundler --check passes cleanly (bundle in sync + all safari/src/ modules valid)
// ----------------------------------------------------------------------------
test('36. build-safari-userscript.js --check verifies bundle sync and all standalone modules', () => {
  execFileSync(process.execPath, [BUILD_SCRIPT_PATH, '--check'], { stdio: 'pipe' });
});

// ----------------------------------------------------------------------------
// 37. Shorts vs Watch adObservedPlayer route validation
// ----------------------------------------------------------------------------
test('37. runFallbackAdSkipper ignores hidden #movie_player when on /shorts', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=w1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  mp.classList.add('html5-video-player');
  const watchVid = env.doc.createElement('video');
  watchVid.classList.add('html5-main-video');
  mp.appendChild(watchVid);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  // Navigate to /shorts/s1 with a clean #shorts-player while hidden #movie_player has stale ad-showing
  mp.classList.add('ad-showing');
  const staleAd = env.doc.createElement('div');
  staleAd.classList.add('ytp-ad-player-overlay');
  mp.appendChild(staleAd);

  const sp = env.doc.createElement('div');
  sp.id = 'shorts-player';
  const shortVid = env.doc.createElement('video');
  shortVid.duration = 45;
  shortVid.currentTime = 5;
  shortVid.muted = false;
  sp.appendChild(shortVid);
  env.doc.body.appendChild(sp);

  env.win.history.pushState({}, '', '/shorts/s1');
  shortVid.play();
  shortVid.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(shortVid.muted, false, 'Shorts video must NOT be muted by hidden #movie_player stale ad-showing');
  assert.equal(shortVid.currentTime, 5, 'Shorts video must NOT be seeked by hidden #movie_player stale ad-showing');
});

// ----------------------------------------------------------------------------
// 38. Animated iOS Safari status-bar tap-to-top does NOT bounce back to 104px
// ----------------------------------------------------------------------------
test('38. Animated iOS Safari status-bar tap-to-top completes to scrollY=0 without bouncing to 104px', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=statusbar1' });
  env.loadScript(scriptCode);

  // Settle past boot timers and simulate user having scrolled down to 1000px
  env.advanceTime(3500);
  env.win.scrollY = 1000;
  env.win.pageYOffset = 1000;
  env.win.dispatchEvent(new env.MockEvent('scroll'));
  env.advanceTime(600); // > 400ms since any touch/snap
  env.scrollToCalls.length = 0;

  // Simulate iOS status bar tap smooth animation (NO touchstart/touchmove fired!)
  for (const y of [700, 240, 140, 85, 20, 0]) {
    env.win.scrollY = y;
    env.win.pageYOffset = y;
    env.win.dispatchEvent(new env.MockEvent('scroll'));
    env.advanceTime(20);
  }

  assert.equal(env.scrollToCalls.length, 0, 'animated status-bar tap-to-top MUST NOT bounce back via window.scrollTo');
  assert.equal(env.win.scrollY, 0, 'scrollY should remain at 0');
});

// ----------------------------------------------------------------------------
// 39. ratechange >2.5s dead-zone fix + symmetric MediaSession('play', null) protection
// ----------------------------------------------------------------------------
test('39. ratechange restores saved speed <=2x even >2.5s into playback, and MediaSession("play", null) retains play handler', () => {
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=deadzone1',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ bgPlayEnabled: true, speed: 1.5 }) },
  });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.dispatchEvent(new env.MockEvent('loadedmetadata'));
  assert.equal(video.playbackRate, 1.5);

  // Advance 5000ms (> 2.5s into playback) and simulate YouTube resetting speed to 1x without a menu tap
  env.advanceTime(5000);
  video.playbackRate = 1;
  assert.equal(video.playbackRate, 1.5, 'non-menu ratechange reset >2.5s into playback MUST restore saved speed 1.5x');

  // Symmetric MediaSession('play', null) retention
  video.paused = true;
  env.navigator.mediaSession.setActionHandler('play', null);
  assert.equal(typeof env.mediaSessionHandlers.play, 'function', 'play handler MUST remain a function when bgPlay is enabled');
  env.mediaSessionHandlers.play();
  assert.equal(video.paused, false, 'retained play handler must resume paused video');
});

// ----------------------------------------------------------------------------
// 40. esbuild bundle size & metadata verification
// ----------------------------------------------------------------------------
test('40. esbuild minified bundle is compact (<105 KB) with intact ==UserScript== header', () => {
  const byteSize = Buffer.byteLength(scriptCode, 'utf8');
  assert.ok(byteSize < 105_000, `esbuild minified bundle should be <105 KB (got ${byteSize} bytes)`);
  assert.ok(scriptCode.startsWith('// ==UserScript=='), 'bundle must start with ==UserScript== metadata header');
  assert.equal(scriptCode.includes('music.youtube.com/*'), false, 'metadata must NOT match music.youtube.com');
});

// ----------------------------------------------------------------------------
// 41. XHR HTTP 204 for googlevideo.com/initplayback?...oad=
// ----------------------------------------------------------------------------
test('41. Blocked XHR for googlevideo initplayback?oad= returns HTTP 204 with empty response & headers', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=xhr204' });
  env.loadScript(scriptCode);

  const xhr = new env.MockXMLHttpRequest();
  let loadFired = 0;
  xhr.onload = () => { loadFired++; };
  xhr.open('GET', 'https://rr1---sn.googlevideo.com/initplayback?source=youtube&oad=1');
  xhr.send();
  env.advanceTime(10);

  assert.equal(xhr._networkSent, false, 'initplayback?oad= XHR must NOT hit network');
  assert.equal(xhr.readyState, 4);
  assert.equal(xhr.status, 204, 'initplayback?oad= XHR must return status 204');
  assert.equal(xhr.responseText, '', 'initplayback?oad= XHR must return empty responseText');
  assert.equal(xhr.getResponseHeader('Content-Type'), null, '204 XHR should return null for Content-Type');
  assert.equal(xhr.getAllResponseHeaders(), '', '204 XHR should return empty getAllResponseHeaders');
  assert.equal(loadFired, 1, '204 XHR should fire onload exactly once');
});

// ----------------------------------------------------------------------------
// 42. SSR Sponsored Shorts auto-skip (and normal Shorts untouched)
// ----------------------------------------------------------------------------
test('42. SSR Sponsored Shorts auto-skip mutes and advances sponsored Short once without skipping normal Shorts', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/shorts/adshort1' });
  const reel = env.doc.createElement('ytm-reel-video-renderer');
  reel.setAttribute('is-active', '');
  const adBadge = env.doc.createElement('ad-badge-view-model');
  const video = env.doc.createElement('video');
  video.duration = 20;
  video.currentTime = 1;
  video.muted = false;
  reel.appendChild(adBadge);
  reel.appendChild(video);

  const navWrap = env.doc.createElement('div');
  navWrap.id = 'navigation-button-down';
  const nextBtn = env.doc.createElement('button');
  let nextClicks = 0;
  nextBtn.addEventListener('click', () => { nextClicks++; });
  navWrap.appendChild(nextBtn);

  env.doc.body.appendChild(reel);
  env.doc.body.appendChild(navWrap);

  env.loadScript(scriptCode);
  video.play();
  video.dispatchEvent(new env.MockEvent('timeupdate'));
  video.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(video.muted, true, 'sponsored Short video must be muted');
  assert.equal(nextClicks, 1, 'next-reel button should be clicked once (cooldown prevents infinite loop)');

  // Now test a normal non-sponsored Short -> must NOT mute or click next
  adBadge.remove();
  const reel2 = env.doc.createElement('ytm-reel-video-renderer');
  reel2.setAttribute('is-active', '');
  const normalVid = env.doc.createElement('video');
  normalVid.duration = 30;
  normalVid.currentTime = 2;
  normalVid.muted = false;
  reel2.appendChild(normalVid);
  reel.remove();
  env.doc.body.appendChild(reel2);

  env.win.history.pushState({}, '', '/shorts/normal1');
  normalVid.play();
  normalVid.dispatchEvent(new env.MockEvent('timeupdate'));
  assert.equal(normalVid.muted, false, 'normal Short must NOT be muted');
  assert.equal(nextClicks, 1, 'normal Short must NOT trigger next-reel click');
});

// ----------------------------------------------------------------------------
// 43. Dynamic AD_REGEX coverage, protocol-relative ad URLs, XHR readyState===3 skip
// ----------------------------------------------------------------------------
test('43. Dynamic AD_REGEX covers all ad keys/renderers, blocks protocol-relative URLs, and skips XHR readyState===3', async () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=dynad1' });
  env.loadScript(scriptCode);

  const payload = {
    adSafetyReason: { reason: 'x' },
    contents: [
      { promotedVideoRenderer: { id: 'p1' } },
      { compactPromotedVideoRenderer: { id: 'p2' } },
      { sparklesTextSearchRenderer: { id: 'p3' } },
      { bannerPromoRenderer: { id: 'p4' } },
      { statementBannerRenderer: { id: 'p5' } },
      { actionCompanionAdRenderer: { id: 'p6' } },
      { brandVideoShelfRenderer: { id: 'p7' } },
      { brandVideoSingletonRenderer: { id: 'p8' } },
      { playerLegacyDesktopWatchAdsRenderer: { id: 'p9' } },
      { videoRenderer: { videoId: 'keep_ok' } },
    ],
  };
  const parsed = env.ctx.JSON.parse(JSON.stringify(payload));
  assert.equal('adSafetyReason' in parsed, false, 'adSafetyReason stripped');
  assert.equal(parsed.contents.length, 1, 'all 9 previously-missed ad renderers stripped');
  assert.equal(parsed.contents[0].videoRenderer.videoId, 'keep_ok');

  // Protocol-relative ad URLs
  env.fetchCalls.length = 0;
  const r1 = await env.win.fetch('//googleads.g.doubleclick.net/pagead/id');
  assert.equal(r1.status, 200);
  assert.equal(await r1.text(), '{}');
  const r2 = await env.win.fetch('//rr1---sn.googlevideo.com/initplayback?source=youtube&oad=1');
  assert.equal(r2.status, 204);
  assert.equal(env.fetchCalls.length, 0, 'protocol-relative ad URLs must not hit origFetch');

  // XHR readyState === 3 partial chunk must NOT be parsed/mutated
  const xhr = new env.MockXMLHttpRequest();
  xhr.open('POST', 'https://m.youtube.com/youtubei/v1/player');
  xhr._readyState = 3;
  xhr._responseText = '{"adPlacements":[1]'; // incomplete JSON chunk!
  assert.equal(xhr.responseText, '{"adPlacements":[1]', 'readyState===3 partial chunk should pass through raw');

  // textFingerprint middle-slice collision resistance: two equal-length JSON strings with identical
  // first 64 & last 64 chars, where payload1 is sanitized via fetch.text() and payload2 has adPlacements in middle
  const padHead = 'A'.repeat(70);
  const padTail = 'Z'.repeat(70);
  const cleanMid = '{"playabilityStatus":{"status":"OK"},"pad":"12345678901234567890123"}';
  const adMid    = '{"playabilityStatus":{"status":"OK"},"adPlacements":[1],"pad":"1234"}';
  assert.equal(cleanMid.length, adMid.length, 'test payloads should have identical length');
  const text1 = JSON.stringify({ head: padHead, body: JSON.parse(cleanMid), tail: padTail });
  const text2 = JSON.stringify({ head: padHead, body: JSON.parse(adMid), tail: padTail });
  assert.equal(text1.length, text2.length);
  assert.equal(text1.slice(0, 64), text2.slice(0, 64));
  assert.equal(text1.slice(-64), text2.slice(-64));

  // Prime sanitizedTextCache with text1 via fetch.text() on /youtubei/v1/player, then JSON.parse(text2) MUST still strip adPlacements!
  const envFp = createMockEnv({
    url: 'https://m.youtube.com/watch?v=fp1',
    fetchHandler: async (u) => ({
      ok: true, status: 200, url: u,
      headers: { get: () => 'application/json' },
      async text() { return text1; },
      async json() { return JSON.parse(text1); },
      clone() { return this; },
    }),
  });
  envFp.loadScript(scriptCode);
  const rFp = await envFp.win.fetch('https://m.youtube.com/youtubei/v1/player');
  await rFp.text(); // primes sanitizedTextCache with sanitized text1
  const parsed2 = envFp.ctx.JSON.parse(text2);
  assert.equal('adPlacements' in parsed2.body, false, 'middle-slice fingerprint must prevent collision and still prune adPlacements');
});

// ----------------------------------------------------------------------------
// 44. skipSponsoredShort() restores muted when advancing to non-sponsored Short or on route change
// ----------------------------------------------------------------------------
test('44. skipSponsoredShort() restores shared video muted state on non-sponsored Short and route change', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/shorts/adshort_mute' });
  const reel = env.doc.createElement('ytm-reel-video-renderer');
  reel.setAttribute('is-active', '');
  const adBadge = env.doc.createElement('ad-badge-view-model');
  const sharedVid = env.doc.createElement('video');
  sharedVid.duration = 20;
  sharedVid.currentTime = 1;
  sharedVid.muted = false;
  reel.appendChild(adBadge);
  reel.appendChild(sharedVid);
  env.doc.body.appendChild(reel);

  env.loadScript(scriptCode);
  sharedVid.play();
  sharedVid.dispatchEvent(new env.MockEvent('timeupdate'));
  assert.equal(sharedVid.muted, true, 'sponsored Short muted shared video');

  // Advance to a non-sponsored Short reusing the same <video> element
  adBadge.remove();
  sharedVid.dispatchEvent(new env.MockEvent('timeupdate'));
  assert.equal(sharedVid.muted, false, 'shared Short video muted state MUST restore on non-sponsored Short');
});

// ----------------------------------------------------------------------------
// 45. 0ms CSS injection at document-start (readyState === 'loading')
// ----------------------------------------------------------------------------
test('45. initStyles() injects CSS immediately at document-start before DOMContentLoaded', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=css0ms', readyState: 'loading' });
  env.loadScript(scriptCode);

  const style = env.doc.head.querySelector('style');
  assert.ok(style, 'CSS <style> MUST be injected at document-start before DOMContentLoaded');
  assert.ok(style.textContent.includes('ytm-ad-slot-renderer'), 'ad-hiding CSS present at 0ms');
});

// ----------------------------------------------------------------------------
// 46. resume-recovery.js: recoverySeq cancels on SPA route change + /live/ clean reload URL
// ----------------------------------------------------------------------------
test('46. resume-recovery cancels on SPA route change (recoverySeq) and keeps /live/ reload URL clean', () => {
  // Part A: SPA route change cancels in-flight recovery
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=old1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  let mpPlayCalls = 0;
  mp.playVideo = () => { mpPlayCalls++; };
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.readyState = 0; // stuck so recovery won't think it's healthy
  mp.appendChild(video);
  const playBtn = env.doc.createElement('button');
  playBtn.classList.add('ytp-play-button');
  mp.appendChild(playBtn);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Lock for 20s, iOS pauses video, then wake -> arms recovery
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  video.paused = true;
  env.advanceTime(20_000, { runTimers: false });
  env.setRealHidden(false);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));

  // Trigger recovery, then navigate to /watch?v=new2 after 200ms
  playBtn.click();
  env.advanceTime(200);
  env.win.history.pushState({}, '', '/watch?v=new2');
  env.advanceTime(8000);
  assert.equal(mpPlayCalls, 0, 'in-flight recovery MUST be cancelled by SPA route change');
  assert.equal(env.locationCalls.replace.length, 0, 'cancelled recovery MUST NOT reload page');

  // Part B: /live/ reload URL stays clean without ?v= or &t=
  const env2 = createMockEnv({ url: 'https://m.youtube.com/live/stream999' });
  const mp2 = env2.doc.createElement('div');
  mp2.id = 'movie_player';
  const v2 = env2.doc.createElement('video');
  v2.classList.add('html5-main-video');
  v2.readyState = 0;
  v2.currentTime = 50;
  v2.play = () => Promise.resolve(); // stays paused & stuck
  mp2.appendChild(v2);
  const pb2 = env2.doc.createElement('button');
  pb2.classList.add('ytp-play-button');
  mp2.appendChild(pb2);
  env2.doc.body.appendChild(mp2);

  env2.loadScript(scriptCode);
  env2.setRealHidden(true);
  env2.doc.dispatchEvent(new env2.MockEvent('visibilitychange', { bubbles: true }));
  v2.paused = true;
  env2.advanceTime(20_000, { runTimers: false });
  env2.setRealHidden(false);
  env2.doc.dispatchEvent(new env2.MockEvent('visibilitychange', { bubbles: true }));

  pb2.click();
  env2.advanceTime(8000);
  assert.equal(env2.locationCalls.replace.length, 1, 'stuck /live/ recovery should trigger reload');
  assert.equal(env2.locationCalls.replace[0], 'https://m.youtube.com/live/stream999', '/live/ reload URL must stay clean without ?v= or &t=');
});

// ----------------------------------------------------------------------------
// 47. updater.js: no double-open when window.open succeeds + clean UPDATE_RAW_URL in meta
// ----------------------------------------------------------------------------
test('47. updater "Cập nhật ngay" nulls opener without double-opening tab, and saves clean UPDATE_RAW_URL', async () => {
  const openedWin = { closed: false, opener: 'should-be-nulled' };
  const env = createMockEnv({
    url: 'https://m.youtube.com/watch?v=upd1',
    fetchHandler: async (u) => {
      if (u.includes('version.json')) throw new Error('offline');
      return {
        ok: true,
        status: 200,
        url: u,
        headers: { get: () => 'text/plain' },
        async text() { return '// ==UserScript==\n// @version 9.9.9\n// ==/UserScript=='; },
        async json() { return {}; },
        clone() { return this; },
      };
    },
  });
  env.win.open = (...args) => { env.openCalls.push(args); return openedWin; };

  env.loadScript(scriptCode);
  env.advanceTime(3100);
  await env.flushMicrotasks(15);

  const meta = JSON.parse(env.localStorage.getItem('__ytp_safari_update_meta_v1') || '{}');
  assert.ok(meta.latestUrl && !meta.latestUrl.includes('?t='), `meta.latestUrl must be clean without ?t= (got ${meta.latestUrl})`);

  const nowBtn = env.doc.getElementById('ytp-safari-update-now');
  assert.ok(nowBtn, 'update now button should appear');
  nowBtn.click();

  assert.equal(env.openCalls.length, 1, 'window.open should be called once');
  assert.equal(openedWin.opener, null, 'opened window opener must be nulled');
  assert.equal(env.locationCalls.assign.length, 0, 'must NOT double-open by setting window.location.href when window.open succeeded');
});

// ----------------------------------------------------------------------------
// 48. bg-play-core: Home feed muted preview ignored + foreground blur does not start bgWatchdog
// ----------------------------------------------------------------------------
test('48. Home feed preview video is not hooked, and foreground window.blur does not trigger bgWatchdog', () => {
  // Part A: Home feed preview video
  const env1 = createMockEnv({ url: 'https://m.youtube.com/' });
  env1.loadScript(scriptCode);
  const feedVid = env1.doc.createElement('video');
  feedVid.muted = true;
  env1.doc.body.appendChild(feedVid);
  feedVid.dispatchEvent(new env1.MockEvent('play', { bubbles: true }));
  assert.equal(feedVid.playsInline, false, 'Home feed preview video must NOT be hooked by global play capture');

  // Part B: Foreground window.blur (e.g. Control Center / address bar) does NOT start bgWatchdog
  const env2 = createMockEnv({ url: 'https://m.youtube.com/watch?v=blur1' });
  const mp = env2.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env2.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env2.doc.body.appendChild(mp);

  env2.loadScript(scriptCode);
  video.play();

  // Page is still VISIBLE (realHidden = false), user opens Control Center -> blur fires
  env2.setRealHidden(false);
  env2.win.dispatchEvent(new env2.MockEvent('blur', { bubbles: false }));
  const playCallsBefore = video._playCalls;
  video.paused = true; // simulate pause
  env2.advanceTime(2000);
  assert.equal(video._playCalls, playCallsBefore, 'foreground window.blur MUST NOT start bgWatchdog force-resume');
});

// ----------------------------------------------------------------------------
// 49. triggerIosPip checks webkitSupportsPresentationMode & rolls back on throw (no Phantom PiP Lock)
// ----------------------------------------------------------------------------
test('49. triggerIosPip checks webkitSupportsPresentationMode and rolls back on throw', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipguard1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Case A: unsupported presentation mode
  video.webkitSupportsPresentationMode = () => false;
  env.doc.getElementById('ytp-safari-pip-btn').click();
  assert.equal(video.classList.contains('ytp-safari-pip-video'), false, 'must NOT lock PiP when webkitSupportsPresentationMode returns false');

  // Case B: supported, but webkitSetPresentationMode throws -> must roll back
  video.webkitSupportsPresentationMode = () => true;
  video.webkitSetPresentationMode = () => { throw new Error('User gesture required'); };
  env.doc.getElementById('ytp-safari-pip-btn').click();
  assert.equal(video.classList.contains('ytp-safari-pip-video'), false, 'must roll back PiP protection if webkitSetPresentationMode throws');
});

// ----------------------------------------------------------------------------
// 50. search-overlay.js AbortController aborts stale in-flight suggest requests
// ----------------------------------------------------------------------------
test('50. Search overlay aborts stale in-flight suggest fetch via AbortController on fast typing and close', async () => {
  const signals = [];
  const env = createMockEnv({
    url: 'https://m.youtube.com/',
    fetchHandler: (_u, init) => {
      signals.push(init && init.signal);
      return new Promise(() => {}); // stays pending
    },
  });
  const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
  const sbtn = env.doc.createElement('button');
  sbtn.setAttribute('aria-label', 'Search');
  hdr.appendChild(sbtn);
  env.doc.body.appendChild(hdr);

  env.loadScript(scriptCode);
  sbtn.click();

  const input = env.doc.getElementById('ytp-safari-search-input');
  input.value = 'first';
  input.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
  env.advanceTime(150);
  await env.flushMicrotasks(5);
  assert.equal(signals.length, 1);
  assert.ok(signals[0], 'fetch must receive AbortController signal');
  assert.equal(signals[0].aborted, false);

  // Type a second query -> first request MUST be aborted!
  input.value = 'second';
  input.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
  env.advanceTime(150);
  await env.flushMicrotasks(5);
  assert.equal(signals[0].aborted, true, 'first in-flight suggest request MUST be aborted on new query');
  assert.equal(signals.length, 2);
  assert.equal(signals[1].aborted, false);

  // Close overlay -> second request MUST be aborted!
  env.doc.querySelector('.ytp-search-back').click();
  assert.equal(signals[1].aborted, true, 'in-flight suggest request MUST be aborted when closing overlay');
});

// ----------------------------------------------------------------------------
// 51. sleep-timer.js pauses 1s UI interval while hidden and resumes on wake
// ----------------------------------------------------------------------------
test('51. Sleep timer pauses 1s UI setInterval when hidden and resumes cleanly on wake', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=sleepint1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  const count1sIntervals = () => Array.from(env.timers.values()).filter((t) => !t.cancelled && t.interval === 1000).length;
  assert.equal(count1sIntervals(), 0);

  // Start 15-minute sleep timer
  env.doc.getElementById('ytp-safari-sleep-btn').click();
  env.doc.querySelector('.ytp-sleep-preset-btn[data-minutes="15"]').click();
  assert.equal(count1sIntervals(), 1, '1s UI interval should be active while visible');

  // Hide page -> 1s UI interval should pause (0 active 1s intervals), while wall-clock timeout stays armed
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  env.advanceTime(1100);
  assert.equal(count1sIntervals(), 0, '1s UI interval MUST pause while page is hidden');

  // Wake page -> 1s UI interval resumes
  env.setRealHidden(false);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(count1sIntervals(), 1, '1s UI interval MUST resume on wake');
});

// ----------------------------------------------------------------------------
// 52. Active finger swipe up from scrollY=300 to 80 STILL enforces Banner Scroll Lock
// ----------------------------------------------------------------------------
test('52. Active finger swipe up from scrollY=300 to 80 enforces Banner Scroll Lock (no status-bar false positive)', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=fingerswipe1' });
  env.loadScript(scriptCode);

  env.advanceTime(3500);
  env.win.scrollY = 300;
  env.win.pageYOffset = 300;
  env.win.dispatchEvent(new env.MockEvent('scroll'));
  env.advanceTime(300);
  env.scrollToCalls.length = 0;

  // User actively touches/swipes up from 300 -> 80
  env.win.dispatchEvent(new env.MockEvent('touchmove', { bubbles: true }));
  env.win.scrollY = 80;
  env.win.pageYOffset = 80;
  env.win.dispatchEvent(new env.MockEvent('scroll'));
  env.advanceTime(50);

  assert.ok(env.scrollToCalls.some((c) => c.y === 104), 'active finger swipe up to 80 MUST still snap back to BANNER_OFFSET (104)');
});

// ----------------------------------------------------------------------------
// 53. Mobile Shorts shared #shorts-player <video> outside ytm-reel-video-renderer is hooked at 0ms
// ----------------------------------------------------------------------------
test('53. Mobile Shorts shared #shorts-player <video> is hooked at loadedmetadata while inactive reel video is skipped', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/shorts/shared1' });
  const activeReel = env.doc.createElement('ytm-reel-video-renderer');
  activeReel.setAttribute('is-active', '');
  const inactiveReel = env.doc.createElement('ytm-reel-video-renderer');
  const offscreenVid = env.doc.createElement('video');
  inactiveReel.appendChild(offscreenVid);

  const shortsPlayer = env.doc.createElement('div');
  shortsPlayer.id = 'shorts-player';
  const sharedVid = env.doc.createElement('video');
  shortsPlayer.appendChild(sharedVid);

  env.doc.body.appendChild(activeReel);
  env.doc.body.appendChild(inactiveReel);
  env.doc.body.appendChild(shortsPlayer);

  env.loadScript(scriptCode);
  // Reset playsInline to test loadedmetadata capture behavior cleanly
  offscreenVid.playsInline = false;
  sharedVid.playsInline = false;

  // Mount a fresh inactive reel video & fresh shared #shorts-player video after boot
  const offscreenVid2 = env.doc.createElement('video');
  inactiveReel.appendChild(offscreenVid2);
  offscreenVid2.dispatchEvent(new env.MockEvent('loadedmetadata', { bubbles: false }));
  assert.equal(offscreenVid2.playsInline, false, 'off-screen video inside inactive ytm-reel-video-renderer MUST be skipped');

  const sharedVid2 = env.doc.createElement('video');
  shortsPlayer.appendChild(sharedVid2);
  sharedVid2.dispatchEvent(new env.MockEvent('loadedmetadata', { bubbles: false }));
  assert.equal(sharedVid2.playsInline, true, 'shared #shorts-player <video> outside ytm-reel-video-renderer MUST be hooked at 0ms loadedmetadata');
});

// ----------------------------------------------------------------------------
// 54. triggerPipAndNavHome rolls back phantom PiP lock; refused swipe stays on /watch
// ----------------------------------------------------------------------------
test('54. triggerPipAndNavHome rolls back phantom PiP lock when PiP fails; refused swipe stays on /watch', () => {
  // Case A: Logo tap when PiP unsupported -> rolls back PiP lock, still navigates Home
  const env1 = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipfail_logo' });
  const hdr = env1.doc.createElement('ytm-mobile-topbar-renderer');
  const logoHost = env1.doc.createElement('ytm-home-logo');
  const logoBtn = env1.doc.createElement('button');
  logoHost.appendChild(logoBtn);
  hdr.appendChild(logoHost);
  env1.doc.body.appendChild(hdr);

  const mp1 = env1.doc.createElement('div');
  mp1.id = 'movie_player';
  const v1 = env1.doc.createElement('video');
  v1.classList.add('html5-main-video');
  v1.webkitSupportsPresentationMode = () => false;
  mp1.appendChild(v1);
  env1.doc.body.appendChild(mp1);

  env1.loadScript(scriptCode);
  v1.play();

  logoBtn.click();
  assert.equal(v1.classList.contains('ytp-safari-pip-video'), false, 'phantom PiP lock MUST be rolled back when triggerIosPip fails');
  v1.setAttribute('src', 'blob:https://m.youtube.com/allowed-after-rollback');
  assert.equal(v1.src, 'blob:https://m.youtube.com/allowed-after-rollback', 'video src must NOT be locked after PiP rollback');
  env1.advanceTime(3200);
  assert.ok(env1.locationCalls.assign.some((u) => u.endsWith('/')), 'logo tap should still navigate Home when PiP fails');

  // Case B: Swipe-down when PiP unsupported -> rolls back PiP lock AND stays on /watch
  const env2 = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipfail_swipe' });
  const mp2 = env2.doc.createElement('div');
  mp2.id = 'movie_player';
  const v2 = env2.doc.createElement('video');
  v2.classList.add('html5-main-video');
  v2.webkitSupportsPresentationMode = () => false;
  mp2.appendChild(v2);
  env2.doc.body.appendChild(mp2);

  env2.loadScript(scriptCode);
  v2.play();
  env2.win.scrollY = 104; // at top scroll floor

  const ts = new env2.MockEvent('touchstart', { bubbles: true, cancelable: true });
  ts.touches = [{ clientX: 150, clientY: 100 }];
  mp2.dispatchEvent(ts);
  const tm = new env2.MockEvent('touchmove', { bubbles: true, cancelable: true });
  tm.touches = [{ clientX: 152, clientY: 190 }];
  env2.doc.dispatchEvent(tm);
  env2.doc.dispatchEvent(new env2.MockEvent('touchend', { bubbles: true }));

  assert.equal(v2.classList.contains('ytp-safari-pip-video'), false, 'refused swipe-down MUST roll back phantom PiP lock');
  env2.advanceTime(3500);
  assert.equal(env2.locationCalls.assign.length, 0, 'refused swipe-down MUST stay on /watch instead of abandoning playback');
});

// ----------------------------------------------------------------------------
// 55. Hidden sleep timer expiry resets purple .active countdown button cleanly
// ----------------------------------------------------------------------------
test('55. Hidden sleep timer expiry resets #ytp-safari-sleep-btn active class and label immediately', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=sleephid1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  const sleepBtn = env.doc.getElementById('ytp-safari-sleep-btn');
  sleepBtn.click();
  env.doc.querySelector('.ytp-sleep-preset-btn[data-minutes="15"]').click();
  assert.equal(sleepBtn.classList.contains('active'), true, 'sleep button should be active while timer runs');

  // Lock screen (page hidden) and let wall-clock timer expire while hidden
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  env.advanceTime(15 * 60 * 1000 + 200);

  assert.equal(video.paused, true, 'video must pause on hidden sleep expiry');
  assert.equal(sleepBtn.classList.contains('active'), false, 'sleep button .active class MUST clear even when expiring while hidden');
  assert.equal(sleepBtn.textContent, '🌙 Hẹn giờ', 'sleep button label MUST reset even when expiring while hidden');
});

// ----------------------------------------------------------------------------
// 56. Version & docs consistency across package.json, version.json, README.md, INSTALL-IPHONE.md
// ----------------------------------------------------------------------------
test('56. Version consistency across package.json, safari/version.json, README.md, and safari/INSTALL-IPHONE.md', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const verJson = JSON.parse(fs.readFileSync(VERSION_JSON_PATH, 'utf8'));
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  const installDoc = fs.readFileSync(path.join(REPO_ROOT, 'safari/INSTALL-IPHONE.md'), 'utf8');

  assert.equal(verJson.version, '2.4.2');
  assert.equal(pkg.version, verJson.version, 'package.json version must match safari/version.json');
  assert.ok(readme.includes('2.4.2'), 'README.md must reference 2.4.2');
  assert.equal(readme.includes('2.4.1'), false, 'README.md must not have stale 2.4.1');
  assert.ok(installDoc.includes('2.4.2'), 'safari/INSTALL-IPHONE.md must reference 2.4.2');
  assert.equal(installDoc.includes('2.4.1'), false, 'safari/INSTALL-IPHONE.md must not have stale 2.4.1');
  const kb = (Buffer.byteLength(scriptCode.replace(/\r\n/g, '\n'), 'utf8') / 1024).toFixed(1);
  assert.ok(readme.includes(`${kb} KB`), `README.md must reference accurate bundle size (${kb} KB)`);
  assert.ok(installDoc.includes(`${kb} KB`), `safari/INSTALL-IPHONE.md must reference accurate bundle size (${kb} KB)`);
});

// ----------------------------------------------------------------------------
// 57. isSafeUpdateUrl rejects path traversal (..) and non-.user.js URLs
// ----------------------------------------------------------------------------
test('57. checkForGitHubUpdate rejects path-traversal and non-.user.js rawUrl', async () => {
  const badUrls = [
    'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/../../attacker/evil/x.user.js',
    'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/README.md',
  ];
  for (const badUrl of badUrls) {
    const env = createMockEnv({
      url: 'https://m.youtube.com/watch?v=trav1',
      fetchHandler: async (u) => {
        if (u.includes('version.json')) {
          return {
            ok: true,
            status: 200,
            url: u,
            headers: { get: () => 'application/json' },
            async json() { return { version: '9.9.9', rawUrl: badUrl }; },
            async text() { return JSON.stringify({ version: '9.9.9', rawUrl: badUrl }); },
            clone() { return this; },
          };
        }
        return { ok: false, status: 404, url: u, headers: { get: () => '' }, async text() { return ''; }, async json() { return {}; }, clone() { return this; } };
      },
    });
    env.loadScript(scriptCode);
    env.advanceTime(3100);
    await env.flushMicrotasks(15);

    const nowBtn = env.doc.getElementById('ytp-safari-update-now');
    assert.ok(nowBtn, `update popup should render for ${badUrl}`);
    nowBtn.click();
    const openedTarget = env.openCalls[0]?.[0] || env.locationCalls.assign[0] || '';
    assert.equal(
      openedTarget.includes('attacker') || openedTarget.includes('README.md'),
      false,
      `unsafe rawUrl ${badUrl} MUST NOT be opened (got ${openedTarget})`
    );
    assert.ok(
      openedTarget.endsWith('.user.js') || openedTarget.includes('.user.js?'),
      `fallback update URL must point to .user.js (got ${openedTarget})`
    );
  }
});

// ----------------------------------------------------------------------------
// 58. skipSponsoredShort ignores hidden #movie_player Next button
// ----------------------------------------------------------------------------
test('58. skipSponsoredShort ignores hidden #movie_player Next/Tiếp button and falls back cleanly', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/shorts/adscope1' });

  // Hidden #movie_player left over from /watch SPA with Next/Tiếp theo button
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const watchNextBtn = env.doc.createElement('button');
  watchNextBtn.setAttribute('aria-label', 'Tiếp theo (SHIFT+n)');
  let watchNextClicks = 0;
  watchNextBtn.addEventListener('click', () => { watchNextClicks++; });
  mp.appendChild(watchNextBtn);
  env.doc.body.appendChild(mp);

  // Active sponsored Short without #navigation-button-down
  const reel = env.doc.createElement('ytm-reel-video-renderer');
  reel.setAttribute('is-active', '');
  const adBadge = env.doc.createElement('ad-badge-view-model');
  const video = env.doc.createElement('video');
  video.duration = 15;
  video.currentTime = 1;
  video.muted = false;
  reel.appendChild(adBadge);
  reel.appendChild(video);
  env.doc.body.appendChild(reel);

  let scrollByCalls = 0;
  env.win.scrollBy = () => { scrollByCalls++; };

  env.loadScript(scriptCode);
  video.play();
  video.dispatchEvent(new env.MockEvent('timeupdate'));

  assert.equal(watchNextClicks, 0, 'skipSponsoredShort MUST NOT click hidden #movie_player Next/Tiếp button');
  assert.equal(video.muted, true, 'sponsored Short video must still be muted');
  assert.ok(scrollByCalls >= 1, 'should fall back to scrollBy when no Shorts next button exists');
});

// ----------------------------------------------------------------------------
// 59. Hidden SPA route change (background playlist auto-advance) resets state & syncs UI on wake
// ----------------------------------------------------------------------------
test('59. Hidden SPA route change resets ad/mute state and flushes UI controls on wake', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=bglist1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.duration = 20;
  video.currentTime = 1;
  video.muted = false;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Trigger fallback ad state on video 1
  mp.classList.add('ad-showing', 'ad-interrupting');
  video.dispatchEvent(new env.MockEvent('timeupdate'));
  assert.equal(video.muted, true, 'ad should mute video during ad-showing');

  // Lock screen (page hidden) and auto-advance to video 2 via SPA pushState
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  mp.classList.remove('ad-showing', 'ad-interrupting');

  // Remove watch bar to verify wake flushes deferred UI sync
  const oldBar = env.doc.getElementById('ytp-safari-watch-bar');
  if (oldBar) oldBar.remove();

  env.win.history.pushState({}, '', '/watch?v=bglist2');
  assert.equal(video.muted, false, 'hidden route change MUST restore fallback ad mute immediately');
  assert.equal(env.doc.getElementById('ytp-safari-watch-bar'), null, 'UI DOM work stays deferred while screen is locked');

  // Unlock screen -> deferred UI sync must restore watch bar
  env.setRealHidden(false);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.ok(env.doc.getElementById('ytp-safari-watch-bar'), 'unlock wake MUST flush deferred route UI sync');
});

// ----------------------------------------------------------------------------
// 60. Blocked XHR reuse across two blocked URLs clears stale props & supports arraybuffer
// ----------------------------------------------------------------------------
test('60. Blocked XHR reuse clears stale mocked props between blocked URLs and returns ArrayBuffer(0) for arraybuffer', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=xhrreuse1' });
  env.loadScript(scriptCode);

  const xhr = new env.MockXMLHttpRequest();
  xhr.open('GET', 'https://googleads.g.doubleclick.net/pagead/first');
  xhr.send();
  assert.equal(xhr.status, 200);
  assert.equal(xhr.responseURL, 'https://googleads.g.doubleclick.net/pagead/first');

  // Reuse same XHR for a second blocked URL (initplayback?oad= with responseType='arraybuffer')
  xhr.open('GET', 'https://rr1---sn.googlevideo.com/initplayback?source=youtube&oad=1');
  assert.equal(xhr.readyState, 1, 'stale mocked readyState=4 must be cleared on open()');
  assert.equal(xhr.responseURL, 'https://rr1---sn.googlevideo.com/initplayback?source=youtube&oad=1', 'stale mocked responseURL must be cleared on open()');
  xhr.responseType = 'arraybuffer';
  xhr.send();
  assert.equal(xhr.status, 204);
  assert.equal(xhr.response instanceof ArrayBuffer || (xhr.response && xhr.response.byteLength === 0), true, 'arraybuffer blocked XHR must return empty ArrayBuffer');
});

// ----------------------------------------------------------------------------
// 61. EventTarget re-registering same fn with different once flag does not double-fire + fallbackAd restores swapped video
// ----------------------------------------------------------------------------
test('61. EventTarget once override does not double-fire, and runFallbackAdSkipper restores savedV even if active video swaps', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=evonce3' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const v1 = env.doc.createElement('video');
  v1.classList.add('html5-main-video');
  v1.duration = 20;
  v1.currentTime = 1;
  v1.muted = false;
  v1.loop = true;
  mp.appendChild(v1);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);

  // Part A: Register same fn with once:false, then once:true WITHOUT removing first -> must fire ONCE, not twice
  let calls = 0;
  const fn = () => { calls++; };
  env.doc.addEventListener('visibilitychange', fn, { once: false });
  env.doc.addEventListener('visibilitychange', fn, { once: true });
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  assert.equal(calls, 1, 're-registering same fn with once:true must replace prior wrapper instead of double-firing');

  // Part B: Ad starts on v1 (rate -> 8, loop -> false), then v2 becomes active before ad ends
  v1.play();
  mp.classList.add('ad-showing', 'ad-interrupting');
  v1.dispatchEvent(new env.MockEvent('timeupdate'));
  assert.equal(v1.playbackRate, 8);
  assert.equal(v1.loop, false);

  const v2 = env.doc.createElement('video');
  v2.classList.add('html5-main-video');
  v2.playbackRate = 8;
  v1.pause();
  mp.appendChild(v2);
  v2.play();

  mp.classList.remove('ad-showing', 'ad-interrupting');
  v2.dispatchEvent(new env.MockEvent('timeupdate'));
  assert.equal(v1.playbackRate, 1, 'savedV playbackRate MUST be restored even when active video swapped');
  assert.equal(v1.loop, true, 'savedV loop MUST be restored even when active video swapped');
  assert.equal(v2.playbackRate, 1, 'swapped active video playbackRate MUST also sync back to cfg.speed');
});

// ----------------------------------------------------------------------------
// 62. Fast iOS inertial fling up (>500ms after touchend) still enforces Banner Scroll Lock
// ----------------------------------------------------------------------------
test('62. Continuous inertial fling upward (>500ms after touchend) still enforces Banner Scroll Lock', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=inertia1' });
  env.loadScript(scriptCode);

  env.advanceTime(3500);
  env.win.scrollY = 900;
  env.win.pageYOffset = 900;
  env.win.dispatchEvent(new env.MockEvent('scroll'));
  env.advanceTime(100);
  env.scrollToCalls.length = 0;

  // User flicks up and lifts finger (touchend), then momentum scroll events continue for 800ms
  env.win.dispatchEvent(new env.MockEvent('touchstart', { bubbles: true }));
  env.win.dispatchEvent(new env.MockEvent('touchmove', { bubbles: true }));
  env.win.dispatchEvent(new env.MockEvent('touchend', { bubbles: true }));

  const frames = [750, 600, 450, 320, 210, 140, 85];
  for (const y of frames) {
    env.advanceTime(120); // 7 * 120ms = 840ms (> 750ms after touchend!), continuous scroll
    env.win.scrollY = y;
    env.win.pageYOffset = y;
    env.win.dispatchEvent(new env.MockEvent('scroll'));
  }
  env.advanceTime(50);

  assert.ok(
    env.scrollToCalls.some((c) => c.y === 104),
    'inertial momentum scroll from a finger flick MUST NOT trigger status-bar tap-to-top bypass'
  );
});

// ============================================================================
// Execute All Tests
// ============================================================================
let passed = 0;
let failed = 0;
const failures = [];

for (const t of tests) {
  try {
    await t.fn();
    passed++;
    console.log(`  PASS  ${t.name}`);
  } catch (err) {
    failed++;
    failures.push({ name: t.name, err });
    console.log(`  FAIL  ${t.name}`);
    console.log(`        ${err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n        ') : err}`);
  }
}

console.log(`\nSummary: ${passed}/${tests.length} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
