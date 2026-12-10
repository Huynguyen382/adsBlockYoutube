// ==UserScript==
// @name         YouTube Premium Shield (Safari iOS / macOS)
// @namespace    https://github.com/Huynguyen382/adsBlockYoutube
// @version      2.3.4
// @description  Chặn quảng cáo YouTube kiểu Brave, thanh 1x, PiP & Hẹn giờ ngủ (15/30/60 phút hoặc tự nhập) ngay dưới video, vuốt video xuống hoặc bấm logo Premium để thu nhỏ PiP và về Trang chủ, phát tắt màn hình Safari và báo cập nhật tức thì từ GitHub.
// @author       Huynguyen382
// @match        https://youtube.com/*
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://music.youtube.com/*
// @match        https://youtu.be/*
// @downloadURL  https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
// @updateURL    https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_VERSION = '2.3.4';
  const SLEEP_STORAGE_KEY = '__ytp_safari_sleep_end_v1';
  const ACTIVE_TAB_STORAGE_KEY = '__ytp_safari_active_tab_v1';
  const ACTIVE_TAB_CHANNEL_NAME = '__ytp_safari_single_tab_v1';
  const TAB_INSTANCE_ID = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const UPDATE_COMMITS_API_URL =
    'https://api.github.com/repos/Huynguyen382/adsBlockYoutube/commits/feat/safari-background-play';
  const UPDATE_VERSION_JSON_URL =
    'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/version.json';
  const UPDATE_RAW_URL =
    'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js';
  const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
  const UPDATE_META_KEY = '__ytp_safari_update_meta_v1';

  // Single-instance guard: prevent duplicate installed copies from running concurrently
  function compareVersionsEarly(a, b) {
    const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }
  try {
    const activeVer = window.__ytpSafariShieldActiveVersion;
    if (typeof activeVer === 'string' && compareVersionsEarly(activeVer, SCRIPT_VERSION) >= 0) {
      return;
    }
    window.__ytpSafariShieldActiveVersion = SCRIPT_VERSION;
  } catch (e) {}

  const STORAGE_KEY = '__ytp_safari_shield_v1';
  const DEFAULT_CFG = {
    adblockEnabled: true,
    bgPlayEnabled: true,
    hideBannerScrollLock: true,
    speed: 1.0,
    logoEnabled: true
  };

  function loadCfg() {
    try {
      const raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return Object.assign({}, DEFAULT_CFG, parsed);
        }
      }
    } catch (e) {}
    return Object.assign({}, DEFAULT_CFG);
  }

  function saveCfg(next) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
    } catch (e) {}
  }

  function loadUpdateMeta() {
    try {
      const raw = window.localStorage && window.localStorage.getItem(UPDATE_META_KEY);
      if (raw) return JSON.parse(raw) || {};
    } catch (e) {}
    return {};
  }

  function saveUpdateMeta(meta) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(UPDATE_META_KEY, JSON.stringify(meta));
      }
    } catch (e) {}
  }

  function compareVersions(a, b) {
    const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  function extractRemoteVersion(scriptText) {
    if (typeof scriptText !== 'string') return null;
    const m = scriptText.slice(0, 1200).match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/);
    return m ? m[1] : null;
  }

  function clampSpeed(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 1;
    return Math.round(Math.min(8, Math.max(0.25, n)) * 100) / 100;
  }

  function formatSpeed(v) {
    const clean = clampSpeed(v);
    return Number.isInteger(clean) ? `${clean}x` : `${clean.toFixed(2).replace(/\.?0+$/, '')}x`;
  }

  const cfg = loadCfg();
  cfg.speed = clampSpeed(cfg.speed);

  const ua = String(navigator.userAgent || '');
  const isIosDevice = /(?:iPhone|iPad|iPod)/i.test(ua);
  const isSafari =
    !/Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|EdgA|OPR|OPiOS|Brave|Firefox|SamsungBrowser|Vivaldi/i.test(ua) &&
    (/Safari/i.test(ua) || (isIosDevice && /AppleWebKit/i.test(ua)));

  // Auto-scroll Safari mobile toolbar/banner hide & top-of-logo scroll lock
  const BANNER_HIDE_OFFSET = 104;
  let bannerScrollLockBound = false;
  let bannerScrollRafPending = false;
  let toolbarCollapseDoneForHref = '';

  function shouldLockTopScroll() {
    if (!isSafari || !isIosDevice || cfg.hideBannerScrollLock === false) return false;
    const path = (window.location && window.location.pathname) || '';
    if (/^\/shorts/.test(path)) return false;
    if (document.fullscreenElement || document.webkitFullscreenElement) return false;
    return true;
  }

  function getTopScrollFloor() {
    return shouldLockTopScroll() ? BANNER_HIDE_OFFSET : 0;
  }

  function syncBannerScrollLockClass() {
    const html = document.documentElement;
    if (!html || !html.classList) return;
    html.classList.toggle('ytp-safari-banner-lock', shouldLockTopScroll());
  }

  function enforceTopScrollFloor(force) {
    syncBannerScrollLockClass();
    if (!shouldLockTopScroll() || getRealHiddenRef()) return;
    const curY = Number(window.scrollY || window.pageYOffset || 0);
    if (force || curY < BANNER_HIDE_OFFSET) {
      try {
        if (typeof window.scrollTo === 'function') {
          window.scrollTo(0, BANNER_HIDE_OFFSET);
        }
      } catch (e) {}
    }
  }

  // Trigger a downward scroll impulse (>100px) so iOS Safari automatically collapses its mobile toolbar & app banner
  function triggerSafariToolbarCollapse(force) {
    syncBannerScrollLockClass();
    if (!shouldLockTopScroll() || getRealHiddenRef()) return;
    const href = (window.location && window.location.href) || '';
    if (!force && toolbarCollapseDoneForHref === href && Number(window.scrollY || window.pageYOffset || 0) >= BANNER_HIDE_OFFSET) {
      return;
    }
    toolbarCollapseDoneForHref = href;
    try {
      if (typeof window.scrollTo === 'function') {
        const curY = Number(window.scrollY || window.pageYOffset || 0);
        if (curY < BANNER_HIDE_OFFSET) {
          window.scrollTo(0, BANNER_HIDE_OFFSET + 24);
          setTimeout(() => {
            if (!shouldLockTopScroll() || getRealHiddenRef()) return;
            const yNow = Number(window.scrollY || window.pageYOffset || 0);
            if (yNow <= BANNER_HIDE_OFFSET + 30) {
              window.scrollTo(0, BANNER_HIDE_OFFSET);
            }
          }, 60);
        }
      }
    } catch (e) {}
  }

  function initBannerScrollLock() {
    syncBannerScrollLockClass();
    if (bannerScrollLockBound) return;
    bannerScrollLockBound = true;

    const scheduleSnap = () => {
      if (!shouldLockTopScroll() || getRealHiddenRef()) return;
      const curY = Number(window.scrollY || window.pageYOffset || 0);
      if (curY >= BANNER_HIDE_OFFSET) return;
      if (typeof window.requestAnimationFrame === 'function') {
        if (bannerScrollRafPending) return;
        bannerScrollRafPending = true;
        window.requestAnimationFrame(() => {
          bannerScrollRafPending = false;
          enforceTopScrollFloor(false);
        });
      } else {
        enforceTopScrollFloor(false);
      }
    };

    try {
      window.addEventListener('scroll', scheduleSnap, { passive: true });
      window.addEventListener('touchend', () => {
        if (!shouldLockTopScroll()) return;
        setTimeout(() => enforceTopScrollFloor(false), 60);
      }, { passive: true });
      // First user touch on each page reinforces Safari toolbar collapse if WebKit deferred programmatic scroll at boot
      window.addEventListener('touchstart', () => {
        if (!shouldLockTopScroll()) return;
        if (Number(window.scrollY || window.pageYOffset || 0) < BANNER_HIDE_OFFSET) {
          triggerSafariToolbarCollapse(true);
        }
      }, { passive: true });
      document.addEventListener('fullscreenchange', syncBannerScrollLockClass, true);
      document.addEventListener('webkitfullscreenchange', syncBannerScrollLockClass, true);
    } catch (e) {}
  }

  function getActiveVideo() {
    try {
      if (document.pictureInPictureElement && document.pictureInPictureElement.tagName === 'VIDEO') {
        return document.pictureInPictureElement;
      }
      const allVideos = document.querySelectorAll('video');
      for (let i = 0; i < allVideos.length; i++) {
        if (allVideos[i].webkitPresentationMode === 'picture-in-picture') {
          return allVideos[i];
        }
      }
      if (protectedPipVideo && protectedPipVideo.isConnected && !protectedPipVideo.ended) {
        return protectedPipVideo;
      }
      const primary =
        document.querySelector('#movie_player video.html5-main-video') ||
        document.querySelector('video.video-stream');
      if (primary) return primary;
      for (let i = 0; i < allVideos.length; i++) {
        if (!allVideos[i].paused && !allVideos[i].ended) return allVideos[i];
      }
      return allVideos[0] || null;
    } catch (e) {
      return document.querySelector('video');
    }
  }

  // Keep original fetch early for GitHub update check & ad-pruning wrapper
  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

  // =========================================================
  // 0. Strip Apple Smart App Banner & In-Page Open-in-YouTube Prompts
  // =========================================================
  function removeSmartAppBannerMeta() {
    try {
      const metas = document.querySelectorAll('meta[name="apple-itunes-app"], meta[property="al:ios:url"], meta[property="al:ios:app_store_id"]');
      for (let i = 0; i < metas.length; i++) {
        metas[i].remove();
      }
    } catch (e) {}
  }

  function hideInPageOpenAppPrompts() {
    try {
      const candidates = document.querySelectorAll(
        'ytm-open-app-banner-renderer, ytm-app-banner, ytm-mealbar-promo-renderer, ytm-upsell-dialog-renderer, .open-app-button, .mobile-topbar-header-open-app-button, a[href^="vnd.youtube"], a[href^="intent://"], a[href*="applinks"]'
      );
      for (let i = 0; i < candidates.length; i++) {
        candidates[i].style.setProperty('display', 'none', 'important');
      }
    } catch (e) {}
  }

  removeSmartAppBannerMeta();
  try {
    if (typeof MutationObserver === 'function' && document.documentElement) {
      const headObs = new MutationObserver(() => removeSmartAppBannerMeta());
      headObs.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(() => headObs.disconnect(), 8000);
    }
  } catch (e) {}

  // Shared runtime states
  let shouldBePlaying = false;
  let lastVideoPauseAt = 0;
  let lastPipTransitionTime = 0;
  let lastPipExitRestoreTime = 0;
  let lastHomePipNavTime = 0;
  let lastSpaHomeNavTime = 0;
  let lastHomeNavigateEventTime = 0;
  let allowExitPip = false;
  let pipProtectionReleasedForNewVideo = 0;
  let protectedPipVideo = null;
  let protectedWatchVideoId = '';
  let hookVideoRef = null;
  let setupMediaSessionRef = null;
  let origMediaPauseRef = null;
  let markIntentionalStopForSleep = null;
  const videoPrevPresentationMode = new WeakMap();

  // Sleep Timer state (wall-clock timestamp so it stays accurate even when iOS throttles timers in background/lock-screen)
  let sleepEndAt = 0;
  let sleepTimeoutId = null;
  let sleepIntervalId = null;

  function loadSleepEndAt() {
    try {
      const raw = window.sessionStorage && window.sessionStorage.getItem(SLEEP_STORAGE_KEY);
      const ts = Number(raw);
      if (Number.isFinite(ts) && ts > Date.now()) {
        return ts;
      }
      if (raw && window.sessionStorage) {
        window.sessionStorage.removeItem(SLEEP_STORAGE_KEY);
      }
    } catch (e) {}
    return 0;
  }

  function saveSleepEndAt(ts) {
    try {
      if (!window.sessionStorage) return;
      if (ts > 0) window.sessionStorage.setItem(SLEEP_STORAGE_KEY, String(ts));
      else window.sessionStorage.removeItem(SLEEP_STORAGE_KEY);
    } catch (e) {}
  }

  function formatSleepCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => (n < 10 ? `0${n}` : String(n));
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }

  function refreshSleepTimerUi() {
    if (getRealHiddenRef()) return;
    const remaining = sleepEndAt > 0 ? Math.max(0, sleepEndAt - Date.now()) : 0;
    const isActive = remaining > 0;

    const pill = document.getElementById('ytp-safari-sleep-btn');
    if (pill) {
      const nextPillText = isActive ? `🌙 ${formatSleepCountdown(remaining)}` : '🌙 Hẹn giờ';
      if (pill.textContent !== nextPillText) pill.textContent = nextPillText;
      pill.classList.toggle('active', isActive);
    }

    const sheetVal = document.getElementById('ytp-safari-sleep-readout');
    if (sheetVal) {
      const nextSheetText = isActive ? formatSleepCountdown(remaining) : 'Đang tắt';
      if (sheetVal.textContent !== nextSheetText) sheetVal.textContent = nextSheetText;
      sheetVal.classList.toggle('active', isActive);
    }

    const cancelBtn = document.getElementById('ytp-safari-sleep-cancel');
    if (cancelBtn) {
      const nextDisp = isActive ? 'block' : 'none';
      if (cancelBtn.style.display !== nextDisp) cancelBtn.style.display = nextDisp;
    }

    const ctrlSleepBtn = document.getElementById('ytp-safari-ctrl-sleep-btn');
    if (ctrlSleepBtn) {
      const nextCtrlText = isActive ? `🌙 Hẹn giờ ngủ: ${formatSleepCountdown(remaining)}` : '🌙 Hẹn giờ dừng video';
      if (ctrlSleepBtn.textContent !== nextCtrlText) ctrlSleepBtn.textContent = nextCtrlText;
      ctrlSleepBtn.classList.toggle('active', isActive);
    }
  }

  function showSleepStoppedToast() {
    try {
      const old = document.getElementById('ytp-safari-sleep-toast');
      if (old) old.remove();
      const toast = document.createElement('div');
      toast.id = 'ytp-safari-sleep-toast';
      toast.textContent = '🌙 Đã tự động dừng video theo hẹn giờ ngủ';
      toast.addEventListener('click', () => toast.remove());
      (document.body || document.documentElement).appendChild(toast);
      setTimeout(() => {
        if (toast.parentNode) toast.remove();
      }, 6000);
    } catch (e) {}
  }

  function clearSleepSchedulers() {
    if (sleepTimeoutId) {
      clearTimeout(sleepTimeoutId);
      sleepTimeoutId = null;
    }
    if (sleepIntervalId) {
      clearInterval(sleepIntervalId);
      sleepIntervalId = null;
    }
  }

  function cancelSleepTimer() {
    sleepEndAt = 0;
    saveSleepEndAt(0);
    clearSleepSchedulers();
    refreshSleepTimerUi();
  }

  function triggerSleepTimerStop(activeVideo) {
    if (sleepEndAt <= 0) return;
    sleepEndAt = 0;
    saveSleepEndAt(0);
    clearSleepSchedulers();
    shouldBePlaying = false;
    if (typeof markIntentionalStopForSleep === 'function') {
      markIntentionalStopForSleep();
    }

    const targets = new Set();
    if (activeVideo) targets.add(activeVideo);
    try {
      const allVids = document.querySelectorAll('video');
      for (let i = 0; i < allVids.length; i++) targets.add(allVids[i]);
    } catch (e) {}

    targets.forEach((v) => {
      try {
        if (typeof origMediaPauseRef === 'function') origMediaPauseRef.call(v);
        else if (typeof v.pause === 'function') v.pause();
      } catch (e) {}
    });

    try {
      if (navigator.mediaSession) {
        navigator.mediaSession.playbackState = 'paused';
      }
    } catch (e) {}

    const sleepSheet = document.getElementById('ytp-safari-sleep-backdrop');
    if (sleepSheet) sleepSheet.remove();
    refreshSleepTimerUi();
    showSleepStoppedToast();
  }

  function checkSleepTimerTick(video) {
    if (sleepEndAt <= 0) return false;
    if (Date.now() >= sleepEndAt) {
      triggerSleepTimerStop(video || getActiveVideo());
      return true;
    }
    refreshSleepTimerUi();
    return false;
  }

  function startSleepSchedulers() {
    clearSleepSchedulers();
    if (sleepEndAt <= 0) return;
    const remaining = Math.max(0, sleepEndAt - Date.now());
    if (remaining === 0) {
      triggerSleepTimerStop(getActiveVideo());
      return;
    }
    sleepTimeoutId = setTimeout(() => checkSleepTimerTick(getActiveVideo()), remaining + 50);
    sleepIntervalId = setInterval(() => checkSleepTimerTick(getActiveVideo()), 1000);
    refreshSleepTimerUi();
  }

  function setSleepTimerMinutes(minutes) {
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins <= 0 || mins > 720) return false;
    sleepEndAt = Date.now() + Math.round(mins * 60 * 1000);
    saveSleepEndAt(sleepEndAt);
    startSleepSchedulers();
    return true;
  }

  sleepEndAt = loadSleepEndAt();
  if (sleepEndAt > 0) {
    startSleepSchedulers();
  }

  function getWatchVideoId(href) {
    try {
      const u = new URL(href || window.location.href);
      return u.searchParams.get('v') || '';
    } catch (e) {
      const m = String(href || '').match(/[?&]v=([^&#]+)/);
      return m ? m[1] : '';
    }
  }

  function isInPipMode(video) {
    if (!video) return false;
    return (
      video.webkitPresentationMode === 'picture-in-picture' ||
      document.pictureInPictureElement === video
    );
  }

  function isPipProtectedNow(video) {
    if (!video || !cfg.bgPlayEnabled || video.ended) return false;
    if (Date.now() - pipProtectionReleasedForNewVideo < 4000) return false;
    if (isInPipMode(video)) return true;
    return (
      video === protectedPipVideo &&
      ((Date.now() - lastHomePipNavTime < 6000) || (Date.now() - lastPipTransitionTime < 4000))
    );
  }

  function isPipStreamLocked(video) {
    if (!video || !isPipProtectedNow(video)) return false;
    const isNonWatch = !/^\/watch/.test(window.location.pathname || '');
    return isNonWatch || (Date.now() - lastHomePipNavTime < 5000);
  }

  const guardedMoviePlayers = new WeakSet();
  function guardMoviePlayerForPip() {
    try {
      const mp = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
      if (!mp || guardedMoviePlayers.has(mp)) return;
      guardedMoviePlayers.add(mp);
      const blockedMethods = [
        'loadVideoById',
        'loadVideoByPlayerVars',
        'loadVideoByUrl',
        'cueVideoById',
        'cueVideoByPlayerVars',
        'stopVideo',
        'clearVideo'
      ];
      blockedMethods.forEach((methodName) => {
        if (typeof mp[methodName] !== 'function') return;
        const origFn = mp[methodName];
        mp[methodName] = function () {
          const activePip = protectedPipVideo || getActiveVideo();
          if (activePip && isPipStreamLocked(activePip)) {
            return;
          }
          return origFn.apply(this, arguments);
        };
      });
    } catch (e) {}
  }

  function updateReturnToWatchPill(active) {
    const existing = document.getElementById('ytp-safari-return-watch-btn');
    if (!active || !protectedWatchVideoId) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const body = document.body || document.documentElement;
    if (!body) return;
    const btn = document.createElement('button');
    btn.id = 'ytp-safari-return-watch-btn';
    btn.type = 'button';
    btn.textContent = '↩ Mở lại video';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const v = protectedPipVideo || getActiveVideo();
      const targetVid = protectedWatchVideoId;
      const resumeSec = Math.floor((v && v.currentTime) || 0);
      if (v && isInPipMode(v) && typeof v.webkitSetPresentationMode === 'function') {
        allowExitPip = true;
        try {
          v.webkitSetPresentationMode('inline');
        } catch (err) {
        } finally {
          allowExitPip = false;
        }
      }
      restoreWatchPageFromPip(targetVid, resumeSec);
    });
    body.appendChild(btn);
  }

  let lastPipHomeOverlayState = null;

  function syncPipHomeOverlayClass() {
    const html = document.documentElement;
    if (!html) return;
    const isNonWatch = !/^\/watch/.test(window.location.pathname || '');
    const active = Boolean(protectedPipVideo && isPipProtectedNow(protectedPipVideo) && isNonWatch);
    if (active !== lastPipHomeOverlayState) {
      lastPipHomeOverlayState = active;
      html.classList.toggle('ytp-safari-pip-home-active', active);
      updateReturnToWatchPill(active);
    }
  }

  function releasePipProtection(forNewVideo) {
    if (forNewVideo) {
      pipProtectionReleasedForNewVideo = Date.now();
    }
    if (protectedPipVideo && protectedPipVideo.classList) {
      protectedPipVideo.classList.remove('ytp-safari-pip-video');
    }
    protectedPipVideo = null;
    protectedWatchVideoId = '';
    lastHomePipNavTime = 0;
    lastPipHomeOverlayState = false;
    if (document.documentElement) {
      document.documentElement.classList.remove('ytp-safari-pip-home-active');
    }
    updateReturnToWatchPill(false);
  }

  // =========================================================
  // 0b. Automatic GitHub Update Checker & In-App Notification Popup
  // =========================================================
  function showUpdateNotificationPopup(remoteVersion, directInstallUrl) {
    const old = document.getElementById('ytp-safari-update-popup');
    if (old) old.remove();

    const popup = document.createElement('div');
    popup.id = 'ytp-safari-update-popup';

    const textCol = document.createElement('div');
    textCol.className = 'ytp-upd-text';

    const title = document.createElement('div');
    title.className = 'ytp-upd-title';
    title.textContent = `Có bản cập nhật mới v${remoteVersion}`;
    textCol.appendChild(title);

    const sub = document.createElement('div');
    sub.className = 'ytp-upd-sub';
    sub.textContent = `Bản hiện tại v${SCRIPT_VERSION} • Chạm "Cập nhật ngay" để cài bản mới nhất từ GitHub`;
    textCol.appendChild(sub);

    const btnRow = document.createElement('div');
    btnRow.className = 'ytp-upd-btns';

    const updateBtn = document.createElement('button');
    updateBtn.id = 'ytp-safari-update-now';
    updateBtn.type = 'button';
    updateBtn.textContent = 'Cập nhật ngay';
    updateBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      popup.remove();
      const targetUrl = directInstallUrl || `${UPDATE_RAW_URL}?v=${encodeURIComponent(remoteVersion)}`;
      try {
        const opened = typeof window.open === 'function' ? window.open(targetUrl, '_blank', 'noopener') : null;
        if (!opened) window.location.href = targetUrl;
      } catch (err) {
        window.location.href = targetUrl;
      }
    });

    const laterBtn = document.createElement('button');
    laterBtn.id = 'ytp-safari-update-later';
    laterBtn.type = 'button';
    laterBtn.textContent = 'Để sau';
    laterBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const meta = loadUpdateMeta();
      meta.dismissedVersion = remoteVersion;
      saveUpdateMeta(meta);
      popup.remove();
    });

    btnRow.appendChild(updateBtn);
    btnRow.appendChild(laterBtn);

    popup.appendChild(textCol);
    popup.appendChild(btnRow);
    (document.body || document.documentElement).appendChild(popup);
  }

  async function resolveUncachedRawUrl(now) {
    try {
      const apiResp = await origFetch(`${UPDATE_COMMITS_API_URL}?t=${now}`, { cache: 'no-store' });
      if (apiResp && apiResp.ok) {
        const data = await apiResp.json();
        const sha = data && typeof data.sha === 'string' && /^[0-9a-f]{7,40}$/i.test(data.sha) ? data.sha : '';
        if (sha) {
          return `https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/${sha}/safari/youtube-premium-shield.user.js`;
        }
      }
    } catch (e) {}
    return `${UPDATE_RAW_URL}?t=${now}`;
  }

  async function fetchLightweightVersionJson(now) {
    try {
      const resp = await origFetch(`${UPDATE_VERSION_JSON_URL}?t=${now}`, { cache: 'no-store' });
      if (!resp || !resp.ok || typeof resp.json !== 'function') return null;
      const data = await resp.json();
      if (data && typeof data.version === 'string' && /^[0-9]+(?:\.[0-9]+)*$/.test(data.version)) {
        return {
          version: data.version,
          url: typeof data.rawUrl === 'string' && data.rawUrl ? data.rawUrl : UPDATE_RAW_URL
        };
      }
    } catch (e) {}
    return null;
  }

  async function checkForGitHubUpdate(forceManual) {
    if (!origFetch) return { status: 'unsupported' };
    const meta = loadUpdateMeta();
    const now = Date.now();
    if (!forceManual && meta.lastCheckedAt && (now - meta.lastCheckedAt < UPDATE_CHECK_INTERVAL_MS)) {
      if (meta.latestVersion && compareVersions(meta.latestVersion, SCRIPT_VERSION) > 0 && meta.dismissedVersion !== meta.latestVersion) {
        showUpdateNotificationPopup(meta.latestVersion, meta.latestUrl || '');
      }
      return { status: 'cached', latestVersion: meta.latestVersion || SCRIPT_VERSION };
    }

    try {
      // Fast path (~150 bytes): fetch safari/version.json directly from raw.githubusercontent.com
      // Avoids api.github.com 60 req/hr IP rate limit on mobile CGNAT and avoids downloading the full 120KB script!
      let remoteVersion = null;
      let fetchUrl = UPDATE_RAW_URL;
      const light = await fetchLightweightVersionJson(now);
      if (light && (!forceManual || compareVersions(light.version, SCRIPT_VERSION) > 0)) {
        remoteVersion = light.version;
        fetchUrl = light.url;
      } else {
        // Fallback (or manual check when version.json may be Fastly-cached): SHA-pinned raw script
        fetchUrl = await resolveUncachedRawUrl(now);
        const resp = await origFetch(fetchUrl, { cache: 'no-store' });
        if (!resp || !resp.ok) return { status: 'error' };
        const text = await resp.text();
        remoteVersion = extractRemoteVersion(text);
      }

      meta.lastCheckedAt = now;
      if (remoteVersion) {
        meta.latestVersion = remoteVersion;
        meta.latestUrl = fetchUrl;
      }
      saveUpdateMeta(meta);

      if (remoteVersion && compareVersions(remoteVersion, SCRIPT_VERSION) > 0) {
        if (forceManual || meta.dismissedVersion !== remoteVersion) {
          showUpdateNotificationPopup(remoteVersion, fetchUrl);
        }
        return { status: 'update-available', latestVersion: remoteVersion };
      }
      return { status: 'up-to-date', latestVersion: remoteVersion || SCRIPT_VERSION };
    } catch (e) {
      return { status: 'error' };
    }
  }

  let getRealHiddenRef = () => false;

  // =========================================================
  // 0c. Single-YouTube-Tab Coordinator & Same-Tab Link Guard (Safari Mobile)
  // =========================================================
  function isYouTubeDomainHref(href) {
    if (!href || typeof href !== 'string') return false;
    try {
      const u = new URL(href, window.location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      const h = u.hostname.toLowerCase();
      return h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' || h.endsWith('.youtu.be');
    } catch (e) {
      return false;
    }
  }

  let tabSyncChannel = null;
  let lastClaimSentAt = 0;

  function yieldToNewerYouTubeTab() {
    shouldBePlaying = false;
    if (typeof markIntentionalStopForSleep === 'function') {
      markIntentionalStopForSleep();
    }
    try {
      const allVids = document.querySelectorAll('video');
      for (let i = 0; i < allVids.length; i++) {
        const v = allVids[i];
        try {
          if (typeof origMediaPauseRef === 'function') origMediaPauseRef.call(v);
          else if (typeof v.pause === 'function') v.pause();
        } catch (e) {}
        if (isInPipMode(v)) {
          allowExitPip = true;
          try {
            if (typeof v.webkitSetPresentationMode === 'function') v.webkitSetPresentationMode('inline');
            else if (typeof document.exitPictureInPicture === 'function') document.exitPictureInPicture().catch(() => {});
          } catch (e) {
          } finally {
            allowExitPip = false;
          }
        }
      }
    } catch (e) {}
    releasePipProtection(true);
    // Attempt to close this superseded tab immediately and retry once after PiP/audio teardown
    const tryClose = () => {
      try {
        if (typeof window.close === 'function') window.close();
      } catch (e) {}
    };
    tryClose();
    setTimeout(tryClose, 60);
  }

  function handleIncomingTabClaim(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.type !== 'CLAIM_YT_TAB' || !payload.tabId || payload.tabId === TAB_INSTANCE_ID) return;
    yieldToNewerYouTubeTab();
  }

  function claimActiveYouTubeTab(reason) {
    const now = Date.now();
    if (now - lastClaimSentAt < 250 && reason !== 'boot') return;
    lastClaimSentAt = now;
    const payload = { type: 'CLAIM_YT_TAB', tabId: TAB_INSTANCE_ID, ts: now, reason: reason || 'active' };
    try {
      if (tabSyncChannel && typeof tabSyncChannel.postMessage === 'function') {
        tabSyncChannel.postMessage(payload);
      }
    } catch (e) {}
    try {
      if (window.localStorage) {
        window.localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch (e) {}
  }

  try {
    if (typeof BroadcastChannel === 'function') {
      tabSyncChannel = new BroadcastChannel(ACTIVE_TAB_CHANNEL_NAME);
      tabSyncChannel.onmessage = (evt) => handleIncomingTabClaim(evt && evt.data);
    }
  } catch (e) {}

  try {
    window.addEventListener('storage', (evt) => {
      if (!evt || evt.key !== ACTIVE_TAB_STORAGE_KEY || !evt.newValue) return;
      try {
        handleIncomingTabClaim(JSON.parse(evt.newValue));
      } catch (e) {}
    });
  } catch (e) {}

  // Keep internal YouTube links opening in the SAME tab instead of spawning duplicate YouTube tabs
  try {
    const origWindowOpen = typeof window.open === 'function' ? window.open.bind(window) : null;
    if (origWindowOpen) {
      window.open = function (url) {
        if (typeof url === 'string' && isYouTubeDomainHref(url)) {
          try {
            window.location.assign(url);
            return window;
          } catch (e) {}
        }
        return origWindowOpen.apply(window, arguments);
      };
    }
  } catch (e) {}

  try {
    document.addEventListener(
      'click',
      (evt) => {
        const target = evt && evt.target;
        const anchor = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
        if (!anchor) return;
        const tgt = String((anchor.getAttribute && anchor.getAttribute('target')) || '').toLowerCase();
        if (!tgt || tgt === '_self') return;
        const href = anchor.getAttribute('href') || '';
        if (isYouTubeDomainHref(href)) {
          anchor.removeAttribute('target');
        }
      },
      true
    );
  } catch (e) {}

  // Claim active YouTube tab immediately at document-start for ALL paths (/watch, /shorts, /results, /@..., /)
  try {
    if (!document.hidden) {
      claimActiveYouTubeTab('start');
    }
  } catch (e) {}

  // =========================================================
  // 1. Safari-Only Background Play, AudioSession, PiP Protection & Fullscreen Exit Fix
  // =========================================================
  if (isSafari) {
    function ensurePlaybackAudioSession() {
      try {
        if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
          navigator.audioSession.type = 'playback';
        }
      } catch (e) {}
    }
    ensurePlaybackAudioSession();

    const docProto = typeof Document !== 'undefined' ? Document.prototype : Object.getPrototypeOf(document);
    const origHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'hidden') || Object.getOwnPropertyDescriptor(document, 'hidden');
    const origVisDesc = Object.getOwnPropertyDescriptor(docProto, 'visibilityState') || Object.getOwnPropertyDescriptor(document, 'visibilityState');
    const origWebkitHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'webkitHidden') || Object.getOwnPropertyDescriptor(document, 'webkitHidden');
    const origWebkitVisDesc = Object.getOwnPropertyDescriptor(docProto, 'webkitVisibilityState') || Object.getOwnPropertyDescriptor(document, 'webkitVisibilityState');

    function getRealHidden() {
      try {
        if (origHiddenDesc && origHiddenDesc.get) return Boolean(origHiddenDesc.get.call(document));
        if (origWebkitHiddenDesc && origWebkitHiddenDesc.get) return Boolean(origWebkitHiddenDesc.get.call(document));
      } catch (e) {}
      return false;
    }
    getRealHiddenRef = getRealHidden;

    function getRealVis() {
      try {
        if (origVisDesc && origVisDesc.get) return origVisDesc.get.call(document);
        if (origWebkitVisDesc && origWebkitVisDesc.get) return origWebkitVisDesc.get.call(document);
      } catch (e) {}
      return 'visible';
    }

    // Only spoof visibility / suppress background events while media is ACTUALLY playing or in PiP!
    // When video is PAUSED and user locks screen, let YouTube receive real hidden/visible transitions so
    // WebKit & YouTube suspend and wake cleanly with ZERO freeze/lag after unlocking the iPhone!
    // shouldBePlaying only bridges the short iOS auto-pause window around lock / PiP transitions.
    // A video that has stayed paused longer than this grace period is treated as truly paused, so a
    // stale shouldBePlaying flag can never keep YouTube stuck in a fake "visible" state after unlock.
    const BG_RESUME_GRACE_MS = 4000;
    function isBgPlayActiveNow() {
      if (!cfg.bgPlayEnabled) return false;
      const v = getActiveVideo();
      if (v && isInPipMode(v)) return true;
      if (v && !v.paused && !v.ended) return true;
      if (shouldBePlaying && v && !v.ended && Date.now() - lastVideoPauseAt < BG_RESUME_GRACE_MS) return true;
      return false;
    }

    // Fast path: when the page is REALLY visible the spoofed value equals the real value, so return it
    // immediately (YouTube reads document.hidden thousands of times in its scheduler right after unlock;
    // running querySelectorAll('video') on every read used to choke the main thread).
    const defineDocGetter = (prop, spoofedVal, realGetter) => {
      try {
        Object.defineProperty(document, prop, {
          configurable: true,
          enumerable: true,
          get: () => {
            const real = realGetter();
            if (real === spoofedVal) return real;
            return isBgPlayActiveNow() ? spoofedVal : real;
          }
        });
      } catch (e) {}
    };

    defineDocGetter('hidden', false, getRealHidden);
    defineDocGetter('webkitHidden', false, getRealHidden);
    defineDocGetter('visibilityState', 'visible', getRealVis);
    defineDocGetter('webkitVisibilityState', 'visible', getRealVis);

    const origHasFocus = typeof document.hasFocus === 'function' ? document.hasFocus.bind(document) : null;
    if (origHasFocus) {
      try {
        document.hasFocus = () => (origHasFocus() || isBgPlayActiveNow());
      } catch (e) {}
    }

    let origWebkitSetPresentationMode = null;
    try {
      if (typeof HTMLVideoElement !== 'undefined' && HTMLVideoElement.prototype) {
        Object.defineProperty(HTMLVideoElement.prototype, 'disablePictureInPicture', {
          configurable: true,
          get: () => false,
          set: () => {}
        });
        Object.defineProperty(HTMLVideoElement.prototype, 'disableRemotePlayback', {
          configurable: true,
          get: () => false,
          set: () => {}
        });
        if (typeof HTMLVideoElement.prototype.webkitSetPresentationMode === 'function') {
          origWebkitSetPresentationMode = HTMLVideoElement.prototype.webkitSetPresentationMode;
          HTMLVideoElement.prototype.webkitSetPresentationMode = function (mode) {
            if (!allowExitPip && cfg.bgPlayEnabled && mode !== 'picture-in-picture' && isPipProtectedNow(this)) {
              return;
            }
            return origWebkitSetPresentationMode.call(this, mode);
          };
        }
      }
      if (typeof document.exitPictureInPicture === 'function') {
        const origExitPip = document.exitPictureInPicture.bind(document);
        document.exitPictureInPicture = function () {
          if (!allowExitPip && cfg.bgPlayEnabled && document.pictureInPictureElement && isPipProtectedNow(document.pictureInPictureElement)) {
            return Promise.resolve();
          }
          return origExitPip();
        };
      }
    } catch (e) {}

    // Track SPA history transitions to Home ('/') only — ignore Safari's ?ra=m replaceState on /watch!
    try {
      if (window.history) {
        const origPushState = typeof window.history.pushState === 'function' ? window.history.pushState.bind(window.history) : null;
        const origReplaceState = typeof window.history.replaceState === 'function' ? window.history.replaceState.bind(window.history) : null;
        const checkHomeTransition = (beforePath, nextUrl) => {
          try {
            const afterPath = nextUrl !== undefined && nextUrl !== null
              ? new URL(String(nextUrl), window.location.href).pathname
              : (window.location.pathname || '');
            if (afterPath === '/' && beforePath !== '/') {
              lastSpaHomeNavTime = Date.now();
            }
          } catch (e) {}
        };
        if (origPushState) {
          window.history.pushState = function (state, title, url) {
            const beforePath = window.location.pathname || '';
            const res = origPushState.apply(window.history, arguments);
            checkHomeTransition(beforePath, url);
            syncPipHomeOverlayClass();
            return res;
          };
        }
        if (origReplaceState) {
          window.history.replaceState = function (state, title, url) {
            const beforePath = window.location.pathname || '';
            const res = origReplaceState.apply(window.history, arguments);
            checkHomeTransition(beforePath, url);
            syncPipHomeOverlayClass();
            return res;
          };
        }
      }
    } catch (e) {}

    // Protect active PiP video's blob URL from being revoked during SPA Home navigation
    // (NOTE: never block Node.removeChild or MediaSource.removeSourceBuffer, as YouTube's
    // while-loops over firstChild / sourceBuffers.length would spin forever and freeze the page!)
    try {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        const origRevokeObjectURL = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = function (url) {
          if (protectedPipVideo && isPipProtectedNow(protectedPipVideo) && url && (url === protectedPipVideo.src || url === protectedPipVideo.currentSrc)) {
            return;
          }
          return origRevokeObjectURL(url);
        };
      }
    } catch (e) {}

    try {
      if (typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype) {
        const origSrcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
        if (origSrcDesc && origSrcDesc.set && origSrcDesc.get) {
          Object.defineProperty(HTMLMediaElement.prototype, 'src', {
            configurable: true,
            enumerable: true,
            get() {
              return origSrcDesc.get.call(this);
            },
            set(val) {
              if (this && this.tagName === 'VIDEO') {
                // On Home / during Home PiP nav, block ANY src replacement (prevents Home inline auto-preview hijacking PiP!)
                if (isPipStreamLocked(this)) {
                  return;
                }
                if (isPipProtectedNow(this) && (!val || val === '')) {
                  return;
                }
              }
              return origSrcDesc.set.call(this, val);
            }
          });
        }
        const origSrcObjDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
        if (origSrcObjDesc && origSrcObjDesc.set && origSrcObjDesc.get) {
          Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
            configurable: true,
            enumerable: true,
            get() {
              return origSrcObjDesc.get.call(this);
            },
            set(val) {
              if (this && this.tagName === 'VIDEO') {
                if (isPipStreamLocked(this)) {
                  return;
                }
                if (isPipProtectedNow(this) && val === null) {
                  return;
                }
              }
              return origSrcObjDesc.set.call(this, val);
            }
          });
        }
        const origMutedDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'muted');
        if (origMutedDesc && origMutedDesc.set && origMutedDesc.get) {
          Object.defineProperty(HTMLMediaElement.prototype, 'muted', {
            configurable: true,
            enumerable: true,
            get() {
              return origMutedDesc.get.call(this);
            },
            set(val) {
              // Prevent Home feed muted inline-preview from muting active PiP audio
              if (this && this.tagName === 'VIDEO' && val === true && isPipStreamLocked(this)) {
                return;
              }
              return origMutedDesc.set.call(this, val);
            }
          });
        }
        const origCurrentTimeDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
        if (origCurrentTimeDesc && origCurrentTimeDesc.set && origCurrentTimeDesc.get) {
          Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
            configurable: true,
            enumerable: true,
            get() {
              return origCurrentTimeDesc.get.call(this);
            },
            set(val) {
              // Prevent player teardown / Home preview from rewinding active PiP video back to 0:00
              if (this && this.tagName === 'VIDEO' && isPipStreamLocked(this)) {
                const cur = origCurrentTimeDesc.get.call(this);
                if (Number(val) <= 0.5 && cur > 2) {
                  return;
                }
              }
              return origCurrentTimeDesc.set.call(this, val);
            }
          });
        }
      }
    } catch (e) {}

    const BLOCKED_DOC_WIN_EVENTS = new Set([
      'visibilitychange',
      'webkitvisibilitychange',
      'pagehide',
      'freeze'
    ]);
    const BLOCKED_PIP_EVENTS = new Set([
      'webkitpresentationmodechanged',
      'enterpictureinpicture',
      'leavepictureinpicture'
    ]);
    const origAddEventListener =
      typeof EventTarget !== 'undefined' && EventTarget.prototype && EventTarget.prototype.addEventListener;
    const origRemoveEventListener =
      typeof EventTarget !== 'undefined' && EventTarget.prototype && EventTarget.prototype.removeEventListener;
    let internalListenerDepth = 0;

    // One stable wrapper per (listener, type, capture): keeps native de-duplication working and lets
    // removeEventListener() actually detach it. Without this, every add created a NEW wrapper that could
    // never be removed, so detached YouTube components piled up hundreds of stale visibilitychange
    // handlers that ALL fired at once on unlock and froze the page.
    const wrappedListenerStore = new WeakMap();
    const listenerKey = (type, options) =>
      `${type}|${(typeof options === 'boolean' ? options : Boolean(options && options.capture)) ? 1 : 0}`;
    function getStableWrapper(listener, type, options, factory) {
      let perListener = wrappedListenerStore.get(listener);
      if (!perListener) {
        perListener = new Map();
        wrappedListenerStore.set(listener, perListener);
      }
      const key = listenerKey(type, options);
      let wrapper = perListener.get(key);
      if (!wrapper) {
        wrapper = factory();
        perListener.set(key, wrapper);
      }
      return wrapper;
    }

    // Only HIDE-direction lifecycle events are ever suppressed. Wake-up events (visible / pageshow / focus)
    // always reach YouTube so it can never be left believing the page is still hidden after unlock.
    function isHideDirectionEvent(type) {
      if (type === 'visibilitychange' || type === 'webkitvisibilitychange') return getRealHidden();
      return type === 'pagehide' || type === 'freeze' || type === 'blur';
    }

    function addInternalListener(target, type, fn, opts) {
      if (!target || typeof target.addEventListener !== 'function') return;
      internalListenerDepth++;
      try {
        target.addEventListener(type, fn, opts);
      } finally {
        internalListenerDepth--;
      }
    }

    if (typeof origAddEventListener === 'function') {
      try {
        EventTarget.prototype.addEventListener = function (type, listener, options) {
          if (internalListenerDepth === 0 && cfg.bgPlayEnabled && typeof listener === 'function') {
            if (
              (this === document || this === window) &&
              (BLOCKED_DOC_WIN_EVENTS.has(type) || (this === window && type === 'blur'))
            ) {
              // Wrap instead of permanently dropping: suppress ONLY while video is actively playing/PiP,
              // so when video is PAUSED and screen locks/unlocks, YouTube suspends & recovers cleanly!
              const wrappedBg = getStableWrapper(listener, type, options, () => function (evt) {
                if (isHideDirectionEvent(type) && isBgPlayActiveNow()) {
                  return;
                }
                return listener.call(this, evt);
              });
              return origAddEventListener.call(this, type, wrappedBg, options);
            }
            // Suppress YouTube's PiP presentation-mode listeners while keeping native fullscreen listeners working
            if (BLOCKED_PIP_EVENTS.has(type)) {
              if (type !== 'webkitpresentationmodechanged') {
                return;
              }
              const wrapped = getStableWrapper(listener, type, options, () => function (evt) {
                const target = (evt && evt.target) || this;
                if (cfg.bgPlayEnabled && target && (target.webkitPresentationMode === 'picture-in-picture' || isPipProtectedNow(target))) {
                  return;
                }
                return listener.call(this, evt);
              });
              return origAddEventListener.call(this, type, wrapped, options);
            }
          }
          return origAddEventListener.call(this, type, listener, options);
        };
      } catch (e) {}
    }

    if (typeof origRemoveEventListener === 'function') {
      try {
        EventTarget.prototype.removeEventListener = function (type, listener, options) {
          if (typeof listener === 'function') {
            const perListener = wrappedListenerStore.get(listener);
            const wrapper = perListener && perListener.get(listenerKey(type, options));
            if (wrapper) {
              origRemoveEventListener.call(this, type, wrapper, options);
            }
          }
          return origRemoveEventListener.call(this, type, listener, options);
        };
      } catch (e) {}
    }

    // Wrap inline onvisibilitychange / onpagehide / onblur property assignments so they only fire when paused
    [
      [document, 'onvisibilitychange'],
      [document, 'onwebkitvisibilitychange'],
      [window, 'onpagehide'],
      [window, 'onblur'],
      [window, 'onfreeze']
    ].forEach(([obj, prop]) => {
      try {
        const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(obj), prop) || Object.getOwnPropertyDescriptor(obj, prop);
        if (!desc || !desc.set) return;
        let storedFn = null;
        Object.defineProperty(obj, prop, {
          configurable: true,
          get: () => storedFn,
          set: (fn) => {
            storedFn = typeof fn === 'function' ? fn : null;
            desc.set.call(
              obj,
              storedFn
                ? function (evt) {
                    const evtType = (evt && evt.type) || prop.slice(2);
                    if (isHideDirectionEvent(evtType) && isBgPlayActiveNow()) return;
                    return storedFn.call(this, evt);
                  }
                : null
            );
          }
        });
      } catch (e) {}
    });

    let lastBackgroundTime = 0;
    let lastFullscreenExitTime = 0;
    let lastPauseControlTapTime = 0;
    let resumeAttempts = 0;
    let intentionalMediaSessionPause = false;
    let lastPresentationMode = 'inline';

    function isLikelyPlayPauseControl(target) {
      if (!target || typeof target.closest !== 'function') return false;
      const btn = target.closest(
        '.ytp-play-button, .player-control-play-pause-icon, .icon-button[aria-label], button[aria-label], [role="button"][aria-label]'
      );
      if (!btn) return false;
      if (btn.classList && (btn.classList.contains('ytp-play-button') || btn.classList.contains('player-control-play-pause-icon'))) {
        return true;
      }
      const label = String((btn.getAttribute && btn.getAttribute('aria-label')) || '').toLowerCase();
      if (/full\s*screen|toàn màn hình|miniplayer|thu nhỏ|pip/.test(label)) {
        return false;
      }
      return /pause|tạm dừng|dừng phát|play video|phát video/.test(label);
    }

    function isLikelyPauseControl(target) {
      if (!isLikelyPlayPauseControl(target)) return false;
      const v = getActiveVideo();
      // Only treat tap as intentional PAUSE when video is currently playing (or label explicitly says pause)
      if (v && !v.paused && !v.ended) return true;
      const btn = target.closest(
        '.ytp-play-button, .player-control-play-pause-icon, .icon-button[aria-label], button[aria-label], [role="button"][aria-label]'
      );
      const label = String((btn && btn.getAttribute && btn.getAttribute('aria-label')) || '').toLowerCase();
      return /pause|tạm dừng|dừng phát/.test(label);
    }

    ['touchstart', 'pointerdown', 'click'].forEach((t) => {
      addInternalListener(
        window,
        t,
        (evt) => {
          ensurePlaybackAudioSession();
          if (isLikelyPauseControl(evt.target)) {
            lastPauseControlTapTime = Date.now();
          }
          // If user is browsing Home with PiP active and taps a NEW video card, STOP the old floating PiP
          // (pause + exit PiP) before YouTube opens the new video, so only ONE video ever plays.
          if (t === 'click' && !/^\/watch/.test(window.location.pathname || '')) {
            const target = evt && evt.target;
            const watchLink = target && typeof target.closest === 'function' && target.closest(
              'a[href*="/watch"], a[href*="/shorts"], ytm-media-item, ytm-compact-video-renderer, ytm-video-with-context-renderer, ytm-rich-item-renderer, ytm-reel-item-renderer, ytm-lockup-view-model'
            );
            if (watchLink) {
              const floatingPip = getFloatingPipVideo();
              if (floatingPip) {
                stopFloatingPipForNewVideo(floatingPip);
              } else if (protectedPipVideo) {
                releasePipProtection(true);
              }
            }
          }
        },
        true
      );
    });

    function isUserIntentionalPause(now) {
      return intentionalMediaSessionPause || (now - lastPauseControlTapTime < 750);
    }

    // The video currently floating in iOS PiP (or being handed over to PiP during the swipe/logo Home transition)
    function getFloatingPipVideo() {
      try {
        const el = document.pictureInPictureElement;
        if (el && el.tagName === 'VIDEO') return el;
      } catch (e) {}
      const vids = document.querySelectorAll('video');
      for (let i = 0; i < vids.length; i++) {
        if (vids[i].webkitPresentationMode === 'picture-in-picture') return vids[i];
      }
      if (protectedPipVideo && !protectedPipVideo.paused && isPipProtectedNow(protectedPipVideo)) {
        return protectedPipVideo;
      }
      return null;
    }

    // Home / browse feed pages where YouTube runs muted "play while scrolling" inline previews
    function isFeedBrowsePath() {
      return !/^\/(?:watch|shorts|live)\b/.test(window.location.pathname || '');
    }

    function makeAutoplayBlockedError() {
      try {
        if (typeof DOMException === 'function') {
          return new DOMException('Inline preview blocked while PiP is playing', 'NotAllowedError');
        }
      } catch (e) {}
      const err = new Error('Inline preview blocked while PiP is playing');
      err.name = 'NotAllowedError';
      return err;
    }

    // User picked ANOTHER video: pause the old floating PiP and close it so audio never overlaps
    function stopFloatingPipForNewVideo(pipVideo) {
      releasePipProtection(true);
      if (!pipVideo) return;
      shouldBePlaying = false;
      lastPauseControlTapTime = Date.now();
      try {
        if (typeof origMediaPauseRef === 'function') origMediaPauseRef.call(pipVideo);
        else if (typeof pipVideo.pause === 'function') pipVideo.pause();
      } catch (e) {}
      if (isInPipMode(pipVideo)) {
        allowExitPip = true;
        try {
          if (typeof pipVideo.webkitSetPresentationMode === 'function') {
            pipVideo.webkitSetPresentationMode('inline');
          } else if (typeof document.exitPictureInPicture === 'function') {
            const p = document.exitPictureInPicture();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch (e) {
        } finally {
          allowExitPip = false;
        }
      }
    }

    function shouldBlockJsPause(video, now) {
      if (!cfg.bgPlayEnabled || !video || video.ended || !shouldBePlaying) return false;
      if (isUserIntentionalPause(now)) return false;

      const recentlyBg = now - lastBackgroundTime < 4500;
      const recentlyExitedFs = now - lastFullscreenExitTime < 1200;
      const recentlyEnteredPip = now - lastPipTransitionTime < 1200;
      const recentlyRestoredFromPip = now - lastPipExitRestoreTime < 1200;
      const recentlyNavHomeWithPip = isPipProtectedNow(video);

      return recentlyBg || recentlyExitedFs || recentlyEnteredPip || recentlyRestoredFromPip || recentlyNavHomeWithPip;
    }

    function shouldAutoResumeNativePause(video, now) {
      if (!cfg.bgPlayEnabled || !video || video.ended || !shouldBePlaying) return false;
      if (isUserIntentionalPause(now)) return false;
      if (isInPipMode(video)) return false;

      const recentlyBg = now - lastBackgroundTime < 4500;
      const recentlyExitedFs = now - lastFullscreenExitTime < 1200;
      const recentlyRestoredFromPip = now - lastPipExitRestoreTime < 1200;
      return recentlyBg || recentlyExitedFs || recentlyRestoredFromPip;
    }

    const origMediaPause =
      typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype && HTMLMediaElement.prototype.pause;
    origMediaPauseRef = origMediaPause || null;
    markIntentionalStopForSleep = () => {
      intentionalMediaSessionPause = true;
      shouldBePlaying = false;
    };
    if (typeof origMediaPause === 'function') {
      try {
        HTMLMediaElement.prototype.pause = function () {
          const now = Date.now();
          if (this && this.tagName === 'VIDEO' && shouldBlockJsPause(this, now)) {
            return;
          }
          return origMediaPause.apply(this, arguments);
        };
      } catch (e) {}
    }

    // Block Home-feed inline previews ("play while scrolling") from starting while a PiP video is playing
    const origMediaPlay =
      typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype && HTMLMediaElement.prototype.play;
    if (typeof origMediaPlay === 'function') {
      try {
        HTMLMediaElement.prototype.play = function () {
          if (cfg.bgPlayEnabled && this && this.tagName === 'VIDEO' && isFeedBrowsePath()) {
            const floatingPip = getFloatingPipVideo();
            if (floatingPip && floatingPip !== this) {
              return Promise.reject(makeAutoplayBlockedError());
            }
          }
          return origMediaPlay.apply(this, arguments);
        };
      } catch (e) {}
    }

    // Safety net for autoplay attributes / internal play paths: only ONE video may play while PiP is up
    addInternalListener(
      document,
      'play',
      (evt) => {
        const target = evt && evt.target;
        if (!cfg.bgPlayEnabled || !target || target.tagName !== 'VIDEO') return;
        const floatingPip = getFloatingPipVideo();
        if (!floatingPip || floatingPip === target) return;
        if (isFeedBrowsePath()) {
          // Home inline preview slipped through -> stop it immediately, keep PiP playing
          try {
            if (typeof origMediaPause === 'function') origMediaPause.call(target);
          } catch (e) {}
          return;
        }
        // A different video started on /watch or /shorts (user opened a new video) -> stop the old PiP
        stopFloatingPipForNewVideo(floatingPip);
      },
      true
    );

    const origMediaLoad =
      typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype && HTMLMediaElement.prototype.load;
    if (typeof origMediaLoad === 'function') {
      try {
        HTMLMediaElement.prototype.load = function () {
          if (this && this.tagName === 'VIDEO' && isPipProtectedNow(this)) {
            return;
          }
          return origMediaLoad.apply(this, arguments);
        };
      } catch (e) {}
    }

    const origRemoveAttr = typeof Element !== 'undefined' && Element.prototype && Element.prototype.removeAttribute;
    if (typeof origRemoveAttr === 'function') {
      try {
        Element.prototype.removeAttribute = function (name) {
          if (name === 'src' && this && this.tagName === 'VIDEO' && isPipProtectedNow(this)) {
            return;
          }
          return origRemoveAttr.call(this, name);
        };
      } catch (e) {}
    }

    addInternalListener(
      window,
      'navigate',
      (evt) => {
        const href = evt && evt.detail && evt.detail.href;
        if (href === '/') {
          lastHomeNavigateEventTime = Date.now();
        }
      },
      true
    );

    const origSetAttr = typeof Element !== 'undefined' && Element.prototype && Element.prototype.setAttribute;
    if (typeof origSetAttr === 'function') {
      try {
        Element.prototype.setAttribute = function (name, val) {
          if (name === 'src' && this && this.tagName === 'VIDEO') {
            if (isPipStreamLocked(this)) {
              return;
            }
            if ((!val || val === '') && isPipProtectedNow(this)) {
              return;
            }
          }
          return origSetAttr.call(this, name, val);
        };
      } catch (e) {}
    }

    function tryPlaySync(video) {
      if (!cfg.bgPlayEnabled || !video || !video.paused || video.ended || !shouldBePlaying) return;
      if (isUserIntentionalPause(Date.now())) return;
      ensurePlaybackAudioSession();
      try {
        if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
      } catch (e) {}
      try {
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            try {
              const mp = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
              if (mp && typeof mp.playVideo === 'function') mp.playVideo();
            } catch (err) {}
          });
        }
      } catch (e) {}
    }

    function safeResumeVideo(video, delays) {
      if (!video || video.ended || !shouldBePlaying) return;
      tryPlaySync(video);
      delays.forEach((ms) => setTimeout(() => tryPlaySync(video), ms));
    }

    // Screen unlocked / tab restored: drop every stale background-play state so the page wakes cleanly
    function recoverAfterWake(v) {
      if (protectedPipVideo && !isInPipMode(protectedPipVideo) && (Date.now() - lastHomePipNavTime > 5000)) {
        releasePipProtection(false);
      }
      if (v && v.paused && !isInPipMode(v) && Date.now() - lastVideoPauseAt > BG_RESUME_GRACE_MS) {
        shouldBePlaying = false;
        resumeAttempts = 0;
        intentionalMediaSessionPause = false;
      }
      const hint = document.getElementById('ytp-safari-swipe-hint');
      if (hint) {
        hint.style.display = 'none';
        hint.style.opacity = '0';
      }
      checkSleepTimerTick(v);
    }

    const WAKE_EVENT_TYPES = new Set(['visibilitychange', 'webkitvisibilitychange', 'pageshow', 'focus', 'resume']);

    const onBgEvent = (evt) => {
      if (!cfg.bgPlayEnabled) return;
      // focus/blur are captured for EVERY element; only window/document level ones mean app switching
      if ((evt.type === 'blur' || evt.type === 'focus') && evt.target && evt.target !== window && evt.target !== document) {
        return;
      }
      const hiddenNow = getRealHidden();
      const v = getActiveVideo();

      if (hiddenNow || evt.type === 'pagehide' || evt.type === 'freeze') {
        noteHiddenForResumeRecovery(v);
      } else if (WAKE_EVENT_TYPES.has(evt.type)) {
        noteVisibleForResumeRecovery(v);
      }
      // Waking up (screen unlocked): recover state and ALWAYS let the event reach YouTube untouched.
      // Swallowing the "visible" event used to leave YouTube frozen in background mode (paused frame, no taps).
      if (!hiddenNow && WAKE_EVENT_TYPES.has(evt.type)) {
        recoverAfterWake(v);
        claimActiveYouTubeTab('wake');
        return;
      }

      // If video is PAUSED (and not in PiP), do NOT block or interfere with lock/unlock events at all!
      // Letting YouTube & WebKit sleep/wake naturally eliminates post-unlock UI freeze/lag!
      if (!isBgPlayActiveNow()) {
        return;
      }

      // NEVER disable videoTracks or interfere with active/transitioning iOS PiP when exiting Safari!
      if (v && isInPipMode(v)) {
        if (evt && typeof evt.stopImmediatePropagation === 'function') {
          evt.stopImmediatePropagation();
        }
        return;
      }
      if (evt.type === 'pagehide' || evt.type === 'freeze' || evt.type === 'blur' || hiddenNow) {
        lastBackgroundTime = Date.now();
        resumeAttempts = 0;
        ensurePlaybackAudioSession();
        try {
          if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        } catch (e) {}
        if (v && shouldBePlaying && !v.ended) {
          if (v.paused) {
            tryPlaySync(v);
          }
          // Watchdog for non-PiP inline background playback: iOS often pauses 200-1600ms AFTER visibilitychange
          [120, 400, 900, 1600].forEach((ms) => {
            setTimeout(() => {
              if (!cfg.bgPlayEnabled || !shouldBePlaying || !v || v.ended || isInPipMode(v)) return;
              if (isUserIntentionalPause(Date.now())) return;
              if (v.paused) tryPlaySync(v);
            }, ms);
          });
        }
      }
      if (evt && typeof evt.stopImmediatePropagation === 'function') {
        evt.stopImmediatePropagation();
      }
    };
    ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'pageshow', 'freeze', 'resume', 'blur', 'focus'].forEach((t) => {
      addInternalListener(window, t, onBgEvent, true);
      addInternalListener(document, t, onBgEvent, true);
    });

    // =========================================================
    // Post-lock resume recovery
    // After a PAUSED video sits behind the lock screen for a while, iOS WebKit may tear down the media
    // pipeline (ManagedMediaSource buffers evicted, decoder/audio session released). YouTube still shows
    // the paused frame, but tapping Play does nothing or plays/pauses instantly. When the user asks to
    // play after such a lock, we verify playback really starts and escalate step by step until it does.
    // =========================================================
    const RESUME_RECOVERY_MIN_AWAY_MS = 15000;
    const RESUME_RECOVERY_ARM_MS = 6 * 60 * 60 * 1000;
    let hiddenSinceAt = 0;
    let pausedWhenHidden = false;
    let resumeRecoveryArmedUntil = 0;
    let resumeRecoveryRunning = false;
    let lastPlayerTapAt = 0;

    function noteHiddenForResumeRecovery(v) {
      if (hiddenSinceAt) return;
      hiddenSinceAt = Date.now();
      pausedWhenHidden = Boolean(v && v.paused && !v.ended && !isInPipMode(v));
    }

    function noteVisibleForResumeRecovery(v) {
      if (!hiddenSinceAt) return;
      const away = Date.now() - hiddenSinceAt;
      hiddenSinceAt = 0;
      const pausedAtWake = Boolean(v && v.paused && !v.ended && !isInPipMode(v));
      if ((pausedWhenHidden || pausedAtWake) && away >= RESUME_RECOVERY_MIN_AWAY_MS) {
        resumeRecoveryArmedUntil = Date.now() + RESUME_RECOVERY_ARM_MS;
      }
      pausedWhenHidden = false;
    }

    function showRecoveryToast(msg) {
      try {
        const old = document.getElementById('ytp-safari-sleep-toast');
        if (old) old.remove();
        const toast = document.createElement('div');
        toast.id = 'ytp-safari-sleep-toast';
        toast.textContent = msg;
        toast.addEventListener('click', () => toast.remove());
        (document.body || document.documentElement).appendChild(toast);
        setTimeout(() => {
          if (toast.parentNode) toast.remove();
        }, 4000);
      } catch (e) {}
    }

    function isResumeRecoveryArmed() {
      return resumeRecoveryArmedUntil > Date.now() && /^\/(?:watch|shorts)/.test(window.location.pathname || '');
    }

    function isPlaybackHealthy(v, startTime) {
      return Boolean(
        v && !v.paused && !v.ended && (v.readyState || 0) >= 2 && (Number(v.currentTime) || 0) > startTime + 0.15
      );
    }

    function getMoviePlayerApi() {
      return document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    }

    function scheduleResumeRecovery(v) {
      if (!v || resumeRecoveryRunning || !isResumeRecoveryArmed()) return;
      resumeRecoveryRunning = true;
      const requestedAt = Date.now();
      const startTime = Number(v.currentTime) || 0;
      const videoId = getWatchVideoId();

      const finish = (healthy) => {
        resumeRecoveryRunning = false;
        if (healthy) resumeRecoveryArmedUntil = 0;
      };
      // The user tapped again (e.g. pressed Pause on purpose) -> stop helping immediately
      const userChangedMind = () => lastPlayerTapAt - requestedAt > 400 || v !== getActiveVideo();

      const doLastResortReload = (cur, reloaded) => {
        if (isPlaybackHealthy(cur, reloaded ? 0 : startTime) || (cur && !cur.paused && (cur.readyState || 0) >= 2)) {
          return finish(true);
        }
        if (userChangedMind()) return finish(false);
        // Never force-reload if the device is offline
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          return finish(false);
        }
        finish(false);
        resumeRecoveryArmedUntil = 0;
        if (videoId) {
          showRecoveryToast('⟳ Đang khôi phục video sau khi khóa máy...');
          const t = Math.floor(startTime);
          const url = `/watch?v=${encodeURIComponent(videoId)}${t > 1 ? `&t=${t}s` : ''}`;
          try {
            if (typeof window.location.replace === 'function') window.location.replace(url);
            else window.location.assign(url);
          } catch (e) {}
        }
      };

      setTimeout(() => {
        if (isPlaybackHealthy(v, startTime)) return finish(true);
        if (userChangedMind()) return finish(false);
        // Step 1 (600ms): re-activate the audio session, re-seek (forces YouTube to refetch evicted buffers) and play
        shouldBePlaying = true;
        lastPauseControlTapTime = 0;
        ensurePlaybackAudioSession();
        const mp = getMoviePlayerApi();
        try {
          if (mp && typeof mp.seekTo === 'function') mp.seekTo(startTime, true);
        } catch (e) {}
        try {
          if (mp && typeof mp.playVideo === 'function') mp.playVideo();
        } catch (e) {}
        try {
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (e) {}

        setTimeout(() => {
          if (isPlaybackHealthy(v, startTime)) return finish(true);
          if (userChangedMind()) return finish(false);
          // Step 2 (1400ms): ask YouTube's player to reload the same video at the same second
          const mp2 = getMoviePlayerApi();
          let reloaded = false;
          try {
            if (mp2 && videoId && typeof mp2.loadVideoById === 'function') {
              mp2.loadVideoById(videoId, Math.floor(startTime));
              reloaded = true;
            }
          } catch (e) {}

          setTimeout(() => {
            const cur = getActiveVideo() || v;
            if (isPlaybackHealthy(cur, reloaded ? 0 : startTime) || (cur && !cur.paused && (cur.readyState || 0) >= 2)) {
              return finish(true);
            }
            if (userChangedMind()) return finish(false);
            // If slow 4G is actively downloading (NETWORK_LOADING === 2) and not paused, give one extra grace window
            if (cur && !cur.paused && cur.networkState === 2) {
              setTimeout(() => doLastResortReload(getActiveVideo() || cur, reloaded), 2500);
              return;
            }
            doLastResortReload(cur, reloaded);
          }, 2600);
        }, 1400);
      }, 600);
    }

    // Detect the user's intent to resume: tapping the Play control, or YouTube calling play() on the video
    ['touchend', 'click'].forEach((t) => {
      addInternalListener(
        window,
        t,
        (evt) => {
          const target = evt && evt.target;
          if (!target || typeof target.closest !== 'function') return;
          if (!target.closest('#player-container-id, #player, #movie_player, .html5-video-player, .player-controls-content')) return;
          lastPlayerTapAt = Date.now();
          if (!isResumeRecoveryArmed() || resumeRecoveryRunning) return;
          const v = getActiveVideo();
          if (v && v.paused && !v.ended && isLikelyPlayPauseControl(target)) {
            scheduleResumeRecovery(v);
          }
        },
        true
      );
    });
    addInternalListener(
      document,
      'play',
      (evt) => {
        const target = evt && evt.target;
        if (!target || target.tagName !== 'VIDEO' || !isResumeRecoveryArmed()) return;
        if (target !== getActiveVideo()) return;
        scheduleResumeRecovery(target);
      },
      true
    );

    function handlePresentationModeChange(video, evt) {
      if (!video || video.tagName !== 'VIDEO') return;
      const mode = video.webkitPresentationMode || 'inline';
      const prev = videoPrevPresentationMode.get(video) || lastPresentationMode || 'inline';
      if (prev === mode && mode !== 'picture-in-picture') return;
      videoPrevPresentationMode.set(video, mode);
      lastPresentationMode = mode;

      if (mode === 'picture-in-picture') {
        lastPipTransitionTime = Date.now();
        protectedPipVideo = video;
        if (!protectedWatchVideoId) protectedWatchVideoId = getWatchVideoId();
        if (video.classList) video.classList.add('ytp-safari-pip-video');
        syncPipHomeOverlayClass();
        if (cfg.bgPlayEnabled && evt && typeof evt.stopImmediatePropagation === 'function') {
          evt.stopImmediatePropagation();
        }
      } else if (mode === 'inline' && prev === 'fullscreen') {
        lastFullscreenExitTime = Date.now();
        if (shouldBePlaying) {
          safeResumeVideo(video, [60, 220, 480]);
        }
      } else if (mode === 'inline' || mode === 'fullscreen') {
        const wasPipOnNonWatch =
          (prev === 'picture-in-picture' || video === protectedPipVideo) &&
          !/^\/watch/.test(window.location.pathname || '') &&
          Boolean(protectedWatchVideoId) &&
          (prev === 'picture-in-picture' ? (Date.now() - lastHomePipNavTime > 250) : (Date.now() - lastHomePipNavTime > 800));

        if (wasPipOnNonWatch) {
          // Check playback state IMMEDIATELY at t=0ms BEFORE YouTube/WebKit can pause an inline hidden video!
          // On iOS AVKit: tapping Expand keeps video playing (!video.paused), whereas tapping Close (X) pauses it.
          const wasPlayingAtExit = !video.paused && !video.ended;
          const targetVid = protectedWatchVideoId;
          const resumeSec = Math.floor(video.currentTime || 0);
          if (wasPlayingAtExit) {
            lastPipExitRestoreTime = Date.now();
            shouldBePlaying = true;
            restoreWatchPageFromPip(targetVid, resumeSec);
            safeResumeVideo(video, [80, 260, 520]);
          } else if (video === protectedPipVideo) {
            releasePipProtection(false);
          }
        } else if (video === protectedPipVideo && (Date.now() - lastHomePipNavTime > 1200)) {
          releasePipProtection(false);
        }
      }
    }

    // Global capture-phase listener guarantees we NEVER miss webkitpresentationmodechanged even on newly created videos
    addInternalListener(
      document,
      'webkitpresentationmodechanged',
      (evt) => {
        if (evt && evt.target && evt.target.tagName === 'VIDEO') {
          handlePresentationModeChange(evt.target, evt);
        }
      },
      true
    );

    const hookedVideos = new WeakSet();
    const hookVideo = (video) => {
      if (!video || hookedVideos.has(video)) return;
      hookedVideos.add(video);

      try {
        video.removeAttribute('disablepictureinpicture');
        video.removeAttribute('disableremoteplayback');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.playsInline = true;
      } catch (e) {}

      if (!video.paused && !video.ended) {
        shouldBePlaying = true;
      }

      const syncRate = () => {
        if (Math.abs(video.playbackRate - cfg.speed) > 0.01) {
          try {
            video.preservesPitch = true;
            video.webkitPreservesPitch = true;
            video.playbackRate = cfg.speed;
          } catch (e) {}
        }
      };

      addInternalListener(video, 'loadedmetadata', syncRate);
      addInternalListener(video, 'play', () => {
        resumeAttempts = 0;
        intentionalMediaSessionPause = false;
        shouldBePlaying = true;
        ensurePlaybackAudioSession();
        syncRate();
        runFallbackAdSkipper();
        claimActiveYouTubeTab('play');
        if (typeof setupMediaSessionRef === 'function') setupMediaSessionRef();
        try {
          if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        } catch (e) {}
      });
      addInternalListener(video, 'playing', () => {
        resumeAttempts = 0;
        intentionalMediaSessionPause = false;
        shouldBePlaying = true;
        ensurePlaybackAudioSession();
      });
      addInternalListener(video, 'ended', () => {
        shouldBePlaying = false;
        if (video === protectedPipVideo && !/^\/watch/.test(window.location.pathname || '')) {
          // Allow playlist next-track or clean up stale PiP overlay when standalone video finishes
          setTimeout(() => {
            if (video === protectedPipVideo && video.ended && !isInPipMode(video)) {
              releasePipProtection(false);
            } else {
              syncPipHomeOverlayClass();
            }
          }, 1200);
        }
      });
      // iOS keeps firing 'timeupdate' during lock-screen & PiP playback even when setInterval is throttled!
      addInternalListener(video, 'timeupdate', () => {
        if (sleepEndAt > 0 && Date.now() >= sleepEndAt) {
          triggerSleepTimerStop(video);
        }
        runFallbackAdSkipper();
      });
      addInternalListener(video, 'ratechange', () => {
        if (cfg.speed > 2 && Math.abs(video.playbackRate - cfg.speed) > 0.01 && video.playbackRate <= 2) {
          syncRate();
        }
      });

      addInternalListener(
        video,
        'webkitpresentationmodechanged',
        (evt) => handlePresentationModeChange(video, evt),
        true
      );

      addInternalListener(
        video,
        'webkitendfullscreen',
        () => {
          lastFullscreenExitTime = Date.now();
          if (shouldBePlaying) {
            safeResumeVideo(video, [60, 220, 480]);
          }
        },
        true
      );

      addInternalListener(
        video,
        'pause',
        (evt) => {
          lastVideoPauseAt = Date.now();
          if (!cfg.bgPlayEnabled || video.ended) {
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
          if (shouldAutoResumeNativePause(video, now) && resumeAttempts < 6) {
            resumeAttempts++;
            if (evt && typeof evt.stopImmediatePropagation === 'function') {
              evt.stopImmediatePropagation();
            }
            safeResumeVideo(video, [80, 260, 600, 1100, 1800]);
          } else {
            shouldBePlaying = false;
          }
        },
        true
      );

      syncRate();
    };
    hookVideoRef = hookVideo;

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
    addInternalListener(document, 'fullscreenchange', onFullscreenChange, true);
    addInternalListener(document, 'webkitfullscreenchange', onFullscreenChange, true);

    const setupMediaSession = () => {
      const ms = navigator.mediaSession;
      if (!ms || typeof ms.setActionHandler !== 'function') return;
      const setH = (a, fn) => { try { ms.setActionHandler(a, fn); } catch (e) {} };
      setH('play', () => {
        const v = getActiveVideo();
        if (v) {
          shouldBePlaying = true;
          ensurePlaybackAudioSession();
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      });
      setH('pause', () => {
        intentionalMediaSessionPause = true;
        shouldBePlaying = false;
        const v = getActiveVideo();
        if (v) {
          if (typeof origMediaPause === 'function') origMediaPause.call(v);
          else v.pause();
        }
      });
      setH('seekbackward', (d) => { const v = getActiveVideo(); if (v) v.currentTime = Math.max(0, v.currentTime - ((d && d.seekOffset) || 10)); });
      setH('seekforward', (d) => { const v = getActiveVideo(); if (v) v.currentTime = Math.min(v.duration || Infinity, v.currentTime + ((d && d.seekOffset) || 10)); });
    };
    setupMediaSessionRef = setupMediaSession;

    const initBgDom = () => {
      hookVideo(getActiveVideo());
      guardMoviePlayerForPip();
      setupMediaSession();
      const target = document.body || document.documentElement;
      if (target && typeof MutationObserver === 'function') {
        let timer = null;
        new MutationObserver(() => {
          if (timer || getRealHidden()) return;
          timer = setTimeout(() => {
            timer = null;
            if (getRealHidden()) return;
            hookVideo(getActiveVideo());
            guardMoviePlayerForPip();
            applyPremiumLogo(false);
            ensureInlineControls();
          }, 500);
        }).observe(target, { childList: true, subtree: true });
      }
      setInterval(() => {
        if (!cfg.bgPlayEnabled) return;
        const v = getActiveVideo();
        if (v && !v.paused) {
          window._lact = Date.now();
        }
      }, 4 * 60 * 1000);
    };

    if (document.readyState === 'loading') {
      addInternalListener(document, 'DOMContentLoaded', initBgDom, { once: true });
    } else {
      initBgDom();
    }
  }

  // =========================================================
  // 2. Brave-Style Zero-Stutter YouTube Ad Pruning + XHR/Text + Fallback Ad-Skipper
  // =========================================================
  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams', 'adSafetyReason'];
  const SKIP_KEYS = new Set([
    'streamingData',
    'videoDetails',
    'captions',
    'storyboards',
    'microformat',
    'playbackTracking',
    'responseContext',
    'thumbnails',
    'thumbnail',
    'loggingDirectives',
    'trackingParams',
    'colorInfo',
    'formats',
    'adaptiveFormats',
    'heartbeatParams',
    'playerConfig',
    'attestation'
  ]);
  const FEED_ARRAY_KEYS = new Set(['contents', 'items', 'results', 'continuationItems', 'engagementPanels']);
  const AD_RENDERERS = new Set([
    'adSlotRenderer',
    'promotedSparklesWebRenderer',
    'promotedSparklesTextSearchRenderer',
    'sparklesTextSearchRenderer',
    'displayAdRenderer',
    'bannerPromoRenderer',
    'statementBannerRenderer',
    'videoMastheadAdV3Renderer',
    'inFeedAdLayoutRenderer',
    'mealbarPromoRenderer',
    'primetimePromoRenderer',
    'compactPromotedVideoRenderer',
    'promotedVideoRenderer',
    'actionCompanionAdRenderer',
    'brandVideoShelfRenderer',
    'brandVideoSingletonRenderer',
    'playerLegacyDesktopWatchAdsRenderer',
    'openAppBannerRenderer'
  ]);
  const AD_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adClientParams|promotedSparkles|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer|primetimePromoRenderer|displayAdRenderer|videoMastheadAdV3Renderer|inFeedAdLayoutRenderer|engagement-panel-ads|openAppBannerRenderer/;
  const API_REGEX = /(?:\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/reel_watch_sequence|navigation\/resolve_url)|\/watch\?|\/playlist\?)/;

  function isPlainObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function hasAdRendererItem(item) {
    if (!isPlainObj(item)) return false;
    const ik = Object.keys(item);
    for (let j = 0; j < ik.length; j++) {
      if (AD_RENDERERS.has(ik[j])) return true;
    }
    if (isPlainObj(item.richItemRenderer) && isPlainObj(item.richItemRenderer.content)) {
      const ck = Object.keys(item.richItemRenderer.content);
      for (let j = 0; j < ck.length; j++) {
        if (AD_RENDERERS.has(ck[j])) return true;
      }
    }
    if (
      isPlainObj(item.engagementPanelSectionListRenderer) &&
      item.engagementPanelSectionListRenderer.panelIdentifier === 'engagement-panel-ads'
    ) {
      return true;
    }
    return false;
  }

  function stripAdKeysFrom(target) {
    if (!cfg.adblockEnabled || !target || typeof target !== 'object') return;
    for (let i = 0; i < AD_KEYS.length; i++) {
      if (AD_KEYS[i] in target) delete target[AD_KEYS[i]];
    }
  }

  function pruneData(root) {
    if ((!cfg.adblockEnabled && !cfg.bgPlayEnabled) || !root || typeof root !== 'object') return root;
    const seen = new WeakSet();
    function walk(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          const it = node[i];
          if (it && typeof it === 'object') {
            if (isPlainObj(it.playerResponse)) {
              if (cfg.bgPlayEnabled && isPlainObj(it.playerResponse.playabilityStatus)) {
                it.playerResponse.playabilityStatus.backgroundable = true;
              }
              stripAdKeysFrom(it.playerResponse);
            }
            walk(it);
          }
        }
        return;
      }
      if (cfg.bgPlayEnabled && node.playabilityStatus && typeof node.playabilityStatus === 'object') {
        node.playabilityStatus.backgroundable = true;
      }
      if (cfg.adblockEnabled) {
        stripAdKeysFrom(node);
        if (isPlainObj(node.playerResponse)) {
          if (cfg.bgPlayEnabled && isPlainObj(node.playerResponse.playabilityStatus)) {
            node.playerResponse.playabilityStatus.backgroundable = true;
          }
          stripAdKeysFrom(node.playerResponse);
        }
        const prefetchResp =
          node.endpoint &&
          node.endpoint.watchEndpoint &&
          node.endpoint.watchEndpoint.unserializedPrefetchData &&
          node.endpoint.watchEndpoint.unserializedPrefetchData.playerResponse;
        if (isPlainObj(prefetchResp)) {
          if (cfg.bgPlayEnabled && isPlainObj(prefetchResp.playabilityStatus)) {
            prefetchResp.playabilityStatus.backgroundable = true;
          }
          stripAdKeysFrom(prefetchResp);
        }
        if (typeof node.player_response === 'string' && (AD_REGEX.test(node.player_response) || node.player_response.indexOf('playabilityStatus') !== -1)) {
          try {
            const parsedInner = origParse.call(JSON, node.player_response);
            if (parsedInner && typeof parsedInner === 'object') {
              pruneData(parsedInner);
              node.player_response = JSON.stringify(parsedInner);
            }
          } catch (e) {}
        }
        if (Array.isArray(node.entries)) {
          node.entries = node.entries.filter(
            (e) => !(e && e.command && e.command.reelWatchEndpoint && e.command.reelWatchEndpoint.adClientParams && e.command.reelWatchEndpoint.adClientParams.isAd)
          );
        }
      }
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const prop = keys[i];
        if (SKIP_KEYS.has(prop)) continue;
        const child = node[prop];
        if (!child || typeof child !== 'object') continue;
        if (cfg.adblockEnabled && FEED_ARRAY_KEYS.has(prop) && Array.isArray(child)) {
          node[prop] = child.filter((item) => !hasAdRendererItem(item));
          walk(node[prop]);
        } else {
          walk(child);
        }
      }
    }
    walk(root);
    return root;
  }

  const origParse = JSON.parse;

  ['ytInitialPlayerResponse', 'playerResponse', 'ytInitialData'].forEach((name) => {
    try {
      let val = window[name];
      if (val && typeof val === 'object') pruneData(val);
      Object.defineProperty(window, name, {
        configurable: true,
        enumerable: true,
        get: () => val,
        set: (v) => { if (v && typeof v === 'object') pruneData(v); val = v; }
      });
    } catch (e) {}
  });

  JSON.parse = function (text, reviver) {
    const res = origParse.call(this, text, reviver);
    if (
      (cfg.adblockEnabled || cfg.bgPlayEnabled) &&
      typeof text === 'string' &&
      text.length > 32 &&
      ((cfg.adblockEnabled && AD_REGEX.test(text)) || (cfg.bgPlayEnabled && text.indexOf('playabilityStatus') !== -1)) &&
      res &&
      typeof res === 'object'
    ) {
      pruneData(res);
    }
    return res;
  };

  function sanitizeApiText(text) {
    if (typeof text !== 'string' || text.length <= 32) return text;
    if (!((cfg.adblockEnabled && AD_REGEX.test(text)) || (cfg.bgPlayEnabled && text.indexOf('playabilityStatus') !== -1))) {
      return text;
    }
    let prefix = '';
    let jsonPart = text;
    if (jsonPart.startsWith(")]}'")) {
      const nl = jsonPart.indexOf('\n');
      if (nl !== -1) {
        prefix = jsonPart.slice(0, nl + 1);
        jsonPart = jsonPart.slice(nl + 1);
      }
    }
    try {
      const parsed = origParse.call(JSON, jsonPart);
      if (parsed && typeof parsed === 'object') {
        pruneData(parsed);
        return prefix + JSON.stringify(parsed);
      }
    } catch (e) {}
    return text;
  }

  function wrapFetchResponseLazily(response) {
    if (!response || typeof response !== 'object') return response;
    const origJson = typeof response.json === 'function' ? response.json.bind(response) : null;
    const origText = typeof response.text === 'function' ? response.text.bind(response) : null;
    const origClone = typeof response.clone === 'function' ? response.clone.bind(response) : null;

    if (origJson) {
      try {
        Object.defineProperty(response, 'json', {
          configurable: true,
          value: async () => pruneData(await origJson())
        });
      } catch (e) {}
    }
    if (origText) {
      try {
        Object.defineProperty(response, 'text', {
          configurable: true,
          value: async () => sanitizeApiText(await origText())
        });
      } catch (e) {}
    }
    if (origClone) {
      try {
        Object.defineProperty(response, 'clone', {
          configurable: true,
          value: () => wrapFetchResponseLazily(origClone())
        });
      } catch (e) {}
    }
    return response;
  }

  if (origFetch) {
    window.fetch = async function (input, init) {
      const reqUrl = typeof input === 'string' ? input : (input instanceof URL ? input.href : (input && input.url) || '');
      const response = await origFetch(input, init);
      if (!cfg.adblockEnabled && !cfg.bgPlayEnabled) return response;
      const url = reqUrl || response.url || '';
      if (!API_REGEX.test(url)) return response;
      return wrapFetchResponseLazily(response);
    };
  }

  // XMLHttpRequest hook for YouTube mobile/legacy API responses
  try {
    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
      const xhrProto = XMLHttpRequest.prototype;
      const origXhrOpen = xhrProto.open;
      const origRespTextDesc = Object.getOwnPropertyDescriptor(xhrProto, 'responseText');
      const origRespDesc = Object.getOwnPropertyDescriptor(xhrProto, 'response');
      const xhrUrls = new WeakMap();
      const xhrSanitizedText = new WeakMap();

      if (typeof origXhrOpen === 'function') {
        xhrProto.open = function (method, url) {
          try {
            xhrUrls.set(this, typeof url === 'string' ? url : String(url || ''));
            xhrSanitizedText.delete(this);
          } catch (e) {}
          return origXhrOpen.apply(this, arguments);
        };
      }

      if (origRespTextDesc && typeof origRespTextDesc.get === 'function') {
        Object.defineProperty(xhrProto, 'responseText', {
          configurable: true,
          enumerable: true,
          get() {
            const raw = origRespTextDesc.get.call(this);
            if (!cfg.adblockEnabled && !cfg.bgPlayEnabled) return raw;
            const url = xhrUrls.get(this) || this.responseURL || '';
            if (!API_REGEX.test(url) || typeof raw !== 'string') return raw;
            if (xhrSanitizedText.has(this)) return xhrSanitizedText.get(this);
            const cleaned = sanitizeApiText(raw);
            if (this.readyState === 4) xhrSanitizedText.set(this, cleaned);
            return cleaned;
          }
        });
      }

      if (origRespDesc && typeof origRespDesc.get === 'function') {
        Object.defineProperty(xhrProto, 'response', {
          configurable: true,
          enumerable: true,
          get() {
            const raw = origRespDesc.get.call(this);
            if (!cfg.adblockEnabled && !cfg.bgPlayEnabled) return raw;
            const url = xhrUrls.get(this) || this.responseURL || '';
            if (!API_REGEX.test(url)) return raw;
            if (typeof raw === 'string') {
              if (xhrSanitizedText.has(this)) return xhrSanitizedText.get(this);
              const cleaned = sanitizeApiText(raw);
              if (this.readyState === 4) xhrSanitizedText.set(this, cleaned);
              return cleaned;
            }
            if (raw && typeof raw === 'object') {
              return pruneData(raw);
            }
            return raw;
          }
        });
      }
    }
  } catch (e) {}

  // Lightweight Fallback Ad-Skipper: only acts when .ad-showing actually slips through
  let fallbackAdActive = false;
  let fallbackSavedMuted = false;
  function runFallbackAdSkipper() {
    if (!cfg.adblockEnabled) return;
    const mp = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    const isAdShowing = Boolean(mp && mp.classList && mp.classList.contains('ad-showing'));
    const v = getActiveVideo();
    if (isAdShowing) {
      if (!fallbackAdActive && v) {
        fallbackAdActive = true;
        fallbackSavedMuted = Boolean(v.muted);
      }
      if (v) {
        try {
          if (!v.muted) v.muted = true;
          if (Number.isFinite(v.duration) && v.duration > 0.2 && v.currentTime < v.duration - 0.15) {
            v.currentTime = Math.max(0, v.duration - 0.1);
          }
        } catch (e) {}
      }
      const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
      if (skipBtn && typeof skipBtn.click === 'function') {
        try { skipBtn.click(); } catch (e) {}
      }
    } else if (fallbackAdActive) {
      fallbackAdActive = false;
      if (v) {
        try {
          v.muted = fallbackSavedMuted;
          if (Math.abs(v.playbackRate - cfg.speed) > 0.01) {
            v.preservesPitch = true;
            v.webkitPreservesPitch = true;
            v.playbackRate = cfg.speed;
          }
        } catch (e) {}
      }
    }
  }

  // =========================================================
  // 3. Mobile Safari UI: Single Premium Logo (Tap -> PiP -> SPA Home) & Below-Video Controls
  // =========================================================
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PLAY_BG_PATH =
    'M27.9704 3.12324C27.6411 1.89323 26.6745 0.926623 25.4445 0.597366C23.2173 0 14.2827 0 14.2827 0C14.2827 0 5.34807 0 3.12088 0.597366C1.89323 0.926623 0.924271 1.89323 0.595014 3.12324C0 5.35042 0 10 0 10C0 10 0 14.6496 0.597364 16.8768C0.926621 18.1068 1.89323 19.0734 3.12324 19.4026C5.35042 20 14.285 20 14.285 20C14.285 20 23.2197 20 25.4468 19.4026C26.6769 19.0734 27.6435 18.1068 27.9727 16.8768C28.5701 14.6496 28.5701 10 28.5701 10C28.5701 10 28.5677 5.35042 27.9704 3.12324Z';
  const PLAY_TRI_PATH = 'M11.4275 14.2854L18.8475 10.0004L11.4275 5.71533V14.2854Z';
  const PREMIUM_PATHS = [
    'M40.0566 6.34524V7.03668C40.0566 10.4915 38.5255 12.5118 35.1742 12.5118H34.6638V18.5583H31.9263V1.42285H35.414C38.6078 1.42285 40.0566 2.7728 40.0566 6.34524ZM37.1779 6.59218C37.1779 4.09924 36.7287 3.50658 35.1765 3.50658H34.6662V10.4727H35.1365C36.6064 10.4727 37.1803 9.40968 37.1803 7.10253L37.1779 6.59218Z',
    'M46.5336 5.8345L46.3901 9.08238C45.2259 8.83779 44.264 9.02123 43.836 9.77382V18.5579H41.1196V6.0391H43.2857L43.5303 8.75312H43.6337C43.9183 6.77288 44.8379 5.771 46.0232 5.771C46.1949 5.7757 46.3666 5.79687 46.5336 5.8345Z',
    'M49.6567 13.2456V13.8782C49.6567 16.0842 49.779 16.8415 50.7198 16.8415C51.6182 16.8415 51.8228 16.1501 51.8439 14.7178L54.2734 14.8613C54.4568 17.5565 53.0481 18.763 50.6586 18.763C47.7588 18.763 46.9004 16.8627 46.9004 13.4126V11.223C46.9004 7.58707 47.8599 5.80908 50.7409 5.80908C53.6407 5.80908 54.3769 7.32131 54.3769 11.0984V13.2456H49.6567ZM49.6567 10.6703V11.5687H51.7193V10.675C51.7193 8.37258 51.5547 7.71172 50.6821 7.71172C49.8096 7.71172 49.6567 8.38669 49.6567 10.675V10.6703Z',
    'M68.4103 9.09902V18.5557H65.5928V9.30834C65.5928 8.28764 65.327 7.77729 64.7132 7.77729C64.2216 7.77729 63.7724 8.06186 63.4667 8.59338C63.4832 8.76271 63.4902 8.93439 63.4879 9.10373V18.5605H60.668V9.30834C60.668 8.28764 60.4022 7.77729 59.7884 7.77729C59.2969 7.77729 58.8665 8.06186 58.5631 8.57456V18.5628H55.7456V6.03929H57.9728L58.2221 7.63383H58.2621C58.8947 6.42969 59.9178 5.77588 61.1219 5.77588C62.3072 5.77588 62.9799 6.36854 63.288 7.43157C63.9418 6.34973 64.9225 5.77588 66.0443 5.77588C67.7564 5.77588 68.4103 7.00119 68.4103 9.09902Z',
    'M69.8191 2.8338C69.8191 1.4862 70.3106 1.09814 71.3501 1.09814C72.4132 1.09814 72.8812 1.54734 72.8812 2.8338C72.8812 4.22373 72.4108 4.57181 71.3501 4.57181C70.3106 4.56945 69.8191 4.22138 69.8191 2.8338ZM69.9837 6.03935H72.6789V18.5629H69.9837V6.03935Z',
    'M81.891 6.03955V18.5631H79.6849L79.4403 17.032H79.3792C78.7466 18.2573 77.827 18.7677 76.684 18.7677C75.0095 18.7677 74.2522 17.7046 74.2522 15.3975V6.0419H77.0697V15.2352C77.0697 16.3382 77.3002 16.7874 77.867 16.7874C78.3844 16.7663 78.8477 16.4582 79.0688 15.9902V6.0419H81.891V6.03955Z',
    'M96.1901 9.09893V18.5557H93.3726V9.30825C93.3726 8.28755 93.1068 7.7772 92.493 7.7772C92.0015 7.7772 91.5523 8.06177 91.2465 8.59329C91.263 8.76027 91.2701 8.9296 91.2677 9.09893V18.5557H88.4502V9.30825C88.4502 8.28755 88.1845 7.7772 87.5706 7.7772C87.0791 7.7772 86.6487 8.06177 86.3453 8.57447V18.5627H83.5278V6.0392H85.7527L85.9973 7.63139H86.0372C86.6699 6.42725 87.6929 5.77344 88.8971 5.77344C90.0824 5.77344 90.755 6.3661 91.0631 7.42913C91.7169 6.34729 92.6976 5.77344 93.8194 5.77344C95.541 5.77579 96.1901 7.0011 96.1901 9.09893Z'
  ];

  function parseRgbLum(colorStr) {
    if (!colorStr || typeof colorStr !== 'string') return null;
    const m = colorStr.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)/i);
    if (!m) return null;
    const alpha = m[4] !== undefined ? Number(m[4]) : 1;
    if (!Number.isFinite(alpha) || alpha === 0) return null;
    return 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
  }

  function isDarkPage(hostEl) {
    const html = document.documentElement;
    const body = document.body;
    if (
      (html && (html.hasAttribute('dark') || html.classList.contains('dark'))) ||
      (body && (body.hasAttribute('dark') || body.classList.contains('dark')))
    ) {
      return true;
    }

    const textTargets = [
      hostEl,
      hostEl && hostEl.closest && hostEl.closest('header, ytm-mobile-topbar-renderer, ytd-masthead'),
      body
    ];
    for (let i = 0; i < textTargets.length; i++) {
      const el = textTargets[i];
      if (!el) continue;
      try {
        const fgLum = parseRgbLum(window.getComputedStyle(el).color);
        if (fgLum !== null && fgLum > 150) return true;
      } catch (e) {}
    }

    let cur = hostEl;
    while (cur && cur.nodeType === 1) {
      if (cur.hasAttribute && (cur.hasAttribute('dark') || cur.getAttribute('data-mode') === 'watch')) {
        return true;
      }
      try {
        const bgLum = parseRgbLum(window.getComputedStyle(cur).backgroundColor);
        if (bgLum !== null) return bgLum < 128;
      } catch (e) {}
      cur = cur.parentElement;
    }

    if (html) {
      try {
        const htmlBg = parseRgbLum(window.getComputedStyle(html).backgroundColor);
        if (htmlBg !== null) return htmlBg < 128;
      } catch (e) {}
    }

    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function styleSvgWordmark(svg, textFill) {
    if (svg.dataset && svg.dataset.ytpFill === textFill) return;
    if (svg.dataset) svg.dataset.ytpFill = textFill;
    const g = svg.querySelector('.ytp-safari-wordmark');
    if (g) {
      g.setAttribute('fill', textFill);
      g.style.setProperty('fill', textFill, 'important');
      const paths = g.querySelectorAll('path');
      for (let i = 0; i < paths.length; i++) {
        paths[i].setAttribute('fill', textFill);
        paths[i].style.setProperty('fill', textFill, 'important');
      }
    }
  }

  function createPremiumSvg(textFill) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 97 20');
    svg.setAttribute('height', '20');
    svg.setAttribute('width', '97');
    svg.style.setProperty('display', 'inline-block', 'important');
    svg.style.setProperty('width', '97px', 'important');
    svg.style.setProperty('height', '20px', 'important');
    svg.style.setProperty('vertical-align', 'middle', 'important');
    svg.style.setProperty('flex-shrink', '0', 'important');
    svg.style.setProperty('overflow', 'visible', 'important');
    svg.style.setProperty('pointer-events', 'auto', 'important');
    svg.classList.add('ytp-safari-premium-svg');

    const bg = document.createElementNS(SVG_NS, 'path');
    bg.setAttribute('d', PLAY_BG_PATH);
    bg.setAttribute('fill', '#FF0000');
    bg.style.setProperty('fill', '#FF0000', 'important');
    svg.appendChild(bg);

    const tri = document.createElementNS(SVG_NS, 'path');
    tri.setAttribute('d', PLAY_TRI_PATH);
    tri.setAttribute('fill', '#FFFFFF');
    tri.style.setProperty('fill', '#FFFFFF', 'important');
    svg.appendChild(tri);

    const g = document.createElementNS(SVG_NS, 'g');
    g.classList.add('ytp-safari-wordmark');
    PREMIUM_PATHS.forEach((d) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      g.appendChild(p);
    });
    svg.appendChild(g);
    styleSvgWordmark(svg, textFill);
    return svg;
  }

  function triggerIosPip(forceEnter) {
    const v = getActiveVideo();
    if (!v) return false;
    if (typeof hookVideoRef === 'function') hookVideoRef(v);
    try {
      v.removeAttribute('disablepictureinpicture');
      if (typeof v.webkitSetPresentationMode === 'function') {
        const alreadyPip = v.webkitPresentationMode === 'picture-in-picture';
        if (forceEnter && alreadyPip) {
          protectedPipVideo = v;
          videoPrevPresentationMode.set(v, 'picture-in-picture');
          if (v.classList) v.classList.add('ytp-safari-pip-video');
          return true;
        }
        const nextMode = alreadyPip ? 'inline' : 'picture-in-picture';
        if (nextMode === 'picture-in-picture') {
          pipProtectionReleasedForNewVideo = 0;
          lastPipTransitionTime = Date.now();
          protectedPipVideo = v;
          if (!protectedWatchVideoId) protectedWatchVideoId = getWatchVideoId();
          videoPrevPresentationMode.set(v, 'picture-in-picture');
          if (v.classList) v.classList.add('ytp-safari-pip-video');
          v.webkitSetPresentationMode(nextMode);
        } else {
          allowExitPip = true;
          try {
            v.webkitSetPresentationMode(nextMode);
          } finally {
            allowExitPip = false;
          }
          releasePipProtection();
        }
        return true;
      }
      if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
        if (document.pictureInPictureElement) {
          if (!forceEnter) {
            allowExitPip = true;
            try {
              document.exitPictureInPicture().catch(() => {});
            } finally {
              allowExitPip = false;
            }
            releasePipProtection();
          }
        } else {
          pipProtectionReleasedForNewVideo = 0;
          lastPipTransitionTime = Date.now();
          protectedPipVideo = v;
          if (!protectedWatchVideoId) protectedWatchVideoId = getWatchVideoId();
          if (v.classList) v.classList.add('ytp-safari-pip-video');
          v.requestPictureInPicture().catch(() => {});
        }
        return true;
      }
    } catch (e) {}
    return false;
  }

  function dispatchRealSpaClick(el) {
    if (!el) return false;
    try {
      if (typeof MouseEvent === 'function' && typeof el.dispatchEvent === 'function') {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        return true;
      }
      if (typeof el.click === 'function') {
        el.click();
        return true;
      }
    } catch (e) {}
    return false;
  }

  function dispatchMobileYouTubeWatchSpa(videoId, startTimeSec) {
    if (!videoId) return;
    const cleanSec = Math.max(0, Math.floor(startTimeSec || 0));
    const watchUrl = `/watch?v=${encodeURIComponent(videoId)}`;
    const watchEndpoint = {
      watchEndpoint: {
        videoId: videoId,
        startTimeSeconds: cleanSec
      },
      commandMetadata: {
        webCommandMetadata: {
          url: watchUrl,
          webPageType: 'WEB_PAGE_TYPE_WATCH',
          rootVe: 3832
        }
      }
    };
    try {
      if (typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent('navigate', {
            detail: {
              href: watchUrl,
              params: { v: videoId },
              pushState: true,
              endpoint: watchEndpoint
            }
          })
        );
      }
    } catch (e) {}

    try {
      const ytdApp = document.querySelector('ytd-app');
      if (ytdApp && typeof CustomEvent === 'function') {
        ytdApp.dispatchEvent(
          new CustomEvent('yt-navigate', {
            bubbles: true,
            composed: true,
            detail: { endpoint: watchEndpoint }
          })
        );
      }
    } catch (e) {}
  }

  function restoreWatchPageFromPip(videoId, resumeSec) {
    if (!videoId) {
      releasePipProtection(false);
      return;
    }
    releasePipProtection(true);
    try {
      const playerEl = document.getElementById('player');
      if (playerEl) playerEl.hidden = false;
    } catch (e) {}

    const beforeHref = window.location.href;
    dispatchMobileYouTubeWatchSpa(videoId, resumeSec);

    // Fallback if SPA router did not transition back to /watch
    setTimeout(() => {
      if (window.location.href === beforeHref && !/^\/watch/.test(window.location.pathname || '')) {
        const tParam = resumeSec > 1 ? `&t=${Math.floor(resumeSec)}s` : '';
        window.location.assign(`/watch?v=${encodeURIComponent(videoId)}${tParam}`);
      }
    }, 650);
  }

  function dispatchMobileYouTubeHomeSpa() {
    const homeEndpoint = {
      browseEndpoint: { browseId: 'FEwhat_to_watch' },
      commandMetadata: {
        webCommandMetadata: {
          url: '/',
          webPageType: 'WEB_PAGE_TYPE_BROWSE',
          rootVe: 3854,
          apiUrl: '/youtubei/v1/browse'
        }
      }
    };
    try {
      if (typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
        // Official m.youtube.com SPA router event: { href: '/', pushState: true, endpoint }
        window.dispatchEvent(
          new CustomEvent('navigate', {
            detail: {
              href: '/',
              pushState: true,
              endpoint: homeEndpoint
            }
          })
        );
      }
    } catch (e) {}

    // Desktop YouTube SPA fallback (www.youtube.com)
    try {
      const ytdApp = document.querySelector('ytd-app');
      if (ytdApp && typeof CustomEvent === 'function') {
        ytdApp.dispatchEvent(
          new CustomEvent('yt-navigate', {
            bubbles: true,
            composed: true,
            detail: { endpoint: homeEndpoint }
          })
        );
      }
    } catch (e) {}
  }

  function ensureNavigateHomeAfterLogoTap(beforeHref, tapTime) {
    // Do NOT dispatch a duplicate navigate event if YouTube's own button handler already fired navigate('/') or pushState('/')!
    if ((window.location.pathname || '') === '/' || lastSpaHomeNavTime >= tapTime || lastHomeNavigateEventTime >= tapTime) {
      syncPipHomeOverlayClass();
      return;
    }

    // Step 1: Trigger m.youtube.com's official pure-SPA Home navigation (zero page reload, keeps PiP alive!)
    dispatchMobileYouTubeHomeSpa();

    // Step 1b (at 150ms): Only click Home pivot tab if Step 1 did NOT already transition to Home (prevents double-navigation)
    setTimeout(() => {
      if ((window.location.pathname || '') === '/' || lastSpaHomeNavTime >= tapTime) {
        syncPipHomeOverlayClass();
        return;
      }
      const spaHomeTab =
        document.querySelector('ytm-pivot-bar-item-renderer .pivot-w2w') ||
        document.querySelector('ytm-pivot-bar-item-renderer[tab-identifier="FEwhat_to_watch"]') ||
        document.querySelector('ytm-pivot-bar-item-renderer a[href="/"]');
      if (spaHomeTab) {
        dispatchRealSpaClick(spaHomeTab);
      }
    }, 150);

    // Step 2 (at 1800ms): Last-resort full navigation ONLY if SPA still did not leave /watch
    setTimeout(() => {
      if (
        window.location.href === beforeHref &&
        (window.location.pathname || '') !== '/' &&
        lastSpaHomeNavTime < tapTime
      ) {
        window.location.assign('/');
      }
    }, 1450);
  }

  function triggerPipAndNavigateHome(fromSwipeGesture) {
    const tapTime = Date.now();
    const beforeHref = window.location.href;
    const beforePath = window.location.pathname || '';
    const isWatch = /\/(?:watch|shorts)/.test(beforePath);
    const v = getActiveVideo();
    const hasActiveVideo = Boolean(v && !v.ended && (!v.paused || shouldBePlaying));

    if (isWatch && hasActiveVideo) {
      guardMoviePlayerForPip();
      pipProtectionReleasedForNewVideo = 0;
      protectedPipVideo = v;
      protectedWatchVideoId = getWatchVideoId(beforeHref);
      lastHomePipNavTime = tapTime;
      lastPipTransitionTime = tapTime;
      if (v.classList) v.classList.add('ytp-safari-pip-video');
      triggerIosPip(true);
    }

    if (beforePath !== '/') {
      const delayMs = fromSwipeGesture ? 120 : 350;
      setTimeout(() => ensureNavigateHomeAfterLogoTap(beforeHref, tapTime), delayMs);
    }
  }

  let globalLogoClickDelegated = false;
  let lastLogoTapHandledAt = 0;

  function handleLogoHomeTap(evt) {
    const target = evt && evt.target;
    if (!target || typeof target.closest !== 'function') return;
    const logoHit = target.closest(
      '.ytp-safari-premium-svg, .ytp-safari-logo-host, ytm-home-logo, button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint, ytd-topbar-logo-renderer a#logo'
    );
    if (!logoHit) return;

    const tapTime = Date.now();
    if (tapTime - lastLogoTapHandledAt < 300) return;
    lastLogoTapHandledAt = tapTime;

    triggerPipAndNavigateHome(false);
  }

  function bindLogoHomeWithPip(host) {
    if (!globalLogoClickDelegated) {
      globalLogoClickDelegated = true;
      document.addEventListener('click', handleLogoHomeTap, true);
    }
    if (!host) return;
    host.style.cursor = 'pointer';
    if (host.dataset.ytpHomePipBound === '1') return;
    host.dataset.ytpHomePipBound = '1';
    host.addEventListener('click', handleLogoHomeTap, true);
  }

  // Swipe DOWN on video player -> enter iOS PiP synchronously in touchend + navigate SPA Home
  let swipeDownBound = false;
  function initVideoSwipeDownToPipHome() {
    if (swipeDownBound) return;
    swipeDownBound = true;

    let tracking = false;
    let isDraggingDown = false;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastDx = 0;
    let lastDy = 0;

    function getSwipeHintEl() {
      let el = document.getElementById('ytp-safari-swipe-hint');
      if (!el && document.body) {
        el = document.createElement('div');
        el.id = 'ytp-safari-swipe-hint';
        el.textContent = '↓ Thả để thu nhỏ PiP & về Trang chủ';
        document.body.appendChild(el);
      }
      return el;
    }

    function hideSwipeHint() {
      const el = document.getElementById('ytp-safari-swipe-hint');
      if (el) {
        el.style.display = 'none';
        el.style.opacity = '0';
      }
    }

    function isInsidePlayerForSwipe(target) {
      if (!target || typeof target.closest !== 'function') return false;
      if (
        target.closest(
          '.ytp-progress-bar-container, .player-controls-bottom, [role="slider"], input, button, #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop'
        )
      ) {
        return false;
      }
      return Boolean(target.closest('#player-container-id, #player, #movie_player, .html5-video-player'));
    }

    let moveListenerAttached = false;

    function detachMoveListener() {
      if (!moveListenerAttached) return;
      moveListenerAttached = false;
      try {
        document.removeEventListener('touchmove', onTouchMove, true);
      } catch (e) {}
    }

    function stopSwipeTracking() {
      tracking = false;
      isDraggingDown = false;
      hideSwipeHint();
      detachMoveListener();
    }

    function onTouchMove(evt) {
      if (!tracking || !evt.touches || evt.touches.length !== 1) return;
      const dx = evt.touches[0].clientX - startX;
      const dy = evt.touches[0].clientY - startY;
      lastDx = dx;
      lastDy = dy;

      if (!isDraggingDown) {
        if (dy < -12 || Math.abs(dx) > 36) {
          stopSwipeTracking();
          return;
        }
        if (dy > 22 && dy > Math.abs(dx) * 1.45) {
          isDraggingDown = true;
        }
      }

      if (isDraggingDown) {
        // Prevent iOS Safari Pull-to-Refresh reload while swiping down on a playing video
        if ((window.scrollY || 0) <= getTopScrollFloor() + 32 && evt.cancelable) {
          evt.preventDefault();
        }
        const hint = getSwipeHintEl();
        if (hint) {
          const progress = Math.min(1, Math.max(0.25, dy / 70));
          hint.style.display = 'block';
          hint.style.opacity = String(progress);
          hint.textContent = dy >= 65 ? '↓ Thả ngay → PiP & Trang chủ' : '↓ Vuốt xuống để thu nhỏ PiP';
        }
      }
    }

    document.addEventListener(
      'touchstart',
      (evt) => {
        stopSwipeTracking();
        lastDx = 0;
        lastDy = 0;
        if (!/^\/watch/.test(window.location.pathname || '')) return;
        if (!evt.touches || evt.touches.length !== 1) return;
        if (document.fullscreenElement || document.webkitFullscreenElement) return;
        const v = getActiveVideo();
        // Only hijack swipe-down when video is actively playing so Pull-to-Refresh works when paused!
        if (!v || v.paused || v.ended || v.webkitPresentationMode === 'fullscreen') return;
        if (!isInsidePlayerForSwipe(evt.target)) return;

        tracking = true;
        startX = evt.touches[0].clientX;
        startY = evt.touches[0].clientY;
        startTime = Date.now();
        if (!moveListenerAttached) {
          moveListenerAttached = true;
          document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
        }
      },
      { passive: true, capture: true }
    );

    document.addEventListener(
      'touchend',
      () => {
        const shouldTrigger =
          tracking &&
          isDraggingDown &&
          lastDy >= 65 &&
          Math.abs(lastDx) < lastDy * 0.75 &&
          Date.now() - startTime < 1200;

        stopSwipeTracking();

        if (shouldTrigger) {
          triggerPipAndNavigateHome(true);
        }
      },
      { passive: true, capture: true }
    );

    document.addEventListener(
      'touchcancel',
      () => {
        stopSwipeTracking();
      },
      { passive: true, capture: true }
    );
  }

  function applyPremiumLogo(forceThemeRefresh) {
    if (!cfg.logoEnabled) return;

    const headers = document.querySelectorAll('ytm-mobile-topbar-renderer, header.mobile-topbar-header, ytd-masthead');
    const containers = headers.length > 0 ? Array.from(headers) : [document];
    const visitedHeaders = new Set();

    containers.forEach((header) => {
      if (header !== document && header.parentElement && header.parentElement.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header, ytd-masthead')) {
        return;
      }
      if (visitedHeaders.has(header)) return;
      visitedHeaders.add(header);

      // Prefer the actual clickable button/anchor INSIDE ytm-home-logo so the Premium SVG
      // lives inside the interactive hit area instead of outside a collapsed 0px button.
      const host =
        header.querySelector('ytm-home-logo button, ytm-home-logo a') ||
        header.querySelector('button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint') ||
        header.querySelector('ytd-topbar-logo-renderer a#logo') ||
        header.querySelector('ytm-home-logo') ||
        header.querySelector('#home-icon');
      if (!host) return;

      const existingSvgs = Array.from(header.querySelectorAll('.ytp-safari-premium-svg'));
      // Fast path: already mounted inside host, bound, and no forced theme refresh -> skip getComputedStyle reflow!
      if (!forceThemeRefresh && existingSvgs.length === 1 && existingSvgs[0].parentNode === host && host.dataset.ytpHomePipBound === '1') {
        return;
      }

      const textFill = isDarkPage(host) ? '#FFFFFF' : '#212121';

      for (let i = 1; i < existingSvgs.length; i++) {
        existingSvgs[i].remove();
      }

      const origChildren = host.querySelectorAll('c3-icon, yt-icon, ytd-logo, svg:not(.ytp-safari-premium-svg), .yt-icon-shape, yt-icon-shape');
      origChildren.forEach((el) => {
        if (!el.classList.contains('ytp-safari-orig-logo-hidden')) {
          el.classList.add('ytp-safari-orig-logo-hidden');
        }
      });

      if (existingSvgs.length > 0) {
        if (existingSvgs[0].parentNode !== host) {
          host.classList.add('ytp-safari-logo-host');
          host.appendChild(existingSvgs[0]);
        }
        styleSvgWordmark(existingSvgs[0], textFill);
      } else {
        host.classList.add('ytp-safari-logo-host');
        host.appendChild(createPremiumSvg(textFill));
      }

      bindLogoHomeWithPip(host);
    });
  }

  function applySpeed(nextSpeed) {
    cfg.speed = clampSpeed(nextSpeed);
    saveCfg(cfg);
    const v = getActiveVideo();
    if (v) {
      try {
        v.preservesPitch = true;
        v.webkitPreservesPitch = true;
        v.playbackRate = cfg.speed;
      } catch (e) {}
    }
    const label = `⚡ ${formatSpeed(cfg.speed)}`;
    const pill = document.getElementById('ytp-safari-speed-btn');
    if (pill) pill.textContent = label;
  }

  function openSleepTimerSheet() {
    const oldCtrl = document.getElementById('ytp-safari-sheet-backdrop');
    if (oldCtrl) oldCtrl.remove();
    const old = document.getElementById('ytp-safari-sleep-backdrop');
    if (old) old.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'ytp-safari-sleep-backdrop';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.remove();
    });

    const sheet = document.createElement('div');
    sheet.id = 'ytp-safari-sleep-sheet';

    const title = document.createElement('div');
    title.className = 'ytp-ss-title';
    title.textContent = '🌙 Hẹn giờ dừng video (Tự tắt khi ngủ quên)';
    sheet.appendChild(title);

    const readout = document.createElement('div');
    readout.id = 'ytp-safari-sleep-readout';
    readout.className = 'ytp-ss-speed-val ytp-sleep-readout';
    sheet.appendChild(readout);

    const presetRow = document.createElement('div');
    presetRow.className = 'ytp-sleep-presets';
    [15, 30, 60].forEach((mins) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ytp-sleep-preset-btn';
      btn.dataset.minutes = String(mins);
      btn.textContent = `${mins} phút`;
      btn.addEventListener('click', () => {
        setSleepTimerMinutes(mins);
        backdrop.remove();
      });
      presetRow.appendChild(btn);
    });
    sheet.appendChild(presetRow);

    const customRow = document.createElement('div');
    customRow.className = 'ytp-sleep-custom-row';

    const input = document.createElement('input');
    input.id = 'ytp-safari-sleep-input';
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = '1';
    input.max = '720';
    input.step = '1';
    input.placeholder = 'Nhập số phút (vd: 45)';
    customRow.appendChild(input);

    const startBtn = document.createElement('button');
    startBtn.id = 'ytp-safari-sleep-start';
    startBtn.type = 'button';
    startBtn.textContent = 'Đặt giờ';
    customRow.appendChild(startBtn);
    sheet.appendChild(customRow);

    const errMsg = document.createElement('div');
    errMsg.id = 'ytp-safari-sleep-err';
    errMsg.className = 'ytp-sleep-err';
    sheet.appendChild(errMsg);

    const submitCustom = () => {
      const val = Number(input.value);
      if (!Number.isFinite(val) || val < 1 || val > 720) {
        errMsg.textContent = 'Vui lòng nhập số phút từ 1 đến 720.';
        return;
      }
      errMsg.textContent = '';
      setSleepTimerMinutes(val);
      backdrop.remove();
    };
    startBtn.addEventListener('click', submitCustom);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCustom();
      }
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.id = 'ytp-safari-sleep-cancel';
    cancelBtn.type = 'button';
    cancelBtn.className = 'ytp-sleep-cancel-btn';
    cancelBtn.textContent = 'Hủy hẹn giờ';
    cancelBtn.addEventListener('click', () => {
      cancelSleepTimer();
      backdrop.remove();
    });
    sheet.appendChild(cancelBtn);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ytp-ss-close';
    closeBtn.textContent = 'Đóng';
    closeBtn.addEventListener('click', () => backdrop.remove());
    sheet.appendChild(closeBtn);

    backdrop.appendChild(sheet);
    (document.body || document.documentElement).appendChild(backdrop);
    refreshSleepTimerUi();
  }

  function openControlSheet() {
    const old = document.getElementById('ytp-safari-sheet-backdrop');
    if (old) old.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'ytp-safari-sheet-backdrop';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.remove();
    });

    const sheet = document.createElement('div');
    sheet.id = 'ytp-safari-sheet';

    const title = document.createElement('div');
    title.className = 'ytp-ss-title';
    title.textContent = `YouTube Premium Shield (Safari v${SCRIPT_VERSION})`;
    sheet.appendChild(title);

    const speedReadout = document.createElement('div');
    speedReadout.className = 'ytp-ss-speed-val';
    speedReadout.textContent = formatSpeed(cfg.speed);
    sheet.appendChild(speedReadout);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0.25';
    slider.max = '8';
    slider.step = '0.25';
    slider.value = String(cfg.speed);
    slider.className = 'ytp-ss-slider';
    slider.addEventListener('input', () => {
      applySpeed(Number(slider.value));
      speedReadout.textContent = formatSpeed(cfg.speed);
      refreshPresetStates();
    });
    sheet.appendChild(slider);

    const presetGrid = document.createElement('div');
    presetGrid.className = 'ytp-ss-grid';
    const presets = [0.5, 1, 1.5, 2, 2.5, 3, 4, 8];
    const presetButtons = [];
    presets.forEach((sp) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ytp-ss-chip';
      b.textContent = formatSpeed(sp);
      b.addEventListener('click', () => {
        applySpeed(sp);
        slider.value = String(cfg.speed);
        speedReadout.textContent = formatSpeed(cfg.speed);
        refreshPresetStates();
      });
      presetButtons.push({ btn: b, val: sp });
      presetGrid.appendChild(b);
    });
    sheet.appendChild(presetGrid);

    function refreshPresetStates() {
      presetButtons.forEach(({ btn, val }) => {
        btn.classList.toggle('active', Math.abs(val - cfg.speed) < 0.01);
      });
    }
    refreshPresetStates();

    const actions = document.createElement('div');
    actions.className = 'ytp-ss-actions';

    const pipBtn = document.createElement('button');
    pipBtn.type = 'button';
    pipBtn.className = 'ytp-ss-action ytp-ss-action-pip';
    pipBtn.textContent = '⧉ Cửa sổ nổi (PiP)';
    pipBtn.addEventListener('click', () => {
      backdrop.remove();
      triggerIosPip(false);
    });
    actions.appendChild(pipBtn);

    const bgBtn = document.createElement('button');
    bgBtn.type = 'button';
    bgBtn.className = 'ytp-ss-action';
    const updateBgBtn = () => {
      bgBtn.textContent = cfg.bgPlayEnabled ? 'Phát tắt màn hình: BẬT' : 'Phát tắt màn hình: TẮT';
      bgBtn.classList.toggle('active', cfg.bgPlayEnabled);
    };
    updateBgBtn();
    bgBtn.addEventListener('click', () => {
      cfg.bgPlayEnabled = !cfg.bgPlayEnabled;
      saveCfg(cfg);
      updateBgBtn();
    });
    actions.appendChild(bgBtn);

    sheet.appendChild(actions);

    const bannerLockBtn = document.createElement('button');
    bannerLockBtn.id = 'ytp-safari-banner-lock-btn';
    bannerLockBtn.type = 'button';
    bannerLockBtn.className = 'ytp-ss-action';
    bannerLockBtn.style.width = '100%';
    bannerLockBtn.style.marginBottom = '10px';
    const updateBannerLockBtn = () => {
      const on = cfg.hideBannerScrollLock !== false;
      bannerLockBtn.textContent = on ? '🔒 Cuộn ẩn banner mở app: BẬT' : '🔒 Cuộn ẩn banner mở app: TẮT';
      bannerLockBtn.classList.toggle('active', on);
    };
    updateBannerLockBtn();
    bannerLockBtn.addEventListener('click', () => {
      cfg.hideBannerScrollLock = cfg.hideBannerScrollLock === false;
      saveCfg(cfg);
      updateBannerLockBtn();
      if (cfg.hideBannerScrollLock) {
        enforceTopScrollFloor(true);
      } else {
        syncBannerScrollLockClass();
      }
    });
    sheet.appendChild(bannerLockBtn);

    const ctrlSleepBtn = document.createElement('button');
    ctrlSleepBtn.id = 'ytp-safari-ctrl-sleep-btn';
    ctrlSleepBtn.type = 'button';
    ctrlSleepBtn.className = 'ytp-ss-sleep-btn';
    ctrlSleepBtn.addEventListener('click', () => {
      backdrop.remove();
      openSleepTimerSheet();
    });
    sheet.appendChild(ctrlSleepBtn);

    const checkUpdBtn = document.createElement('button');
    checkUpdBtn.type = 'button';
    checkUpdBtn.className = 'ytp-ss-update-btn';
    checkUpdBtn.textContent = '🔄 Kiểm tra cập nhật từ GitHub';
    checkUpdBtn.addEventListener('click', async () => {
      checkUpdBtn.textContent = 'Đang kiểm tra...';
      const res = await checkForGitHubUpdate(true);
      if (res.status === 'update-available') {
        backdrop.remove();
      } else if (res.status === 'up-to-date') {
        checkUpdBtn.textContent = `✓ Đang dùng bản mới nhất (v${SCRIPT_VERSION})`;
      } else {
        checkUpdBtn.textContent = 'Không thể kết nối GitHub — thử lại';
      }
    });
    sheet.appendChild(checkUpdBtn);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ytp-ss-close';
    closeBtn.textContent = 'Đóng';
    closeBtn.addEventListener('click', () => backdrop.remove());
    sheet.appendChild(closeBtn);

    backdrop.appendChild(sheet);
    (document.body || document.documentElement).appendChild(backdrop);
    refreshSleepTimerUi();
  }

  function createControlBarElement() {
    const bar = document.createElement('div');
    bar.id = 'ytp-safari-watch-bar';
    bar.addEventListener('click', (e) => e.stopPropagation());

    const speedBtn = document.createElement('button');
    speedBtn.id = 'ytp-safari-speed-btn';
    speedBtn.type = 'button';
    speedBtn.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
    speedBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openControlSheet();
    });

    const pipBtn = document.createElement('button');
    pipBtn.id = 'ytp-safari-pip-btn';
    pipBtn.type = 'button';
    pipBtn.textContent = '⧉ PiP';
    pipBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      triggerIosPip(false);
    });

    const sleepBtn = document.createElement('button');
    sleepBtn.id = 'ytp-safari-sleep-btn';
    sleepBtn.type = 'button';
    sleepBtn.textContent = '🌙 Hẹn giờ';
    sleepBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openSleepTimerSheet();
    });

    bar.appendChild(speedBtn);
    bar.appendChild(pipBtn);
    bar.appendChild(sleepBtn);
    return bar;
  }

  function ensureInlineControls() {
    // Clean up any legacy v1.4.x floating bar if an older script copy was left enabled
    const legacyMiniBar = document.getElementById('ytp-safari-mini-bar');
    if (legacyMiniBar) legacyMiniBar.remove();

    const path = window.location.pathname || '';
    const isWatchPage = path.startsWith('/watch');
    const isShortsPage = path.startsWith('/shorts');
    let bar = document.getElementById('ytp-safari-watch-bar');

    if (!isWatchPage && !isShortsPage) {
      if (bar) bar.remove();
      return;
    }

    if (!bar) {
      bar = createControlBarElement();
    }

    const speedBtn = bar.querySelector('#ytp-safari-speed-btn');
    if (speedBtn) speedBtn.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
    refreshSleepTimerUi();

    if (isWatchPage) {
      const mountTarget =
        document.querySelector('ytm-slim-video-metadata-section-renderer') ||
        document.querySelector('.watch-below-the-player') ||
        document.querySelector('ytm-single-column-watch-next-results-renderer') ||
        document.querySelector('#below');

      if (mountTarget) {
        bar.classList.remove('ytp-safari-bar-floating');
        bar.classList.add('ytp-safari-bar-inline');
        if (bar.parentNode !== mountTarget || mountTarget.firstChild !== bar) {
          mountTarget.insertBefore(bar, mountTarget.firstChild);
        }
        return;
      }
    }

    bar.classList.remove('ytp-safari-bar-inline');
    bar.classList.add('ytp-safari-bar-floating');
    const body = document.body || document.documentElement;
    if (body && bar.parentNode !== body) {
      body.appendChild(bar);
    }
  }

  const injectStyle = () => {
    ['ytp-shield-safari-css', 'ytp-shield-safari-css-v18', 'ytp-shield-safari-css-v19', 'ytp-shield-safari-css-v20'].forEach((oldId) => {
      const old = document.getElementById(oldId);
      if (old) old.remove();
    });
    if (document.getElementById('ytp-shield-safari-css-v21')) return;
    const style = document.createElement('style');
    style.id = 'ytp-shield-safari-css-v21';
    style.textContent = [
      // Hide ads + all in-page "Open in YouTube App" banners/dialogs/buttons
      'ytd-ad-slot-renderer, ytm-promoted-sparkles-web-renderer, ytm-promoted-video-renderer,',
      'ytm-companion-ad-renderer, ytm-mealbar-promo-renderer, ytd-mealbar-promo-renderer,',
      'ytd-banner-promo-renderer, ytm-open-app-banner-renderer, ytm-app-banner,',
      'ytm-upsell-dialog-renderer, yt-mealbar-promo-renderer, .mobile-topbar-header-open-app-button,',
      '.open-app-button, a[href^="vnd.youtube"], a[href^="intent://"], a[href*="applinks"],',
      '#player-ads, #masthead-ad, .ad-showing .ytp-ad-overlay-container { display: none !important; }',

      // Auto-scroll Safari mobile toolbar/banner hide & top-of-logo scroll lock on iOS Safari
      'html.ytp-safari-banner-lock, html.ytp-safari-banner-lock body { overscroll-behavior-y: none !important; }',
      'html.ytp-safari-banner-lock body { padding-top: 104px !important; min-height: calc(100vh + 120px) !important; box-sizing: border-box !important; }',
      // Keep YouTube Premium logo & search bar ALWAYS visible at top (override YouTube's scroll-down auto-hide .out/translateY)
      'html.ytp-safari-banner-lock ytm-mobile-topbar-renderer, html.ytp-safari-banner-lock header.mobile-topbar-header,',
      'html.ytp-safari-banner-lock ytm-mobile-topbar-renderer.out, html.ytp-safari-banner-lock header.mobile-topbar-header.out,',
      'html.ytp-safari-banner-lock #header-bar { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; transform: translateY(0) !important; -webkit-transform: translateY(0) !important; opacity: 1 !important; visibility: visible !important; z-index: 2020 !important; transition: none !important; }',

      // Keep active PiP <video> rendered (overrides #player[hidden] { display: none }) while browsing Home
      'html.ytp-safari-pip-home-active #player-container-id, html.ytp-safari-pip-home-active .player-container,',
      'html.ytp-safari-pip-home-active #player, html.ytp-safari-pip-home-active #player[hidden],',
      'html.ytp-safari-pip-home-active #movie_player, html.ytp-safari-pip-home-active .html5-video-container,',
      'html.ytp-safari-pip-home-active video.ytp-safari-pip-video { display: block !important; visibility: visible !important; }',
      'html.ytp-safari-pip-home-active #player-container-id { position: fixed !important; top: 0 !important; left: 0 !important; width: 2px !important; height: 2px !important; opacity: 0.01 !important; pointer-events: none !important; overflow: hidden !important; z-index: -1 !important; }',

      // Swipe-down gesture hint pill over the video player
      '#ytp-safari-swipe-hint { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 2147483645; display: none; opacity: 0; background: rgba(10,132,255,0.94); color: #FFFFFF; border-radius: 20px; padding: 8px 16px; font: 800 13px -apple-system, sans-serif; box-shadow: 0 6px 20px rgba(0,0,0,0.45); pointer-events: none; white-space: nowrap; }',
      // 1-tap return-to-watch pill shown on Home while PiP is playing
      '#ytp-safari-return-watch-btn { position: fixed; left: 12px; bottom: 64px; z-index: 2147483641; background: #0A84FF !important; color: #FFFFFF !important; border: none !important; border-radius: 20px; padding: 9px 15px; font: 800 13px -apple-system, sans-serif; box-shadow: 0 4px 16px rgba(10,132,255,0.45); letter-spacing: 0.2px; }',

      // Single crisp Premium logo (reliable touch target on iOS Safari)
      '.ytp-safari-orig-logo-hidden { display: none !important; }',
      '.ytp-safari-logo-host { display: inline-flex !important; align-items: center !important; min-width: 97px !important; min-height: 36px !important; width: auto !important; max-width: none !important; overflow: visible !important; pointer-events: auto !important; cursor: pointer !important; touch-action: manipulation !important; }',

      // Inline bar directly below the video player
      '#ytp-safari-watch-bar.ytp-safari-bar-inline { display: flex !important; align-items: center; gap: 10px; padding: 10px 14px 6px; width: 100%; box-sizing: border-box; position: relative; z-index: 20; }',
      '#ytp-safari-watch-bar.ytp-safari-bar-floating { position: fixed; top: 56px; right: 10px; z-index: 2147483640; display: flex !important; gap: 8px; }',
      '#ytp-safari-speed-btn { background: #FF0000 !important; color: #FFFFFF !important; border: none !important; border-radius: 20px; padding: 8px 15px; font: 800 13px -apple-system, sans-serif; box-shadow: 0 2px 10px rgba(255,0,0,0.4); letter-spacing: 0.2px; }',
      '#ytp-safari-pip-btn { background: #0A84FF !important; color: #FFFFFF !important; border: none !important; border-radius: 20px; padding: 8px 15px; font: 800 13px -apple-system, sans-serif; box-shadow: 0 2px 10px rgba(10,132,255,0.4); letter-spacing: 0.2px; }',
      '#ytp-safari-sleep-btn { background: #2C2C2E !important; color: #FFFFFF !important; border: 1px solid rgba(255,255,255,0.22) !important; border-radius: 20px; padding: 8px 14px; font: 800 13px -apple-system, sans-serif; letter-spacing: 0.2px; }',
      '#ytp-safari-sleep-btn.active { background: #5E5CE6 !important; border-color: #818CF8 !important; box-shadow: 0 2px 10px rgba(94,92,230,0.45); }',

      // Sleep Timer Bottom Sheet & Toast
      '#ytp-safari-sleep-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.62); z-index: 2147483647; display: flex; align-items: flex-end; justify-content: center; }',
      '#ytp-safari-sleep-sheet { width: 100%; max-width: 440px; background: #181818; color: #fff; border-radius: 18px 18px 0 0; padding: 18px 16px 26px; font-family: -apple-system, sans-serif; box-sizing: border-box; }',
      '.ytp-sleep-readout { color: #A5B4FC; }',
      '.ytp-sleep-readout.active { color: #C4B5FD; }',
      '.ytp-sleep-presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }',
      '.ytp-sleep-preset-btn { background: #2A2A2E; color: #FFFFFF; border: 1px solid rgba(255,255,255,0.16); border-radius: 12px; padding: 12px 6px; font-size: 14px; font-weight: 800; }',
      '.ytp-sleep-custom-row { display: flex; gap: 8px; margin-bottom: 8px; }',
      '#ytp-safari-sleep-input { flex: 1; background: #242426; color: #FFFFFF; border: 1px solid rgba(255,255,255,0.22); border-radius: 10px; padding: 11px 12px; font-size: 15px; font-weight: 600; outline: none; box-sizing: border-box; }',
      '#ytp-safari-sleep-start { background: #5E5CE6; color: #FFFFFF; border: none; border-radius: 10px; padding: 11px 18px; font-size: 14px; font-weight: 800; }',
      '.ytp-sleep-err { min-height: 16px; font-size: 12px; color: #FCA5A5; margin-bottom: 8px; }',
      '.ytp-sleep-cancel-btn { width: 100%; background: rgba(239,68,68,0.18); color: #FCA5A5; border: 1px solid rgba(239,68,68,0.45); border-radius: 10px; padding: 11px; font-size: 14px; font-weight: 800; margin-bottom: 10px; display: none; }',
      '.ytp-ss-sleep-btn { width: 100%; background: #26263A; color: #C4B5FD; border: 1px solid rgba(165,180,252,0.35); border-radius: 10px; padding: 10px; font-size: 13px; font-weight: 700; margin-bottom: 10px; }',
      '.ytp-ss-sleep-btn.active { background: #5E5CE6; color: #FFFFFF; border-color: #818CF8; }',
      '#ytp-safari-sleep-toast { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 2147483647; background: rgba(28,28,30,0.96); color: #E0E7FF; border: 1px solid rgba(165,180,252,0.45); border-radius: 18px; padding: 10px 16px; font: 700 13px -apple-system, sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,0.55); white-space: nowrap; }',

      // GitHub Auto-Update Popup Banner
      '#ytp-safari-update-popup { position: fixed; left: 12px; right: 12px; bottom: 18px; z-index: 2147483647; background: #1C1C1E; color: #FFFFFF; border: 1px solid rgba(255,255,255,0.18); border-radius: 16px; padding: 14px 16px; box-shadow: 0 10px 30px rgba(0,0,0,0.65); font-family: -apple-system, sans-serif; display: flex; flex-direction: column; gap: 10px; }',
      '.ytp-upd-title { font-size: 15px; font-weight: 800; color: #FFFFFF; }',
      '.ytp-upd-sub { font-size: 12px; color: #BBBBBB; margin-top: 2px; line-height: 1.35; }',
      '.ytp-upd-btns { display: flex; gap: 8px; }',
      '#ytp-safari-update-now { flex: 1; background: #22C55E; color: #052E16; border: none; border-radius: 10px; padding: 10px 12px; font-size: 13px; font-weight: 800; }',
      '#ytp-safari-update-later { background: #2C2C2E; color: #FFFFFF; border: 1px solid rgba(255,255,255,0.18); border-radius: 10px; padding: 10px 14px; font-size: 13px; font-weight: 700; }',

      // Bottom sheet for speed 0.25x - 8x & settings
      '#ytp-safari-sheet-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.58); z-index: 2147483646; display: flex; align-items: flex-end; justify-content: center; }',
      '#ytp-safari-sheet { width: 100%; max-width: 440px; background: #181818; color: #fff; border-radius: 18px 18px 0 0; padding: 18px 16px 26px; font-family: -apple-system, sans-serif; box-sizing: border-box; }',
      '.ytp-ss-title { font-size: 14px; font-weight: 700; color: #aaa; text-align: center; }',
      '.ytp-ss-speed-val { font-size: 28px; font-weight: 800; text-align: center; margin: 6px 0 10px; }',
      '.ytp-ss-slider { width: 100%; accent-color: #ff0000; margin-bottom: 14px; }',
      '.ytp-ss-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }',
      '.ytp-ss-chip { background: #2a2a2a; color: #fff; border: 1px solid transparent; border-radius: 10px; padding: 9px 0; font-size: 13px; font-weight: 700; }',
      '.ytp-ss-chip.active { background: #ff0000; }',
      '.ytp-ss-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; }',
      '.ytp-ss-action { background: #2a2a2a; color: #fff; border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; padding: 10px 8px; font-size: 12px; font-weight: 700; }',
      '.ytp-ss-action-pip { background: #0A84FF; border-color: #0A84FF; }',
      '.ytp-ss-action.active { border-color: #22c55e; color: #86efac; }',
      '.ytp-ss-update-btn { width: 100%; background: #262626; color: #93C5FD; border: 1px solid rgba(147,197,253,0.3); border-radius: 10px; padding: 10px; font-size: 13px; font-weight: 700; margin-bottom: 10px; }',
      '.ytp-ss-close { width: 100%; background: #333; color: #fff; border: none; border-radius: 10px; padding: 11px; font-size: 14px; font-weight: 700; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  };

  const bootUi = () => {
    if (!getRealHiddenRef()) {
      claimActiveYouTubeTab('boot');
    }
    removeSmartAppBannerMeta();
    hideInPageOpenAppPrompts();
    injectStyle();
    initBannerScrollLock();
    triggerSafariToolbarCollapse(true);
    applyPremiumLogo();
    ensureInlineControls();
    initVideoSwipeDownToPipHome();
    [120, 450, 1000, 2500].forEach((ms) => {
      setTimeout(() => {
        removeSmartAppBannerMeta();
        hideInPageOpenAppPrompts();
        enforceTopScrollFloor(false);
        applyPremiumLogo();
        ensureInlineControls();
      }, ms);
    });

    // Check GitHub for newer script version shortly after page settles
    setTimeout(() => {
      checkForGitHubUpdate(false);
    }, 3000);

    try {
      const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
      if (mq && mq.addEventListener) {
        mq.addEventListener('change', () => applyPremiumLogo(true));
      }
    } catch (e) {}

    let lastHref = window.location.href;
    setInterval(() => {
      if (getRealHiddenRef()) return;
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        const curPath = window.location.pathname || '';
        if (/^\/watch/.test(curPath)) {
          const nextVid = getWatchVideoId(lastHref);
          if (protectedWatchVideoId && nextVid && nextVid !== protectedWatchVideoId) {
            releasePipProtection(true);
          } else {
            syncPipHomeOverlayClass();
          }
        } else {
          syncPipHomeOverlayClass();
        }
        if (typeof setupMediaSessionRef === 'function') setupMediaSessionRef();
        claimActiveYouTubeTab('route');
        hideInPageOpenAppPrompts();
        triggerSafariToolbarCollapse(true);
        ensureInlineControls();
        applyPremiumLogo(true);
      } else {
        syncPipHomeOverlayClass();
        applyPremiumLogo(false);
      }
    }, 1500);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUi, { once: true });
  } else {
    bootUi();
  }
})();
