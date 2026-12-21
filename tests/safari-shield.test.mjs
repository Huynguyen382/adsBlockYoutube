import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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

  assert.equal(env.win.__ytpSafariShieldActiveVersion, '2.3.14', 'active version should be 2.3.14');
  assert.equal(env.navigator.audioSession.type, 'playback', 'audioSession should be playback');
  assert.ok(env.doc.getElementById('ytp-safari-watch-bar'), 'watch bar should be created on /watch');
  assert.ok(env.doc.head.querySelector('style'), 'CSS style tag should be injected');
});

test('1c. Early exit on music.youtube.com', () => {
  const env = createMockEnv({ url: 'https://music.youtube.com/watch?v=abc123' });
  const origParse = env.ctx.JSON.parse;
  env.loadScript(scriptCode);

  assert.equal(env.win.__ytpSafariShieldActiveVersion, undefined, 'should NOT boot on music.youtube.com');
  assert.equal(env.ctx.JSON.parse, origParse, 'should NOT patch JSON.parse on music.youtube.com');
});

test('1d. Early exit inside embedded iframe', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/live_chat?v=abc', isIframe: true });
  const origParse = env.ctx.JSON.parse;
  env.loadScript(scriptCode);

  assert.equal(env.win.__ytpSafariShieldActiveVersion, undefined, 'should NOT boot inside iframe');
  assert.equal(env.ctx.JSON.parse, origParse, 'should NOT patch JSON.parse inside iframe');
});

test('1e. Single-source-of-truth version sync (safari/version.json === @version === SCRIPT_VERSION === 2.3.14)', () => {
  const verJson = JSON.parse(fs.readFileSync(VERSION_JSON_PATH, 'utf8'));
  assert.equal(verJson.version, '2.3.14', 'safari/version.json must be 2.3.14');
  const headerMatch = scriptCode.match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/);
  assert.ok(headerMatch, '@version header must exist');
  assert.equal(headerMatch[1], verJson.version, '@version header must match safari/version.json');
  assert.equal(scriptCode.includes('__SCRIPT_VERSION__'), false, 'no unreplaced __SCRIPT_VERSION__ placeholder');
  assert.equal(scriptCode.includes(`SCRIPT_VERSION = '${verJson.version}'`), true, 'SCRIPT_VERSION must match safari/version.json');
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
    async json() { return { version: '2.3.14' }; },
    async text() { return '{"version":"2.3.14"}'; },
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
// 40. compactJs() unit tests (multiline templates, ++/-- division, if(...) /regex/)
// ----------------------------------------------------------------------------
test('40. compactJs() preserves multiline template literals, ++/-- division, and if()/while() regex literals', () => {
  const mod = require(BUILD_SCRIPT_PATH);
  assert.equal(typeof mod.compactJs, 'function', 'build-safari-userscript.js should export compactJs');

  const sample = [
    '// leading comment',
    'const tpl = `line1',
    '  indented',
    '',
    '  // not a comment',
    'line4`;',
    'let a = 10, b = 2;',
    'const div1 = a++ / b; // trailing comment',
    'const div2 = a-- / b;',
    'const div3 = (a + b) / 2;',
    'function check(u) {',
    '  if (u) /https:\\/\\//.test(u);',
    '  while (false) /foo\\/bar/.test(u);',
    '  return tpl;',
    '}',
  ].join('\n');

  const compacted = mod.compactJs(sample);
  // Must parse cleanly as valid JavaScript
  assert.doesNotThrow(() => new vm.Script(compacted), 'compacted JS must be syntactically valid');

  // Execute in VM to verify runtime semantics are 100% preserved!
  const result = vm.runInNewContext(`${compacted}\n;({ tpl, div1, div2, div3, hasRegex: /https:\\/\\//.test('https://x') })`);
  assert.equal(result.tpl, 'line1\n  indented\n\n  // not a comment\nline4', 'multiline template literal MUST be preserved verbatim');
  assert.equal(result.div1, 5, 'a++ / b must evaluate as division (10 / 2 = 5)');
  assert.equal(result.div2, 5.5, 'a-- / b must evaluate as division (11 / 2 = 5.5)');
  assert.equal(result.div3, 6, '(a + b) / 2 must evaluate as division');
  assert.ok(compacted.includes('/https:\\/\\//.test(u)'), 'if (u) /https:\\/\\//.test(u) regex literal must NOT be corrupted as comment');
  assert.ok(compacted.includes('/foo\\/bar/.test(u)'), 'while (false) /foo\\/bar/.test(u) regex literal must NOT be corrupted');
});

// ----------------------------------------------------------------------------
// 41. PiP + Lock Screen: resumes native pause cleanly WITHOUT tearing down PiP or calling mp.playVideo()
// ----------------------------------------------------------------------------
test('41. PiP + Lock Screen resumes native pause without destroying PiP or escalating play() rejection', async () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=piplock1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  let mpPlayVideoCalls = 0;
  mp.playVideo = () => { mpPlayVideoCalls++; };
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.currentTime = 42;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // Tap PiP button -> enters PiP
  const pipBtn = env.doc.getElementById('ytp-safari-pip-btn');
  pipBtn.click();
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'video entered PiP');

  // Wait 3s (> 1.2s PiP transition window) then LOCK the iPhone screen
  env.advanceTime(3000);
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));

  // Simulate iOS natively pausing the PiP video on lock screen (not user pause!)
  video.paused = true;
  video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
  env.advanceTime(250);
  assert.equal(video.paused, false, 'PiP video paused by iOS on lock screen MUST auto-resume');
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'PiP session MUST stay intact (never forcibly torn down while locked)');

  // Even if play() momentarily rejects while locked in PiP, must NOT call exitVideoPip() or mp.playVideo()
  const origPlay = video.play.bind(video);
  let failOnce = true;
  video.play = function () {
    if (failOnce) {
      failOnce = false;
      return Promise.reject(Object.assign(new Error('interrupted'), { name: 'AbortError' }));
    }
    return origPlay();
  };
  env.advanceTime(6000);
  video.paused = true;
  video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
  await env.flushMicrotasks();
  env.advanceTime(250);
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'AbortError/rejection while locked must NOT tear down PiP');
  assert.equal(mpPlayVideoCalls, 0, 'must NOT hammer YouTube mp.playVideo() while hidden in PiP');
  assert.equal(video.paused, false, 'retry cleanly resumes audio after transient rejection');
});

// ----------------------------------------------------------------------------
// 42. PiP background throttling & duplicate hide events do NOT destroy PiP or spawn timer storms
// ----------------------------------------------------------------------------
test('42. PiP with throttled background currentTime keeps PiP intact and deduplicates hide event bursts', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipapp1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const v = env.doc.createElement('video');
  v.classList.add('html5-main-video');
  v.currentTime = 20;
  mp.appendChild(v);
  env.doc.body.appendChild(mp);
  env.loadScript(scriptCode);
  v.play();
  env.doc.getElementById('ytp-safari-pip-btn').click();
  assert.equal(v.webkitPresentationMode, 'picture-in-picture');

  const playCallsBefore = v._playCalls;
  // Simulate Safari firing visibilitychange + webkitvisibilitychange + pagehide back-to-back on screen lock
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  env.doc.dispatchEvent(new env.MockEvent('webkitvisibilitychange', { bubbles: true }));
  env.win.dispatchEvent(new env.MockEvent('pagehide', { bubbles: true }));

  // Even if WebKit throttles currentTime updates in background (stays at 20 for 2s), PiP must NOT be exited!
  env.advanceTime(2000);
  assert.equal(v.webkitPresentationMode, 'picture-in-picture', 'throttled background currentTime must NEVER tear down PiP');
  assert.equal(v._playCalls, playCallsBefore, 'already-playing PiP must not be spammed with redundant play() calls');
});

// ----------------------------------------------------------------------------
// 43. PiP on Home (/) + Lock Screen: iOS PiP teardown keeps stream locked, does NOT navigate, and respects Lock Screen pause
// ----------------------------------------------------------------------------
test('43. PiP on Home (/) torn down on lock screen keeps stream locked, resumes audio, and respects Lock Screen MediaSession pause', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=piphome1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.currentTime = 30;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();
  env.doc.getElementById('ytp-safari-pip-btn').click();
  assert.equal(video.webkitPresentationMode, 'picture-in-picture');

  // Navigate to Home (/) via SPA while in PiP and wait 8s (> 6s home nav window)
  env.win.history.pushState({}, '', '/');
  env.advanceTime(8000);

  // Lock screen & simulate iOS tearing down PiP -> inline + pausing video
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  video.paused = true;
  video.webkitPresentationMode = 'inline';
  video.dispatchEvent(new env.MockEvent('webkitpresentationmodechanged', { bubbles: true }));

  // Must NOT navigate away while locked, must keep src locked against YouTube wiping it, and must resume audio!
  assert.equal(env.locationCalls.assign.length, 0, 'must NOT navigate while screen is locked');
  const origSrc = video.src;
  video.src = '';
  assert.equal(video.src, origSrc, 'Home PiP stream src MUST stay locked while screen is locked');
  env.advanceTime(100);
  assert.equal(video.paused, false, 'audio must resume after iOS tears down PiP on lock screen');

  // YouTube attempting to mute video while locked must be blocked
  video.muted = true;
  assert.equal(video.muted, false, 'YouTube must NOT mute protected PiP video while screen is locked');

  // User intentionally presses Pause on Lock Screen MediaSession -> MUST stay paused!
  env.mediaSessionHandlers.pause();
  env.advanceTime(1000);
  assert.equal(video.paused, true, 'intentional Lock Screen MediaSession pause MUST stay paused');
});

// ----------------------------------------------------------------------------
// 44. Unlocked floating PiP: native pause while screen visible does NOT auto-resume
// ----------------------------------------------------------------------------
test('44. Unlocked floating PiP respects native pause while screen is visible', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipunlock1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();
  env.doc.getElementById('ytp-safari-pip-btn').click();
  env.advanceTime(5000);

  // Screen is NOT hidden; user taps native pause on floating PiP
  video.paused = true;
  video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
  env.advanceTime(1000);
  assert.equal(video.paused, true, 'native pause in PiP while screen is unlocked must NOT auto-resume');
});

// ----------------------------------------------------------------------------
// 45. Premium logo light/dark detection: low-alpha rgba, dark="false", header bg priority
// ----------------------------------------------------------------------------
test('45. Premium logo ignores low-alpha rgba tints and dark="false", and respects header bg', () => {
  // Light mode: dark="false" on <html>, subtle rgba(0,0,0,0.05) on logo button, white header, light text on body
  const envLight = createMockEnv({ url: 'https://m.youtube.com/', darkMode: false });
  envLight.doc.documentElement.setAttribute('dark', 'false');
  const hdrL = envLight.doc.createElement('ytm-mobile-topbar-renderer');
  hdrL.style.backgroundColor = 'rgb(255, 255, 255)';
  const logoWrapL = envLight.doc.createElement('ytm-home-logo');
  const logoBtnL = envLight.doc.createElement('button');
  logoBtnL.style.backgroundColor = 'rgba(0, 0, 0, 0.05)';
  logoWrapL.appendChild(logoBtnL);
  hdrL.appendChild(logoWrapL);
  envLight.doc.body.appendChild(hdrL);
  envLight.win.getComputedStyle = (el) => ({
    color: el === envLight.doc.body ? 'rgb(255, 255, 255)' : 'rgb(15, 15, 15)',
    backgroundColor: (el && el.style && el.style.backgroundColor) || 'rgba(0, 0, 0, 0)',
  });

  envLight.loadScript(scriptCode);
  const svgL = hdrL.querySelector('.ytp-safari-premium-svg');
  assert.ok(svgL, 'Premium SVG must be mounted in light mode');
  assert.equal(svgL.dataset.ytpFill, '#212121', 'light mode with dark="false", rgba(0,0,0,0.05) tint & white header MUST use #212121');

  // Dark mode: subtle rgba(255,255,255,0.08) on logo button, translucent dark header rgba(15,15,15,0.95)
  const envDark = createMockEnv({ url: 'https://m.youtube.com/', darkMode: false });
  const hdrD = envDark.doc.createElement('ytm-mobile-topbar-renderer');
  hdrD.style.backgroundColor = 'rgba(15, 15, 15, 0.95)';
  const logoWrapD = envDark.doc.createElement('ytm-home-logo');
  const logoBtnD = envDark.doc.createElement('button');
  logoBtnD.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
  logoWrapD.appendChild(logoBtnD);
  hdrD.appendChild(logoWrapD);
  envDark.doc.body.appendChild(hdrD);
  envDark.win.getComputedStyle = (el) => ({
    color: 'rgb(15, 15, 15)',
    backgroundColor: (el && el.style && el.style.backgroundColor) || 'rgba(0, 0, 0, 0)',
  });

  envDark.loadScript(scriptCode);
  const svgD = hdrD.querySelector('.ytp-safari-premium-svg');
  assert.ok(svgD, 'Premium SVG must be mounted in dark mode');
  assert.equal(svgD.dataset.ytpFill, '#FFFFFF', 'dark translucent header with rgba(255,255,255,0.08) button tint MUST use #FFFFFF');
});

// ----------------------------------------------------------------------------
// 46. Premium logo reacts immediately to YouTube in-app Light <-> Dark theme toggle
// ----------------------------------------------------------------------------
test('46. Premium logo updates fill on YouTube in-app Light <-> Dark toggle even after 4.5s idle', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/', darkMode: false });
  const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
  const logoWrap = env.doc.createElement('ytm-home-logo');
  const logoBtn = env.doc.createElement('button');
  logoWrap.appendChild(logoBtn);
  hdr.appendChild(logoWrap);
  env.doc.body.appendChild(hdr);

  env.loadScript(scriptCode);
  const svg = hdr.querySelector('.ytp-safari-premium-svg');
  assert.ok(svg, 'Premium SVG must exist');
  assert.equal(svg.dataset.ytpFill, '#212121', 'initial light mode fill must be #212121');

  // Advance past 4.5s windowed DOM observer disconnect
  env.advanceTime(5000);

  const themeObs = env.activeObservers.find((o) =>
    o._targets.some((t) => t.target === env.doc.documentElement && t.options.attributes === true && t.options.subtree !== true)
  );
  assert.ok(themeObs, 'lightweight non-subtree theme attribute observer must remain active on documentElement');

  // User switches YouTube in-app theme to Dark
  env.doc.documentElement.setAttribute('dark', '');
  themeObs._trigger([{ type: 'attributes', attributeName: 'dark', target: env.doc.documentElement }]);
  assert.equal(svg.dataset.ytpFill, '#FFFFFF', 'wordmark fill MUST switch to #FFFFFF when dark attr is added');

  // User switches back to Light
  env.doc.documentElement.removeAttribute('dark');
  themeObs._trigger([{ type: 'attributes', attributeName: 'dark', target: env.doc.documentElement }]);
  assert.equal(svg.dataset.ytpFill, '#212121', 'wordmark fill MUST switch back to #212121 when dark attr is removed');
});

// ----------------------------------------------------------------------------
// 47. Premium logo corrects stale initial fill on post-boot 200ms pass (forceRefresh=false)
// ----------------------------------------------------------------------------
test('47. Premium logo syncs stale initial fill on post-boot 200ms timer without forceRefresh', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/', darkMode: false });
  const hdr = env.doc.createElement('ytm-mobile-topbar-renderer');
  const logoWrap = env.doc.createElement('ytm-home-logo');
  const logoBtn = env.doc.createElement('button');
  logoWrap.appendChild(logoBtn);
  hdr.appendChild(logoWrap);
  env.doc.body.appendChild(hdr);

  env.loadScript(scriptCode);
  const svg = hdr.querySelector('.ytp-safari-premium-svg');
  assert.equal(svg.dataset.ytpFill, '#212121', 'initial fill before theme settles is #212121');

  // Simulate delayed dark theme settling before 200ms timer fires
  env.doc.documentElement.setAttribute('dark', '');
  env.advanceTime(250);
  assert.equal(svg.dataset.ytpFill, '#FFFFFF', 'post-boot 200ms applyPremiumLogo(false) MUST update stale fill to #FFFFFF');
});

// ----------------------------------------------------------------------------
// 48. PiP -> iPhone Home Screen (>60s) -> Lock Screen resumes cleanly & halts infinite pause<->play bounce
// ----------------------------------------------------------------------------
test('48. PiP -> iPhone Home (>60s) -> Lock Screen resumes audio without exiting PiP and caps rapid pause/play bounces', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=piphomelock1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.currentTime = 15;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();

  // 1. Tap PiP
  env.doc.getElementById('ytp-safari-pip-btn').click();
  assert.equal(video.webkitPresentationMode, 'picture-in-picture');

  // 2. Swipe to iPhone Home Screen (Safari goes hidden) and keep watching PiP on Home Screen for 60s!
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  video.currentTime = 75;
  env.advanceTime(60000); // way past 4500ms lastBgAt window!
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'PiP stays active on iPhone Home Screen');

  // 3. Press Power button to LOCK screen -> Safari does NOT fire visibilitychange again, iOS fires native pause!
  video.paused = true;
  video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
  env.advanceTime(250);
  assert.equal(video.paused, false, 'audio MUST resume cleanly after locking screen from iPhone Home Screen');
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', 'PiP must stay intact without destructive exitVideoPip');

  // JS pause() from YouTube while hidden+PiP after >60s must also be blocked
  video.pause();
  assert.equal(video.paused, false, 'YouTube JS pause() must remain blocked while hidden PiP is active');

  // 4. Anti-lag guard: simulate iOS violently re-pausing right after every play() in background (must cap at 4 attempts, never infinite loop!)
  env.advanceTime(6000);
  const callsBeforeStorm = video._playCalls;
  for (let i = 0; i < 10; i++) {
    video.paused = true;
    video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
    env.advanceTime(200);
  }
  const stormCalls = video._playCalls - callsBeforeStorm;
  assert.ok(stormCalls <= 4, `rapid background pause/play storm MUST be capped at <=4 attempts to prevent Safari lag (got ${stormCalls})`);
});

// ----------------------------------------------------------------------------
// 49. PiP -> iPhone Home (>60s) -> Lock Screen: pause BEFORE webkitpresentationmodechanged + Lock Screen MediaSession pause
// ----------------------------------------------------------------------------
test('49. PiP -> iPhone Home (>60s) -> Lock Screen handles pause-before-pip-leave and respects MediaSession pause', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=piphomelock2' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.currentTime = 30;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();
  env.doc.getElementById('ytp-safari-pip-btn').click();

  // Go to iPhone Home Screen for 30s
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  video.currentTime = 60;
  env.advanceTime(30000);

  // Lock screen: iOS fires native pause FIRST, then 20ms later exits PiP -> inline
  video.paused = true;
  video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
  env.advanceTime(20);
  video.paused = true;
  video.webkitPresentationMode = 'inline';
  video.dispatchEvent(new env.MockEvent('webkitpresentationmodechanged', { bubbles: true }));
  env.advanceTime(100);
  assert.equal(video.paused, false, 'audio MUST stay playing when pause precedes webkitpresentationmodechanged after 30s on Home');

  // User presses Pause on Lock Screen MediaSession -> MUST stay paused!
  env.mediaSessionHandlers.pause();
  env.advanceTime(1000);
  assert.equal(video.paused, true, 'intentional Lock Screen MediaSession pause MUST stay paused');
});

// ----------------------------------------------------------------------------
// 50. Repeated hidden PiP pauses reset resumeAttempts (>5s apart), and 4G buffering does NOT exit PiP on app switch
// ----------------------------------------------------------------------------
test('50. Hidden PiP pauses reset resumeAttempts after >5s, and 4G buffering does NOT falsely exit PiP at 750ms', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=pipbuf1' });
  const mp = env.doc.createElement('div');
  mp.id = 'movie_player';
  const video = env.doc.createElement('video');
  video.classList.add('html5-main-video');
  video.currentTime = 10;
  mp.appendChild(video);
  env.doc.body.appendChild(mp);

  env.loadScript(scriptCode);
  video.play();
  env.doc.getElementById('ytp-safari-pip-btn').click();

  // Switch to another app while video is buffering on 4G (networkState === 2)
  video.networkState = 2;
  env.setRealHidden(true);
  env.doc.dispatchEvent(new env.MockEvent('visibilitychange', { bubbles: true }));
  env.advanceTime(1500);
  assert.equal(video.webkitPresentationMode, 'picture-in-picture', '4G buffering must NOT cause silent-freeze watchdog to exit PiP');

  // Simulate 7 separate screen-lock pause cycles spaced 10s apart (> 6 max cap if never reset)
  video.networkState = 1;
  for (let i = 0; i < 7; i++) {
    env.advanceTime(10000);
    video.paused = true;
    video.dispatchEvent(new env.MockEvent('pause', { bubbles: true }));
    env.advanceTime(150);
    assert.equal(video.paused, false, `hidden PiP pause cycle #${i + 1} must still resume (resumeAttempts resets after >5s)`);
  }
});

// ----------------------------------------------------------------------------
// 51. Collapsible watch bar menu groups 3 buttons & persists expand/collapse state
// ----------------------------------------------------------------------------
test('51. Watch bar collapses 3 buttons into toggle pill with default 0.45 opacity and persists state', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=menu1' });
  env.loadScript(scriptCode);

  const bar = env.doc.getElementById('ytp-safari-watch-bar');
  const toggle = env.doc.getElementById('ytp-safari-menu-toggle');
  const items = env.doc.getElementById('ytp-safari-menu-items');
  assert.ok(bar && toggle && items, 'watch bar, toggle button, and menu items container must exist');
  assert.ok(items.querySelector('#ytp-safari-speed-btn'), 'speed button must be inside menu items');
  assert.ok(items.querySelector('#ytp-safari-pip-btn'), 'PiP button must be inside menu items');
  assert.ok(items.querySelector('#ytp-safari-sleep-btn'), 'sleep button must be inside menu items');

  // Default state: collapsed with opacity 0.45 and inline display:none
  assert.equal(bar.classList.contains('is-collapsed'), true, 'menu must start collapsed by default');
  assert.equal(bar.style.opacity, '0.45', 'default collapsed opacity must be 0.45');
  assert.equal(items.hidden, true, 'menu items must have hidden=true when collapsed');
  assert.equal(items.style.getPropertyValue('display'), 'none', 'menu items must enforce inline display:none when collapsed');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded must be false when collapsed');
  assert.ok(toggle.textContent.includes('1x'), 'collapsed toggle should display current speed');

  // CSS wraps :hover in @media (hover:hover) to avoid sticky iOS Safari hover keeping opacity at 1
  const styleText = (env.doc.getElementById('ytp-shield-safari-css') || {}).textContent || '';
  assert.ok(styleText.includes('@media (hover:hover){#ytp-safari-watch-bar.is-collapsed:hover'), ':hover must be gated behind @media (hover:hover)');

  // Expand
  toggle.click();
  assert.equal(bar.classList.contains('is-collapsed'), false, 'menu must expand on toggle click');
  assert.equal(bar.style.opacity, '1', 'expanded menu opacity must be 1');
  assert.equal(items.hidden, false, 'menu items must have hidden=false when expanded');
  assert.equal(items.style.getPropertyValue('display'), 'flex', 'menu items must enforce inline display:flex when expanded');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'aria-expanded must be true when expanded');
  let saved = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(saved.menuCollapsed, false, 'menuCollapsed=false must persist to localStorage');

  // Collapse back
  toggle.click();
  assert.equal(bar.classList.contains('is-collapsed'), true, 'menu must collapse again on second toggle click');
  assert.equal(bar.style.opacity, '0.45', 're-collapsed menu must restore collapsed opacity');
  assert.equal(items.hidden, true, 'menu items must be hidden=true again on collapse');
  assert.equal(items.style.getPropertyValue('display'), 'none', 'menu items must be display:none again on collapse');
  saved = JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}');
  assert.equal(saved.menuCollapsed, true, 'menuCollapsed=true must persist to localStorage');

  // Stale #ytp-safari-watch-bar without toggle/items gets replaced cleanly
  const envStale = createMockEnv({ url: 'https://m.youtube.com/watch?v=menustale' });
  const staleBar = envStale.doc.createElement('div');
  staleBar.id = 'ytp-safari-watch-bar';
  envStale.doc.body.appendChild(staleBar);
  envStale.loadScript(scriptCode);
  const freshBar = envStale.doc.getElementById('ytp-safari-watch-bar');
  assert.ok(freshBar && freshBar !== staleBar && freshBar.querySelector('#ytp-safari-menu-toggle'), 'stale watch bar without toggle must be replaced');
});

// ----------------------------------------------------------------------------
// 52. Control sheet opacity slider configures collapsed opacity (clamped 0.15-1.0)
// ----------------------------------------------------------------------------
test('52. Control sheet opacity slider updates collapsed opacity, clamps to 0.15-1.0, and persists', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=menuop1' });
  env.loadScript(scriptCode);

  const bar = env.doc.getElementById('ytp-safari-watch-bar');
  env.doc.getElementById('ytp-safari-speed-btn').click();

  const slider = env.doc.getElementById('ytp-safari-opacity-slider');
  const valLabel = env.doc.getElementById('ytp-safari-opacity-val');
  assert.ok(slider && valLabel, 'opacity slider and value readout must exist in control sheet');
  assert.equal(valLabel.textContent, '45%', 'initial opacity label must be 45%');

  // Set to 0.25
  slider.value = '0.25';
  slider.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
  assert.equal(valLabel.textContent, '25%', 'opacity label must update to 25%');
  assert.equal(bar.style.opacity, '0.25', 'collapsed watch bar opacity must update live to 0.25');
  assert.equal(JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}').collapsedOpacity, 0.25);

  // Clamp below min (0.15)
  slider.value = '0.02';
  slider.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
  assert.equal(valLabel.textContent, '15%', 'opacity below 0.15 must clamp to 15%');
  assert.equal(bar.style.opacity, '0.15');

  // Clamp above max (1.0)
  slider.value = '1.8';
  slider.dispatchEvent(new env.MockEvent('input', { bubbles: true }));
  assert.equal(valLabel.textContent, '100%', 'opacity above 1.0 must clamp to 100%');
  assert.equal(bar.style.opacity, '1');

  // Reload with saved expanded state + custom opacity 0.3
  const env2 = createMockEnv({
    url: 'https://m.youtube.com/watch?v=menuop2',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ menuCollapsed: false, collapsedOpacity: 0.3 }) },
  });
  env2.loadScript(scriptCode);
  const bar2 = env2.doc.getElementById('ytp-safari-watch-bar');
  assert.equal(bar2.classList.contains('is-collapsed'), false, 'saved expanded state must be restored');
  assert.equal(bar2.style.opacity, '1', 'expanded bar must have opacity 1');
  env2.doc.getElementById('ytp-safari-menu-toggle').click();
  assert.equal(bar2.style.opacity, '0.3', 'collapsing bar must apply saved collapsedOpacity 0.3');
});

// ----------------------------------------------------------------------------
// 53. Watch bar auto-collapses after 5s of inactivity
// ----------------------------------------------------------------------------
test('53. Watch bar auto-collapses after 5s idle, resets on interaction, and defers while sheet is open', () => {
  const env = createMockEnv({ url: 'https://m.youtube.com/watch?v=menuauto1' });
  env.loadScript(scriptCode);

  const bar = env.doc.getElementById('ytp-safari-watch-bar');
  const toggle = env.doc.getElementById('ytp-safari-menu-toggle');
  const pipBtn = env.doc.getElementById('ytp-safari-pip-btn');
  const speedBtn = env.doc.getElementById('ytp-safari-speed-btn');

  // Expand menu
  toggle.click();
  assert.equal(bar.classList.contains('is-collapsed'), false, 'menu should be expanded');

  // Advance 4s -> still expanded
  env.advanceTime(4000);
  assert.equal(bar.classList.contains('is-collapsed'), false, 'menu must stay expanded before 5s');

  // Interact with PiP button -> resets 5s timer
  pipBtn.click();
  env.advanceTime(4000);
  assert.equal(bar.classList.contains('is-collapsed'), false, 'interaction must reset 5s auto-collapse timer');

  // Advance remaining 1.1s -> auto-collapses
  env.advanceTime(1100);
  assert.equal(bar.classList.contains('is-collapsed'), true, 'menu must auto-collapse after 5s idle');
  assert.equal(bar.style.opacity, '0.45', 'auto-collapse must restore collapsed opacity');
  assert.equal(JSON.parse(env.localStorage.getItem('__ytp_safari_shield_v1') || '{}').menuCollapsed, true);

  // Expand and open control sheet -> must NOT collapse while sheet is open
  toggle.click();
  speedBtn.click();
  env.advanceTime(5100);
  assert.equal(bar.classList.contains('is-collapsed'), false, 'menu must NOT collapse while control sheet is open');

  // Close sheet -> collapses after next 5s cycle
  const backdrop = env.doc.getElementById('ytp-safari-sheet-backdrop');
  if (backdrop) backdrop.remove();
  env.advanceTime(5100);
  assert.equal(bar.classList.contains('is-collapsed'), true, 'menu must collapse after sheet closes and 5s elapse');

  // Reload with saved expanded state -> should also auto-collapse after 5s
  const env2 = createMockEnv({
    url: 'https://m.youtube.com/watch?v=menuauto2',
    localStorageInit: { __ytp_safari_shield_v1: JSON.stringify({ menuCollapsed: false, collapsedOpacity: 0.4 }) },
  });
  env2.loadScript(scriptCode);
  const bar2 = env2.doc.getElementById('ytp-safari-watch-bar');
  assert.equal(bar2.classList.contains('is-collapsed'), false, 'initially expanded from saved state');
  env2.advanceTime(5100);
  assert.equal(bar2.classList.contains('is-collapsed'), true, 'saved expanded bar must auto-collapse after 5s');
  assert.equal(bar2.style.opacity, '0.4', 'must apply saved collapsedOpacity after auto-collapse');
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
