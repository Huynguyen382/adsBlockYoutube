import { ALLOWED_UPDATE_PREFIX, DEFAULT_CFG, STORAGE_KEY } from './constants.js';

export const safe = (fn, fb) => { try { return fn(); } catch (e) { return fb; } };
export const safeAsync = async (fn, fb) => { try { return await fn(); } catch (e) { return fb; } };

export const compareVersions = (a, b) => {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
};

export let origFetch = null;
export const origParse = JSON.parse;

export const readJson = (k, fb) => safe(() => {
  const r = window.localStorage && window.localStorage.getItem(k);
  const p = r ? origParse.call(JSON, r) : null;
  return p && typeof p === 'object' ? p : fb;
}, fb);

export const writeJson = (k, v) => safe(() => {
  if (window.localStorage) window.localStorage.setItem(k, JSON.stringify(v));
});

export const clampSpeed = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(8, Math.max(0.25, n)) * 100) / 100 : 1;
};

export const formatSpeed = (v) => {
  const c = clampSpeed(v);
  return Number.isInteger(c) ? `${c}x` : `${c.toFixed(2).replace(/\.?0+$/, '')}x`;
};

export const extractRemoteVersion = (s) => {
  const m = typeof s === 'string' && s.slice(0, 1200).match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/);
  return m ? m[1] : null;
};

export const isSafeUpdateUrl = (u) => {
  if (typeof u !== 'string' || !u.startsWith(ALLOWED_UPDATE_PREFIX)) return false;
  return safe(() => {
    const parsed = new URL(u);
    const allowed = new URL(ALLOWED_UPDATE_PREFIX);
    return parsed.origin === allowed.origin && parsed.pathname.startsWith(allowed.pathname) && parsed.pathname.endsWith('.user.js');
  }, false);
};

export function findDescriptor(obj, prop) {
  let cur = obj;
  while (cur) {
    const desc = safe(() => Object.getOwnPropertyDescriptor(cur, prop), null);
    if (desc) return desc;
    cur = safe(() => Object.getPrototypeOf(cur), null);
  }
  return null;
}

export function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (k === 'on') Object.keys(v).forEach((ev) => node.addEventListener(ev, v[ev]));
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
  }
  if (children) children.forEach((c) => c && node.appendChild(c));
  return node;
}

export function patchProp(proto, prop, handlers) {
  return safe(() => {
    if (!proto) return null;
    const desc = findDescriptor(proto, prop);
    if (!desc) return null;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: Boolean(desc.enumerable),
      get() { return handlers.get ? handlers.get.call(this, desc.get) : (desc.get && desc.get.call(this)); },
      set(val) { return handlers.set ? handlers.set.call(this, val, desc.set, desc.get) : (desc.set && desc.set.call(this, val)); }
    });
    return desc;
  }, null);
}

export function patchMethod(obj, prop, wrap) {
  return safe(() => {
    if (!obj || typeof obj[prop] !== 'function') return null;
    const orig = obj[prop];
    obj[prop] = wrap(orig);
    return orig;
  }, null);
}

export const cfg = Object.assign({}, DEFAULT_CFG);
export const saveCfg = () => writeJson(STORAGE_KEY, cfg);

export let isIosDevice = false;
export let isSafari = false;

export function initHelpers() {
  origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  Object.assign(cfg, DEFAULT_CFG, readJson(STORAGE_KEY, null));
  cfg.speed = clampSpeed(cfg.speed);
  const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
  isIosDevice = /(?:iPhone|iPad|iPod)/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
  isSafari = !/Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|EdgA|OPR|OPiOS|Brave|Firefox|SamsungBrowser|Vivaldi/i.test(ua) &&
    (/Safari/i.test(ua) || (isIosDevice && /AppleWebKit/i.test(ua)));
}
