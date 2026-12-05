// ==UserScript==
// @name         YouTube Premium Shield (Safari iOS / macOS)
// @namespace    https://github.com/Huynguyen382/adsBlockYoutube
// @version      1.7.0
// @description  Chặn quảng cáo YouTube kiểu Brave, thanh 1x & PiP nổi bật ngay dưới video, toàn màn hình tự xoay ngang 90° tràn viền, bấm logo Premium về trang chủ giữ PiP, phát tắt màn hình Safari và tự động báo cập nhật từ GitHub.
// @author       Huynguyen382
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://music.youtube.com/*
// @downloadURL  https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
// @updateURL    https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_VERSION = '1.7.0';
  const UPDATE_RAW_URL =
    'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js';
  const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
  const UPDATE_META_KEY = '__ytp_safari_update_meta_v1';

  const STORAGE_KEY = '__ytp_safari_shield_v1';
  const DEFAULT_CFG = {
    adblockEnabled: true,
    bgPlayEnabled: true,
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
  const isSafari =
    !/Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|EdgA|OPR|OPiOS|Brave|Firefox|SamsungBrowser|Vivaldi/i.test(ua) &&
    (/Safari/i.test(ua) || (/(?:iPhone|iPad|iPod)/i.test(ua) && /AppleWebKit/i.test(ua)));

  const getActiveVideo = () =>
    document.querySelector('#movie_player video.html5-main-video') ||
    document.querySelector('video.video-stream') ||
    document.querySelector('video');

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
  let lastPipTransitionTime = 0;
  let lastHomePipNavTime = 0;
  let protectedPipVideo = null;
  let protectedOriginalParent = null;
  let protectedNextSibling = null;
  let isLandscapeFsActive = false;
  let bypassLogoInterceptionOnce = false;

  function isInPipMode(video) {
    if (!video) return false;
    return (
      video.webkitPresentationMode === 'picture-in-picture' ||
      document.pictureInPictureElement === video
    );
  }

  function isPipProtectedNow(video) {
    if (!video) return false;
    return (
      video === protectedPipVideo &&
      (isInPipMode(video) || (Date.now() - lastHomePipNavTime < 5000))
    );
  }

  function ensurePipKeeperContainer() {
    let keeper = document.getElementById('ytp-safari-pip-keeper');
    if (!keeper && document.body) {
      keeper = document.createElement('div');
      keeper.id = 'ytp-safari-pip-keeper';
      document.body.appendChild(keeper);
    }
    return keeper;
  }

  function restoreProtectedPipVideoIfNeeded() {
    if (!protectedPipVideo) return;
    if (protectedOriginalParent && protectedOriginalParent.isConnected && protectedPipVideo.parentNode !== protectedOriginalParent) {
      try {
        if (protectedNextSibling && protectedNextSibling.parentNode === protectedOriginalParent) {
          protectedOriginalParent.insertBefore(protectedPipVideo, protectedNextSibling);
        } else {
          protectedOriginalParent.appendChild(protectedPipVideo);
        }
      } catch (e) {}
    }
    protectedPipVideo = null;
    protectedOriginalParent = null;
    protectedNextSibling = null;
  }

  // =========================================================
  // 0b. True Edge-to-Edge 90° Landscape Fullscreen (Works with Portrait Lock ON!)
  // =========================================================
  function lockLandscapeOrientation() {
    try {
      if (window.screen && window.screen.orientation && typeof window.screen.orientation.lock === 'function') {
        const p = window.screen.orientation.lock('landscape');
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) {}
  }

  function unlockScreenOrientation() {
    try {
      if (window.screen && window.screen.orientation && typeof window.screen.orientation.unlock === 'function') {
        window.screen.orientation.unlock();
      }
    } catch (e) {}
  }

  function syncLandscapeViewportVars() {
    const html = document.documentElement;
    if (!html) return;
    const vw = Math.max(window.innerWidth || 0, html.clientWidth || 0);
    const vh = Math.max(window.innerHeight || 0, html.clientHeight || 0);
    if (vw > 0 && vh > 0) {
      html.style.setProperty('--ytp-fs-w', `${vh}px`);
      html.style.setProperty('--ytp-fs-h', `${vw}px`);
    }
  }

  function ensureLandscapeOverlayBar() {
    let bar = document.getElementById('ytp-safari-ls-controls');
    if (bar) return bar;

    bar = document.createElement('div');
    bar.id = 'ytp-safari-ls-controls';

    const exitBtn = document.createElement('button');
    exitBtn.id = 'ytp-safari-ls-exit';
    exitBtn.type = 'button';
    exitBtn.textContent = '✕ Thoát';
    exitBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      exitLandscapeFullscreen();
    });

    const speedBtn = document.createElement('button');
    speedBtn.id = 'ytp-safari-ls-speed';
    speedBtn.type = 'button';
    speedBtn.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
    speedBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openControlSheet();
    });

    const pipBtn = document.createElement('button');
    pipBtn.id = 'ytp-safari-ls-pip';
    pipBtn.type = 'button';
    pipBtn.textContent = '⧉ PiP';
    pipBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      exitLandscapeFullscreen();
      triggerIosPip(true);
    });

    bar.appendChild(exitBtn);
    bar.appendChild(speedBtn);
    bar.appendChild(pipBtn);
    return bar;
  }

  function getPlayerContainer() {
    return (
      document.getElementById('player-container-id') ||
      document.querySelector('.player-container') ||
      document.getElementById('movie_player')
    );
  }

  function enterLandscapeFullscreen(video) {
    const v = video || getActiveVideo();
    const container = getPlayerContainer();
    if (!v) return false;

    lockLandscapeOrientation();

    const isPortraitViewport = window.innerHeight > window.innerWidth;
    if (container && isPortraitViewport) {
      isLandscapeFsActive = true;
      syncLandscapeViewportVars();
      document.documentElement.classList.add('ytp-safari-landscape-fs');
      const lsBar = ensureLandscapeOverlayBar();
      const speedBtn = lsBar.querySelector('#ytp-safari-ls-speed');
      if (speedBtn) speedBtn.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
      if (lsBar.parentNode !== container) {
        container.appendChild(lsBar);
      }
      lsBar.style.display = 'flex';
      if (v.paused && !v.ended && shouldBePlaying) {
        const p = v.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      return true;
    }

    try {
      if (typeof v.webkitSetPresentationMode === 'function') {
        v.webkitSetPresentationMode('fullscreen');
        return true;
      }
      if (typeof v.webkitEnterFullscreen === 'function') {
        v.webkitEnterFullscreen();
        return true;
      }
      if (typeof v.requestFullscreen === 'function') {
        const p = v.requestFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      }
    } catch (e) {}
    return false;
  }

  function exitLandscapeFullscreen() {
    if (!isLandscapeFsActive) return;
    isLandscapeFsActive = false;
    document.documentElement.classList.remove('ytp-safari-landscape-fs');
    const lsBar = document.getElementById('ytp-safari-ls-controls');
    if (lsBar) lsBar.style.display = 'none';
    unlockScreenOrientation();
  }

  window.addEventListener('resize', () => {
    if (!isLandscapeFsActive) return;
    if (window.innerWidth > window.innerHeight) {
      exitLandscapeFullscreen();
    } else {
      syncLandscapeViewportVars();
    }
  });

  // =========================================================
  // 0c. Automatic GitHub Update Checker & In-App Notification Popup
  // =========================================================
  function showUpdateNotificationPopup(remoteVersion) {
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
    sub.textContent = `Bản hiện tại v${SCRIPT_VERSION} • Chạm "Cập nhật" để cài bản mới nhất từ GitHub`;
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
      const meta = loadUpdateMeta();
      meta.dismissedVersion = remoteVersion;
      saveUpdateMeta(meta);
      popup.remove();
      window.location.href = `${UPDATE_RAW_URL}?v=${encodeURIComponent(remoteVersion)}`;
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

  async function checkForGitHubUpdate(forceManual) {
    if (!origFetch) return { status: 'unsupported' };
    const meta = loadUpdateMeta();
    const now = Date.now();
    if (!forceManual && meta.lastCheckedAt && (now - meta.lastCheckedAt < UPDATE_CHECK_INTERVAL_MS)) {
      if (meta.latestVersion && compareVersions(meta.latestVersion, SCRIPT_VERSION) > 0 && meta.dismissedVersion !== meta.latestVersion) {
        showUpdateNotificationPopup(meta.latestVersion);
      }
      return { status: 'cached', latestVersion: meta.latestVersion || SCRIPT_VERSION };
    }

    try {
      const resp = await origFetch(`${UPDATE_RAW_URL}?t=${now}`, { cache: 'no-store' });
      if (!resp || !resp.ok) return { status: 'error' };
      const text = await resp.text();
      const remoteVersion = extractRemoteVersion(text);
      meta.lastCheckedAt = now;
      if (remoteVersion) {
        meta.latestVersion = remoteVersion;
      }
      saveUpdateMeta(meta);

      if (remoteVersion && compareVersions(remoteVersion, SCRIPT_VERSION) > 0) {
        if (forceManual || meta.dismissedVersion !== remoteVersion) {
          showUpdateNotificationPopup(remoteVersion);
        }
        return { status: 'update-available', latestVersion: remoteVersion };
      }
      return { status: 'up-to-date', latestVersion: remoteVersion || SCRIPT_VERSION };
    } catch (e) {
      return { status: 'error' };
    }
  }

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

    function getRealVis() {
      try {
        if (origVisDesc && origVisDesc.get) return origVisDesc.get.call(document);
        if (origWebkitVisDesc && origWebkitVisDesc.get) return origWebkitVisDesc.get.call(document);
      } catch (e) {}
      return 'visible';
    }

    const defineDocGetter = (prop, spoofedVal, realGetter) => {
      try {
        Object.defineProperty(document, prop, {
          configurable: true,
          enumerable: true,
          get: () => (cfg.bgPlayEnabled ? spoofedVal : realGetter())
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
        document.hasFocus = () => (cfg.bgPlayEnabled ? true : origHasFocus());
      } catch (e) {}
    }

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
      }
    } catch (e) {}

    // Protect an active PiP <video> from being detached or having src cleared by YouTube SPA on Home nav
    const origRemoveChild = typeof Node !== 'undefined' && Node.prototype && Node.prototype.removeChild;
    if (typeof origRemoveChild === 'function') {
      try {
        Node.prototype.removeChild = function (child) {
          if (protectedPipVideo && isPipProtectedNow(protectedPipVideo) && child && (child === protectedPipVideo || (child.contains && child.contains(protectedPipVideo)))) {
            const keeper = ensurePipKeeperContainer();
            if (keeper && protectedPipVideo.parentNode !== keeper) {
              keeper.appendChild(protectedPipVideo);
            }
            if (child === protectedPipVideo) return child;
          }
          return origRemoveChild.call(this, child);
        };
      } catch (e) {}
    }

    const origElemRemove = typeof Element !== 'undefined' && Element.prototype && Element.prototype.remove;
    if (typeof origElemRemove === 'function') {
      try {
        Element.prototype.remove = function () {
          if (protectedPipVideo && isPipProtectedNow(protectedPipVideo) && (this === protectedPipVideo || (this.contains && this.contains(protectedPipVideo)))) {
            const keeper = ensurePipKeeperContainer();
            if (keeper && protectedPipVideo.parentNode !== keeper) {
              keeper.appendChild(protectedPipVideo);
            }
            if (this === protectedPipVideo) return;
          }
          return origElemRemove.call(this);
        };
      } catch (e) {}
    }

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
              if (this && this.tagName === 'VIDEO' && isPipProtectedNow(this) && (!val || val === '')) {
                return;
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
              if (this && this.tagName === 'VIDEO' && isPipProtectedNow(this) && val === null) {
                return;
              }
              return origSrcObjDesc.set.call(this, val);
            }
          });
        }
      }
    } catch (e) {}

    const BLOCKED_YT_EVENTS = new Set([
      'visibilitychange',
      'webkitvisibilitychange',
      'pagehide',
      'freeze'
    ]);
    const origAddEventListener =
      typeof EventTarget !== 'undefined' && EventTarget.prototype && EventTarget.prototype.addEventListener;
    let internalListenerDepth = 0;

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
          if (
            internalListenerDepth === 0 &&
            cfg.bgPlayEnabled &&
            (this === document || this === window) &&
            (BLOCKED_YT_EVENTS.has(type) || (this === window && type === 'blur'))
          ) {
            return;
          }
          return origAddEventListener.call(this, type, listener, options);
        };
      } catch (e) {}
    }

    let lastBackgroundTime = 0;
    let lastFullscreenExitTime = 0;
    let lastPauseControlTapTime = 0;
    let resumeAttempts = 0;
    let intentionalMediaSessionPause = false;
    let lastPresentationMode = 'inline';
    let disabledVideoTrackForBg = false;

    function isLikelyPauseControl(target) {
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

    function isFullscreenTriggerButton(target) {
      if (!target || typeof target.closest !== 'function') return false;
      const btn = target.closest(
        '.fullscreen-icon, .ytp-fullscreen-button, button[aria-label*="Toàn màn hình"], button[aria-label*="Full screen"], button[aria-label*="fullscreen"], button[aria-label*="Enter full screen"]'
      );
      return Boolean(btn);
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
        },
        true
      );
    });

    addInternalListener(
      document,
      'click',
      (evt) => {
        if (!isFullscreenTriggerButton(evt.target)) return;
        const v = getActiveVideo();
        if (!v) return;
        evt.preventDefault();
        if (typeof evt.stopImmediatePropagation === 'function') evt.stopImmediatePropagation();
        if (isLandscapeFsActive) {
          exitLandscapeFullscreen();
        } else {
          enterLandscapeFullscreen(v);
        }
      },
      true
    );

    function isUserIntentionalPause(now) {
      return intentionalMediaSessionPause || (now - lastPauseControlTapTime < 750);
    }

    function shouldBlockJsPause(video, now) {
      if (!cfg.bgPlayEnabled || !video || video.ended || !shouldBePlaying) return false;
      if (isUserIntentionalPause(now)) return false;

      const recentlyBg = now - lastBackgroundTime < 1500;
      const recentlyExitedFs = now - lastFullscreenExitTime < 1200;
      const recentlyEnteredPip = now - lastPipTransitionTime < 1200;
      const recentlyNavHomeWithPip = isPipProtectedNow(video);

      return recentlyBg || recentlyExitedFs || recentlyEnteredPip || recentlyNavHomeWithPip;
    }

    function shouldAutoResumeNativePause(video, now) {
      if (!cfg.bgPlayEnabled || !video || video.ended || !shouldBePlaying) return false;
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
      } catch (e) {}
    }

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

    function toggleVideoTracksForBackground(video, toBackground) {
      try {
        if (!video || !video.videoTracks || video.videoTracks.length === 0) return;
        if (toBackground && !isInPipMode(video)) {
          for (let i = 0; i < video.videoTracks.length; i++) {
            video.videoTracks[i].selected = false;
          }
          disabledVideoTrackForBg = true;
        } else if (!toBackground && disabledVideoTrackForBg) {
          video.videoTracks[0].selected = true;
          disabledVideoTrackForBg = false;
        }
      } catch (e) {}
    }

    function tryPlaySync(video) {
      if (!cfg.bgPlayEnabled || !video || !video.paused || video.ended || !shouldBePlaying) return;
      if (isUserIntentionalPause(Date.now())) return;
      ensurePlaybackAudioSession();
      try {
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) {}
    }

    function safeResumeVideo(video, delays) {
      if (!video || video.ended || !shouldBePlaying) return;
      tryPlaySync(video);
      delays.forEach((ms) => setTimeout(() => tryPlaySync(video), ms));
    }

    const onBgEvent = (evt) => {
      if (!cfg.bgPlayEnabled) return;
      const hiddenNow = getRealHidden();
      const v = getActiveVideo();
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
        if (v && shouldBePlaying && !v.ended) {
          if (hiddenNow) toggleVideoTracksForBackground(v, true);
          if (v.paused) tryPlaySync(v);
        }
      } else if (!hiddenNow && v) {
        toggleVideoTracksForBackground(v, false);
      }
      if (evt && typeof evt.stopImmediatePropagation === 'function') {
        evt.stopImmediatePropagation();
      }
    };
    ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze', 'blur'].forEach((t) => {
      addInternalListener(window, t, onBgEvent, true);
      addInternalListener(document, t, onBgEvent, true);
    });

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
        shouldBePlaying = true;
        ensurePlaybackAudioSession();
        syncRate();
        try {
          if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
        } catch (e) {}
      });
      addInternalListener(video, 'playing', () => {
        resumeAttempts = 0;
        shouldBePlaying = true;
        ensurePlaybackAudioSession();
      });
      addInternalListener(video, 'ended', () => {
        shouldBePlaying = false;
      });
      addInternalListener(video, 'ratechange', () => {
        if (cfg.speed > 2 && Math.abs(video.playbackRate - cfg.speed) > 0.01 && video.playbackRate <= 2) {
          syncRate();
        }
      });

      addInternalListener(
        video,
        'webkitpresentationmodechanged',
        (evt) => {
          const mode = video.webkitPresentationMode || 'inline';
          const prev = lastPresentationMode;
          lastPresentationMode = mode;

          if (mode === 'picture-in-picture') {
            lastPipTransitionTime = Date.now();
            toggleVideoTracksForBackground(video, false);
            exitLandscapeFullscreen();
            if (cfg.bgPlayEnabled && evt && typeof evt.stopImmediatePropagation === 'function') {
              evt.stopImmediatePropagation();
            }
          } else if (mode === 'inline' && prev === 'fullscreen') {
            lastFullscreenExitTime = Date.now();
            toggleVideoTracksForBackground(video, false);
            unlockScreenOrientation();
            if (shouldBePlaying) {
              safeResumeVideo(video, [60, 220, 480]);
            }
          } else if (mode === 'inline') {
            toggleVideoTracksForBackground(video, false);
            unlockScreenOrientation();
            if (video === protectedPipVideo && (Date.now() - lastHomePipNavTime > 1200)) {
              restoreProtectedPipVideoIfNeeded();
            }
          }
        },
        true
      );

      addInternalListener(
        video,
        'webkitendfullscreen',
        () => {
          lastFullscreenExitTime = Date.now();
          toggleVideoTracksForBackground(video, false);
          unlockScreenOrientation();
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
          if (shouldAutoResumeNativePause(video, now) && resumeAttempts < 3) {
            resumeAttempts++;
            if (evt && typeof evt.stopImmediatePropagation === 'function') {
              evt.stopImmediatePropagation();
            }
            safeResumeVideo(video, [40, 180]);
          } else {
            shouldBePlaying = false;
          }
        },
        true
      );

      syncRate();
    };

    const onFullscreenChange = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl) {
        lockLandscapeOrientation();
      } else {
        lastFullscreenExitTime = Date.now();
        unlockScreenOrientation();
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

    const initBgDom = () => {
      hookVideo(getActiveVideo());
      setupMediaSession();
      const target = document.body || document.documentElement;
      if (target && typeof MutationObserver === 'function') {
        let timer = null;
        new MutationObserver(() => {
          if (timer) return;
          timer = setTimeout(() => {
            timer = null;
            removeSmartAppBannerMeta();
            hideInPageOpenAppPrompts();
            hookVideo(getActiveVideo());
            applyPremiumLogo();
            ensureInlineControls();
          }, 300);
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
  // 2. Brave-Style Zero-Stutter YouTube Ad Pruning
  // =========================================================
  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams', 'adSafetyReason'];
  const SKIP_KEYS = new Set(['streamingData', 'videoDetails', 'captions', 'storyboards', 'microformat', 'playbackTracking', 'thumbnails', 'adaptiveFormats', 'formats']);
  const AD_RENDERERS = new Set([
    'adSlotRenderer',
    'promotedSparklesWebRenderer',
    'promotedSparklesTextSearchRenderer',
    'displayAdRenderer',
    'bannerPromoRenderer',
    'videoMastheadAdV3Renderer',
    'inFeedAdLayoutRenderer',
    'mealbarPromoRenderer',
    'compactPromotedVideoRenderer',
    'promotedVideoRenderer',
    'statementBannerRenderer',
    'openAppBannerRenderer'
  ]);
  const AD_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adClientParams|promotedSparkles|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer|openAppBannerRenderer/;
  const API_REGEX = /(?:\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/reel_watch_sequence)|\/watch\?|\/playlist\?)/;

  function pruneData(root) {
    if (!cfg.adblockEnabled || !root || typeof root !== 'object') return root;
    const seen = new WeakSet();
    function walk(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) walk(node[i]);
        return;
      }
      if (cfg.bgPlayEnabled && node.playabilityStatus && typeof node.playabilityStatus === 'object') {
        node.playabilityStatus.backgroundable = true;
      }
      for (let i = 0; i < AD_KEYS.length; i++) {
        if (AD_KEYS[i] in node) delete node[AD_KEYS[i]];
      }
      if (Array.isArray(node.entries)) {
        node.entries = node.entries.filter((e) => !(e && e.command && e.command.reelWatchEndpoint && e.command.reelWatchEndpoint.adClientParams && e.command.reelWatchEndpoint.adClientParams.isAd));
      }
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const prop = keys[i];
        if (SKIP_KEYS.has(prop)) continue;
        const child = node[prop];
        if (!child || typeof child !== 'object') continue;
        if ((prop === 'contents' || prop === 'items' || prop === 'results' || prop === 'continuationItems') && Array.isArray(child)) {
          node[prop] = child.filter((item) => {
            if (!item || typeof item !== 'object') return true;
            const ik = Object.keys(item);
            for (let j = 0; j < ik.length; j++) {
              if (AD_RENDERERS.has(ik[j])) return false;
            }
            return true;
          });
          walk(node[prop]);
        } else {
          walk(child);
        }
      }
    }
    walk(root);
    return root;
  }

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

  const origParse = JSON.parse;
  JSON.parse = function (text, reviver) {
    const res = origParse.call(this, text, reviver);
    if (cfg.adblockEnabled && typeof text === 'string' && text.length > 32 && (AD_REGEX.test(text) || text.indexOf('playabilityStatus') !== -1) && res && typeof res === 'object') {
      pruneData(res);
    }
    return res;
  };

  if (origFetch) {
    window.fetch = async function (input, init) {
      const response = await origFetch(input, init);
      if (!cfg.adblockEnabled) return response;
      const url = typeof input === 'string' ? input : (input instanceof URL ? input.href : (input && input.url) || response.url || '');
      if (!API_REGEX.test(url)) return response;
      const origJson = response.json && response.json.bind(response);
      if (origJson) {
        try {
          Object.defineProperty(response, 'json', {
            configurable: true,
            value: async () => pruneData(await origJson())
          });
        } catch (e) {}
      }
      return response;
    };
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
    try {
      v.removeAttribute('disablepictureinpicture');
      if (typeof v.webkitSetPresentationMode === 'function') {
        const alreadyPip = v.webkitPresentationMode === 'picture-in-picture';
        if (forceEnter && alreadyPip) return true;
        const nextMode = alreadyPip ? 'inline' : 'picture-in-picture';
        if (nextMode === 'picture-in-picture') {
          lastPipTransitionTime = Date.now();
        }
        v.webkitSetPresentationMode(nextMode);
        return true;
      }
      if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
        if (document.pictureInPictureElement) {
          if (!forceEnter) document.exitPictureInPicture().catch(() => {});
        } else {
          lastPipTransitionTime = Date.now();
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

  function navigateToHomeSpa(originalHost, keepPipAlive) {
    const beforeHref = window.location.href;
    // 1. Try YouTube's actual clickable logo button/link inside/around host first!
    const clickableLogo =
      (originalHost && originalHost.closest && originalHost.closest('button, a')) ||
      (originalHost && originalHost.querySelector && originalHost.querySelector('button, a')) ||
      document.querySelector('button.mobile-topbar-header-endpoint') ||
      document.querySelector('a.mobile-topbar-header-endpoint') ||
      document.querySelector('ytd-topbar-logo-renderer a#logo');

    if (clickableLogo) {
      bypassLogoInterceptionOnce = true;
      dispatchRealSpaClick(clickableLogo);
      setTimeout(() => { bypassLogoInterceptionOnce = false; }, 150);
    }

    // 2. Check if SPA navigated; if not, try Home pivot tab or history.back() (keeps SPA + PiP alive!)
    setTimeout(() => {
      if (window.location.href !== beforeHref) return;
      const spaHomeTab =
        document.querySelector('ytm-pivot-bar-item-renderer .pivot-w2w') ||
        document.querySelector('ytm-pivot-bar-item-renderer[tab-identifier="FEwhat_to_watch"]') ||
        document.querySelector('ytm-pivot-bar-item-renderer a[href="/"]');
      if (spaHomeTab) {
        dispatchRealSpaClick(spaHomeTab);
        return;
      }
      if (window.history && window.history.length > 1) {
        window.history.back();
        return;
      }
      if (!keepPipAlive) {
        window.location.assign('/');
      }
    }, 180);
  }

  function bindLogoHomeWithPip(host) {
    if (!host) return;
    // Bind on the actual clickable button/anchor if present so we intercept BEFORE YouTube's click handler
    const clickTarget =
      (host.closest && host.closest('button, a')) ||
      (host.querySelector && host.querySelector('button, a')) ||
      host;

    if (clickTarget.dataset.ytpHomePipBound === '1') return;
    clickTarget.dataset.ytpHomePipBound = '1';
    clickTarget.style.cursor = 'pointer';

    clickTarget.addEventListener(
      'click',
      (evt) => {
        if (bypassLogoInterceptionOnce) {
          bypassLogoInterceptionOnce = false;
          return;
        }
        const isWatch = /\/(?:watch|shorts)/.test(window.location.pathname || '');
        const v = getActiveVideo();
        const hasActiveVideo = Boolean(v && !v.ended && (!v.paused || shouldBePlaying));

        if (isWatch && hasActiveVideo) {
          evt.preventDefault();
          if (typeof evt.stopImmediatePropagation === 'function') evt.stopImmediatePropagation();

          exitLandscapeFullscreen();
          protectedPipVideo = v;
          protectedOriginalParent = v.parentNode;
          protectedNextSibling = v.nextSibling;
          lastHomePipNavTime = Date.now();

          // Enter PiP synchronously inside the user tap gesture
          triggerIosPip(true);

          // Navigate to Home via SPA after iOS PiP settles
          let navigated = false;
          const doNav = () => {
            if (navigated) return;
            navigated = true;
            navigateToHomeSpa(host, true);
          };
          v.addEventListener(
            'webkitpresentationmodechanged',
            function onPipReady() {
              if (v.webkitPresentationMode === 'picture-in-picture') {
                v.removeEventListener('webkitpresentationmodechanged', onPipReady, true);
                setTimeout(doNav, 80);
              }
            },
            true
          );
          setTimeout(doNav, 300);
        } else if (window.location.pathname !== '/') {
          evt.preventDefault();
          if (typeof evt.stopImmediatePropagation === 'function') evt.stopImmediatePropagation();
          navigateToHomeSpa(host, false);
        }
      },
      true
    );
  }

  function applyPremiumLogo() {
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

      const host =
        header.querySelector('ytm-home-logo') ||
        header.querySelector('button.mobile-topbar-header-endpoint') ||
        header.querySelector('a.mobile-topbar-header-endpoint') ||
        header.querySelector('#home-icon') ||
        header.querySelector('ytd-topbar-logo-renderer a#logo');
      if (!host) return;

      const textFill = isDarkPage(host) ? '#FFFFFF' : '#212121';
      const existingSvgs = Array.from(header.querySelectorAll('.ytp-safari-premium-svg'));

      for (let i = 1; i < existingSvgs.length; i++) {
        existingSvgs[i].remove();
      }

      const origChildren = host.querySelectorAll('c3-icon, yt-icon, ytd-logo, svg:not(.ytp-safari-premium-svg), .yt-icon-shape, yt-icon-shape');
      origChildren.forEach((el) => {
        el.classList.add('ytp-safari-orig-logo-hidden');
      });

      if (existingSvgs.length > 0) {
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
    const lsPill = document.getElementById('ytp-safari-ls-speed');
    if (lsPill) lsPill.textContent = label;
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
      exitLandscapeFullscreen();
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

    const fsBtn = document.createElement('button');
    fsBtn.id = 'ytp-safari-fs-btn';
    fsBtn.type = 'button';
    fsBtn.textContent = '⛶ Xoay ngang';
    fsBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isLandscapeFsActive) {
        exitLandscapeFullscreen();
      } else {
        enterLandscapeFullscreen(getActiveVideo());
      }
    });

    bar.appendChild(speedBtn);
    bar.appendChild(pipBtn);
    bar.appendChild(fsBtn);
    return bar;
  }

  function ensureInlineControls() {
    const path = window.location.pathname || '';
    const isWatchPage = path.startsWith('/watch');
    const isShortsPage = path.startsWith('/shorts');
    let bar = document.getElementById('ytp-safari-watch-bar');

    if (!isWatchPage && !isShortsPage) {
      if (bar) bar.remove();
      exitLandscapeFullscreen();
      return;
    }

    if (!bar) {
      bar = createControlBarElement();
    }

    const speedBtn = bar.querySelector('#ytp-safari-speed-btn');
    if (speedBtn) speedBtn.textContent = `⚡ ${formatSpeed(cfg.speed)}`;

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
    if (document.getElementById('ytp-shield-safari-css')) return;
    const style = document.createElement('style');
    style.id = 'ytp-shield-safari-css';
    style.textContent = [
      // Hide ads + all in-page "Open in YouTube App" banners/dialogs/buttons
      'ytd-ad-slot-renderer, ytm-promoted-sparkles-web-renderer, ytm-promoted-video-renderer,',
      'ytm-companion-ad-renderer, ytm-mealbar-promo-renderer, ytd-mealbar-promo-renderer,',
      'ytd-banner-promo-renderer, ytm-open-app-banner-renderer, ytm-app-banner,',
      'ytm-upsell-dialog-renderer, yt-mealbar-promo-renderer, .mobile-topbar-header-open-app-button,',
      '.open-app-button, a[href^="vnd.youtube"], a[href^="intent://"], a[href*="applinks"],',
      '#player-ads, #masthead-ad, .ad-showing .ytp-ad-overlay-container { display: none !important; }',

      // Hidden keeper container so PiP <video> survives SPA navigation to Home
      '#ytp-safari-pip-keeper { position: fixed !important; width: 1px !important; height: 1px !important; opacity: 0.01 !important; pointer-events: none !important; top: -10px !important; left: -10px !important; overflow: hidden !important; }',

      // Single crisp Premium logo
      '.ytp-safari-orig-logo-hidden { display: none !important; }',
      '.ytp-safari-logo-host { display: inline-flex !important; align-items: center !important; width: auto !important; max-width: none !important; overflow: visible !important; }',

      // True Edge-to-Edge 90° CSS Landscape Fullscreen on iPhone (overrides YouTube inline player dimensions!)
      'html.ytp-safari-landscape-fs, html.ytp-safari-landscape-fs body { overflow: hidden !important; background: #000000 !important; overscroll-behavior: none !important; height: 100% !important; }',
      'html.ytp-safari-landscape-fs ytm-mobile-topbar-renderer, html.ytp-safari-landscape-fs header.mobile-topbar-header,',
      'html.ytp-safari-landscape-fs ytm-pivot-bar-renderer, html.ytp-safari-landscape-fs .watch-below-the-player,',
      'html.ytp-safari-landscape-fs ytm-slim-video-metadata-section-renderer, html.ytp-safari-landscape-fs #ytp-safari-watch-bar { display: none !important; }',
      'html.ytp-safari-landscape-fs ytm-app, html.ytp-safari-landscape-fs #app, html.ytp-safari-landscape-fs .page-container, html.ytp-safari-landscape-fs ytm-watch {',
      '  transform: none !important; contain: none !important; overflow: visible !important; padding: 0 !important; margin: 0 !important;',
      '}',
      'html.ytp-safari-landscape-fs #player-container-id, html.ytp-safari-landscape-fs .player-container {',
      '  position: fixed !important; top: 0 !important; left: var(--ytp-fs-h, 100vw) !important;',
      '  width: var(--ytp-fs-w, 100dvh) !important; height: var(--ytp-fs-h, 100vw) !important;',
      '  min-width: var(--ytp-fs-w, 100dvh) !important; min-height: var(--ytp-fs-h, 100vw) !important;',
      '  max-width: none !important; max-height: none !important; aspect-ratio: auto !important;',
      '  padding: 0 !important; margin: 0 !important;',
      '  transform: rotate(90deg) !important; transform-origin: top left !important;',
      '  z-index: 2147483644 !important; background: #000000 !important;',
      '}',
      'html.ytp-safari-landscape-fs .player-size, html.ytp-safari-landscape-fs #player,',
      'html.ytp-safari-landscape-fs #movie_player, html.ytp-safari-landscape-fs .html5-video-player,',
      'html.ytp-safari-landscape-fs .html5-video-container, html.ytp-safari-landscape-fs #player-control-overlay {',
      '  position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important;',
      '  min-height: 100% !important; max-width: none !important; max-height: none !important;',
      '  padding: 0 !important; margin: 0 !important; aspect-ratio: auto !important;',
      '}',
      'html.ytp-safari-landscape-fs video.video-stream, html.ytp-safari-landscape-fs video {',
      '  position: absolute !important; top: 0 !important; left: 0 !important;',
      '  width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important;',
      '  object-fit: contain !important; background: #000000 !important;',
      '}',
      '#ytp-safari-ls-controls { position: absolute; top: 12px; right: 16px; z-index: 2147483645; display: none; gap: 8px; align-items: center; }',
      '#ytp-safari-ls-exit { background: rgba(20,20,20,0.88) !important; color: #FFFFFF !important; border: 1px solid rgba(255,255,255,0.4) !important; border-radius: 18px; padding: 7px 13px; font: 700 12px -apple-system, sans-serif; }',
      '#ytp-safari-ls-speed { background: #FF0000 !important; color: #FFFFFF !important; border: none !important; border-radius: 18px; padding: 7px 13px; font: 800 12px -apple-system, sans-serif; }',
      '#ytp-safari-ls-pip { background: #0A84FF !important; color: #FFFFFF !important; border: none !important; border-radius: 18px; padding: 7px 13px; font: 800 12px -apple-system, sans-serif; }',

      // Inline bar directly below the video player
      '#ytp-safari-watch-bar.ytp-safari-bar-inline { display: flex !important; align-items: center; gap: 10px; padding: 10px 14px 6px; width: 100%; box-sizing: border-box; position: relative; z-index: 20; }',
      '#ytp-safari-watch-bar.ytp-safari-bar-floating { position: fixed; top: 56px; right: 10px; z-index: 2147483640; display: flex !important; gap: 8px; }',
      '#ytp-safari-speed-btn { background: #FF0000 !important; color: #FFFFFF !important; border: none !important; border-radius: 20px; padding: 8px 15px; font: 800 13px -apple-system, sans-serif; box-shadow: 0 2px 10px rgba(255,0,0,0.4); letter-spacing: 0.2px; }',
      '#ytp-safari-pip-btn { background: #0A84FF !important; color: #FFFFFF !important; border: none !important; border-radius: 20px; padding: 8px 15px; font: 800 13px -apple-system, sans-serif; box-shadow: 0 2px 10px rgba(10,132,255,0.4); letter-spacing: 0.2px; }',
      '#ytp-safari-fs-btn { background: #2C2C2E !important; color: #FFFFFF !important; border: 1px solid rgba(255,255,255,0.28) !important; border-radius: 20px; padding: 8px 13px; font: 700 12px -apple-system, sans-serif; }',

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
    removeSmartAppBannerMeta();
    hideInPageOpenAppPrompts();
    injectStyle();
    applyPremiumLogo();
    ensureInlineControls();
    [300, 1000, 2500].forEach((ms) => {
      setTimeout(() => {
        removeSmartAppBannerMeta();
        hideInPageOpenAppPrompts();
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
        mq.addEventListener('change', applyPremiumLogo);
      }
    } catch (e) {}

    let lastHref = window.location.href;
    setInterval(() => {
      if (window.location.href !== lastHref) {
        const prevPath = lastHref;
        lastHref = window.location.href;
        if (/\/watch/.test(window.location.pathname || '') && prevPath !== lastHref) {
          restoreProtectedPipVideoIfNeeded();
        }
        ensureInlineControls();
      }
      applyPremiumLogo();
    }, 800);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUi, { once: true });
  } else {
    bootUi();
  }
})();
