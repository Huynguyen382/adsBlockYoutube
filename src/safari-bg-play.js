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

  function ensurePlaybackAudioSession() {
    try {
      if (nav.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch (err) {
      // Ignore unsupported audioSession API
    }
  }
  ensurePlaybackAudioSession();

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

  const BG_RESUME_GRACE_MS = 4000;
  let lastVideoPauseAt = 0;

  function isBgPlayActiveNow() {
    if (!enabled) return false;
    const v = getActiveVideo();
    if (v && isInPipMode(v)) return true;
    if (v && !v.paused && !v.ended) return true;
    // shouldBePlaying only bridges the brief iOS auto-pause window around lock / PiP transitions
    return Boolean(shouldBePlaying && v && !v.ended && Date.now() - lastVideoPauseAt < BG_RESUME_GRACE_MS);
  }

  function defineDocGetter(prop, spoofedValue, realGetter) {
    try {
      Object.defineProperty(document, prop, {
        configurable: true,
        enumerable: true,
        get() {
          const real = realGetter();
          // Fast path when really visible: avoid DOM queries on every read (YouTube reads this constantly)
          if (real === spoofedValue) return real;
          return isBgPlayActiveNow() ? spoofedValue : real;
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
        return origHasFocus() || isBgPlayActiveNow();
      };
    } catch (err) {
      // Ignore
    }
  }

  // Prevent YouTube from disabling Picture-in-Picture or kicking active PiP back to inline on Safari iOS
  try {
    if (typeof HTMLVideoElement !== 'undefined' && HTMLVideoElement.prototype) {
      Object.defineProperty(HTMLVideoElement.prototype, 'disablePictureInPicture', {
        configurable: true,
        get: () => false,
        set: () => {}
      });
      if (typeof HTMLVideoElement.prototype.webkitSetPresentationMode === 'function') {
        const origSetMode = HTMLVideoElement.prototype.webkitSetPresentationMode;
        HTMLVideoElement.prototype.webkitSetPresentationMode = function (mode) {
          if (enabled && mode !== 'picture-in-picture' && isInPipMode(this)) {
            return;
          }
          return origSetMode.call(this, mode);
        };
      }
    }
  } catch (err) {
    // Ignore
  }

  // Track background, PiP, and fullscreen-exit transitions vs intentional user pauses
  let shouldBePlaying = false;
  let lastBackgroundTime = 0;
  let lastFullscreenExitTime = 0;
  let lastPipTransitionTime = 0;
  let lastPauseControlTapTime = 0;
  let resumeAttemptsForCycle = 0;
  let intentionalMediaSessionPause = false;
  let lastPresentationMode = 'inline';

  function isLikelyPauseControl(target) {
    if (!target || typeof target.closest !== 'function') return false;
    const btn = target.closest(
      '.ytp-play-button, .player-control-play-pause-icon, .icon-button[aria-label], button[aria-label], [role="button"][aria-label]'
    );
    if (!btn) return false;
    if (btn.classList && (btn.classList.contains('ytp-play-button') || btn.classList.contains('player-control-play-pause-icon'))) {
      return true;
    }
    const label = String(btn.getAttribute?.('aria-label') || '').toLowerCase();
    if (/full\s*screen|toàn màn hình|miniplayer|thu nhỏ|pip/.test(label)) {
      return false;
    }
    return /pause|tạm dừng|dừng phát|play video|phát video/.test(label);
  }

  ['touchstart', 'pointerdown', 'click'].forEach((evtName) => {
    window.addEventListener(
      evtName,
      (evt) => {
        if (isLikelyPauseControl(evt && evt.target)) {
          lastPauseControlTapTime = Date.now();
        }
      },
      true
    );
  });

  function isUserIntentionalPause(now) {
    return intentionalMediaSessionPause || (now - lastPauseControlTapTime < 750);
  }

  function isInPipMode(video) {
    if (!video) return false;
    return (
      video.webkitPresentationMode === 'picture-in-picture' ||
      document.pictureInPictureElement === video
    );
  }

  function shouldBlockJsPause(video, now) {
    if (!enabled || !video || video.ended || !shouldBePlaying) return false;
    if (isUserIntentionalPause(now)) return false;

    const recentlyBg = now - lastBackgroundTime < 1500;
    const recentlyExitedFs = now - lastFullscreenExitTime < 1200;
    const recentlyEnteredPip = now - lastPipTransitionTime < 800;

    return recentlyBg || recentlyExitedFs || recentlyEnteredPip;
  }

  function shouldAutoResumeNativePause(video, now) {
    if (!enabled || !video || video.ended || !shouldBePlaying) return false;
    if (isUserIntentionalPause(now)) return false;
    if (isInPipMode(video)) return false;

    const recentlyBg = now - lastBackgroundTime < 1500;
    const recentlyExitedFs = now - lastFullscreenExitTime < 1200;
    return recentlyBg || recentlyExitedFs;
  }

  const origMediaPause =
    typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype && HTMLMediaElement.prototype.pause;
  if (typeof origMediaPause === 'function') {
    try {
      HTMLMediaElement.prototype.pause = function () {
        const now = Date.now();
        if (this && this.tagName === 'VIDEO' && shouldBlockJsPause(this, now)) {
          return;
        }
        return origMediaPause.apply(this, arguments);
      };
    } catch (err) {
      // Ignore
    }
  }

  function tryPlaySync(video) {
    if (!enabled || !video || !video.paused || video.ended || !shouldBePlaying) return;
    if (isUserIntentionalPause(Date.now())) return;
    try {
      const p = video.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (err) {
      // Ignore
    }
  }

  function handleBackgroundEvent(event) {
    if (!enabled) return;
    if (event.type === 'blur' && event.target && event.target !== window && event.target !== document) return;
    const hiddenNow = getRealHidden();
    // Waking up (screen unlocked): drop stale state and ALWAYS let YouTube receive the event
    if (!hiddenNow && (event.type === 'visibilitychange' || event.type === 'webkitvisibilitychange')) {
      const cur = getActiveVideo();
      if (cur && cur.paused && !isInPipMode(cur) && Date.now() - lastVideoPauseAt > BG_RESUME_GRACE_MS) {
        shouldBePlaying = false;
        resumeAttemptsForCycle = 0;
        intentionalMediaSessionPause = false;
      }
      return;
    }
    if (!isBgPlayActiveNow()) return;
    const v = getActiveVideo();
    if (v && isInPipMode(v)) {
      event.stopImmediatePropagation();
      return;
    }
    if (event.type === 'pagehide' || event.type === 'freeze' || event.type === 'blur' || hiddenNow) {
      lastBackgroundTime = Date.now();
      resumeAttemptsForCycle = 0;
      if (v && shouldBePlaying && v.paused && !v.ended) {
        tryPlaySync(v);
      }
    }
    event.stopImmediatePropagation();
  }

  const BLOCKED_BG_EVENTS = [
    'visibilitychange',
    'webkitvisibilitychange',
    'pagehide',
    'freeze',
    'blur'
  ];

  BLOCKED_BG_EVENTS.forEach((evtType) => {
    window.addEventListener(evtType, handleBackgroundEvent, true);
    document.addEventListener(evtType, handleBackgroundEvent, true);
  });

  const hookedVideos = new WeakSet();

  function getActiveVideo() {
    if (document.pictureInPictureElement && document.pictureInPictureElement.tagName === 'VIDEO') {
      return document.pictureInPictureElement;
    }
    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) {
      if (videos[i].webkitPresentationMode === 'picture-in-picture') {
        return videos[i];
      }
    }
    return (
      document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('video.video-stream') ||
      videos[0] ||
      null
    );
  }

  function safeResumeVideo(video, delays) {
    if (!video || video.ended || !shouldBePlaying) return;
    tryPlaySync(video);
    delays.forEach((ms) => setTimeout(() => tryPlaySync(video), ms));
  }

  function hookVideoForBgPlay(video) {
    if (!video || hookedVideos.has(video)) return;
    hookedVideos.add(video);

    try {
      video.removeAttribute?.('disablepictureinpicture');
      video.setAttribute?.('playsinline', '');
      video.setAttribute?.('webkit-playsinline', '');
      video.playsInline = true;
    } catch (err) {
      // Ignore
    }

    if (!video.paused && !video.ended) {
      shouldBePlaying = true;
    }

    video.addEventListener(
      'webkitpresentationmodechanged',
      (evt) => {
        const mode = video.webkitPresentationMode || 'inline';
        const prev = lastPresentationMode;
        lastPresentationMode = mode;

        if (mode === 'picture-in-picture') {
          lastPipTransitionTime = Date.now();
          if (enabled && evt && typeof evt.stopImmediatePropagation === 'function') {
            evt.stopImmediatePropagation();
          }
        } else if (mode === 'inline' && prev === 'fullscreen') {
          lastFullscreenExitTime = Date.now();
          if (shouldBePlaying) {
            safeResumeVideo(video, [60, 220, 480]);
          }
        }
      },
      true
    );

    video.addEventListener(
      'webkitendfullscreen',
      () => {
        lastFullscreenExitTime = Date.now();
        if (shouldBePlaying) {
          safeResumeVideo(video, [60, 220, 480]);
        }
      },
      true
    );

    video.addEventListener(
      'pause',
      (evt) => {
        lastVideoPauseAt = Date.now();
        if (!enabled || video.ended) {
          shouldBePlaying = false;
          return;
        }
        if (intentionalMediaSessionPause) {
          intentionalMediaSessionPause = false;
          shouldBePlaying = false;
          return;
        }
        const now = Date.now();
        if (isUserIntentionalPause(now)) {
          shouldBePlaying = false;
          return;
        }
        if (shouldAutoResumeNativePause(video, now) && resumeAttemptsForCycle < 3) {
          resumeAttemptsForCycle++;
          if (evt && typeof evt.stopImmediatePropagation === 'function') {
            evt.stopImmediatePropagation();
          }
          safeResumeVideo(video, [50, 200]);
        } else {
          shouldBePlaying = false;
        }
      },
      true
    );

    video.addEventListener('play', () => {
      resumeAttemptsForCycle = 0;
      shouldBePlaying = true;
    });

    video.addEventListener('playing', () => {
      resumeAttemptsForCycle = 0;
      shouldBePlaying = true;
    });

    video.addEventListener('ended', () => {
      shouldBePlaying = false;
    });
  }

  const onFullscreenChange = () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (!fsEl) {
      lastFullscreenExitTime = Date.now();
      const v = getActiveVideo();
      if (v && shouldBePlaying) {
        safeResumeVideo(v, [60, 250]);
      }
    }
  };
  document.addEventListener('fullscreenchange', onFullscreenChange, true);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange, true);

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
        shouldBePlaying = true;
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    });

    safeSetHandler('pause', () => {
      intentionalMediaSessionPause = true;
      shouldBePlaying = false;
      const video = getActiveVideo();
      if (video) {
        if (typeof origMediaPause === 'function') origMediaPause.call(video);
        else video.pause();
      }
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
