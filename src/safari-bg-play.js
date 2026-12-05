(function () {
  'use strict';

  function isSafariBrowser(userAgent, vendor) {
    const ua = String(userAgent || '');
    if (!ua) return false;

    const nonSafariTokens = /Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|EdgA|OPR|OPiOS|Brave|Firefox|SamsungBrowser|Vivaldi|YaBrowser|UCBrowser/i;
    if (nonSafariTokens.test(ua)) return false;

    const hasSafariToken = /Safari/i.test(ua) || (/(?:iPhone|iPad|iPod)/i.test(ua) && /AppleWebKit/i.test(ua));
    if (!hasSafariToken) return false;

    if (typeof vendor === 'string' && vendor.length > 0 && !/Apple/i.test(vendor)) {
      return false;
    }

    return true;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { isSafariBrowser };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const nav = window.navigator || {};
  if (!isSafariBrowser(nav.userAgent, nav.vendor)) {
    return;
  }

  const CFG_KEY = '__ytp_ext_cfg';
  let enabled = true;

  try {
    const raw = window.localStorage?.getItem(CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof parsed.safariBgPlay === 'boolean') {
        enabled = parsed.safariBgPlay;
      }
    }
  } catch (err) {
    // Ignore storage access restrictions
  }

  window.addEventListener('ytp-ext-config-update', (event) => {
    const detail = event && event.detail;
    if (detail && typeof detail.safariBgPlay === 'boolean') {
      enabled = detail.safariBgPlay;
    }
  });

  // Preserve original getters so toggling off or detecting real screen-lock stays accurate
  const docProto = typeof Document !== 'undefined' ? Document.prototype : Object.getPrototypeOf(document);
  const origHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'hidden') || Object.getOwnPropertyDescriptor(document, 'hidden');
  const origVisStateDesc = Object.getOwnPropertyDescriptor(docProto, 'visibilityState') || Object.getOwnPropertyDescriptor(document, 'visibilityState');
  const origWebkitHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'webkitHidden') || Object.getOwnPropertyDescriptor(document, 'webkitHidden');
  const origWebkitVisDesc = Object.getOwnPropertyDescriptor(docProto, 'webkitVisibilityState') || Object.getOwnPropertyDescriptor(document, 'webkitVisibilityState');

  function getRealHidden() {
    try {
      if (origHiddenDesc && typeof origHiddenDesc.get === 'function') {
        return Boolean(origHiddenDesc.get.call(document));
      }
      if (origWebkitHiddenDesc && typeof origWebkitHiddenDesc.get === 'function') {
        return Boolean(origWebkitHiddenDesc.get.call(document));
      }
    } catch (err) {
      // Ignore
    }
    return false;
  }

  function getRealVisibilityState() {
    try {
      if (origVisStateDesc && typeof origVisStateDesc.get === 'function') {
        return origVisStateDesc.get.call(document);
      }
      if (origWebkitVisDesc && typeof origWebkitVisDesc.get === 'function') {
        return origWebkitVisDesc.get.call(document);
      }
    } catch (err) {
      // Ignore
    }
    return 'visible';
  }

  function defineDocGetter(prop, spoofedValue, realGetter) {
    try {
      Object.defineProperty(document, prop, {
        configurable: true,
        enumerable: true,
        get() {
          return enabled ? spoofedValue : realGetter();
        }
      });
    } catch (err) {
      // Ignore non-configurable property
    }
  }

  defineDocGetter('hidden', false, getRealHidden);
  defineDocGetter('webkitHidden', false, getRealHidden);
  defineDocGetter('visibilityState', 'visible', getRealVisibilityState);
  defineDocGetter('webkitVisibilityState', 'visible', getRealVisibilityState);

  const origHasFocus = typeof document.hasFocus === 'function' ? document.hasFocus.bind(document) : null;
  if (origHasFocus) {
    try {
      document.hasFocus = function () {
        return enabled ? true : origHasFocus();
      };
    } catch (err) {
      // Ignore
    }
  }

  // Track real screen-off / tab-background timestamps vs intentional user pauses
  let lastBackgroundTime = 0;
  let lastUserActionTime = 0;
  let resumeAttemptsForCycle = 0;
  let intentionalMediaSessionPause = false;

  function markUserAction() {
    lastUserActionTime = Date.now();
  }

  ['touchstart', 'pointerdown', 'mousedown', 'keydown'].forEach((evtName) => {
    window.addEventListener(evtName, markUserAction, true);
  });

  function handleBackgroundEvent(event) {
    if (!enabled) return;
    if (event.type === 'pagehide' || event.type === 'freeze' || getRealHidden()) {
      lastBackgroundTime = Date.now();
      resumeAttemptsForCycle = 0;
    }
    event.stopImmediatePropagation();
  }

  const BLOCKED_BG_EVENTS = [
    'visibilitychange',
    'webkitvisibilitychange',
    'pagehide',
    'freeze'
  ];

  BLOCKED_BG_EVENTS.forEach((evtType) => {
    window.addEventListener(evtType, handleBackgroundEvent, true);
    document.addEventListener(evtType, handleBackgroundEvent, true);
  });

  // Auto-resume if iOS Safari natively pauses the <video> right after screen lock / app switch
  const hookedVideos = new WeakSet();

  function getActiveVideo() {
    return (
      document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('video.video-stream') ||
      document.querySelector('video')
    );
  }

  function hookVideoForBgPlay(video) {
    if (!video || hookedVideos.has(video)) return;
    hookedVideos.add(video);

    video.addEventListener('pause', () => {
      if (!enabled || video.ended) return;
      if (intentionalMediaSessionPause) {
        intentionalMediaSessionPause = false;
        return;
      }

      const now = Date.now();
      const justWentBackground = now - lastBackgroundTime < 1500;
      const userTappedRecently = now - lastUserActionTime < 450;

      if (justWentBackground && !userTappedRecently && resumeAttemptsForCycle < 2) {
        resumeAttemptsForCycle++;
        setTimeout(() => {
          if (enabled && video.paused && !video.ended) {
            try {
              const p = video.play();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (err) {
              // Ignore autoplay/lockscreen rejection
            }
          }
        }, 120);
      }
    });

    video.addEventListener('play', () => {
      resumeAttemptsForCycle = 0;
    });
  }

  // Wire iOS Lock Screen / Control Center MediaSession controls
  function setupMediaSession() {
    const ms = nav.mediaSession;
    if (!ms || typeof ms.setActionHandler !== 'function') return;

    const safeSetHandler = (action, fn) => {
      try {
        ms.setActionHandler(action, fn);
      } catch (err) {
        // Action unsupported in this Safari version
      }
    };

    safeSetHandler('play', () => {
      const video = getActiveVideo();
      if (video) {
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    });

    safeSetHandler('pause', () => {
      intentionalMediaSessionPause = true;
      const video = getActiveVideo();
      if (video) video.pause();
    });

    safeSetHandler('seekbackward', (details) => {
      const video = getActiveVideo();
      if (video) {
        const offset = details?.seekOffset || 10;
        video.currentTime = Math.max(0, video.currentTime - offset);
      }
    });

    safeSetHandler('seekforward', (details) => {
      const video = getActiveVideo();
      if (video) {
        const offset = details?.seekOffset || 10;
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + offset);
      }
    });
  }

  // Keep YouTube activity timestamp (_lact) fresh so "Continue watching?" never pauses background audio
  const LACT_REFRESH_MS = 4 * 60 * 1000;
  function refreshLact() {
    if (!enabled) return;
    const video = getActiveVideo();
    if (video && !video.paused) {
      window._lact = Date.now();
    }
  }

  function initDomHooks() {
    const video = getActiveVideo();
    if (video) hookVideoForBgPlay(video);
    setupMediaSession();

    const target = document.body || document.documentElement;
    if (target && typeof MutationObserver === 'function') {
      let timer = null;
      const obs = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          const v = getActiveVideo();
          if (v) hookVideoForBgPlay(v);
        }, 400);
      });
      obs.observe(target, { childList: true, subtree: true });
    }

    if (typeof window.setInterval === 'function') {
      window.setInterval(refreshLact, LACT_REFRESH_MS);
    }
    window.addEventListener('yt-navigate-finish', () => {
      const v = getActiveVideo();
      if (v) hookVideoForBgPlay(v);
      setupMediaSession();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDomHooks, { once: true });
  } else {
    initDomHooks();
  }
})();
