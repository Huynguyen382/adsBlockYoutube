import { cfg, findDescriptor, patchMethod, patchProp, safe } from '../core/helpers.js';
import { isInPipMode, isWatchOrShortsPath, st } from '../core/state.js';
import { getActiveVideo } from '../core/video.js';
import { isPipProtectedNow, isPipStreamLocked } from './pip-guard.js';

export const BG_GRACE_MS = 4000;

export function initSafariPatches({ getInternalDepth, shouldBlockJsPause, getFloatingPip }) {
  const oHid = findDescriptor(document, 'hidden');
  const oVis = findDescriptor(document, 'visibilityState');
  const oWHid = findDescriptor(document, 'webkitHidden');
  const oWVis = findDescriptor(document, 'webkitVisibilityState');
  const getRealHidden = () => safe(() => Boolean((oHid && oHid.get ? oHid.get.call(document) : oWHid && oWHid.get && oWHid.get.call(document))), false);
  const getRealVis = () => safe(() => (oVis && oVis.get ? oVis.get.call(document) : (oWVis && oWVis.get ? oWVis.get.call(document) : 'visible')), 'visible');
  st.getRealHidden = getRealHidden;

  const isBgPlayActiveNow = () => {
    if (!cfg.bgPlayEnabled) return false;
    const v = getActiveVideo(true);
    return Boolean(v && !v.ended && (isInPipMode(v) || !v.paused || (st.shouldBePlaying && Date.now() - st.lastVideoPauseAt < BG_GRACE_MS)));
  };

  const defineDocGetter = (prop, spoofed, realFn) => safe(() => Object.defineProperty(document, prop, {
    configurable: true, enumerable: true,
    get: () => { const real = realFn(); return real === spoofed ? real : (isBgPlayActiveNow() ? spoofed : real); }
  }));
  defineDocGetter('hidden', false, getRealHidden);
  defineDocGetter('webkitHidden', false, getRealHidden);
  defineDocGetter('visibilityState', 'visible', getRealVis);
  defineDocGetter('webkitVisibilityState', 'visible', getRealVis);
  patchMethod(document, 'hasFocus', (orig) => () => orig.call(document) || isBgPlayActiveNow());

  // Protect PiP presentation mode & stream properties
  if (typeof HTMLVideoElement !== 'undefined' && HTMLVideoElement.prototype) {
    ['disablePictureInPicture', 'disableRemotePlayback'].forEach((p) => safe(() => Object.defineProperty(HTMLVideoElement.prototype, p, { configurable: true, get: () => false, set: () => {} })));
    patchMethod(HTMLVideoElement.prototype, 'webkitSetPresentationMode', (orig) => function (mode) {
      if (!st.allowExitPip && cfg.bgPlayEnabled && mode !== 'picture-in-picture' && isPipProtectedNow(this)) return;
      return orig.call(this, mode);
    });
  }
  patchMethod(document, 'exitPictureInPicture', (orig) => function () {
    if (!st.allowExitPip && cfg.bgPlayEnabled && document.pictureInPictureElement && isPipProtectedNow(document.pictureInPictureElement)) return Promise.resolve();
    return orig.call(document);
  });

  if (typeof URL !== 'undefined') {
    patchMethod(URL, 'revokeObjectURL', (orig) => function (url) {
      if (st.protectedPipVideo && isPipProtectedNow(st.protectedPipVideo) && url && (url === st.protectedPipVideo.src || url === st.protectedPipVideo.currentSrc)) return;
      return orig.call(URL, url);
    });
  }

  const isFeedPath = () => !isWatchOrShortsPath();
  const mediaProto = typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype;
  if (mediaProto) {
    patchProp(mediaProto, 'src', {
      set(val, origSet) {
        if (this && this.tagName === 'VIDEO' && (isPipStreamLocked(this) || (isPipProtectedNow(this) && !val))) return;
        return origSet.call(this, val);
      }
    });
    patchProp(mediaProto, 'srcObject', {
      set(val, origSet) {
        if (this && this.tagName === 'VIDEO' && (isPipStreamLocked(this) || (isPipProtectedNow(this) && val === null))) return;
        return origSet.call(this, val);
      }
    });
    patchProp(mediaProto, 'muted', {
      set(val, origSet) {
        if (this && this.tagName === 'VIDEO' && val === true && !st.allowAdMute && isPipStreamLocked(this)) return;
        return origSet.call(this, val);
      }
    });
    patchProp(mediaProto, 'currentTime', {
      set(val, origSet, origGet) {
        if (this && this.tagName === 'VIDEO' && isPipStreamLocked(this) && Number(val) <= 0.5 && origGet.call(this) > 2) return;
        return origSet.call(this, val);
      }
    });
    st.origMediaPause = patchMethod(mediaProto, 'pause', (orig) => function () {
      if (this && this.tagName === 'VIDEO' && shouldBlockJsPause(this, Date.now())) return;
      return orig.apply(this, arguments);
    });
    patchMethod(mediaProto, 'play', (orig) => function () {
      if (cfg.bgPlayEnabled && this && this.tagName === 'VIDEO' && isFeedPath()) {
        const fp = getFloatingPip();
        if (fp && fp !== this) {
          const err = safe(() => new DOMException('Inline preview blocked while PiP is playing', 'NotAllowedError')) || Object.assign(new Error('Inline preview blocked'), { name: 'NotAllowedError' });
          return Promise.reject(err);
        }
      }
      return orig.apply(this, arguments);
    });
    patchMethod(mediaProto, 'load', (orig) => function () {
      if (this && this.tagName === 'VIDEO' && isPipProtectedNow(this)) return;
      return orig.apply(this, arguments);
    });
  }

  if (typeof Element !== 'undefined' && Element.prototype) {
    patchMethod(Element.prototype, 'removeAttribute', (orig) => function (n) {
      if (String(n || '').toLowerCase() === 'src' && this && this.tagName === 'VIDEO' && isPipProtectedNow(this)) return;
      return orig.call(this, n);
    });
    patchMethod(Element.prototype, 'setAttribute', (orig) => function (n, v) {
      if (String(n || '').toLowerCase() === 'src' && this && this.tagName === 'VIDEO' && (isPipStreamLocked(this) || (!v && isPipProtectedNow(this)))) return;
      return orig.call(this, n, v);
    });
  }

  // EventTarget wrapper (WeakMap stable wrappers + accurate { once: true } handling)
  const BLOCKED_WIN_DOC = new Set(['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze']);
  const BLOCKED_PIP = new Set(['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture']);
  const wrappedStore = new WeakMap();
  const lKey = (t, o, once) => `${t}|${(typeof o === 'boolean' ? o : Boolean(o && o.capture)) ? 1 : 0}|${once ? 1 : 0}`;
  const isHideDir = (t) => (t === 'visibilitychange' || t === 'webkitvisibilitychange') ? getRealHidden() : (t === 'pagehide' || t === 'freeze' || t === 'blur');

  function getWrapper(fn, t, o, once, make) {
    let map = wrappedStore.get(fn);
    if (!map) { map = new Map(); wrappedStore.set(fn, map); }
    const k = lKey(t, o, once);
    let w = map.get(k);
    if (!w) { w = make(); map.set(k, w); }
    return w;
  }

  if (typeof EventTarget !== 'undefined' && EventTarget.prototype) {
    const origRemove = EventTarget.prototype.removeEventListener;
    patchMethod(EventTarget.prototype, 'addEventListener', (orig) => function (type, fn, opts) {
      if (getInternalDepth() === 0 && typeof fn === 'function') {
        const isOnce = Boolean(opts && typeof opts === 'object' && opts.once);
        const passOpts = isOnce ? Object.assign({}, opts, { once: false }) : opts;

        if ((this === document || this === window) && (BLOCKED_WIN_DOC.has(type) || (this === window && type === 'blur'))) {
          const map = wrappedStore.get(fn);
          const altW = map && map.get(lKey(type, opts, !isOnce));
          if (altW && origRemove) origRemove.call(this, type, altW, passOpts);
          const w = getWrapper(fn, type, opts, isOnce, () => function wrappedVis(e) {
            if (isHideDir(type) && isBgPlayActiveNow()) return;
            if (isOnce && origRemove) origRemove.call(this, type, wrappedVis, passOpts);
            return fn.call(this, e);
          });
          return orig.call(this, type, w, passOpts);
        }
        if (BLOCKED_PIP.has(type)) {
          const map = wrappedStore.get(fn);
          const altW = map && map.get(lKey(type, opts, !isOnce));
          if (altW && origRemove) origRemove.call(this, type, altW, passOpts);
          const w = getWrapper(fn, type, opts, isOnce, () => function wrappedPip(e) {
            const t = (e && e.target) || this;
            const suppress = cfg.bgPlayEnabled && (type !== 'webkitpresentationmodechanged' || (t && (t.webkitPresentationMode === 'picture-in-picture' || isPipProtectedNow(t))));
            if (suppress) return;
            if (isOnce && origRemove) origRemove.call(this, type, wrappedPip, passOpts);
            return fn.call(this, e);
          });
          return orig.call(this, type, w, passOpts);
        }
      }
      return orig.call(this, type, fn, opts);
    });
    patchMethod(EventTarget.prototype, 'removeEventListener', (orig) => function (type, fn, opts) {
      const map = typeof fn === 'function' && wrappedStore.get(fn);
      if (map) {
        const w0 = map.get(lKey(type, opts, false));
        if (w0) orig.call(this, type, w0, opts);
        const w1 = map.get(lKey(type, opts, true));
        if (w1) orig.call(this, type, w1, opts);
      }
      return orig.call(this, type, fn, opts);
    });
  }

  // Walk full prototype chain so document.onvisibilitychange (on Document.prototype) is properly patched
  [[document, 'onvisibilitychange'], [document, 'onwebkitvisibilitychange'], [window, 'onpagehide'], [window, 'onblur'], [window, 'onfreeze']].forEach(([obj, prop]) => safe(() => {
    const desc = findDescriptor(obj, prop);
    if (!desc || !desc.set) return;
    let stored = desc.get ? safe(() => desc.get.call(obj), null) : null;
    const applyWrapped = (fn) => {
      stored = typeof fn === 'function' ? fn : null;
      desc.set.call(obj, stored ? function (e) { if (!(isHideDir((e && e.type) || prop.slice(2)) && isBgPlayActiveNow())) return stored.call(this, e); } : null);
    };
    if (typeof stored === 'function') applyWrapped(stored);
    Object.defineProperty(obj, prop, {
      configurable: true,
      get: () => stored,
      set: applyWrapped
    });
  }));

  return { getRealHidden, isBgPlayActiveNow };
}
