import { cfg, clampSpeed, formatSpeed, isSafari, patchMethod, safe, saveCfg } from '../core/helpers.js';
import { restoreWatchPageFromPip } from '../core/navigation.js';
import { getWatchVideoId, hookedVideos, isInPipMode, isWatchOrShortsPath, st, videoPrevMode } from '../core/state.js';
import { exitVideoPip, forcePauseVideo, getActiveVideo, getMoviePlayer } from '../core/video.js';
import { bindAdPlayerObserver, runFallbackAdSkipper, skipSponsoredShort } from './adblock.js';
import { syncBannerLockClass } from './banner-lock.js';
import { isPipProtectedNow, isPipStreamLocked, releasePipProtection, syncPipHomeOverlayClass } from './pip-guard.js';
import { armRecoveryIfAway, isRecoveryArmed, isRecoveryRunning, markHideForRecovery, resetRecovery, scheduleResumeRecovery } from './resume-recovery.js';
import { BG_GRACE_MS, initSafariPatches } from './safari-patches.js';
import { claimActiveYouTubeTab } from './single-tab.js';
import { checkSleepTick, triggerSleepStop } from './sleep-timer.js';

let internalDepth = 0;
export function addInt(target, type, fn, opts) {
  if (!target || typeof target.addEventListener !== 'function') return;
  internalDepth++;
  try { target.addEventListener(type, fn, opts); } finally { internalDepth--; }
}

const ensureAudioSession = () => safe(() => {
  if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback';
});

let lastBgAt = 0, lastFsExitAt = 0, lastPauseTapAt = 0, resumeAttempts = 0, intentionalMsPause = false, lastMode = 'inline';
let lastPauseIntentAt = 0;
let safeResumeIds = [];
const clearSafeResume = () => { safeResumeIds.forEach((id) => clearTimeout(id)); safeResumeIds = []; };
let tryPlaySync = () => {};
let safeResumeVideo = () => {};
let shouldResumeNativePause = () => false;
let isUserPause = () => false;
let onUnifiedTap = null;
let onSafariDocPlay = null;

export function setupMediaSession() {
  const ms = navigator.mediaSession;
  if (!ms || typeof ms.setActionHandler !== 'function') return;
  const setH = (a, fn) => safe(() => ms.setActionHandler(a, fn));
  setH('play', () => {
    const v = getActiveVideo(true);
    if (v) { st.shouldBePlaying = true; intentionalMsPause = false; ensureAudioSession(); const p = v.play(); if (p && p.catch) p.catch(() => {}); }
  });
  setH('pause', () => {
    clearSafeResume();
    intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now();
    forcePauseVideo(getActiveVideo(true));
  });
  setH('seekbackward', (d) => { const v = getActiveVideo(true); if (v) v.currentTime = Math.max(0, v.currentTime - ((d && d.seekOffset) || 10)); });
  setH('seekforward', (d) => { const v = getActiveVideo(true); if (v && Number.isFinite(v.duration) && v.duration > 0) v.currentTime = Math.min(v.duration, v.currentTime + ((d && d.seekOffset) || 10)); });
}

function handlePipEnter(v, e) {
  if (!v || v.tagName !== 'VIDEO') return;
  st.activeVideoRef = v;
  st.pipReleasedAt = 0;
  st.lastPipTransitionTime = Date.now();
  st.protectedPipVideo = v;
  if (!st.protectedWatchVideoId) {
    st.protectedWatchVideoId = getWatchVideoId();
    st.protectedWatchIsShorts = /^\/shorts/.test(window.location.pathname || '');
  }
  if (v.classList) v.classList.add('ytp-safari-pip-video');
  syncPipHomeOverlayClass();
  if (cfg.bgPlayEnabled && e && e.stopImmediatePropagation) e.stopImmediatePropagation();
}

function handlePipLeave(v, prev) {
  if (!v || v.tagName !== 'VIDEO') return;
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

export function hookVideo(v) {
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
    resumeAttempts = 0; intentionalMsPause = false; st.shouldBePlaying = true;
    ensureAudioSession(); syncRate(); runFallbackAdSkipper(); claimActiveYouTubeTab('play');
    setupMediaSession();
    safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
  });
  addInt(v, 'playing', () => {
    st.activeVideoRef = v;
    resumeAttempts = 0; intentionalMsPause = false; st.shouldBePlaying = true; ensureAudioSession();
    runFallbackAdSkipper();
  });
  addInt(v, 'ended', () => {
    st.shouldBePlaying = false;
    if (v === st.protectedPipVideo && !isWatchOrShortsPath()) {
      setTimeout(() => { if (v === st.protectedPipVideo && v.ended && !isInPipMode(v)) releasePipProtection(false); else syncPipHomeOverlayClass(); }, 1200);
    }
  });
  addInt(v, 'timeupdate', () => {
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
        cfg.speed = clampSpeed(v.playbackRate);
        saveCfg();
        const pill = document.getElementById('ytp-safari-speed-btn');
        if (pill) pill.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
      } else {
        enforceSavedRate(now);
      }
    }
  });

  if (isSafari) {
    addInt(v, 'webkitendfullscreen', () => { lastFsExitAt = Date.now(); if (st.shouldBePlaying) safeResumeVideo(v, [60, 220, 480]); }, true);
    addInt(v, 'pause', (e) => {
      st.lastVideoPauseAt = Date.now();
      if (!cfg.bgPlayEnabled || v.ended) { clearSafeResume(); st.shouldBePlaying = false; return; }
      if (intentionalMsPause) { clearSafeResume(); intentionalMsPause = false; st.shouldBePlaying = false; return; }
      const now = Date.now();
      if (isUserPause(now)) { clearSafeResume(); st.shouldBePlaying = false; return; }
      if (shouldResumeNativePause(v, now) && resumeAttempts < 6) {
        resumeAttempts++;
        if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
        safeResumeVideo(v, [80, 260, 600, 1100, 1800]);
      } else st.shouldBePlaying = false;
    }, true);
  }
  syncRate();
}

export function initBgPlay() {
  st.markIntentionalStop = () => { clearSafeResume(); intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now(); };
  st.resetRecovery = resetRecovery;

  // Wrap navigator.mediaSession.setActionHandler symmetrically for pause & play
  const origSetActionHandler = safe(() => (navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function')
    ? navigator.mediaSession.setActionHandler.bind(navigator.mediaSession)
    : null, null);
  if (origSetActionHandler && navigator.mediaSession) {
    patchMethod(navigator.mediaSession, 'setActionHandler', (orig) => function (action, handler) {
      if (action === 'pause') {
        if (typeof handler === 'function') {
          return orig.call(this, action, function () {
            clearSafeResume();
            intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now();
            return handler.apply(this, arguments);
          });
        }
        if (cfg.bgPlayEnabled) {
          return orig.call(this, action, function () {
            clearSafeResume();
            intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now();
            forcePauseVideo(getActiveVideo(true));
          });
        }
      }
      if (action === 'play') {
        if (typeof handler === 'function') {
          return orig.call(this, action, function () {
            intentionalMsPause = false; st.shouldBePlaying = true; ensureAudioSession();
            return handler.apply(this, arguments);
          });
        }
        if (cfg.bgPlayEnabled) {
          return orig.call(this, action, function () {
            intentionalMsPause = false; st.shouldBePlaying = true; ensureAudioSession();
            const v = getActiveVideo(true);
            if (v) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
          });
        }
      }
      return orig.call(this, action, handler);
    });
  }

  if (isSafari) {
    ensureAudioSession();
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
    const shouldBlockJsPause = (v, now) => Boolean(cfg.bgPlayEnabled && v && !v.ended && st.shouldBePlaying && !isUserPause(now) &&
      (v === getActiveVideo(true) || v === st.protectedPipVideo) &&
      (now - lastBgAt < 4500 || now - lastFsExitAt < 1200 || now - st.lastPipTransitionTime < 1200 || now - st.lastPipExitRestoreTime < 1200 || isPipStreamLocked(v)));
    shouldResumeNativePause = (v, now) => Boolean(cfg.bgPlayEnabled && v && !v.ended && st.shouldBePlaying && !isUserPause(now) && !isInPipMode(v) &&
      v === getActiveVideo(true) &&
      (now - lastBgAt < 4500 || now - lastFsExitAt < 1200 || now - st.lastPipExitRestoreTime < 1200));

    const { getRealHidden, isBgPlayActiveNow } = initSafariPatches({
      getInternalDepth: () => internalDepth,
      shouldBlockJsPause,
      getFloatingPip
    });

    const PLAY_BTN_SEL = '.ytp-play-button, .player-control-play-pause-icon, .icon-button[aria-label], button[aria-label], [role="button"][aria-label]';
    const isShortsSurfaceTap = (target) => {
      if (!/^\/shorts/.test((window.location && window.location.pathname) || '') || !target || typeof target.closest !== 'function') return false;
      if (target.closest('button, a, input, [role="button"], [role="slider"], #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop, #ytp-safari-sleep-backdrop')) return false;
      return target.tagName === 'VIDEO' || Boolean(target.closest('ytm-shorts-player, #shorts-player, ytm-reel-video-renderer, .reel-video-in-sequence'));
    };
    const isPlayPauseBtn = (target, allowShortsSurface) => {
      if (allowShortsSurface !== false && isShortsSurfaceTap(target)) return true;
      const btn = target && typeof target.closest === 'function' && target.closest(PLAY_BTN_SEL);
      if (!btn) return false;
      if (btn.classList && (btn.classList.contains('ytp-play-button') || btn.classList.contains('player-control-play-pause-icon'))) return true;
      const lbl = String((btn.getAttribute && btn.getAttribute('aria-label')) || '').toLowerCase();
      return !/full\s*screen|toàn màn hình|miniplayer|thu nhỏ|pip/.test(lbl) && /\bpause\b|tạm dừng|dừng phát|\bplay(?:\s+video|\s*\(k\))?\b|phát video/.test(lbl);
    };
    const isPauseTap = (target, allowShortsSurface) => {
      if (!isPlayPauseBtn(target, allowShortsSurface)) return false;
      const v = getActiveVideo(true);
      if (v && !v.paused && !v.ended) return true;
      if (v && v.paused && !v.ended) return false;
      const btn = target && typeof target.closest === 'function' && target.closest(PLAY_BTN_SEL);
      return /\bpause\b|tạm dừng|dừng phát/.test(String((btn && btn.getAttribute && btn.getAttribute('aria-label')) || '').toLowerCase());
    };
    const stopFloatingPipForNewVideo = (v) => {
      releasePipProtection(true);
      if (!v) return;
      st.shouldBePlaying = false; lastPauseTapAt = Date.now();
      forcePauseVideo(v); exitVideoPip(v);
    };
    const recoveryDeps = {
      getLastPauseIntentAt: () => lastPauseIntentAt,
      resetPauseTapAt: () => { lastPauseTapAt = 0; },
      ensureAudioSession
    };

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
            if (tg.closest('button, ytm-menu-renderer, ytm-menu-item-renderer, [role="menu"], [role="menuitem"], .media-item-menu, a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]')) return;
            const hit = tg.closest('a[href*="/watch"], a[href*="/shorts"], a[href*="/live/"]');
            if (hit) {
              const fp = getFloatingPip();
              if (fp) stopFloatingPipForNewVideo(fp); else if (st.protectedPipVideo) releasePipProtection(true);
            }
          }
        } else if (isRecoveryArmed() && !isRecoveryRunning() && tg && typeof tg.closest === 'function' && tg.closest('#player-container-id, #player, #movie_player, #shorts-player, ytm-shorts-player, ytm-reel-video-renderer, .reel-video-in-sequence, .html5-video-player, .player-controls-content')) {
          if (v && v.paused && !v.ended && isPlayPauseBtn(tg, true)) scheduleResumeRecovery(v, recoveryDeps);
        }
      }
    };

    addInt(window, 'keydown', (e) => {
      const k = e && e.key;
      if (k !== ' ' && k !== 'k' && k !== 'K' && k !== 'MediaPlayPause') return;
      const tg = e && e.target;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
      lastPauseTapAt = Date.now(); lastPauseIntentAt = Date.now();
    }, true);

    addInt(window, 'navigate', (e) => { if (e && e.detail && e.detail.href === '/') st.lastHomeNavigateEventTime = Date.now(); }, true);

    tryPlaySync = (v) => {
      if (!cfg.bgPlayEnabled || !v || !v.paused || v.ended || !st.shouldBePlaying || isUserPause(Date.now())) return;
      if (v !== getActiveVideo(true) && !isInPipMode(v)) return;
      ensureAudioSession();
      safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
      safe(() => {
        const p = v.play();
        if (p && p.catch) p.catch(() => safe(() => { const mp = getMoviePlayer(); if (mp && mp.playVideo) mp.playVideo(); }));
      });
    };
    safeResumeVideo = (v, delays) => {
      clearSafeResume();
      if (!v || v.ended || !st.shouldBePlaying) return;
      tryPlaySync(v);
      safeResumeIds = delays.map((ms) => setTimeout(() => tryPlaySync(v), ms));
    };

    onSafariDocPlay = (t) => {
      if (cfg.bgPlayEnabled) {
        const fp = getFloatingPip();
        if (fp && fp !== t) {
          if (isFeedPath()) forcePauseVideo(t);
          else stopFloatingPipForNewVideo(fp);
        }
      }
      if (isRecoveryArmed() && t === getActiveVideo(true)) scheduleResumeRecovery(t, recoveryDeps);
    };

    let bgWatchdogIds = [], lastWakeHandledAt = 0;
    const clearBgWatchdog = () => { bgWatchdogIds.forEach((id) => clearTimeout(id)); bgWatchdogIds = []; };
    const WAKE_EVENTS = new Set(['visibilitychange', 'webkitvisibilitychange', 'pageshow', 'focus', 'resume']);
    const onBgEvent = (e) => {
      if ((e.type === 'blur' || e.type === 'focus') && e.target && e.target !== window && e.target !== document) return;
      const hiddenNow = getRealHidden(), v = getActiveVideo(true);
      if (hiddenNow || e.type === 'pagehide' || e.type === 'freeze') {
        markHideForRecovery(v);
      } else if (WAKE_EVENTS.has(e.type)) {
        armRecoveryIfAway(v);
      }
      if (!hiddenNow && WAKE_EVENTS.has(e.type)) {
        const now = Date.now();
        if (now - lastWakeHandledAt < 80) return;
        lastWakeHandledAt = now;
        clearBgWatchdog();
        clearSafeResume();
        if (typeof st.flushHiddenRouteUi === 'function') st.flushHiddenRouteUi();
        if (st.protectedPipVideo && !isInPipMode(st.protectedPipVideo) && now - st.lastHomePipNavTime > 5000) releasePipProtection(false);
        if (v && v.paused && !isInPipMode(v) && now - st.lastVideoPauseAt > BG_GRACE_MS) { st.shouldBePlaying = false; resumeAttempts = 0; intentionalMsPause = false; }
        const h = document.getElementById('ytp-safari-swipe-hint');
        if (h) { h.style.display = 'none'; h.style.opacity = '0'; }
        checkSleepTick(v);
        if ((v && !v.paused && !v.ended) || isWatchOrShortsPath()) claimActiveYouTubeTab('wake');
        return;
      }
      if (!cfg.bgPlayEnabled || !isBgPlayActiveNow()) return;
      if (v && isInPipMode(v)) { if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
      if (e.type === 'blur' && !hiddenNow) return;
      if (e.type === 'pagehide' || e.type === 'freeze' || hiddenNow) {
        const now = Date.now();
        if (now - lastBgAt > 300) resumeAttempts = 0;
        lastBgAt = now; ensureAudioSession();
        safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
        if (v && st.shouldBePlaying && !v.ended) {
          if (v.paused) tryPlaySync(v);
          clearBgWatchdog();
          bgWatchdogIds = [120, 400, 900, 1600].map((ms) => setTimeout(() => {
            if (cfg.bgPlayEnabled && st.shouldBePlaying && v && !v.ended && !isInPipMode(v) && !isUserPause(Date.now()) && v.paused) tryPlaySync(v);
          }, ms));
        }
      }
      if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
    };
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

  // Listen to both WebKit PiP and Standard PiP events unconditionally
  addInt(document, 'webkitpresentationmodechanged', (e) => {
    if (e && e.target && e.target.tagName === 'VIDEO') handlePresentationModeChange(e.target, e);
  }, true);
  addInt(document, 'enterpictureinpicture', (e) => {
    const v = e && e.target;
    if (v && v.tagName === 'VIDEO') { videoPrevMode.set(v, 'picture-in-picture'); lastMode = 'picture-in-picture'; handlePipEnter(v, e); }
  }, true);
  addInt(document, 'leavepictureinpicture', (e) => {
    const v = e && e.target;
    if (v && v.tagName === 'VIDEO') { const prev = videoPrevMode.get(v) || 'picture-in-picture'; videoPrevMode.set(v, 'inline'); lastMode = 'inline'; handlePipLeave(v, prev); }
  }, true);

  // Single consolidated global capture for late-mounted <video>, #movie_player, PiP conflict, recovery & Sponsored Shorts
  ['play', 'loadedmetadata'].forEach((ev) => addInt(document, ev, (e) => {
    const t = e && e.target;
    if (!t || t.tagName !== 'VIDEO') return;
    if (isWatchOrShortsPath() || isInPipMode(t)) {
      const isShortsPath = /^\/shorts/.test((window.location && window.location.pathname) || '');
      let skipOffscreenShort = false;
      if (ev === 'loadedmetadata' && isShortsPath && t.paused) {
        const activeReel = document.querySelector('ytm-reel-video-renderer[is-active]');
        const reelOfVideo = typeof t.closest === 'function' ? t.closest('ytm-reel-video-renderer') : null;
        if (reelOfVideo && activeReel && reelOfVideo !== activeReel) {
          skipOffscreenShort = true;
        }
      }
      if (!skipOffscreenShort) {
        st.activeVideoRef = t;
        if (!hookedVideos.has(t)) hookVideo(t);
        bindAdPlayerObserver();
        skipSponsoredShort();
      }
    }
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
}
