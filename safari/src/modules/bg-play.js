// --- 1. Background Play, PiP Protection, MediaSession & Resume Recovery ---
let internalDepth = 0;
function addInt(target, type, fn, opts) {
  if (!target || typeof target.addEventListener !== 'function') return;
  internalDepth++;
  try { target.addEventListener(type, fn, opts); } finally { internalDepth--; }
}

const ensureAudioSession = () => safe(() => { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; });
let lastBgAt = 0, lastFsExitAt = 0, lastPauseTapAt = 0, resumeAttempts = 0, intentionalMsPause = false, lastMode = 'inline';
let lastPauseIntentAt = 0, lastHiddenPipPauseAt = 0, lastResumeAttemptAt = 0, playInFlightSince = 0, lastPlayTryAt = 0;
let bgWatchdogIds = [], resumeTimerIds = [];
const clearBgWatchdog = () => { bgWatchdogIds.forEach((id) => clearTimeout(id)); bgWatchdogIds = []; };
const clearResumeTimers = () => { resumeTimerIds.forEach((id) => clearTimeout(id)); resumeTimerIds = []; };

// Wrap navigator.mediaSession.setActionHandler so YouTube can never overwrite our intentional pause tracking
const origSetActionHandler = safe(() => (navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function')
  ? navigator.mediaSession.setActionHandler.bind(navigator.mediaSession)
  : null, null);
if (origSetActionHandler && navigator.mediaSession) {
  patchMethod(navigator.mediaSession, 'setActionHandler', (orig) => function (action, handler) {
    if (action === 'pause') {
      if (typeof handler === 'function') {
        const wrappedPause = function () {
          intentionalMsPause = true;
          st.shouldBePlaying = false;
          lastPauseIntentAt = Date.now();
          clearResumeTimers(); clearBgWatchdog();
          return handler.apply(this, arguments);
        };
        return orig.call(this, action, wrappedPause);
      }
      if (cfg.bgPlayEnabled) {
        return orig.call(this, action, function () {
          intentionalMsPause = true;
          st.shouldBePlaying = false;
          lastPauseIntentAt = Date.now();
          clearResumeTimers(); clearBgWatchdog();
          forcePauseVideo(getActiveVideo(true));
        });
      }
    }
    if (action === 'play') {
      if (typeof handler === 'function') {
        const wrappedPlay = function () {
          intentionalMsPause = false;
          st.shouldBePlaying = true;
          ensureAudioSession();
          return handler.apply(this, arguments);
        };
        return orig.call(this, action, wrappedPlay);
      }
      if (cfg.bgPlayEnabled) {
        return orig.call(this, action, function () {
          intentionalMsPause = false;
          st.shouldBePlaying = true;
          ensureAudioSession();
          const v = getActiveVideo(true);
          if (v) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
        });
      }
    }
    return orig.call(this, action, handler);
  });
}

function setupMediaSession() {
  const ms = navigator.mediaSession;
  if (!ms || typeof ms.setActionHandler !== 'function') return;
  const setH = (a, fn) => safe(() => ms.setActionHandler(a, fn));
  setH('play', () => {
    const v = getActiveVideo(true);
    if (v) { st.shouldBePlaying = true; intentionalMsPause = false; ensureAudioSession(); const p = v.play(); if (p && p.catch) p.catch(() => {}); }
  });
  setH('pause', () => {
    intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now();
    clearResumeTimers(); clearBgWatchdog();
    forcePauseVideo(getActiveVideo(true));
  });
  setH('seekbackward', (d) => { const v = getActiveVideo(true); if (v) v.currentTime = Math.max(0, v.currentTime - ((d && d.seekOffset) || 10)); });
  setH('seekforward', (d) => { const v = getActiveVideo(true); if (v && Number.isFinite(v.duration) && v.duration > 0) v.currentTime = Math.min(v.duration, v.currentTime + ((d && d.seekOffset) || 10)); });
}

st.markIntentionalStop = () => { intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now(); clearResumeTimers(); clearBgWatchdog(); };

let tryPlaySync = () => {};
let safeResumeVideo = () => {};
let shouldResumeNativePause = () => false;
let isUserPause = () => false;
let onUnifiedTap = null;
let onSafariDocPlay = null;

function handlePipEnter(v, e) {
  if (!v || v.tagName !== 'VIDEO') return;
  st.activeVideoRef = v;
  if (!v.paused && !v.ended) st.shouldBePlaying = true;
  st.pipReleasedAt = 0;
  st.lastPipTransitionTime = Date.now();
  st.protectedPipVideo = v;
  if (!st.protectedWatchVideoId) {
    st.protectedWatchVideoId = getWatchVideoId();
    st.protectedWatchIsShorts = /^\/shorts/.test(window.location.pathname || '');
  }
  if (v.classList) v.classList.add('ytp-safari-pip-video');
  ensureAudioSession();
  setupMediaSession();
  if (!v.paused && !v.ended) safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
  syncPipHomeOverlayClass();
  if (cfg.bgPlayEnabled && e && e.stopImmediatePropagation) e.stopImmediatePropagation();
}

function handlePipLeave(v, prev) {
  if (!v || v.tagName !== 'VIDEO') return;
  if (st.getRealHidden()) {
    const now = Date.now();
    if (cfg.bgPlayEnabled && !v.ended && !isUserPause(now) && (st.shouldBePlaying || now - lastHiddenPipPauseAt < 1500)) {
      st.shouldBePlaying = true;
      lastBgAt = now;
      ensureAudioSession();
      safe(() => { if (navigator.mediaSession && navigator.mediaSession.playbackState !== 'playing') navigator.mediaSession.playbackState = 'playing'; });
      if (v.paused) safeResumeVideo(v, [160, 500, 1100], true);
    }
    return;
  }
  const wasPipNonWatch = (prev === 'picture-in-picture' || v === st.protectedPipVideo) && !isWatchOrShortsPath() &&
    Boolean(st.protectedWatchVideoId) && (Date.now() - st.lastHomePipNavTime > (prev === 'picture-in-picture' ? 250 : 800));
  if (wasPipNonWatch) {
    if (!v.paused && !v.ended) {
      st.lastPipExitRestoreTime = Date.now(); st.shouldBePlaying = true;
      restoreWatchPageFromPip(st.protectedWatchVideoId, Math.floor(v.currentTime || 0), st.protectedWatchIsShorts);
      safeResumeVideo(v, [80, 260, 520]);
    } else if (v === st.protectedPipVideo) {
      releasePipProtection(false);
    }
  } else if (v === st.protectedPipVideo && Date.now() - st.lastHomePipNavTime > 1200) {
    releasePipProtection(false);
  }
}

function handlePresentationModeChange(v, e) {
  if (!v || v.tagName !== 'VIDEO') return;
  const mode = v.webkitPresentationMode || 'inline', prev = videoPrevMode.get(v) || lastMode || 'inline';
  if (prev === mode && mode !== 'picture-in-picture') return;
  videoPrevMode.set(v, mode); lastMode = mode;
  if (mode === 'picture-in-picture') {
    handlePipEnter(v, e);
  } else if (mode === 'inline' && prev === 'fullscreen') {
    lastFsExitAt = Date.now();
    if (st.shouldBePlaying) safeResumeVideo(v, [60, 220, 480]);
  } else if (mode === 'inline' || mode === 'fullscreen') {
    handlePipLeave(v, prev);
  }
}

if (isSafari) {
  ensureAudioSession();

  const oHid = findDescriptor(document, 'hidden');
  const oVis = findDescriptor(document, 'visibilityState');
  const oWHid = findDescriptor(document, 'webkitHidden');
  const oWVis = findDescriptor(document, 'webkitVisibilityState');
  const getRealHidden = () => safe(() => Boolean((oHid && oHid.get ? oHid.get.call(document) : oWHid && oWHid.get && oWHid.get.call(document))), false);
  const getRealVis = () => safe(() => (oVis && oVis.get ? oVis.get.call(document) : (oWVis && oWVis.get ? oWVis.get.call(document) : 'visible')), 'visible');
  st.getRealHidden = getRealHidden;

  const BG_GRACE_MS = 4000;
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
        if (this && this.tagName === 'VIDEO' && val === true && !st.allowAdMute && (isPipStreamLocked(this) || (isPipProtectedNow(this) && getRealHidden()))) return;
        return origSet.call(this, val);
      }
    });
    patchProp(mediaProto, 'currentTime', {
      set(val, origSet, origGet) {
        if (this && this.tagName === 'VIDEO' && isPipStreamLocked(this) && Number(val) <= 0.5 && origGet.call(this) > 2) return;
        return origSet.call(this, val);
      }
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
      if (internalDepth === 0 && typeof fn === 'function') {
        const isOnce = Boolean(opts && typeof opts === 'object' && opts.once);
        const passOpts = isOnce ? Object.assign({}, opts, { once: false }) : opts;

        if ((this === document || this === window) && (BLOCKED_WIN_DOC.has(type) || (this === window && type === 'blur'))) {
          const w = getWrapper(fn, type, opts, isOnce, () => function wrappedVis(e) {
            if (isHideDir(type) && isBgPlayActiveNow()) return;
            if (isOnce && origRemove) origRemove.call(this, type, wrappedVis, passOpts);
            return fn.call(this, e);
          });
          return orig.call(this, type, w, passOpts);
        }
        if (BLOCKED_PIP.has(type)) {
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
    let stored = null;
    Object.defineProperty(obj, prop, {
      configurable: true,
      get: () => stored,
      set: (fn) => {
        stored = typeof fn === 'function' ? fn : null;
        desc.set.call(obj, stored ? function (e) { if (!(isHideDir((e && e.type) || prop.slice(2)) && isBgPlayActiveNow())) return stored.call(this, e); } : null);
      }
    });
  }));

  // Background / Pause / PiP transition tracking
  const PLAY_BTN_SEL = '.ytp-play-button, .player-control-play-pause-icon, .icon-button[aria-label], button[aria-label], [role="button"][aria-label]';

  function isShortsSurfaceTap(target) {
    if (!/^\/shorts/.test((window.location && window.location.pathname) || '') || !target || typeof target.closest !== 'function') return false;
    if (target.closest('button, a, input, [role="button"], [role="slider"], #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop, #ytp-safari-sleep-backdrop')) return false;
    return target.tagName === 'VIDEO' || Boolean(target.closest('ytm-shorts-player, #shorts-player, ytm-reel-video-renderer, .reel-video-in-sequence'));
  }

  function isPlayPauseBtn(target, allowShortsSurface) {
    if (allowShortsSurface !== false && isShortsSurfaceTap(target)) return true;
    const btn = target && typeof target.closest === 'function' && target.closest(PLAY_BTN_SEL);
    if (!btn) return false;
    if (btn.classList && (btn.classList.contains('ytp-play-button') || btn.classList.contains('player-control-play-pause-icon'))) return true;
    const lbl = String((btn.getAttribute && btn.getAttribute('aria-label')) || '').toLowerCase();
    return !/full\s*screen|toàn màn hình|miniplayer|thu nhỏ|pip/.test(lbl) && /\bpause\b|tạm dừng|dừng phát|\bplay(?:\s+video|\s*\(k\))?\b|phát video/.test(lbl);
  }

  function isPauseTap(target, allowShortsSurface) {
    if (!isPlayPauseBtn(target, allowShortsSurface)) return false;
    const v = getActiveVideo(true);
    if (v && !v.paused && !v.ended) return true;
    if (v && v.paused && !v.ended) return false;
    const btn = target && typeof target.closest === 'function' && target.closest(PLAY_BTN_SEL);
    return /\bpause\b|tạm dừng|dừng phát/.test(String((btn && btn.getAttribute && btn.getAttribute('aria-label')) || '').toLowerCase());
  }

  isUserPause = (now) => intentionalMsPause || now - lastPauseTapAt < 750;
  const isFeedPath = () => !isWatchOrShortsPath();
  const getFloatingPip = () => {
    const p = safe(() => document.pictureInPictureElement);
    if (p && p.tagName === 'VIDEO') return p;
    if (st.protectedPipVideo && st.protectedPipVideo.isConnected && !st.protectedPipVideo.paused && isPipProtectedNow(st.protectedPipVideo)) return st.protectedPipVideo;
    const all = document.querySelectorAll('video');
    for (let i = 0; i < all.length; i++) if (all[i].webkitPresentationMode === 'picture-in-picture') return all[i];
    return null;
  };

  function stopFloatingPipForNewVideo(v) {
    releasePipProtection(true);
    if (!v) return;
    st.shouldBePlaying = false; lastPauseTapAt = Date.now();
    forcePauseVideo(v); exitVideoPip(v);
  }

  // Unified tap/click handler (wired to single global window listener below so isPauseTap runs at most once)
  onUnifiedTap = (t, e) => {
    ensureAudioSession();
    const tg = e && e.target;
    const v = getActiveVideo(true);
    const now = Date.now();
    const skipRedundantPauseCheck = t === 'click' && now - lastPauseTapAt < 350;
    if (!skipRedundantPauseCheck && !(v && v.paused && !v.ended) && isPauseTap(tg, t === 'click')) {
      lastPauseTapAt = now;
      lastPauseIntentAt = now;
    }
    if (t === 'click') {
      if (!isWatchOrShortsPath()) {
        if (tg && typeof tg.closest === 'function') {
          // Do NOT kill PiP when tapping 3-dot menus, channel links, or action buttons
          if (tg.closest('button, ytm-menu-renderer, ytm-menu-item-renderer, [role="menu"], [role="menuitem"], .media-item-menu, a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]')) return;
          const hit = tg.closest('a[href*="/watch"], a[href*="/shorts"], a[href*="/live/"]');
          if (hit) {
            const fp = getFloatingPip();
            if (fp) stopFloatingPipForNewVideo(fp); else if (st.protectedPipVideo) releasePipProtection(true);
          }
        }
      } else if (isRecoveryArmed() && !recoveryRunning && tg && typeof tg.closest === 'function' && tg.closest('#player-container-id, #player, #movie_player, #shorts-player, ytm-shorts-player, ytm-reel-video-renderer, .reel-video-in-sequence, .html5-video-player, .player-controls-content')) {
        if (v && v.paused && !v.ended && isPlayPauseBtn(tg, true)) scheduleResumeRecovery(v);
      }
    }
  };

  addInt(window, 'keydown', (e) => {
    const k = e && e.key;
    if (k !== ' ' && k !== 'k' && k !== 'K' && k !== 'MediaPlayPause') return;
    const tg = e && e.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    lastPauseTapAt = Date.now();
    lastPauseIntentAt = Date.now();
  }, true);

  const isHiddenPipVideo = (v) => Boolean(getRealHidden() && (isInPipMode(v) || v === st.protectedPipVideo));
  const shouldBlockJsPause = (v, now) => Boolean(cfg.bgPlayEnabled && v && !v.ended && st.shouldBePlaying && !isUserPause(now) &&
    (v === getActiveVideo(true) || v === st.protectedPipVideo) &&
    (now - lastBgAt < 4500 || now - lastFsExitAt < 1200 || now - st.lastPipTransitionTime < 1200 || now - st.lastPipExitRestoreTime < 1200 || isPipStreamLocked(v) || isHiddenPipVideo(v)));
  shouldResumeNativePause = (v, now) => Boolean(cfg.bgPlayEnabled && v && !v.ended && st.shouldBePlaying && !isUserPause(now) && (!isInPipMode(v) || getRealHidden()) &&
    (v === getActiveVideo(true) || v === st.protectedPipVideo) &&
    (now - lastBgAt < 4500 || now - lastFsExitAt < 1200 || now - st.lastPipExitRestoreTime < 1200 || isHiddenPipVideo(v)));

  if (mediaProto) {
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

  addInt(window, 'navigate', (e) => { if (e && e.detail && e.detail.href === '/') st.lastHomeNavigateEventTime = Date.now(); }, true);

  tryPlaySync = (v, bypassThrottle) => {
    const now = Date.now();
    if (!cfg.bgPlayEnabled || !v || !v.paused || v.ended || !st.shouldBePlaying || isUserPause(now)) return;
    if (!bypassThrottle && ((playInFlightSince && now - playInFlightSince < 600) || now - lastPlayTryAt < 140)) return;
    lastPlayTryAt = now;
    ensureAudioSession();
    safe(() => { if (navigator.mediaSession && navigator.mediaSession.playbackState !== 'playing') navigator.mediaSession.playbackState = 'playing'; });
    safe(() => {
      const p = v.play();
      if (p && typeof p.then === 'function') {
        if (v.paused) playInFlightSince = now;
        p.then(
          () => { playInFlightSince = 0; },
          (err) => {
            playInFlightSince = 0;
            if (err && err.name === 'AbortError') return;
            if (!getRealHidden() && !isInPipMode(v) && st.shouldBePlaying && !isUserPause(Date.now()) && v.paused) {
              safe(() => { const mp = getMoviePlayer(); if (mp && mp.playVideo) mp.playVideo(); });
            }
          }
        );
      }
    });
  };

  safeResumeVideo = (v, delays, bypassThrottle) => {
    clearResumeTimers();
    if (!v || v.ended || !st.shouldBePlaying) return;
    tryPlaySync(v, bypassThrottle);
    resumeTimerIds = delays.map((ms) => setTimeout(() => {
      if (!cfg.bgPlayEnabled || !v || !v.paused || v.ended || !st.shouldBePlaying || isUserPause(Date.now())) {
        clearResumeTimers();
        return;
      }
      tryPlaySync(v);
    }, ms));
  };

  // Post-lock Resume Recovery v3 (3-minute window, resets on route change, preserves playlist params)
  let hiddenSince = 0, pausedAtHide = false, recoveryArmedUntil = 0, recoveryRunning = false;
  st.resetRecovery = () => { recoveryArmedUntil = 0; };
  const isRecoveryArmed = () => recoveryArmedUntil > Date.now() && isWatchOrShortsPath();
  const isHealthy = (v, t0) => Boolean(v && !v.paused && !v.ended && (v.readyState || 0) >= 2 && (Number(v.currentTime) || 0) > t0 + 0.15);

  function scheduleResumeRecovery(v) {
    if (!v || recoveryRunning || !isRecoveryArmed()) return;
    recoveryRunning = true;
    const reqAt = Date.now(), t0 = Number(v.currentTime) || 0, vid = getWatchVideoId();
    const done = (ok) => { recoveryRunning = false; if (ok) recoveryArmedUntil = 0; };
    const aborted = () => lastPauseIntentAt > reqAt || v !== getActiveVideo(true);
    const doReload = (cur, reloaded) => {
      if (isHealthy(cur, reloaded ? 0 : t0) || (cur && !cur.paused && (cur.readyState || 0) >= 2)) return done(true);
      if (aborted() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return done(false);
      done(false); recoveryArmedUntil = 0;
      const isShort = /^\/shorts/.test(window.location.pathname || '');
      if (vid) {
        showToast('⟳ Đang khôi phục video sau khi khóa máy...', 4000);
        const t = Math.floor(t0);
        const url = safe(() => {
          const u = new URL(window.location.href);
          if (isShort) return `/shorts/${encodeURIComponent(vid)}`;
          if (!u.searchParams.get('v')) u.searchParams.set('v', vid);
          if (t > 1) u.searchParams.set('t', `${t}s`);
          return `${u.pathname}${u.search}${u.hash}`;
        }, isShort ? `/shorts/${encodeURIComponent(vid)}` : `/watch?v=${encodeURIComponent(vid)}${t > 1 ? `&t=${t}s` : ''}`);
        safe(() => { if (typeof window.location.replace === 'function') window.location.replace(url); else window.location.assign(url); });
      }
    };
    setTimeout(() => {
      if (isHealthy(v, t0)) return done(true);
      if (aborted()) return done(false);
      st.shouldBePlaying = true; lastPauseTapAt = 0; ensureAudioSession();
      const mp = getMoviePlayer();
      safe(() => mp && mp.seekTo && mp.seekTo(t0, true));
      safe(() => mp && mp.playVideo && mp.playVideo());
      safe(() => { const p = v.play(); if (p && p.catch) p.catch(() => {}); });
      setTimeout(() => {
        if (isHealthy(v, t0)) return done(true);
        if (aborted()) return done(false);
        let reloaded = false;
        if (!/^\/shorts/.test(window.location.pathname || '')) {
          safe(() => { const mp2 = getMoviePlayer(); if (mp2 && vid && mp2.loadVideoById) { mp2.loadVideoById(vid, Math.floor(t0)); reloaded = true; } });
        }
        setTimeout(() => {
          const cur = getActiveVideo(true) || v;
          if (isHealthy(cur, reloaded ? 0 : t0) || (cur && !cur.paused && (cur.readyState || 0) >= 2)) return done(true);
          if (aborted()) return done(false);
          if (cur && !cur.paused && cur.networkState === 2) { setTimeout(() => doReload(getActiveVideo(true) || cur, reloaded), 2500); return; }
          doReload(cur, reloaded);
        }, 2600);
      }, 1400);
    }, 600);
  }

  onSafariDocPlay = (t) => {
    if (cfg.bgPlayEnabled) {
      const fp = getFloatingPip();
      if (fp && fp !== t) {
        if (isFeedPath()) forcePauseVideo(t);
        else stopFloatingPipForNewVideo(fp);
      }
    }
    if (isRecoveryArmed() && t === getActiveVideo(true)) scheduleResumeRecovery(t);
  };

  let lastWakeHandledAt = 0;
  const WAKE_EVENTS = new Set(['visibilitychange', 'webkitvisibilitychange', 'pageshow', 'focus', 'resume']);
  const onBgEvent = (e) => {
    if ((e.type === 'blur' || e.type === 'focus') && e.target && e.target !== window && e.target !== document) return;
    const hiddenNow = getRealHidden(), v = getActiveVideo(true);
    if (hiddenNow || e.type === 'pagehide' || e.type === 'freeze') {
      if (!hiddenSince) { hiddenSince = Date.now(); pausedAtHide = Boolean(v && v.paused && !v.ended && !isInPipMode(v)); }
    } else if (WAKE_EVENTS.has(e.type) && hiddenSince) {
      const away = Date.now() - hiddenSince; hiddenSince = 0;
      if ((pausedAtHide || Boolean(v && v.paused && !v.ended && !isInPipMode(v))) && away >= 15000) recoveryArmedUntil = Date.now() + 3 * 60 * 1000;
      pausedAtHide = false;
    }
    if (!hiddenNow && WAKE_EVENTS.has(e.type)) {
      const now = Date.now();
      if (now - lastWakeHandledAt < 80) return;
      lastWakeHandledAt = now;
      clearBgWatchdog();
      clearResumeTimers();
      if (st.protectedPipVideo && !isInPipMode(st.protectedPipVideo) && now - st.lastHomePipNavTime > 5000 &&
        (st.protectedPipVideo.paused || st.protectedPipVideo.ended || isWatchOrShortsPath())) {
        releasePipProtection(false);
      }
      if (v && v.paused && !isInPipMode(v) && now - st.lastVideoPauseAt > BG_GRACE_MS) { st.shouldBePlaying = false; resumeAttempts = 0; intentionalMsPause = false; }
      const h = document.getElementById('ytp-safari-swipe-hint');
      if (h) { h.style.display = 'none'; h.style.opacity = '0'; }
      checkSleepTick(v);
      if ((v && !v.paused && !v.ended) || isWatchOrShortsPath()) {
        claimActiveYouTubeTab('wake');
      }
      return;
    }
    if (!cfg.bgPlayEnabled || !isBgPlayActiveNow()) return;
    if (e.type === 'blur' && !hiddenNow) return;
    if (e.type === 'pagehide' || e.type === 'freeze' || hiddenNow) {
      const now = Date.now();
      if (now - lastBgAt < 250) {
        if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
        return;
      }
      if (now - lastBgAt > 5000) resumeAttempts = 0;
      lastBgAt = now; ensureAudioSession();
      safe(() => { if (navigator.mediaSession && navigator.mediaSession.playbackState !== 'playing') navigator.mediaSession.playbackState = 'playing'; });
      if (v && st.shouldBePlaying && !v.ended) {
        if (v.paused) tryPlaySync(v);
        clearBgWatchdog();
        bgWatchdogIds = [250, 750, 1500].map((ms) => setTimeout(() => {
          if (!cfg.bgPlayEnabled || !st.shouldBePlaying || !v || v.ended || isUserPause(Date.now())) { clearBgWatchdog(); return; }
          if (v.paused && (!isInPipMode(v) || getRealHidden())) tryPlaySync(v);
        }, ms));
      }
    }
    if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
  };
  // Attach each event to its canonical target only (eliminates 2x-4x duplicate firings)
  ['visibilitychange', 'webkitvisibilitychange'].forEach((t) => addInt(document, t, onBgEvent, true));
  ['pagehide', 'pageshow', 'freeze', 'resume', 'blur', 'focus'].forEach((t) => addInt(window, t, onBgEvent, true));

  const onFsChange = () => {
    syncBannerLockClass();
    if (!(document.fullscreenElement || document.webkitFullscreenElement)) {
      lastFsExitAt = Date.now();
      const v = getActiveVideo(true);
      if (v && st.shouldBePlaying) safeResumeVideo(v, [60, 250]);
    }
  };
  addInt(document, 'fullscreenchange', onFsChange, true);
  addInt(document, 'webkitfullscreenchange', onFsChange, true);
}

// Listen to both WebKit PiP and Standard PiP events unconditionally so protectedPipVideo never gets stuck
addInt(document, 'webkitpresentationmodechanged', (e) => {
  if (e && e.target && e.target.tagName === 'VIDEO') handlePresentationModeChange(e.target, e);
}, true);
addInt(document, 'enterpictureinpicture', (e) => {
  const v = e && e.target;
  if (v && v.tagName === 'VIDEO') {
    videoPrevMode.set(v, 'picture-in-picture'); lastMode = 'picture-in-picture';
    handlePipEnter(v, e);
  }
}, true);
addInt(document, 'leavepictureinpicture', (e) => {
  const v = e && e.target;
  if (v && v.tagName === 'VIDEO') {
    const prev = videoPrevMode.get(v) || 'picture-in-picture';
    videoPrevMode.set(v, 'inline'); lastMode = 'inline';
    handlePipLeave(v, prev);
  }
}, true);

// Single consolidated global capture for late-mounted <video>, #movie_player, PiP conflict & recovery
['play', 'loadedmetadata'].forEach((ev) => addInt(document, ev, (e) => {
  const t = e && e.target;
  if (!t || t.tagName !== 'VIDEO') return;
  st.activeVideoRef = t;
  if (!hookedVideos.has(t)) hookVideo(t);
  bindAdPlayerObserver();
  if (ev === 'play' && onSafariDocPlay) onSafariDocPlay(t);
}, true));

// Single consolidated global tap/click listener (menu detection on click only + Safari pause/PiP/recovery)
const MENU_TAP_SEL = '[role="menuitem"], [role="option"], .ytm-menu-item, .ytp-menuitem, ytm-menu-item-renderer, ytm-bottom-sheet-renderer, .bottom-sheet-container, .ytp-settings-menu';
const TAP_EV = typeof PointerEvent !== 'undefined' ? 'pointerdown' : 'touchstart';
[TAP_EV, 'click'].forEach((ev) => addInt(window, ev, (e) => {
  if (ev === 'click') {
    const tg = e && e.target;
    if (tg && typeof tg.closest === 'function' && tg.closest(MENU_TAP_SEL)) st.lastMenuTapAt = Date.now();
  }
  if (onUnifiedTap) onUnifiedTap(ev, e);
}, true));

// Unified video hook (works on Safari & non-Safari alike)
function hookVideo(v) {
  if (!v || hookedVideos.has(v)) return;
  hookedVideos.add(v);
  safe(() => {
    v.removeAttribute('disablepictureinpicture');
    v.removeAttribute('disableremoteplayback');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.playsInline = true;
  });
  if (!v.paused && !v.ended) { st.shouldBePlaying = true; st.activeVideoRef = v; }

  const syncRate = () => {
    if (st.fallbackAdActive) return;
    if (Math.abs(v.playbackRate - cfg.speed) > 0.01) {
      st.lastScriptRateSetAt = Date.now();
      safe(() => { v.preservesPitch = true; v.webkitPreservesPitch = true; v.playbackRate = cfg.speed; });
    }
  };

  addInt(v, 'loadedmetadata', () => { st.lastVideoLoadAt = Date.now(); st.activeVideoRef = v; syncRate(); runFallbackAdSkipper(); });
  addInt(v, 'play', () => {
    st.activeVideoRef = v;
    playInFlightSince = 0;
    intentionalMsPause = false; st.shouldBePlaying = true;
    clearResumeTimers();
    clearBgWatchdog();
    ensureAudioSession(); syncRate(); runFallbackAdSkipper();
    if (!st.getRealHidden()) {
      resumeAttempts = 0;
      claimActiveYouTubeTab('play');
      setupMediaSession();
    }
    safe(() => { if (navigator.mediaSession && navigator.mediaSession.playbackState !== 'playing') navigator.mediaSession.playbackState = 'playing'; });
  });
  addInt(v, 'playing', () => {
    st.activeVideoRef = v;
    playInFlightSince = 0;
    intentionalMsPause = false; st.shouldBePlaying = true;
    clearResumeTimers();
    clearBgWatchdog();
    if (!st.getRealHidden() || Date.now() - lastResumeAttemptAt > 1500) resumeAttempts = 0;
    ensureAudioSession();
    runFallbackAdSkipper();
  });
  addInt(v, 'ended', () => {
    st.shouldBePlaying = false;
    clearResumeTimers();
    clearBgWatchdog();
    if (v === st.protectedPipVideo && !isWatchOrShortsPath()) {
      setTimeout(() => { if (v === st.protectedPipVideo && v.ended && !isInPipMode(v)) releasePipProtection(false); else syncPipHomeOverlayClass(); }, 1200);
    }
  });
  addInt(v, 'timeupdate', () => {
    if (resumeAttempts > 0 && !v.paused && Date.now() - lastResumeAttemptAt > 2000) resumeAttempts = 0;
    if (st.sleepEndAt > 0 && Date.now() >= st.sleepEndAt) triggerSleepStop(v);
    runFallbackAdSkipper();
  });

  let lastRateSyncAt = 0, rateSyncBurst = 0;
  const enforceSavedRate = (now) => {
    if (now - lastRateSyncAt < 250) return;
    if (now - lastRateSyncAt > 3000) rateSyncBurst = 0;
    if (rateSyncBurst >= 5) return;
    lastRateSyncAt = now; rateSyncBurst++;
    syncRate();
  };
  addInt(v, 'ratechange', () => {
    if (st.fallbackAdActive) return;
    const now = Date.now();
    if (cfg.speed > 2 && Math.abs(v.playbackRate - cfg.speed) > 0.01 && v.playbackRate <= 2) {
      enforceSavedRate(now);
    } else if (cfg.speed <= 2 && now - st.lastScriptRateSetAt > 500 && v.playbackRate >= 0.25 && v.playbackRate <= 2 && Math.abs(v.playbackRate - cfg.speed) > 0.01) {
      if (now - st.lastVideoLoadAt > 2500 && now - st.lastMenuTapAt < 2000) {
        // User intentionally changed speed via YouTube's native menu
        cfg.speed = clampSpeed(v.playbackRate);
        saveCfg();
        const pill = document.getElementById('ytp-safari-speed-btn');
        if (pill) pill.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
        if (typeof syncWatchBarState === 'function') syncWatchBarState();
      } else {
        // Non-menu playbackRate reset (video switch, quality/buffer recovery, unflagged ad) -> restore saved speed
        enforceSavedRate(now);
      }
    }
  });

  if (isSafari) {
    addInt(v, 'webkitendfullscreen', () => { lastFsExitAt = Date.now(); if (st.shouldBePlaying) safeResumeVideo(v, [60, 220, 480]); }, true);
    addInt(v, 'pause', (e) => {
      const now = Date.now();
      st.lastVideoPauseAt = now;
      if (!cfg.bgPlayEnabled || v.ended) { st.shouldBePlaying = false; clearResumeTimers(); return; }
      if (intentionalMsPause) { intentionalMsPause = false; st.shouldBePlaying = false; clearResumeTimers(); clearBgWatchdog(); return; }
      if (isUserPause(now)) { st.shouldBePlaying = false; clearResumeTimers(); clearBgWatchdog(); return; }
      if (now - lastResumeAttemptAt > 5000) resumeAttempts = 0;
      if (shouldResumeNativePause(v, now) && resumeAttempts < 4) {
        const wasHiddenPip = Boolean(st.getRealHidden() && (isInPipMode(v) || v === st.protectedPipVideo));
        if (wasHiddenPip) {
          lastHiddenPipPauseAt = now;
          lastBgAt = now;
        }
        resumeAttempts++;
        lastResumeAttemptAt = now;
        if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
        safeResumeVideo(v, wasHiddenPip ? [200, 600, 1200] : [120, 350, 800, 1500]);
      } else {
        st.shouldBePlaying = false;
        clearResumeTimers();
        clearBgWatchdog();
      }
    }, true);
  }
  syncRate();
}
