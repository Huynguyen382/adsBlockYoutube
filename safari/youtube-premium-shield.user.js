// ==UserScript==
// @name         YouTube Premium Shield (iPhone Safari)
// @namespace    https://github.com/Huynguyen382/adsBlockYoutube
// @version      2.3.9
// @description  Tối ưu riêng cho Safari iPhone: Chặn quảng cáo YouTube đa tầng luôn bật (mạng + JSON + CSS + 0ms fallback), thanh 1x–8x, PiP & Hẹn giờ ngủ dưới video, vuốt xuống hoặc bấm logo Premium để PiP về Trang chủ, phát tắt màn hình, tìm kiếm kiểu app và báo cập nhật từ GitHub.
// @author       Huynguyen382
// @match        https://youtube.com/*
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://youtu.be/*
// @downloadURL  https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
// @updateURL    https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // Never run inside embedded iframes (e.g. /live_chat) or YouTube Music
  try {
    if (window.top && window.self && window.self !== window.top) return;
    if (window.location && window.location.hostname === 'music.youtube.com') return;
  } catch (e) {
    return;
  }

  const SCRIPT_VERSION = '2.5.1';
  const STORAGE_KEY = '__ytp_safari_shield_v1';
  const SEARCH_HIST_KEY = '__ytp_safari_search_hist_v1';
  const SLEEP_STORAGE_KEY = '__ytp_safari_sleep_end_v1';
  const ACTIVE_TAB_KEY = '__ytp_safari_active_tab_v1';
  const ACTIVE_TAB_CH = '__ytp_safari_single_tab_v1';
  const UPDATE_META_KEY = '__ytp_safari_update_meta_v1';
  const ALLOWED_UPDATE_PREFIX = 'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/';
  const UPDATE_VERSION_JSON = `${ALLOWED_UPDATE_PREFIX}feat/safari-background-play/safari/version.json`;
  const UPDATE_RAW_URL = `${ALLOWED_UPDATE_PREFIX}feat/safari-background-play/safari/youtube-premium-shield.user.js`;
  const UPDATE_TTL_MS = 6 * 60 * 60 * 1000;
  const BANNER_OFFSET = 104;
  const TAB_ID = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const DEFAULT_CFG = {
    bgPlayEnabled: true,
    hideBannerScrollLock: true,
    singleTabEnabled: true,
    speed: 1.0,
    logoEnabled: true
  };

  // --- Core Helpers ---
  const safe = (fn, fb) => { try { return fn(); } catch (e) { return fb; } };
  const safeAsync = async (fn, fb) => { try { return await fn(); } catch (e) { return fb; } };
  const compareVersions = (a, b) => {
    const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
  };

  // Strict single-instance guard (never double-patch if another instance is already active)
  if (safe(() => Boolean(window.__ytpSafariShieldActiveVersion), false)) {
    return;
  }
  safe(() => { window.__ytpSafariShieldActiveVersion = SCRIPT_VERSION; });

  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  const origParse = JSON.parse;

  const readJson = (k, fb) => safe(() => {
    const r = window.localStorage && window.localStorage.getItem(k);
    const p = r ? origParse.call(JSON, r) : null;
    return p && typeof p === 'object' ? p : fb;
  }, fb);
  const writeJson = (k, v) => safe(() => { if (window.localStorage) window.localStorage.setItem(k, JSON.stringify(v)); });
  const clampSpeed = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(Math.min(8, Math.max(0.25, n)) * 100) / 100 : 1; };
  const formatSpeed = (v) => { const c = clampSpeed(v); return Number.isInteger(c) ? `${c}x` : `${c.toFixed(2).replace(/\.?0+$/, '')}x`; };
  const extractRemoteVersion = (s) => { const m = typeof s === 'string' && s.slice(0, 1200).match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/); return m ? m[1] : null; };
  const isSafeUpdateUrl = (u) => typeof u === 'string' && u.startsWith(ALLOWED_UPDATE_PREFIX);

  function findDescriptor(obj, prop) {
    let cur = obj;
    while (cur) {
      const desc = safe(() => Object.getOwnPropertyDescriptor(cur, prop), null);
      if (desc) return desc;
      cur = safe(() => Object.getPrototypeOf(cur), null);
    }
    return null;
  }

  function el(tag, props, children) {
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

  function patchProp(proto, prop, handlers) {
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

  function patchMethod(obj, prop, wrap) {
    return safe(() => {
      if (!obj || typeof obj[prop] !== 'function') return null;
      const orig = obj[prop];
      obj[prop] = wrap(orig);
      return orig;
    }, null);
  }

  const cfg = Object.assign({}, DEFAULT_CFG, readJson(STORAGE_KEY, null));
  cfg.speed = clampSpeed(cfg.speed);
  const saveCfg = () => writeJson(STORAGE_KEY, cfg);

  const ua = String(navigator.userAgent || '');
  const isIosDevice = /(?:iPhone|iPad|iPod)/i.test(ua) || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
  const isSafari = !/Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|EdgA|OPR|OPiOS|Brave|Firefox|SamsungBrowser|Vivaldi/i.test(ua) &&
    (/Safari/i.test(ua) || (isIosDevice && /AppleWebKit/i.test(ua)));

  // --- Shared Runtime State ---
  const st = {
    activeVideoRef: null,
    shouldBePlaying: false,
    lastVideoPauseAt: 0,
    lastVideoLoadAt: 0,
    lastMenuTapAt: 0,
    lastPipTransitionTime: 0,
    lastPipExitRestoreTime: 0,
    lastHomePipNavTime: 0,
    lastSpaHomeNavTime: 0,
    lastHomeNavigateEventTime: 0,
    allowExitPip: false,
    allowAdMute: false,
    pipReleasedAt: 0,
    protectedPipVideo: null,
    protectedWatchVideoId: '',
    protectedWatchIsShorts: false,
    lastPipOverlayState: null,
    pipOverlayIntervalId: null,
    adPlayerObs: null,
    adObservedPlayer: null,
    sleepEndAt: 0,
    sleepTimeoutId: null,
    sleepIntervalId: null,
    bannerLockBound: false,
    bannerRafPending: false,
    lastSnapAt: 0,
    toolbarHref: '',
    lastPopstateAt: 0,
    lastClaimAt: 0,
    lastYieldClaimKey: '',
    lastLogoTapAt: 0,
    globalLogoBound: false,
    swipeBound: false,
    searchOverlayBound: false,
    searchDebounceId: null,
    lastScriptRateSetAt: 0,
    fallbackAdActive: false,
    fallbackSavedMuted: false,
    fallbackSavedLoop: false,
    fallbackSavedVideo: null,
    origMediaPause: null,
    markIntentionalStop: null,
    onRouteChange: null,
    resetRecovery: null,
    getRealHidden: () => Boolean(document.hidden)
  };
  const videoPrevMode = new WeakMap();
  const guardedPlayers = new WeakSet();
  const hookedVideos = new WeakSet();

  const isWatchOrShortsPath = (p) => /^\/(?:watch(?:\/|$)|shorts(?:\/|$)|live\/[^/?#]+)/.test(p != null ? p : ((window.location && window.location.pathname) || ''));
  const getMoviePlayer = () => {
    if (/^\/shorts/.test((window.location && window.location.pathname) || '')) {
      const av = getActiveVideo(true);
      const shortMp = document.getElementById('shorts-player') || (av && typeof av.closest === 'function' && av.closest('.html5-video-player, #shorts-player, ytm-shorts-player'));
      if (shortMp) return shortMp;
    }
    return document.getElementById('movie_player') || document.querySelector('.html5-video-player');
  };
  const getWatchVideoId = (href) => {
    const raw = href || (window.location && window.location.href) || '';
    const parsed = safe(() => new URL(raw, window.location.href), null);
    if (parsed) {
      const v = parsed.searchParams.get('v');
      if (v) return v;
      const sm = parsed.pathname.match(/^\/(?:shorts|live)\/([^/?#]+)/);
      if (sm) return sm[1];
    }
    const vm = String(raw).match(/[?&]v=([^&#]+)/) || String(raw).match(/\/(?:shorts|live)\/([^/?#]+)/);
    return vm ? vm[1] : '';
  };
  const isInPipMode = (v) => Boolean(v && (v.webkitPresentationMode === 'picture-in-picture' || document.pictureInPictureElement === v));
  const isYouTubeHref = (href) => {
    if (typeof href !== 'string' || !href.trim()) return false;
    return safe(() => {
      const u = new URL(href, window.location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      const h = u.hostname.toLowerCase();
      return h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' || h.endsWith('.youtu.be');
    }, false);
  };

  function getActiveVideo(noLayout) {
    return safe(() => {
      if (document.pictureInPictureElement && document.pictureInPictureElement.tagName === 'VIDEO') {
        return document.pictureInPictureElement;
      }
      if (st.protectedPipVideo && st.protectedPipVideo.isConnected && !st.protectedPipVideo.ended) {
        return st.protectedPipVideo;
      }
      if (st.activeVideoRef && st.activeVideoRef.isConnected && !st.activeVideoRef.ended && (!st.activeVideoRef.paused || isInPipMode(st.activeVideoRef))) {
        return st.activeVideoRef;
      }

      const all = document.querySelectorAll('video');
      for (let i = 0; i < all.length; i++) {
        if (all[i].webkitPresentationMode === 'picture-in-picture') return all[i];
      }

      // On YouTube Shorts, multiple <video> elements stay mounted in DOM
      if (/^\/shorts/.test((window.location && window.location.pathname) || '') && all.length > 1) {
        const activeReel = document.querySelector('ytm-reel-video-renderer[is-active] video, ytd-reel-video-renderer[is-active] video');
        if (activeReel) return activeReel;
        for (let i = 0; i < all.length; i++) {
          if (!all[i].paused && !all[i].ended) return all[i];
        }
        if (!noLayout) {
          const vh = window.innerHeight || 800;
          let best = null, bestScore = -1;
          for (let i = 0; i < all.length; i++) {
            const v = all[i];
            const r = typeof v.getBoundingClientRect === 'function' ? v.getBoundingClientRect() : null;
            if (!r || r.height <= 0 || r.width <= 0) continue;
            const visibleH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
            const score = visibleH + (!v.paused && !v.ended ? vh : 0);
            if (score > bestScore) { bestScore = score; best = v; }
          }
          if (best) return best;
        }
      }

      const primary = document.querySelector('#movie_player video.html5-main-video') || document.querySelector('video.video-stream');
      if (primary) return primary;
      for (let i = 0; i < all.length; i++) if (!all[i].paused && !all[i].ended) return all[i];
      if (st.activeVideoRef && st.activeVideoRef.isConnected) return st.activeVideoRef;
      return all[0] || null;
    }, null);
  }

  function forcePauseVideo(v) {
    if (!v) return;
    safe(() => { if (typeof st.origMediaPause === 'function') st.origMediaPause.call(v); else if (typeof v.pause === 'function') v.pause(); });
  }

  function exitVideoPip(v) {
    if (!v || !isInPipMode(v)) return;
    st.allowExitPip = true;
    try {
      if (typeof v.webkitSetPresentationMode === 'function') v.webkitSetPresentationMode('inline');
      else if (typeof document.exitPictureInPicture === 'function') { const p = document.exitPictureInPicture(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {
    } finally { st.allowExitPip = false; }
  }

  function showToast(msg, ms) {
    safe(() => {
      const old = document.getElementById('ytp-safari-sleep-toast');
      if (old) old.remove();
      const toast = el('div', { id: 'ytp-safari-sleep-toast', textContent: msg, on: { click: () => toast.remove() } });
      (document.body || document.documentElement).appendChild(toast);
      setTimeout(() => { if (toast.parentNode) toast.remove(); }, ms || 5000);
    });
  }

  // --- 0. iPhone Safari Toolbar/Banner Scroll Lock & Smart App Meta Cleanup ---
  const shouldLockTopScroll = () => Boolean(
    isSafari && isIosDevice && cfg.hideBannerScrollLock !== false &&
    !/^\/shorts/.test((window.location && window.location.pathname) || '') &&
    !(document.fullscreenElement || document.webkitFullscreenElement) &&
    !document.getElementById('ytp-safari-search-overlay')
  );
  const getTopScrollFloor = () => (shouldLockTopScroll() ? BANNER_OFFSET : 0);
  const syncBannerLockClass = () => safe(() => { if (document.documentElement) document.documentElement.classList.toggle('ytp-safari-banner-lock', shouldLockTopScroll()); });

  const canScrollToFloor = () => {
    const docH = document.documentElement && document.documentElement.scrollHeight;
    return !(docH > 0 && docH - (window.innerHeight || 0) < BANNER_OFFSET);
  };

  const unlockTopbar = () => safe(() => document.querySelectorAll('ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar').forEach((h) => {
    if (h.classList && h.classList.contains('out')) h.classList.remove('out');
    if (h.hasAttribute && h.hasAttribute('inert')) h.removeAttribute('inert');
  }));

  function enforceTopScrollFloor(force) {
    syncBannerLockClass();
    if (!shouldLockTopScroll() || st.getRealHidden() || !canScrollToFloor()) return;
    if (!force && Date.now() - st.lastPopstateAt < 800) return;
    const curY = Number(window.scrollY || window.pageYOffset || 0);
    if ((force || curY < BANNER_OFFSET) && typeof window.scrollTo === 'function') {
      const now = Date.now();
      if (!force && now - st.lastSnapAt < 100) return;
      st.lastSnapAt = now;
      safe(() => window.scrollTo(0, BANNER_OFFSET));
    }
  }

  function triggerSafariToolbarCollapse(force) {
    syncBannerLockClass();
    if (!shouldLockTopScroll() || st.getRealHidden() || !canScrollToFloor() || typeof window.scrollTo !== 'function') return;
    if (Date.now() - st.lastPopstateAt < 800) return;
    const href = (window.location && window.location.href) || '';
    const curY = Number(window.scrollY || window.pageYOffset || 0);
    if (!force && st.toolbarHref === href && curY >= BANNER_OFFSET) return;
    st.toolbarHref = href;
    safe(() => {
      if (curY < BANNER_OFFSET) {
        st.lastSnapAt = Date.now();
        window.scrollTo(0, BANNER_OFFSET);
      }
    });
  }

  function initBannerScrollLock() {
    syncBannerLockClass();
    if (st.bannerLockBound) return;
    st.bannerLockBound = true;
    const snap = () => {
      if (!shouldLockTopScroll() || st.getRealHidden() || Number(window.scrollY || window.pageYOffset || 0) >= BANNER_OFFSET) return;
      if (typeof window.requestAnimationFrame === 'function') {
        if (st.bannerRafPending) return;
        st.bannerRafPending = true;
        window.requestAnimationFrame(() => { st.bannerRafPending = false; enforceTopScrollFloor(false); });
      } else enforceTopScrollFloor(false);
    };
    safe(() => {
      window.addEventListener('scroll', snap, { passive: true });
      // Never scrollTo on touchstart (causes mis-taps on iPhone); only settle after touchend
      window.addEventListener('touchend', () => {
        if (shouldLockTopScroll()) setTimeout(() => { unlockTopbar(); enforceTopScrollFloor(false); }, 80);
      }, { passive: true });
    });
  }

  const removeSmartAppMeta = () => safe(() => document.querySelectorAll('meta[name="apple-itunes-app"], meta[property="al:ios:url"], meta[property="al:ios:app_store_id"]').forEach((m) => m.remove()));
  const hideOpenAppPrompts = () => safe(() => document.querySelectorAll('ytm-open-app-banner-renderer, ytm-app-banner, ytm-mealbar-promo-renderer, ytm-upsell-dialog-renderer, .open-app-button, .mobile-topbar-header-open-app-button, a[href^="vnd.youtube"], a[href^="intent://"], a[href*="applinks"]').forEach((n) => n.style.setProperty('display', 'none', 'important')));

  removeSmartAppMeta();
  safe(() => {
    if (typeof MutationObserver !== 'function') return;
    const observeHead = (head) => {
      if (!head) return;
      removeSmartAppMeta();
      const headObs = new MutationObserver((records) => {
        for (let i = 0; i < records.length; i++) {
          const added = records[i].addedNodes;
          for (let j = 0; j < added.length; j++) {
            const n = added[j];
            if (n && n.nodeType === 1 && n.tagName === 'META') {
              const nm = (n.getAttribute && n.getAttribute('name')) || '';
              const pr = (n.getAttribute && n.getAttribute('property')) || '';
              if (nm === 'apple-itunes-app' || pr === 'al:ios:url' || pr === 'al:ios:app_store_id') n.remove();
            }
          }
        }
      });
      headObs.observe(head, { childList: true, subtree: false });
      setTimeout(() => headObs.disconnect(), 8000);
    };
    if (document.head) {
      observeHead(document.head);
    } else if (document.documentElement) {
      const rootObs = new MutationObserver(() => {
        if (document.head) {
          rootObs.disconnect();
          observeHead(document.head);
        }
      });
      rootObs.observe(document.documentElement, { childList: true, subtree: false });
      setTimeout(() => rootObs.disconnect(), 8000);
    }
  });

  // --- 0a. Sleep Timer (Wall-Clock + timeupdate safe for iPhone Lock Screen / PiP) ---
  const saveSleepEnd = (ts) => safe(() => { if (!window.sessionStorage) return; if (ts > 0) window.sessionStorage.setItem(SLEEP_STORAGE_KEY, String(ts)); else window.sessionStorage.removeItem(SLEEP_STORAGE_KEY); });
  const loadSleepEnd = () => safe(() => {
    const raw = window.sessionStorage && window.sessionStorage.getItem(SLEEP_STORAGE_KEY);
    const ts = Number(raw);
    if (Number.isFinite(ts) && ts > Date.now()) return ts;
    if (raw) window.sessionStorage.removeItem(SLEEP_STORAGE_KEY);
    return 0;
  }, 0);

  function formatCountdown(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const p = (n) => (n < 10 ? `0${n}` : String(n));
    return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
  }

  function refreshSleepUi() {
    if (st.getRealHidden()) return;
    const rem = st.sleepEndAt > 0 ? Math.max(0, st.sleepEndAt - Date.now()) : 0;
    const on = rem > 0, txt = on ? formatCountdown(rem) : '';
    const upd = (id, text, cls) => { const n = document.getElementById(id); if (n) { if (n.textContent !== text) n.textContent = text; if (cls !== undefined) n.classList.toggle('active', cls); } };
    upd('ytp-safari-sleep-btn', on ? `🌙 ${txt}` : '🌙 Hẹn giờ', on);
    upd('ytp-safari-sleep-readout', on ? txt : 'Đang tắt', on);
    upd('ytp-safari-ctrl-sleep-btn', on ? `🌙 Hẹn giờ ngủ: ${txt}` : '🌙 Hẹn giờ dừng video', on);
    const c = document.getElementById('ytp-safari-sleep-cancel');
    if (c) c.style.display = on ? 'block' : 'none';
  }

  function clearSleepTimers() {
    if (st.sleepTimeoutId) { clearTimeout(st.sleepTimeoutId); st.sleepTimeoutId = null; }
    if (st.sleepIntervalId) { clearInterval(st.sleepIntervalId); st.sleepIntervalId = null; }
  }

  function cancelSleepTimer() { st.sleepEndAt = 0; saveSleepEnd(0); clearSleepTimers(); refreshSleepUi(); }

  function triggerSleepStop(v) {
    if (st.sleepEndAt <= 0) return;
    st.sleepEndAt = 0; saveSleepEnd(0); clearSleepTimers(); st.shouldBePlaying = false;
    if (typeof st.markIntentionalStop === 'function') st.markIntentionalStop();
    const vids = new Set(v ? [v] : []);
    safe(() => document.querySelectorAll('video').forEach((x) => vids.add(x)));
    vids.forEach(forcePauseVideo);
    safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'; });
    const sheet = document.getElementById('ytp-safari-sleep-backdrop');
    if (sheet) sheet.remove();
    refreshSleepUi();
    showToast('🌙 Đã tự động dừng video theo hẹn giờ ngủ', 6000);
  }

  function checkSleepTick(v) {
    if (st.sleepEndAt <= 0) return false;
    if (Date.now() >= st.sleepEndAt) { triggerSleepStop(v || getActiveVideo(true)); return true; }
    refreshSleepUi();
    return false;
  }

  function setSleepMinutes(mins) {
    const m = Number(mins);
    if (!Number.isFinite(m) || m <= 0 || m > 720) return false;
    st.sleepEndAt = Date.now() + Math.round(m * 60 * 1000);
    saveSleepEnd(st.sleepEndAt);
    clearSleepTimers();
    const rem = Math.max(0, st.sleepEndAt - Date.now());
    if (rem === 0) { triggerSleepStop(getActiveVideo(true)); return true; }
    st.sleepTimeoutId = setTimeout(() => checkSleepTick(getActiveVideo(true)), rem + 50);
    st.sleepIntervalId = setInterval(() => checkSleepTick(getActiveVideo(true)), 1000);
    refreshSleepUi();
    return true;
  }

  st.sleepEndAt = loadSleepEnd();
  if (st.sleepEndAt > 0) {
    const rem = Math.max(0, st.sleepEndAt - Date.now());
    st.sleepTimeoutId = setTimeout(() => checkSleepTick(getActiveVideo(true)), rem + 50);
    st.sleepIntervalId = setInterval(() => checkSleepTick(getActiveVideo(true)), 1000);
  }

  // --- 0b. PiP Protection Helpers ---
  const isPipProtectedNow = (v) => Boolean(
    v && cfg.bgPlayEnabled && !v.ended && Date.now() - st.pipReleasedAt >= 4000 &&
    (isInPipMode(v) || (v === st.protectedPipVideo && (Date.now() - st.lastHomePipNavTime < 6000 || Date.now() - st.lastPipTransitionTime < 4000)))
  );
  const isPipStreamLocked = (v) => Boolean(v && isPipProtectedNow(v) && (!isWatchOrShortsPath() || Date.now() - st.lastHomePipNavTime < 5000));

  function guardMoviePlayerForPip() {
    safe(() => {
      const mp = getMoviePlayer();
      if (!mp || guardedPlayers.has(mp)) return;
      guardedPlayers.add(mp);
      ['loadVideoById', 'loadVideoByPlayerVars', 'loadVideoByUrl', 'cueVideoById', 'cueVideoByPlayerVars', 'stopVideo', 'clearVideo'].forEach((m) => {
        patchMethod(mp, m, (orig) => function () {
          const active = st.protectedPipVideo || getActiveVideo(true);
          if (active && isPipStreamLocked(active)) return;
          return orig.apply(this, arguments);
        });
      });
    });
  }

  function updateReturnToWatchPill(active) {
    const existing = document.getElementById('ytp-safari-return-watch-btn');
    if (!active || !st.protectedWatchVideoId) { if (existing) existing.remove(); return; }
    if (existing || !(document.body || document.documentElement)) return;
    (document.body || document.documentElement).appendChild(el('button', {
      id: 'ytp-safari-return-watch-btn',
      type: 'button',
      textContent: '↩ Mở lại video',
      on: {
        click: (e) => {
          e.preventDefault(); e.stopPropagation();
          const v = st.protectedPipVideo || getActiveVideo(true);
          const vid = st.protectedWatchVideoId, isShort = st.protectedWatchIsShorts, sec = Math.floor((v && v.currentTime) || 0);
          exitVideoPip(v);
          restoreWatchPageFromPip(vid, sec, isShort);
        }
      }
    }));
  }

  function stopPipOverlayWatcher() {
    if (st.pipOverlayIntervalId) {
      clearInterval(st.pipOverlayIntervalId);
      st.pipOverlayIntervalId = null;
    }
  }

  function startPipOverlayWatcher() {
    if (st.pipOverlayIntervalId) return;
    st.pipOverlayIntervalId = setInterval(() => {
      if (!st.protectedPipVideo) { stopPipOverlayWatcher(); return; }
      if (!st.getRealHidden()) syncPipHomeOverlayClass();
    }, 2000);
  }

  function syncPipHomeOverlayClass() {
    const html = document.documentElement;
    if (!html) return;
    const active = Boolean(st.protectedPipVideo && isPipProtectedNow(st.protectedPipVideo) && !isWatchOrShortsPath());
    if (active) startPipOverlayWatcher();
    else if (!st.protectedPipVideo) stopPipOverlayWatcher();
    if (active !== st.lastPipOverlayState) {
      st.lastPipOverlayState = active;
      html.classList.toggle('ytp-safari-pip-home-active', active);
      updateReturnToWatchPill(active);
    }
  }

  function releasePipProtection(forNewVideo) {
    if (forNewVideo) st.pipReleasedAt = Date.now();
    if (st.protectedPipVideo && st.protectedPipVideo.classList) st.protectedPipVideo.classList.remove('ytp-safari-pip-video');
    st.protectedPipVideo = null; st.protectedWatchVideoId = ''; st.protectedWatchIsShorts = false; st.lastHomePipNavTime = 0; st.lastPipOverlayState = false;
    stopPipOverlayWatcher();
    if (document.documentElement) document.documentElement.classList.remove('ytp-safari-pip-home-active');
    updateReturnToWatchPill(false);
  }

  // --- 0c. Lightweight GitHub Auto-Updater (version.json + safe raw fallback, no rate-limited API) ---
  function showUpdatePopup(ver, url) {
    const old = document.getElementById('ytp-safari-update-popup');
    if (old) old.remove();
    const safeUrl = isSafeUpdateUrl(url) ? url : `${UPDATE_RAW_URL}?v=${encodeURIComponent(ver)}`;
    const popup = el('div', { id: 'ytp-safari-update-popup' }, [
      el('div', { className: 'ytp-upd-text' }, [
        el('div', { className: 'ytp-upd-title', textContent: `Có bản cập nhật mới v${ver}` }),
        el('div', { className: 'ytp-upd-sub', textContent: `Bản hiện tại v${SCRIPT_VERSION} • Chạm "Cập nhật ngay" để cài bản mới nhất từ GitHub` })
      ]),
      el('div', { className: 'ytp-upd-btns' }, [
        el('button', {
          id: 'ytp-safari-update-now', type: 'button', textContent: 'Cập nhật ngay',
          on: { click: (e) => {
            e.preventDefault(); e.stopPropagation(); popup.remove();
            if (!safe(() => typeof window.open === 'function' && window.open(safeUrl, '_blank', 'noopener'), false)) window.location.href = safeUrl;
          } }
        }),
        el('button', {
          id: 'ytp-safari-update-later', type: 'button', textContent: 'Để sau',
          on: { click: (e) => {
            e.preventDefault(); e.stopPropagation();
            const m = readJson(UPDATE_META_KEY, {}); m.dismissedVersion = ver; writeJson(UPDATE_META_KEY, m);
            popup.remove();
          } }
        })
      ])
    ]);
    (document.body || document.documentElement).appendChild(popup);
  }

  async function checkForGitHubUpdate(forceManual) {
    if (!origFetch) return { status: 'unsupported' };
    const meta = readJson(UPDATE_META_KEY, {}), now = Date.now();
    if (!forceManual && meta.lastCheckedAt && now - meta.lastCheckedAt < UPDATE_TTL_MS) {
      if (meta.latestVersion && compareVersions(meta.latestVersion, SCRIPT_VERSION) > 0 && meta.dismissedVersion !== meta.latestVersion) {
        showUpdatePopup(meta.latestVersion, isSafeUpdateUrl(meta.latestUrl) ? meta.latestUrl : '');
      }
      return { status: 'cached', latestVersion: meta.latestVersion || SCRIPT_VERSION };
    }
    try {
      let remoteVer = null, fetchUrl = UPDATE_RAW_URL;
      const light = await safeAsync(async () => {
        const r = await origFetch(`${UPDATE_VERSION_JSON}?t=${now}`, { cache: 'no-store' });
        if (!r || !r.ok || typeof r.json !== 'function') return null;
        const d = await r.json();
        if (!d || !/^[0-9]+(?:\.[0-9]+)*$/.test(String(d.version || ''))) return null;
        return { version: String(d.version), url: isSafeUpdateUrl(d.rawUrl) ? d.rawUrl : UPDATE_RAW_URL };
      }, null);
      if (light) {
        remoteVer = light.version; fetchUrl = light.url;
      } else {
        fetchUrl = `${UPDATE_RAW_URL}?t=${now}`;
        const rawText = await safeAsync(async () => {
          const r = await origFetch(fetchUrl, { cache: 'no-store' });
          if (!r || !r.ok || typeof r.text !== 'function') return null;
          return await r.text();
        }, null);
        if (!rawText) return { status: 'error' };
        remoteVer = extractRemoteVersion(rawText);
      }
      meta.lastCheckedAt = now;
      if (remoteVer) { meta.latestVersion = remoteVer; meta.latestUrl = isSafeUpdateUrl(fetchUrl) ? fetchUrl : UPDATE_RAW_URL; }
      writeJson(UPDATE_META_KEY, meta);
      if (remoteVer && compareVersions(remoteVer, SCRIPT_VERSION) > 0) {
        if (forceManual || meta.dismissedVersion !== remoteVer) showUpdatePopup(remoteVer, meta.latestUrl);
        return { status: 'update-available', latestVersion: remoteVer };
      }
      return { status: 'up-to-date', latestVersion: remoteVer || SCRIPT_VERSION };
    } catch (e) { return { status: 'error' }; }
  }

  // --- 0d. Single-YouTube-Tab Coordinator & Same-Tab Link Guard ---
  let tabCh = safe(() => typeof BroadcastChannel === 'function' ? new BroadcastChannel(ACTIVE_TAB_CH) : null, null);

  function yieldToNewerTab() {
    st.shouldBePlaying = false;
    if (typeof st.markIntentionalStop === 'function') st.markIntentionalStop();
    safe(() => document.querySelectorAll('video').forEach((v) => { forcePauseVideo(v); exitVideoPip(v); }));
    releasePipProtection(true);
    const tryClose = () => safe(() => { if (typeof window.close === 'function') window.close(); });
    tryClose(); setTimeout(tryClose, 60);
  }

  const onTabClaim = (p) => {
    if (cfg.singleTabEnabled === false || !p || p.type !== 'CLAIM_YT_TAB' || !p.tabId || p.tabId === TAB_ID) return;
    const key = `${p.tabId}|${p.ts || 0}`;
    if (st.lastYieldClaimKey === key) return;
    st.lastYieldClaimKey = key;
    yieldToNewerTab();
  };

  function claimActiveYouTubeTab(reason) {
    if (cfg.singleTabEnabled === false) return;
    const now = Date.now();
    if (now - st.lastClaimAt < 250 && reason !== 'boot') return;
    st.lastClaimAt = now;
    const payload = { type: 'CLAIM_YT_TAB', tabId: TAB_ID, ts: now, reason: reason || 'active' };
    safe(() => { if (tabCh) tabCh.postMessage(payload); });
    writeJson(ACTIVE_TAB_KEY, payload);
  }

  if (tabCh) tabCh.onmessage = (e) => onTabClaim(e && e.data);
  safe(() => window.addEventListener('storage', (e) => {
    if (!e || !e.newValue) return;
    if (e.key === ACTIVE_TAB_KEY) { safe(() => onTabClaim(origParse.call(JSON, e.newValue))); return; }
    if (e.key === STORAGE_KEY) {
      safe(() => {
        const next = origParse.call(JSON, e.newValue);
        if (next && typeof next === 'object') {
          const prevLogo = cfg.logoEnabled;
          Object.assign(cfg, DEFAULT_CFG, next);
          cfg.speed = clampSpeed(cfg.speed);
          syncBannerLockClass();
          const v = getActiveVideo(true);
          if (v && Math.abs(v.playbackRate - cfg.speed) > 0.01) {
            st.lastScriptRateSetAt = Date.now();
            safe(() => { v.preservesPitch = true; v.webkitPreservesPitch = true; v.playbackRate = cfg.speed; });
          }
          const pill = document.getElementById('ytp-safari-speed-btn');
          if (pill) pill.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
          if (prevLogo !== cfg.logoEnabled) {
            if (cfg.logoEnabled) applyPremiumLogo(true);
            else restoreOriginalLogo();
          }
        }
      });
    }
  }));

  patchMethod(window, 'open', (orig) => function (url) {
    const activeV = getActiveVideo(true);
    if (cfg.singleTabEnabled !== false && typeof url === 'string' && url.trim() !== '' && isYouTubeHref(url) && !(activeV && isInPipMode(activeV))) {
      safe(() => window.location.assign(url));
      return window;
    }
    return orig.apply(this, arguments);
  });

  safe(() => document.addEventListener('click', (e) => {
    if (cfg.singleTabEnabled === false) return;
    const a = e && e.target && typeof e.target.closest === 'function' && e.target.closest('a[href]');
    const tgt = a && String((a.getAttribute && a.getAttribute('target')) || '').toLowerCase();
    const href = a && a.getAttribute ? a.getAttribute('href') : '';
    if (tgt && tgt !== '_self' && isYouTubeHref(href)) a.removeAttribute('target');
  }, true));

  safe(() => { if (!document.hidden && isWatchOrShortsPath()) claimActiveYouTubeTab('start'); });

  // --- 0e. Global SPA History Hook (works across all browsers, not Safari-only) ---
  if (window.history) {
    ['pushState', 'replaceState'].forEach((m) => patchMethod(window.history, m, (orig) => function (s, t, url) {
      const before = window.location.pathname || '';
      const res = orig.apply(window.history, arguments);
      safe(() => {
        const after = url != null ? new URL(String(url), window.location.href).pathname : (window.location.pathname || '');
        if (after === '/' && before !== '/') st.lastSpaHomeNavTime = Date.now();
      });
      syncPipHomeOverlayClass();
      syncBannerLockClass();
      if (st.onRouteChange) { st.onRouteChange(); setTimeout(st.onRouteChange, 0); }
      return res;
    }));
  }

  // --- 1. Background Play, PiP Protection, MediaSession & Resume Recovery ---
  let internalDepth = 0;
  function addInt(target, type, fn, opts) {
    if (!target || typeof target.addEventListener !== 'function') return;
    internalDepth++;
    try { target.addEventListener(type, fn, opts); } finally { internalDepth--; }
  }

  const ensureAudioSession = () => safe(() => { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; });
  let lastBgAt = 0, lastFsExitAt = 0, lastPauseTapAt = 0, resumeAttempts = 0, intentionalMsPause = false, lastMode = 'inline';
  let lastPauseIntentAt = 0;

  // Wrap navigator.mediaSession.setActionHandler so YouTube can never overwrite our intentional pause tracking
  const origSetActionHandler = safe(() => (navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function')
    ? navigator.mediaSession.setActionHandler.bind(navigator.mediaSession)
    : null, null);
  if (origSetActionHandler && navigator.mediaSession) {
    patchMethod(navigator.mediaSession, 'setActionHandler', (orig) => function (action, handler) {
      if (typeof handler === 'function') {
        if (action === 'pause') {
          const wrappedPause = function () {
            intentionalMsPause = true;
            st.shouldBePlaying = false;
            lastPauseIntentAt = Date.now();
            return handler.apply(this, arguments);
          };
          return orig.call(this, action, wrappedPause);
        }
        if (action === 'play') {
          const wrappedPlay = function () {
            intentionalMsPause = false;
            st.shouldBePlaying = true;
            ensureAudioSession();
            return handler.apply(this, arguments);
          };
          return orig.call(this, action, wrappedPlay);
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
      forcePauseVideo(getActiveVideo(true));
    });
    setH('seekbackward', (d) => { const v = getActiveVideo(true); if (v) v.currentTime = Math.max(0, v.currentTime - ((d && d.seekOffset) || 10)); });
    setH('seekforward', (d) => { const v = getActiveVideo(true); if (v && Number.isFinite(v.duration) && v.duration > 0) v.currentTime = Math.min(v.duration, v.currentTime + ((d && d.seekOffset) || 10)); });
  }

  st.markIntentionalStop = () => { intentionalMsPause = true; st.shouldBePlaying = false; lastPauseIntentAt = Date.now(); };

  let tryPlaySync = () => {};
  let safeResumeVideo = () => {};
  let shouldResumeNativePause = () => false;
  let isUserPause = () => false;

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
      return target.tagName === 'VIDEO' || Boolean(target.closest('ytm-shorts-player, #shorts-player, ytm-reel-video-renderer, ytd-reel-video-renderer, .reel-video-in-sequence'));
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

    const POINTER_DOWN_EV = typeof PointerEvent !== 'undefined' ? 'pointerdown' : 'touchstart';
    [POINTER_DOWN_EV, 'click'].forEach((t) => addInt(window, t, (e) => {
      ensureAudioSession();
      if (isPauseTap(e.target, t === 'click')) {
        lastPauseTapAt = Date.now();
        lastPauseIntentAt = Date.now();
      }
      if (t === 'click' && !isWatchOrShortsPath()) {
        const tg = e && e.target;
        if (tg && typeof tg.closest === 'function') {
          // Do NOT kill PiP when tapping 3-dot menus, channel links, or action buttons
          if (tg.closest('button, ytm-menu-renderer, ytm-menu-item-renderer, [role="menu"], [role="menuitem"], .media-item-menu, a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"]')) return;
          const hit = tg.closest('a[href*="/watch"], a[href*="/shorts"], a[href*="/live/"]');
          if (hit) {
            const fp = getFloatingPip();
            if (fp) stopFloatingPipForNewVideo(fp); else if (st.protectedPipVideo) releasePipProtection(true);
          }
        }
      }
    }, true));

    addInt(window, 'keydown', (e) => {
      const k = e && e.key;
      if (k !== ' ' && k !== 'k' && k !== 'K' && k !== 'MediaPlayPause') return;
      const tg = e && e.target;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
      lastPauseTapAt = Date.now();
      lastPauseIntentAt = Date.now();
    }, true);

    const shouldBlockJsPause = (v, now) => Boolean(cfg.bgPlayEnabled && v && !v.ended && st.shouldBePlaying && !isUserPause(now) &&
      (v === getActiveVideo(true) || v === st.protectedPipVideo) &&
      (now - lastBgAt < 4500 || now - lastFsExitAt < 1200 || now - st.lastPipTransitionTime < 1200 || now - st.lastPipExitRestoreTime < 1200 || isPipStreamLocked(v)));
    shouldResumeNativePause = (v, now) => Boolean(cfg.bgPlayEnabled && v && !v.ended && st.shouldBePlaying && !isUserPause(now) && !isInPipMode(v) &&
      v === getActiveVideo(true) &&
      (now - lastBgAt < 4500 || now - lastFsExitAt < 1200 || now - st.lastPipExitRestoreTime < 1200));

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

    addInt(document, 'play', (e) => {
      const t = e && e.target;
      if (!cfg.bgPlayEnabled || !t || t.tagName !== 'VIDEO') return;
      st.activeVideoRef = t;
      const fp = getFloatingPip();
      if (!fp || fp === t) return;
      if (isFeedPath()) forcePauseVideo(t);
      else stopFloatingPipForNewVideo(fp);
    }, true);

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

    tryPlaySync = (v) => {
      if (!cfg.bgPlayEnabled || !v || !v.paused || v.ended || !st.shouldBePlaying || isUserPause(Date.now())) return;
      ensureAudioSession();
      safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing'; });
      safe(() => {
        const p = v.play();
        if (p && p.catch) p.catch(() => safe(() => { const mp = getMoviePlayer(); if (mp && mp.playVideo) mp.playVideo(); }));
      });
    };

    safeResumeVideo = (v, delays) => {
      if (!v || v.ended || !st.shouldBePlaying) return;
      tryPlaySync(v);
      delays.forEach((ms) => setTimeout(() => tryPlaySync(v), ms));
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

    addInt(window, 'click', (e) => {
      const tg = e && e.target;
      if (!tg || typeof tg.closest !== 'function' || !tg.closest('#player-container-id, #player, #movie_player, #shorts-player, ytm-shorts-player, ytm-reel-video-renderer, .reel-video-in-sequence, .html5-video-player, .player-controls-content')) return;
      const v = getActiveVideo(true);
      if (!(v && v.paused && !v.ended) && isPauseTap(tg, true)) lastPauseIntentAt = Date.now();
      if (!isRecoveryArmed() || recoveryRunning) return;
      if (v && v.paused && !v.ended && isPlayPauseBtn(tg, true)) scheduleResumeRecovery(v);
    }, true);
    addInt(document, 'play', (e) => { const t = e && e.target; if (t && t.tagName === 'VIDEO' && isRecoveryArmed() && t === getActiveVideo(true)) scheduleResumeRecovery(t); }, true);

    let bgWatchdogIds = [];
    const clearBgWatchdog = () => { bgWatchdogIds.forEach((id) => clearTimeout(id)); bgWatchdogIds = []; };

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
        if (st.protectedPipVideo && !isInPipMode(st.protectedPipVideo) && now - st.lastHomePipNavTime > 5000) releasePipProtection(false);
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
      if (v && isInPipMode(v)) { if (e && e.stopImmediatePropagation) e.stopImmediatePropagation(); return; }
      if (e.type === 'pagehide' || e.type === 'freeze' || e.type === 'blur' || hiddenNow) {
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

  // Unconditional global capture for late-mounted <video> & #movie_player (slow 4G / Shorts after 4.5s)
  ['play', 'loadedmetadata'].forEach((ev) => addInt(document, ev, (e) => {
    const t = e && e.target;
    if (!t || t.tagName !== 'VIDEO') return;
    st.activeVideoRef = t;
    if (!hookedVideos.has(t)) hookVideo(t);
    bindAdPlayerObserver();
  }, true));

  // Track taps on player menu/settings controls only for safe native speed-change detection
  const MENU_TAP_SEL = 'button, [role="menuitem"], [role="option"], .ytm-menu-item, .ytp-menuitem, ytm-bottom-sheet-renderer, .bottom-sheet-container';
  const TAP_EV = typeof PointerEvent !== 'undefined' ? 'pointerdown' : 'touchstart';
  [TAP_EV, 'click'].forEach((ev) => addInt(window, ev, (e) => {
    const tg = e && e.target;
    if (tg && typeof tg.closest === 'function' && tg.closest(MENU_TAP_SEL)) st.lastMenuTapAt = Date.now();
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
          // User intentionally changed speed via YouTube's native menu
          cfg.speed = clampSpeed(v.playbackRate);
          saveCfg();
          const pill = document.getElementById('ytp-safari-speed-btn');
          if (pill) pill.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
        } else if (now - st.lastVideoLoadAt <= 2500) {
          // YouTube reset playbackRate to 1x on video switch -> restore user's saved speed
          enforceSavedRate(now);
        }
      }
    });

    if (isSafari) {
      addInt(v, 'webkitendfullscreen', () => { lastFsExitAt = Date.now(); if (st.shouldBePlaying) safeResumeVideo(v, [60, 220, 480]); }, true);
      addInt(v, 'pause', (e) => {
        st.lastVideoPauseAt = Date.now();
        if (!cfg.bgPlayEnabled || v.ended) { st.shouldBePlaying = false; return; }
        if (intentionalMsPause) { intentionalMsPause = false; st.shouldBePlaying = false; return; }
        const now = Date.now();
        if (isUserPause(now)) { st.shouldBePlaying = false; return; }
        if (shouldResumeNativePause(v, now) && resumeAttempts < 6) {
          resumeAttempts++;
          if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
          safeResumeVideo(v, [80, 260, 600, 1100, 1800]);
        } else st.shouldBePlaying = false;
      }, true);
    }
    syncRate();
  }

  // --- 2. Always-On Multi-Layer Adblock (Network + JSON Pruning + 0ms Fallback Ad-Skipper) ---
  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams', 'adSafetyReason', 'bkaEnforcementMessageViewModel', 'enforcementMessageViewModel'];
  const SKIP_KEYS = new Set(['streamingData', 'videoDetails', 'captions', 'storyboards', 'microformat', 'playbackTracking', 'responseContext', 'thumbnails', 'thumbnail', 'loggingDirectives', 'trackingParams', 'colorInfo', 'formats', 'adaptiveFormats', 'heartbeatParams', 'playerConfig', 'attestation']);
  const FEED_KEYS = new Set(['contents', 'items', 'results', 'continuationItems', 'engagementPanels']);
  const AD_RENDERERS = new Set([
    'adSlotRenderer', 'adLayoutRenderer', 'promotedSparklesWebRenderer', 'promotedSparklesTextSearchRenderer',
    'promotedSparklesTextCtav2Renderer', 'sparklesTextSearchRenderer', 'displayAdRenderer', 'bannerPromoRenderer',
    'statementBannerRenderer', 'videoMastheadAdV3Renderer', 'inFeedAdLayoutRenderer', 'mealbarPromoRenderer',
    'primetimePromoRenderer', 'compactPromotedVideoRenderer', 'compactPromotedItemRenderer', 'promotedVideoRenderer',
    'carouselAdRenderer', 'feedAdMetadataViewModel', 'actionCompanionAdRenderer', 'brandVideoShelfRenderer',
    'brandVideoSingletonRenderer', 'playerLegacyDesktopWatchAdsRenderer', 'openAppBannerRenderer',
    'bkaEnforcementMessageViewModel', 'enforcementMessageViewModel'
  ]);
  const AD_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adLayoutRenderer|adClientParams|promotedSparkles|compactPromotedItemRenderer|carouselAdRenderer|feedAdMetadataViewModel|bkaEnforcementMessageViewModel|enforcementMessageViewModel|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer|primetimePromoRenderer|displayAdRenderer|videoMastheadAdV3Renderer|inFeedAdLayoutRenderer|engagement-panel-ads|openAppBannerRenderer/;
  const AD_BLOCK_URL_REGEX = /(?:\/youtubei\/v1\/player\/ad_break|\/get_midroll_info|\/pagead\/|\/api\/stats\/ads|\/ptracking|\/pcs\/activeview)/;
  const API_REGEX = /(?:\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/reel_(?:watch_sequence|item_watch)|navigation\/resolve_url)|\/watch\?[^#]*\bpbj=1)/;

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const markBg = (o) => {
    if (cfg.bgPlayEnabled && isObj(o) && isObj(o.playabilityStatus)) {
      safe(() => { o.playabilityStatus.backgroundable = true; });
    }
  };
  const stripAds = (o) => {
    if (!o || typeof o !== 'object') return;
    for (let i = 0; i < AD_KEYS.length; i++) {
      if (AD_KEYS[i] in o) safe(() => { delete o[AD_KEYS[i]]; });
    }
  };
  const hasAdRendererKey = (o) => {
    if (!isObj(o)) return false;
    for (const k in o) if (AD_RENDERERS.has(k)) return true;
    return false;
  };
  const isAdItem = (item) => {
    if (!isObj(item)) return false;
    if (hasAdRendererKey(item)) return true;
    if (isObj(item.richItemRenderer) && hasAdRendererKey(item.richItemRenderer.content)) return true;
    if (isObj(item.richSectionRenderer) && hasAdRendererKey(item.richSectionRenderer.content)) return true;
    return isObj(item.engagementPanelSectionListRenderer) && item.engagementPanelSectionListRenderer.panelIdentifier === 'engagement-panel-ads';
  };

  const prunedObjects = new WeakSet();
  const sanitizedTextCache = new Set();

  function rememberSanitizedText(text) {
    if (typeof text !== 'string') return;
    const norm = text.trimStart();
    if (!norm) return;
    if (sanitizedTextCache.size >= 4) sanitizedTextCache.delete(sanitizedTextCache.values().next().value);
    sanitizedTextCache.add(norm);
  }

  function pruneData(root) {
    if (!root || typeof root !== 'object') return root;
    if (prunedObjects.has(root)) return root;
    const seen = new WeakSet();
    const emptiedSections = new WeakSet();
    (function walk(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          const it = node[i];
          if (it && typeof it === 'object') {
            if (isObj(it.playerResponse)) { markBg(it.playerResponse); stripAds(it.playerResponse); }
            walk(it);
          }
        }
        return;
      }
      markBg(node);
      stripAds(node);
      if (isObj(node.playerResponse)) { markBg(node.playerResponse); stripAds(node.playerResponse); }
      const pf = node.endpoint && node.endpoint.watchEndpoint && node.endpoint.watchEndpoint.unserializedPrefetchData && node.endpoint.watchEndpoint.unserializedPrefetchData.playerResponse;
      if (isObj(pf)) { markBg(pf); stripAds(pf); }
      if (typeof node.player_response === 'string' && (AD_REGEX.test(node.player_response) || node.player_response.includes('playabilityStatus'))) {
        safe(() => {
          const p = origParse.call(JSON, node.player_response);
          if (p && typeof p === 'object') { pruneData(p); node.player_response = JSON.stringify(p); }
        });
      }
      if (Array.isArray(node.entries)) {
        safe(() => {
          node.entries = node.entries.filter((e) => !(e && (e.adSlotRenderer || (e.item && e.item.adSlotRenderer) || (e.command && e.command.reelWatchEndpoint && e.command.reelWatchEndpoint.adClientParams && e.command.reelWatchEndpoint.adClientParams.isAd))));
        });
      }
      for (const prop in node) {
        if (!Object.prototype.hasOwnProperty.call(node, prop) || SKIP_KEYS.has(prop)) continue;
        const child = node[prop];
        if (!child || typeof child !== 'object') continue;
        const isFeedArr = FEED_KEYS.has(prop) && Array.isArray(child);
        let hadItems = false;
        if (isFeedArr) {
          hadItems = child.length > 0;
          const filtered = child.filter((i) => !isAdItem(i));
          if (filtered.length !== child.length) {
            safe(() => { node[prop] = filtered; });
            if (hadItems && filtered.length === 0) emptiedSections.add(node);
          }
        }
        walk(node[prop]);
        if (isFeedArr && Array.isArray(node[prop]) && node[prop].length > 0) {
          const curArr = node[prop];
          let hasEmptiedShell = false;
          for (let i = 0; i < curArr.length; i++) {
            const it = curArr[i];
            if (isObj(it) && isObj(it.itemSectionRenderer) && emptiedSections.has(it.itemSectionRenderer)) {
              hasEmptiedShell = true;
              break;
            }
          }
          if (hasEmptiedShell) {
            const cleaned = curArr.filter((it) => !(isObj(it) && isObj(it.itemSectionRenderer) && emptiedSections.has(it.itemSectionRenderer)));
            safe(() => { node[prop] = cleaned; });
            if (hadItems && cleaned.length === 0) emptiedSections.add(node);
          }
        }
      }
    })(root);
    prunedObjects.add(root);
    return root;
  }

  ['ytInitialPlayerResponse', 'playerResponse', 'ytInitialData'].forEach((name) => safe(() => {
    let val = window[name];
    if (val && typeof val === 'object') pruneData(val);
    Object.defineProperty(window, name, { configurable: true, enumerable: true, get: () => val, set: (v) => { if (v && typeof v === 'object') pruneData(v); val = v; } });
  }));

  function pruneYtPlayerConfig(cfgObj) {
    if (!isObj(cfgObj)) return;
    safe(() => {
      const args = cfgObj.args;
      if (isObj(args)) {
        if (isObj(args.raw_player_response)) pruneData(args.raw_player_response);
        else if (typeof args.raw_player_response === 'string') args.raw_player_response = sanitizeApiText(args.raw_player_response, '/youtubei/v1/player');
        if (typeof args.player_response === 'string') args.player_response = sanitizeApiText(args.player_response, '/youtubei/v1/player');
      }
    });
  }
  const trappedYtPlayers = new WeakSet();
  function trapYtPlayerObj(yp) {
    if (!isObj(yp) || trappedYtPlayers.has(yp)) return;
    trappedYtPlayers.add(yp);
    safe(() => {
      let cfgVal = yp.config;
      if (isObj(cfgVal)) pruneYtPlayerConfig(cfgVal);
      Object.defineProperty(yp, 'config', {
        configurable: true, enumerable: true,
        get: () => cfgVal,
        set: (v) => { if (isObj(v)) pruneYtPlayerConfig(v); cfgVal = v; }
      });
    });
    safe(() => {
      let bprVal = yp.bootstrapPlayerResponse;
      if (isObj(bprVal)) pruneData(bprVal);
      Object.defineProperty(yp, 'bootstrapPlayerResponse', {
        configurable: true, enumerable: true,
        get: () => bprVal,
        set: (v) => { if (isObj(v)) pruneData(v); bprVal = v; }
      });
    });
  }
  safe(() => {
    let ypVal = window.ytplayer;
    if (isObj(ypVal)) trapYtPlayerObj(ypVal);
    Object.defineProperty(window, 'ytplayer', { configurable: true, enumerable: true, get: () => ypVal, set: (v) => { if (isObj(v)) trapYtPlayerObj(v); ypVal = v; } });
  });

  const needsPrune = (t) => typeof t === 'string' && t.length > 64 && (
    AD_REGEX.test(t) ||
    (cfg.bgPlayEnabled && t.includes('playabilityStatus') && !t.includes('"backgroundable":true'))
  );

  JSON.parse = function (text, reviver) {
    const res = origParse.call(this, text, reviver);
    if (sanitizedTextCache.size > 0 && typeof text === 'string') {
      const norm = text.trimStart();
      if (sanitizedTextCache.has(norm)) {
        sanitizedTextCache.delete(norm);
        if (res && typeof res === 'object') prunedObjects.add(res);
        return res;
      }
    }
    if (needsPrune(text) && res && typeof res === 'object') {
      pruneData(res);
    }
    return res;
  };

  function sanitizeApiText(text, url) {
    if (!needsPrune(text)) return text;
    // Avoid re-stringifying huge /browse payloads (>300KB) on iPhone RAM; JSON.parse prunes them in-place
    if (text.length > 300000 && typeof url === 'string' && /\/youtubei\/v1\/browse/.test(url)) return text;
    let prefix = '', body = text;
    if (body.startsWith(")]}'")) { const nl = body.indexOf('\n'); if (nl !== -1) { prefix = body.slice(0, nl + 1); body = body.slice(nl + 1); } }
    return safe(() => {
      const p = origParse.call(JSON, body);
      if (!p || typeof p !== 'object') return text;
      const jsonStr = JSON.stringify(pruneData(p));
      rememberSanitizedText(jsonStr);
      return prefix + jsonStr;
    }, text);
  }

  function wrapFetchResponse(r, url) {
    if (!r || typeof r !== 'object') return r;
    const ct = safe(() => r.headers && typeof r.headers.get === 'function' ? String(r.headers.get('content-type') || '') : '', '');
    if (ct && /text\/html/i.test(ct)) return r;
    const oJson = typeof r.json === 'function' && r.json.bind(r);
    const oText = typeof r.text === 'function' && r.text.bind(r);
    const oClone = typeof r.clone === 'function' && r.clone.bind(r);
    if (oJson) safe(() => Object.defineProperty(r, 'json', { configurable: true, value: async () => pruneData(await oJson()) }));
    if (oText) safe(() => Object.defineProperty(r, 'text', { configurable: true, value: async () => sanitizeApiText(await oText(), url) }));
    if (oClone) safe(() => Object.defineProperty(r, 'clone', { configurable: true, value: () => wrapFetchResponse(oClone(), url) }));
    return r;
  }

  if (origFetch) {
    window.fetch = async function (input, init) {
      const reqUrl = typeof input === 'string' ? input : (input instanceof URL ? input.href : (input && input.url) || '');
      if (AD_BLOCK_URL_REGEX.test(reqUrl)) {
        return typeof Response === 'function'
          ? new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
          : { ok: true, status: 200, url: reqUrl, headers: { get: () => 'application/json' }, json: async () => ({}), text: async () => '{}', clone() { return this; } };
      }
      const resp = await origFetch(input, init);
      const finalUrl = reqUrl || (resp && resp.url) || '';
      return API_REGEX.test(finalUrl) ? wrapFetchResponse(resp, finalUrl) : resp;
    };
  }

  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    patchMethod(navigator, 'sendBeacon', (orig) => function (url) {
      const u = typeof url === 'string' ? url : (url && url.href) || '';
      if (u && AD_BLOCK_URL_REGEX.test(u)) return true;
      return orig.apply(this, arguments);
    });
  }

  if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
    const xUrls = new WeakMap(), xCache = new WeakMap(), xBlocked = new WeakSet(), xAborted = new WeakSet();
    const XHR_MOCK_PROPS = ['readyState', 'status', 'statusText', 'responseURL', 'responseText', 'response', 'getResponseHeader', 'getAllResponseHeaders'];
    patchMethod(XMLHttpRequest.prototype, 'open', (orig) => function (m, url) {
      safe(() => {
        const u = String(url || '');
        xUrls.set(this, u);
        xCache.delete(this);
        xAborted.delete(this);
        if (AD_BLOCK_URL_REGEX.test(u)) {
          xBlocked.add(this);
        } else {
          if (xBlocked.has(this)) {
            xBlocked.delete(this);
            XHR_MOCK_PROPS.forEach((k) => safe(() => { delete this[k]; }));
          }
        }
      });
      return orig.apply(this, arguments);
    });
    patchMethod(XMLHttpRequest.prototype, 'abort', (orig) => function () {
      xAborted.add(this);
      if (xBlocked.has(this)) return;
      return orig.apply(this, arguments);
    });
    patchMethod(XMLHttpRequest.prototype, 'send', (orig) => function () {
      if (xBlocked.has(this)) {
        const xhr = this;
        const u = xUrls.get(xhr) || '';
        const isJsonType = safe(() => xhr.responseType === 'json', false);
        const def = (k, v) => safe(() => Object.defineProperty(xhr, k, { configurable: true, get: () => v }));
        def('readyState', 4);
        def('status', 200);
        def('statusText', 'OK');
        def('responseURL', u);
        def('responseText', '{}');
        def('response', isJsonType ? {} : '{}');
        safe(() => Object.defineProperty(xhr, 'getResponseHeader', {
          configurable: true,
          value: (name) => String(name || '').toLowerCase() === 'content-type' ? 'application/json' : null
        }));
        safe(() => Object.defineProperty(xhr, 'getAllResponseHeaders', {
          configurable: true,
          value: () => 'content-type: application/json\r\n'
        }));
        setTimeout(() => safe(() => {
          if (xAborted.has(xhr)) return;
          const emit = (type, cb) => {
            if (typeof xhr.dispatchEvent === 'function' && typeof Event === 'function') safe(() => xhr.dispatchEvent(new Event(type)));
            else if (typeof cb === 'function') safe(() => cb.call(xhr, { type, target: xhr }));
          };
          emit('readystatechange', xhr.onreadystatechange);
          emit('load', xhr.onload);
          emit('loadend', xhr.onloadend);
        }), 0);
        return;
      }
      return orig.apply(this, arguments);
    });
    const isBinaryObj = (v) => (typeof Blob !== 'undefined' && v instanceof Blob) || (typeof ArrayBuffer !== 'undefined' && (v instanceof ArrayBuffer || ArrayBuffer.isView(v)));
    const cleanXhr = (xhr, raw, url) => {
      if (typeof raw === 'string') {
        if (xCache.has(xhr)) return xCache.get(xhr);
        const c = sanitizeApiText(raw, url);
        if (xhr.readyState === 4) xCache.set(xhr, c);
        return c;
      }
      if (raw && typeof raw === 'object' && !isBinaryObj(raw)) {
        if (xCache.has(xhr)) return xCache.get(xhr);
        const p = pruneData(raw);
        if (xhr.readyState === 4) xCache.set(xhr, p);
        return p;
      }
      return raw;
    };
    ['responseText', 'response'].forEach((prop) => patchProp(XMLHttpRequest.prototype, prop, {
      get(origGet) {
        const raw = origGet.call(this);
        if (xBlocked.has(this)) return raw;
        const u = xUrls.get(this) || this.responseURL || '';
        if (!API_REGEX.test(u)) return raw;
        return cleanXhr(this, raw, u);
      }
    }));
  }

  const SKIP_BTN_SEL = 'button.ytp-ad-skip-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, [id^="skip-button"] button';
  const AD_DOM_MARKERS = `.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-text, .ytp-ad-preview-container, ${SKIP_BTN_SEL}`;

  function bindAdPlayerObserver() {
    if (typeof MutationObserver !== 'function') return;
    const mp = getMoviePlayer();
    if (!mp || mp === st.adObservedPlayer) return;
    if (st.adPlayerObs) { safe(() => st.adPlayerObs.disconnect()); st.adPlayerObs = null; }
    st.adObservedPlayer = mp;
    safe(() => {
      st.adPlayerObs = new MutationObserver(() => { runFallbackAdSkipper(); });
      st.adPlayerObs.observe(mp, { attributes: true, attributeFilter: ['class'] });
    });
  }

  function runFallbackAdSkipper() {
    const mp = (st.adObservedPlayer && st.adObservedPlayer.isConnected) ? st.adObservedPlayer : getMoviePlayer();
    const isAd = Boolean(mp && mp.classList && mp.classList.contains('ad-showing'));
    if (!isAd && !st.fallbackAdActive) return;

    const v = getActiveVideo(true);
    if (isAd) {
      if (!st.fallbackAdActive && v) {
        st.fallbackAdActive = true;
        st.fallbackSavedVideo = v;
        st.fallbackSavedMuted = Boolean(v.muted);
        st.fallbackSavedLoop = Boolean(v.loop);
      }
      const skip = document.querySelector(SKIP_BTN_SEL);
      if (skip && skip.click) safe(() => skip.click());
      const hasAdMarker = Boolean((mp && mp.classList && mp.classList.contains('ad-interrupting')) || skip || document.querySelector(AD_DOM_MARKERS));
      if (v) safe(() => {
        st.allowAdMute = true;
        try { if (!v.muted) v.muted = true; } finally { st.allowAdMute = false; }
        if (v.loop) v.loop = false;
        if (hasAdMarker) {
          if (v.playbackRate !== 8) {
            st.lastScriptRateSetAt = Date.now();
            safe(() => { v.playbackRate = 8; });
          }
          if (Number.isFinite(v.duration) && v.duration > 0.2 && v.duration < 600 && v.currentTime < v.duration - 0.15) {
            v.currentTime = Math.max(0, v.duration - 0.1);
          }
        }
      });
    } else if (st.fallbackAdActive) {
      const savedV = st.fallbackSavedVideo;
      st.fallbackAdActive = false;
      st.fallbackSavedVideo = null;
      if (savedV) safe(() => { savedV.muted = st.fallbackSavedMuted; });
      if (v && v === savedV) safe(() => {
        v.loop = st.fallbackSavedLoop;
        if (Math.abs(v.playbackRate - cfg.speed) > 0.01) {
          st.lastScriptRateSetAt = Date.now();
          v.preservesPitch = true; v.webkitPreservesPitch = true; v.playbackRate = cfg.speed;
        }
      });
    }
  }

  // --- 3. iPhone Safari UI: Premium Logo, PiP+Home SPA, Swipe-Down, Watch Bar & Sheets ---
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PLAY_BG = 'M27.9704 3.12324C27.6411 1.89323 26.6745 0.926623 25.4445 0.597366C23.2173 0 14.2827 0 14.2827 0C14.2827 0 5.34807 0 3.12088 0.597366C1.89323 0.926623 0.924271 1.89323 0.595014 3.12324C0 5.35042 0 10 0 10C0 10 0 14.6496 0.597364 16.8768C0.926621 18.1068 1.89323 19.0734 3.12324 19.4026C5.35042 20 14.285 20 14.285 20C14.285 20 23.2197 20 25.4468 19.4026C26.6769 19.0734 27.6435 18.1068 27.9727 16.8768C28.5701 14.6496 28.5701 10 28.5701 10C28.5701 10 28.5677 5.35042 27.9704 3.12324Z';
  const PLAY_TRI = 'M11.4275 14.2854L18.8475 10.0004L11.4275 5.71533V14.2854Z';
  const PREMIUM_PATHS = [
    'M40.0566 6.34524V7.03668C40.0566 10.4915 38.5255 12.5118 35.1742 12.5118H34.6638V18.5583H31.9263V1.42285H35.414C38.6078 1.42285 40.0566 2.7728 40.0566 6.34524ZM37.1779 6.59218C37.1779 4.09924 36.7287 3.50658 35.1765 3.50658H34.6662V10.4727H35.1365C36.6064 10.4727 37.1803 9.40968 37.1803 7.10253L37.1779 6.59218Z',
    'M46.5336 5.8345L46.3901 9.08238C45.2259 8.83779 44.264 9.02123 43.836 9.77382V18.5579H41.1196V6.0391H43.2857L43.5303 8.75312H43.6337C43.9183 6.77288 44.8379 5.771 46.0232 5.771C46.1949 5.7757 46.3666 5.79687 46.5336 5.8345Z',
    'M49.6567 13.2456V13.8782C49.6567 16.0842 49.779 16.8415 50.7198 16.8415C51.6182 16.8415 51.8228 16.1501 51.8439 14.7178L54.2734 14.8613C54.4568 17.5565 53.0481 18.763 50.6586 18.763C47.7588 18.763 46.9004 16.8627 46.9004 13.4126V11.223C46.9004 7.58707 47.8599 5.80908 50.7409 5.80908C53.6407 5.80908 54.3769 7.32131 54.3769 11.0984V13.2456H49.6567ZM49.6567 10.6703V11.5687H51.7193V10.675C51.7193 8.37258 51.5547 7.71172 50.6821 7.71172C49.8096 7.71172 49.6567 8.38669 49.6567 10.675V10.6703Z',
    'M68.4103 9.09902V18.5557H65.5928V9.30834C65.5928 8.28764 65.327 7.77729 64.7132 7.77729C64.2216 7.77729 63.7724 8.06186 63.4667 8.59338C63.4832 8.76271 63.4902 8.93439 63.4879 9.10373V18.5605H60.668V9.30834C60.668 8.28764 60.4022 7.77729 59.7884 7.77729C59.2969 7.77729 58.8665 8.06186 58.5631 8.57456V18.5628H55.7456V6.03929H57.9728L58.2221 7.63383H58.2621C58.8947 6.42969 59.9178 5.77588 61.1219 5.77588C62.3072 5.77588 62.9799 6.36854 63.288 7.43157C63.9418 6.34973 64.9225 5.77588 66.0443 5.77588C67.7564 5.77588 68.4103 7.00119 68.4103 9.09902Z',
    'M69.8191 2.8338C69.8191 1.4862 70.3106 1.09814 71.3501 1.09814C72.4132 1.09814 72.8812 1.54734 72.8812 2.8338C72.8812 4.22373 72.4108 4.57181 71.3501 4.57181C70.3106 4.56945 69.8191 4.22138 69.8191 2.8338ZM69.9837 6.03935H72.6789V18.5629H69.9837V6.03935Z',
    'M81.891 6.03955V18.5631H79.6849L79.4403 17.032H79.3792C78.7466 18.2573 77.827 18.7677 76.684 18.7677C75.0095 18.7677 74.2522 17.7046 74.2522 15.3975V6.0419H77.0697V15.2352C77.0697 16.3382 77.3002 16.7874 77.867 16.7874C78.3844 16.7663 78.8477 16.4582 79.0688 15.9902V6.0419H81.891V6.03955Z',
    'M96.1901 9.09893V18.5557H93.3726V9.30825C93.3726 8.28755 93.1068 7.7772 92.493 7.7772C92.0015 7.7772 91.5523 8.06177 91.2465 8.59329C91.263 8.76027 91.2701 8.9296 91.2677 9.09893V18.5557H88.4502V9.30825C88.4502 8.28755 88.1845 7.7772 87.5706 7.7772C87.0791 7.7772 86.6487 8.06177 86.3453 8.57447V18.5627H83.5278V6.0392H85.7527L85.9973 7.63139H86.0372C86.6699 6.42725 87.6929 5.77344 88.8971 5.77344C90.0824 5.77344 90.755 6.3661 91.0631 7.42913C91.7169 6.34729 92.6976 5.77344 93.8194 5.77344C95.541 5.77579 96.1901 7.0011 96.1901 9.09893Z'
  ];

  const parseLum = (c) => {
    const m = typeof c === 'string' && c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m || (m[4] !== undefined && (!Number.isFinite(Number(m[4])) || Number(m[4]) === 0))) return null;
    return 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
  };

  function isDarkPage(host) {
    const h = document.documentElement, b = document.body;
    if ((h && (h.hasAttribute('dark') || h.classList.contains('dark'))) || (b && (b.hasAttribute('dark') || b.classList.contains('dark')))) return true;
    for (const n of [host, host && host.closest && host.closest('header, ytm-mobile-topbar-renderer'), b]) {
      const lum = n && safe(() => parseLum(window.getComputedStyle(n).color), null);
      if (lum !== null && lum > 150) return true;
    }
    for (let cur = host; cur && cur.nodeType === 1; cur = cur.parentElement) {
      if (cur.hasAttribute && cur.hasAttribute('dark')) return true;
      const bg = safe(() => parseLum(window.getComputedStyle(cur).backgroundColor), null);
      if (bg !== null) return bg < 128;
    }
    const hBg = h && safe(() => parseLum(window.getComputedStyle(h).backgroundColor), null);
    if (hBg !== null) return hBg < 128;
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function styleSvgWordmark(svg, fill) {
    if (svg.dataset && svg.dataset.ytpFill === fill) return;
    if (svg.dataset) svg.dataset.ytpFill = fill;
    const g = svg.querySelector('.ytp-safari-wordmark');
    if (!g) return;
    g.setAttribute('fill', fill); g.style.setProperty('fill', fill, 'important');
    g.querySelectorAll('path').forEach((p) => { p.setAttribute('fill', fill); p.style.setProperty('fill', fill, 'important'); });
  }

  function createPremiumSvg(fill) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 97 20'], ['height', '20'], ['width', '97']].forEach(([k, v]) => svg.setAttribute(k, v));
    [['display', 'inline-block'], ['width', '97px'], ['height', '20px'], ['vertical-align', 'middle'], ['flex-shrink', '0'], ['overflow', 'visible'], ['pointer-events', 'auto']].forEach(([k, v]) => svg.style.setProperty(k, v, 'important'));
    svg.classList.add('ytp-safari-premium-svg');
    const mkPath = (d, c) => { const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', d); if (c) { p.setAttribute('fill', c); p.style.setProperty('fill', c, 'important'); } return p; };
    svg.appendChild(mkPath(PLAY_BG, '#FF0000'));
    svg.appendChild(mkPath(PLAY_TRI, '#FFFFFF'));
    const g = document.createElementNS(SVG_NS, 'g');
    g.classList.add('ytp-safari-wordmark');
    PREMIUM_PATHS.forEach((d) => g.appendChild(mkPath(d)));
    svg.appendChild(g);
    styleSvgWordmark(svg, fill);
    return svg;
  }

  function triggerIosPip(forceEnter) {
    const v = getActiveVideo(false);
    if (!v) return false;
    hookVideo(v);
    return safe(() => {
      v.removeAttribute('disablepictureinpicture');
      const markEnter = () => {
        st.activeVideoRef = v;
        st.pipReleasedAt = 0; st.lastPipTransitionTime = Date.now(); st.protectedPipVideo = v;
        if (!st.protectedWatchVideoId) {
          st.protectedWatchVideoId = getWatchVideoId();
          st.protectedWatchIsShorts = /^\/shorts/.test(window.location.pathname || '');
        }
        if (v.classList) v.classList.add('ytp-safari-pip-video');
      };
      if (typeof v.webkitSetPresentationMode === 'function') {
        const already = v.webkitPresentationMode === 'picture-in-picture';
        if (forceEnter && already) { st.protectedPipVideo = v; videoPrevMode.set(v, 'picture-in-picture'); if (v.classList) v.classList.add('ytp-safari-pip-video'); return true; }
        if (!already) { markEnter(); videoPrevMode.set(v, 'picture-in-picture'); v.webkitSetPresentationMode('picture-in-picture'); }
        else { exitVideoPip(v); releasePipProtection(false); }
        return true;
      }
      if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
        if (document.pictureInPictureElement) { if (!forceEnter) { exitVideoPip(v); releasePipProtection(false); } }
        else { markEnter(); v.requestPictureInPicture().catch(() => {}); }
        return true;
      }
      return false;
    }, false);
  }

  function dispatchSpaNav(href, endpoint, extra) {
    safe(() => { if (typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('navigate', { detail: Object.assign({ href, pushState: true, endpoint }, extra || {}) })); });
  }

  function restoreWatchPageFromPip(vid, sec, isShort) {
    if (!vid) { releasePipProtection(false); return; }
    releasePipProtection(true);
    safe(() => { const p = document.getElementById('player'); if (p) p.hidden = false; });
    const before = window.location.href;
    if (isShort) {
      const shortUrl = `/shorts/${encodeURIComponent(vid)}`;
      dispatchSpaNav(shortUrl, { reelWatchEndpoint: { videoId: vid }, commandMetadata: { webCommandMetadata: { url: shortUrl, webPageType: 'WEB_PAGE_TYPE_SHORTS', rootVe: 37414 } } });
      setTimeout(() => { if (window.location.href === before && !/^\/shorts/.test(window.location.pathname || '')) window.location.assign(shortUrl); }, 650);
      return;
    }
    const url = `/watch?v=${encodeURIComponent(vid)}`;
    dispatchSpaNav(url, { watchEndpoint: { videoId: vid, startTimeSeconds: Math.max(0, Math.floor(sec || 0)) }, commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } } }, { params: { v: vid } });
    setTimeout(() => { if (window.location.href === before && !/^\/watch/.test(window.location.pathname || '')) window.location.assign(`${url}${sec > 1 ? `&t=${Math.floor(sec)}s` : ''}`); }, 650);
  }

  function ensureNavHome(beforeHref, tapTime) {
    if ((window.location.pathname || '') === '/' || st.lastSpaHomeNavTime >= tapTime || st.lastHomeNavigateEventTime >= tapTime) { syncPipHomeOverlayClass(); return; }
    dispatchSpaNav('/', { browseEndpoint: { browseId: 'FEwhat_to_watch' }, commandMetadata: { webCommandMetadata: { url: '/', webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 3854, apiUrl: '/youtubei/v1/browse' } } });
    const clickHomeTab = () => {
      if ((window.location.pathname || '') === '/' || st.lastSpaHomeNavTime >= tapTime) { syncPipHomeOverlayClass(); return; }
      const tab = document.querySelector('ytm-pivot-bar-item-renderer .pivot-w2w, ytm-pivot-bar-item-renderer[tab-identifier="FEwhat_to_watch"], ytm-pivot-bar-item-renderer a[href="/"]');
      if (tab) safe(() => typeof MouseEvent === 'function' ? tab.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })) : tab.click());
    };
    setTimeout(clickHomeTab, 150);
    setTimeout(clickHomeTab, 900);
    setTimeout(() => {
      const pipAlive = Boolean(st.protectedPipVideo && isInPipMode(st.protectedPipVideo));
      if (!pipAlive && window.location.href === beforeHref && (window.location.pathname || '') !== '/' && st.lastSpaHomeNavTime < tapTime) {
        window.location.assign('/');
      }
    }, 2500);
  }

  function triggerPipAndNavHome(fromSwipe) {
    const tapTime = Date.now(), beforeHref = window.location.href, beforePath = window.location.pathname || '', v = getActiveVideo(false);
    let enteredPip = false;
    if (isWatchOrShortsPath(beforePath) && v && !v.ended && (!v.paused || st.shouldBePlaying)) {
      guardMoviePlayerForPip(); st.pipReleasedAt = 0; st.protectedPipVideo = v;
      st.protectedWatchVideoId = getWatchVideoId(beforeHref);
      st.protectedWatchIsShorts = /^\/shorts/.test(beforePath);
      st.lastHomePipNavTime = tapTime; st.lastPipTransitionTime = tapTime;
      if (v.classList) v.classList.add('ytp-safari-pip-video');
      enteredPip = triggerIosPip(true);
    }
    if (beforePath !== '/') setTimeout(() => ensureNavHome(beforeHref, tapTime), fromSwipe ? 120 : (enteredPip ? 320 : 120));
    return enteredPip;
  }

  function handleLogoTap(e) {
    const t = e && e.target;
    if (!t || typeof t.closest !== 'function' || !t.closest('.ytp-safari-premium-svg, .ytp-safari-logo-host, ytm-home-logo, button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint')) return;
    const now = Date.now();
    if (now - st.lastLogoTapAt < 300) return;
    st.lastLogoTapAt = now;
    const v = getActiveVideo(true);
    if (isWatchOrShortsPath() && v && !v.ended && (!v.paused || st.shouldBePlaying)) {
      // Prevent YouTube from tearing down the watch page before Safari locks into PiP
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    }
    triggerPipAndNavHome(false);
  }

  function initSwipeDownToPip() {
    if (st.swipeBound) return;
    st.swipeBound = true;
    let tracking = false, dragging = false, sx = 0, sy = 0, sAt = 0, ldx = 0, ldy = 0, moveOn = false;
    const hideHint = () => { const h = document.getElementById('ytp-safari-swipe-hint'); if (h) { h.style.display = 'none'; h.style.opacity = '0'; } };
    const stop = () => {
      tracking = false; dragging = false; hideHint();
      if (moveOn) { moveOn = false; safe(() => document.removeEventListener('touchmove', onMove, true)); }
    };
    function onMove(e) {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      ldx = e.touches[0].clientX - sx; ldy = e.touches[0].clientY - sy;
      if (!dragging) {
        if (ldy < -12 || Math.abs(ldx) > 36) return stop();
        if (ldy > 22 && ldy > Math.abs(ldx) * 1.45) dragging = true;
      }
      if (dragging) {
        if (e.cancelable) e.preventDefault();
        let h = document.getElementById('ytp-safari-swipe-hint');
        if (!h && document.body) { h = el('div', { id: 'ytp-safari-swipe-hint' }); document.body.appendChild(h); }
        if (h) { h.style.display = 'block'; h.style.opacity = String(Math.min(1, Math.max(0.25, ldy / 70))); h.textContent = ldy >= 65 ? '↓ Thả ngay → PiP & Trang chủ' : '↓ Vuốt xuống để thu nhỏ PiP'; }
      }
    }
    document.addEventListener('touchstart', (e) => {
      stop(); ldx = 0; ldy = 0;
      if (!/^\/(?:watch(?:\/|$)|live\/[^/?#]+)/.test(window.location.pathname || '') || !e.touches || e.touches.length !== 1 || document.fullscreenElement || document.webkitFullscreenElement) return;
      // Only track when page is at the top so scrolling up from comments never triggers PiP
      if ((window.scrollY || 0) > getTopScrollFloor() + 20) return;
      const v = getActiveVideo(true), tg = e.target;
      if (!v || v.paused || v.ended || v.webkitPresentationMode === 'fullscreen' || !tg || typeof tg.closest !== 'function') return;
      if (tg.closest('.ytp-progress-bar-container, .player-controls-bottom, [role="slider"], input, button, #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop') || !tg.closest('#player-container-id, #player, #movie_player, .html5-video-player')) return;
      tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; sAt = Date.now();
      if (!moveOn) { moveOn = true; document.addEventListener('touchmove', onMove, { passive: false, capture: true }); }
    }, { passive: true, capture: true });
    document.addEventListener('touchend', () => { const ok = tracking && dragging && ldy >= 65 && Math.abs(ldx) < ldy * 0.75 && Date.now() - sAt < 1200; stop(); if (ok) triggerPipAndNavHome(true); }, { passive: true, capture: true });
    document.addEventListener('touchcancel', stop, { passive: true, capture: true });
  }

  function restoreOriginalLogo() {
    safe(() => {
      document.querySelectorAll('.ytp-safari-premium-svg').forEach((n) => n.remove());
      document.querySelectorAll('.ytp-safari-orig-logo-hidden').forEach((n) => n.classList.remove('ytp-safari-orig-logo-hidden'));
      document.querySelectorAll('.ytp-safari-logo-host').forEach((n) => n.classList.remove('ytp-safari-logo-host'));
    });
  }

  function applyPremiumLogo(forceRefresh) {
    if (!st.globalLogoBound) { st.globalLogoBound = true; document.addEventListener('click', handleLogoTap, true); }
    if (!cfg.logoEnabled) { restoreOriginalLogo(); return; }
    const hdrs = document.querySelectorAll('ytm-mobile-topbar-renderer, header.mobile-topbar-header');
    const seen = new Set();
    (hdrs.length ? Array.from(hdrs) : [document]).forEach((hdr) => {
      if ((hdr !== document && hdr.parentElement && hdr.parentElement.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header')) || seen.has(hdr)) return;
      seen.add(hdr);
      const host = hdr.querySelector('ytm-home-logo button, ytm-home-logo a') || hdr.querySelector('button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint') || hdr.querySelector('ytm-home-logo') || hdr.querySelector('#home-icon');
      if (!host) return;
      const svgs = Array.from(hdr.querySelectorAll('.ytp-safari-premium-svg'));
      if (!forceRefresh && svgs.length === 1 && svgs[0].parentNode === host) return;
      const fill = isDarkPage(host) ? '#FFFFFF' : '#212121';
      for (let i = 1; i < svgs.length; i++) svgs[i].remove();
      host.querySelectorAll('c3-icon, yt-icon, svg:not(.ytp-safari-premium-svg), .yt-icon-shape, yt-icon-shape').forEach((n) => n.classList.add('ytp-safari-orig-logo-hidden'));
      host.classList.add('ytp-safari-logo-host');
      if (svgs.length) { if (svgs[0].parentNode !== host) host.appendChild(svgs[0]); styleSvgWordmark(svgs[0], fill); }
      else host.appendChild(createPremiumSvg(fill));
      host.style.cursor = 'pointer';
    });
  }

  function applySpeed(next) {
    cfg.speed = clampSpeed(next); saveCfg();
    const v = getActiveVideo(true);
    if (v) {
      st.lastScriptRateSetAt = Date.now();
      safe(() => { v.preservesPitch = true; v.webkitPreservesPitch = true; v.playbackRate = cfg.speed; });
    }
    const pill = document.getElementById('ytp-safari-speed-btn');
    if (pill) pill.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
  }

  function openSleepSheet() {
    ['ytp-safari-sheet-backdrop', 'ytp-safari-sleep-backdrop'].forEach((id) => { const n = document.getElementById(id); if (n) n.remove(); });
    const input = el('input', { id: 'ytp-safari-sleep-input', type: 'number', inputMode: 'numeric', min: '1', max: '720', step: '1', placeholder: 'Nhập số phút (vd: 45)' });
    const err = el('div', { id: 'ytp-safari-sleep-err', className: 'ytp-sleep-err' });
    const close = () => backdrop.remove();
    const submit = () => {
      const val = Number(input.value);
      if (!Number.isFinite(val) || val < 1 || val > 720) { err.textContent = 'Vui lòng nhập số phút từ 1 đến 720.'; return; }
      err.textContent = ''; setSleepMinutes(val); close();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    const backdrop = el('div', { id: 'ytp-safari-sleep-backdrop', on: { click: (e) => { if (e.target === backdrop) close(); } } }, [
      el('div', { id: 'ytp-safari-sleep-sheet' }, [
        el('div', { className: 'ytp-ss-title', textContent: '🌙 Hẹn giờ dừng video (Tự tắt khi ngủ quên)' }),
        el('div', { id: 'ytp-safari-sleep-readout', className: 'ytp-ss-speed-val ytp-sleep-readout' }),
        el('div', { className: 'ytp-sleep-presets' }, [15, 30, 60].map((m) => el('button', { type: 'button', className: 'ytp-sleep-preset-btn', dataset: { minutes: String(m) }, textContent: `${m} phút`, on: { click: () => { setSleepMinutes(m); close(); } } }))),
        el('div', { className: 'ytp-sleep-custom-row' }, [input, el('button', { id: 'ytp-safari-sleep-start', type: 'button', textContent: 'Đặt giờ', on: { click: submit } })]),
        err,
        el('button', { id: 'ytp-safari-sleep-cancel', type: 'button', className: 'ytp-sleep-cancel-btn', textContent: 'Hủy hẹn giờ', on: { click: () => { cancelSleepTimer(); close(); } } }),
        el('button', { type: 'button', className: 'ytp-ss-close', textContent: 'Đóng', on: { click: close } })
      ])
    ]);
    (document.body || document.documentElement).appendChild(backdrop);
    refreshSleepUi();
  }

  function openControlSheet() {
    const old = document.getElementById('ytp-safari-sheet-backdrop');
    if (old) old.remove();
    const close = () => backdrop.remove();
    const readout = el('div', { className: 'ytp-ss-speed-val', textContent: formatSpeed(cfg.speed) });
    const slider = el('input', { type: 'range', min: '0.25', max: '8', step: '0.25', value: String(cfg.speed), className: 'ytp-ss-slider' });
    const chips = [0.5, 1, 1.5, 2, 2.5, 3, 4, 8].map((sp) => ({ sp, btn: el('button', { type: 'button', className: 'ytp-ss-chip', textContent: formatSpeed(sp), on: { click: () => setSp(sp) } }) }));
    const syncChips = () => chips.forEach(({ sp, btn }) => btn.classList.toggle('active', Math.abs(sp - cfg.speed) < 0.01));
    const setSp = (sp) => { applySpeed(sp); slider.value = String(cfg.speed); readout.textContent = formatSpeed(cfg.speed); syncChips(); };
    slider.addEventListener('input', () => setSp(Number(slider.value)));
    syncChips();

    const bgBtn = el('button', { id: 'ytp-safari-bgplay-btn', type: 'button', className: 'ytp-ss-action' });
    const syncBg = () => { bgBtn.textContent = cfg.bgPlayEnabled ? 'Phát tắt màn hình: BẬT' : 'Phát tắt màn hình: TẮT'; bgBtn.classList.toggle('active', cfg.bgPlayEnabled); };
    bgBtn.addEventListener('click', () => { cfg.bgPlayEnabled = !cfg.bgPlayEnabled; saveCfg(); syncBg(); });
    syncBg();

    const logoBtn = el('button', { id: 'ytp-safari-logo-btn', type: 'button', className: 'ytp-ss-action ytp-ss-action-full' });
    const syncLogo = () => { logoBtn.textContent = cfg.logoEnabled ? '✨ Logo Premium: BẬT' : '✨ Logo Premium: TẮT'; logoBtn.classList.toggle('active', cfg.logoEnabled); };
    logoBtn.addEventListener('click', () => { cfg.logoEnabled = !cfg.logoEnabled; saveCfg(); syncLogo(); if (cfg.logoEnabled) applyPremiumLogo(true); else restoreOriginalLogo(); });
    syncLogo();

    const lockBtn = el('button', { id: 'ytp-safari-banner-lock-btn', type: 'button', className: 'ytp-ss-action' });
    const syncLock = () => { const on = cfg.hideBannerScrollLock !== false; lockBtn.textContent = on ? '🔒 Ẩn banner: BẬT' : '🔒 Ẩn banner: TẮT'; lockBtn.classList.toggle('active', on); };
    lockBtn.addEventListener('click', () => { cfg.hideBannerScrollLock = cfg.hideBannerScrollLock === false; saveCfg(); syncLock(); if (cfg.hideBannerScrollLock) enforceTopScrollFloor(true); else syncBannerLockClass(); });
    syncLock();

    const tabBtn = el('button', { id: 'ytp-safari-single-tab-btn', type: 'button', className: 'ytp-ss-action' });
    const syncTab = () => { const on = cfg.singleTabEnabled !== false; tabBtn.textContent = on ? '📑 1 tab YT: BẬT' : '📑 1 tab YT: TẮT'; tabBtn.classList.toggle('active', on); };
    tabBtn.addEventListener('click', () => { cfg.singleTabEnabled = cfg.singleTabEnabled === false; saveCfg(); syncTab(); });
    syncTab();

    const updBtn = el('button', {
      type: 'button', className: 'ytp-ss-update-btn', textContent: '🔄 Kiểm tra cập nhật từ GitHub',
      on: { click: async () => {
        updBtn.textContent = 'Đang kiểm tra...';
        const r = await checkForGitHubUpdate(true);
        if (r.status === 'update-available') close();
        else updBtn.textContent = r.status === 'up-to-date' ? `✓ Đang dùng bản mới nhất (v${SCRIPT_VERSION})` : 'Không thể kết nối GitHub — thử lại';
      } }
    });

    const backdrop = el('div', { id: 'ytp-safari-sheet-backdrop', on: { click: (e) => { if (e.target === backdrop) close(); } } }, [
      el('div', { id: 'ytp-safari-sheet' }, [
        el('div', { className: 'ytp-ss-title', textContent: `YouTube Premium Shield (iPhone v${SCRIPT_VERSION})` }),
        readout, slider,
        el('div', { className: 'ytp-ss-grid' }, chips.map((c) => c.btn)),
        el('div', { className: 'ytp-ss-actions' }, [
          el('button', { type: 'button', className: 'ytp-ss-action ytp-ss-action-pip', textContent: '⧉ Cửa sổ nổi (PiP)', on: { click: () => { close(); triggerIosPip(false); } } }),
          bgBtn
        ]),
        el('div', { className: 'ytp-ss-actions' }, [lockBtn, tabBtn]),
        logoBtn,
        el('button', { id: 'ytp-safari-ctrl-sleep-btn', type: 'button', className: 'ytp-ss-sleep-btn', on: { click: () => { close(); openSleepSheet(); } } }),
        updBtn,
        el('button', { type: 'button', className: 'ytp-ss-close', textContent: 'Đóng', on: { click: close } })
      ])
    ]);
    (document.body || document.documentElement).appendChild(backdrop);
    refreshSleepUi();
  }

  function ensureInlineControls() {
    const legacy = document.getElementById('ytp-safari-mini-bar');
    if (legacy) legacy.remove();
    const path = window.location.pathname || '', isWatch = /^\/(?:watch(?:\/|$)|live\/[^/?#]+)/.test(path), isShorts = /^\/shorts(?:\/|$)/.test(path);
    let bar = document.getElementById('ytp-safari-watch-bar');
    if (!isWatch && !isShorts) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = el('div', { id: 'ytp-safari-watch-bar', on: { click: (e) => e.stopPropagation() } }, [
        el('button', { id: 'ytp-safari-speed-btn', type: 'button', textContent: `⚡ ${formatSpeed(cfg.speed)}`, on: { click: (e) => { e.preventDefault(); e.stopPropagation(); openControlSheet(); } } }),
        el('button', { id: 'ytp-safari-pip-btn', type: 'button', textContent: '⧉ PiP', on: { click: (e) => { e.preventDefault(); e.stopPropagation(); triggerIosPip(false); } } }),
        el('button', { id: 'ytp-safari-sleep-btn', type: 'button', textContent: '🌙 Hẹn giờ', on: { click: (e) => { e.preventDefault(); e.stopPropagation(); openSleepSheet(); } } })
      ]);
    }
    const spBtn = bar.querySelector('#ytp-safari-speed-btn');
    if (spBtn) spBtn.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
    refreshSleepUi();
    if (isWatch) {
      const target = document.querySelector('ytm-slim-video-metadata-section-renderer, .watch-below-the-player, ytm-single-column-watch-next-results-renderer, #below');
      if (target) {
        bar.classList.remove('ytp-safari-bar-floating'); bar.classList.add('ytp-safari-bar-inline');
        if (bar.parentNode !== target || target.firstChild !== bar) target.insertBefore(bar, target.firstChild);
        return;
      }
    }
    bar.classList.remove('ytp-safari-bar-inline'); bar.classList.add('ytp-safari-bar-floating');
    const body = document.body || document.documentElement;
    if (body && bar.parentNode !== body) body.appendChild(bar);
  }

  // --- 3b. Native App-Style Search Overlay ---
  const suggestCache = new Map();
  function mkUiSvg(d, size = 20) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 24 24'], ['width', String(size)], ['height', String(size)], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']].forEach(([k, v]) => svg.setAttribute(k, v));
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
    return svg;
  }

  function loadSearchHistory() {
    return safe(() => {
      const raw = window.localStorage && window.localStorage.getItem(SEARCH_HIST_KEY);
      const arr = raw ? origParse.call(JSON, raw) : [];
      return Array.isArray(arr) ? arr.filter((s) => typeof s === 'string' && s.trim()).slice(0, 15) : [];
    }, []);
  }

  function saveSearchHistory(q) {
    const term = String(q || '').trim();
    if (!term) return;
    safe(() => {
      const next = [term, ...loadSearchHistory().filter((s) => s.toLowerCase() !== term.toLowerCase())].slice(0, 15);
      if (window.localStorage) window.localStorage.setItem(SEARCH_HIST_KEY, JSON.stringify(next));
    });
  }

  function parseSuggestPayload(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    let body = raw.trim();
    if (body.startsWith(")]}'")) { const nl = body.indexOf('\n'); if (nl !== -1) body = body.slice(nl + 1).trim(); }
    if (!body.startsWith('[')) {
      const s = body.indexOf('['), e = body.lastIndexOf(']');
      if (s === -1 || e <= s) return [];
      body = body.slice(s, e + 1);
    }
    const parsed = safe(() => origParse.call(JSON, body), null);
    if (!Array.isArray(parsed) || !Array.isArray(parsed[1])) return [];
    const seen = new Set(), out = [];
    for (const item of parsed[1]) {
      const txt = typeof item === 'string' ? item : (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : '');
      const clean = txt.trim();
      if (clean && !seen.has(clean.toLowerCase())) { seen.add(clean.toLowerCase()); out.push(clean); }
      if (out.length >= 12) break;
    }
    return out;
  }

  async function fetchSearchSuggestions(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const cacheKey = q.toLowerCase();
    if (suggestCache.has(cacheKey)) {
      const hit = suggestCache.get(cacheKey);
      // Refresh LRU order
      suggestCache.delete(cacheKey);
      suggestCache.set(cacheKey, hit);
      return hit;
    }
    const fn = origFetch || (typeof window.fetch === 'function' ? window.fetch.bind(window) : null);
    if (!fn) return [];
    const hl = encodeURIComponent(String((document.documentElement && document.documentElement.lang) || 'vi').slice(0, 5));
    const url = `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&xhr=t&hl=${hl}&q=${encodeURIComponent(q)}`;
    const list = await safeAsync(async () => {
      const res = await fn(url, { credentials: 'omit' });
      if (!res || res.ok === false || typeof res.text !== 'function') return [];
      return parseSuggestPayload(await res.text());
    }, []);
    if (list.length) {
      if (suggestCache.size >= 40) suggestCache.delete(suggestCache.keys().next().value);
      suggestCache.set(cacheKey, list);
    }
    return list;
  }

  function closeAppSearchOverlay() {
    if (st.searchDebounceId) {
      clearTimeout(st.searchDebounceId);
      st.searchDebounceId = null;
    }
    const ov = document.getElementById('ytp-safari-search-overlay');
    if (ov) ov.remove();
    syncBannerLockClass();
  }

  function submitAppSearch(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return false;
    saveSearchHistory(q);
    closeAppSearchOverlay();
    unlockTopbar();
    const targetUrl = `/results?search_query=${encodeURIComponent(q)}`;
    const beforeHref = window.location.href;
    const targetAbs = safe(() => new URL(targetUrl, beforeHref).href, targetUrl);
    dispatchSpaNav(targetUrl, { searchEndpoint: { query: q }, commandMetadata: { webCommandMetadata: { url: targetUrl, webPageType: 'WEB_PAGE_TYPE_SEARCH', rootVe: 4724 } } });
    setTimeout(() => {
      if (window.location.href === beforeHref && beforeHref !== targetAbs) window.location.assign(targetUrl);
    }, 700);
    return true;
  }

  function readCurrentSearchQuery() {
    return safe(() => {
      if ((window.location.pathname || '') !== '/results') return '';
      const m = String((window.location && window.location.search) || window.location.href || '').match(/[?&]search_query=([^&#]+)/);
      return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
    }, '');
  }

  function findSearchTrigger(t) {
    if (!t || typeof t.closest !== 'function') return null;
    if (t.closest('#ytp-safari-search-overlay, #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop, #ytp-safari-sleep-backdrop, .ytp-safari-logo-host, ytm-home-logo')) return null;
    const btn = t.closest('button, a, ytm-icon-button, [role="button"], ytm-searchbox, #search-icon-legacy');
    if (!btn || !btn.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar, ytm-searchbox')) return null;
    const lbl = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`.toLowerCase();
    if (/giọng nói|voice|micr|microphone|tài khoản|account|avatar|menu|trình đơn|settings|cài đặt|create|tạo|notifications|thông báo|home|trang chủ|quay lại|back/.test(lbl)) return null;
    if (btn.tagName === 'YTM-SEARCHBOX' || btn.id === 'search-icon-legacy' || /search|tìm/.test(lbl)) return btn;
    if (btn.classList && (btn.classList.contains('topbar-menu-button-search') || btn.classList.contains('mobile-topbar-header-search'))) return btn;
    const key = String(btn.getAttribute('key') || btn.id || '').toLowerCase();
    if (key.includes('search')) return btn;
    return btn.querySelector && btn.querySelector('svg path[d*="20.87"], svg path[d*="16.296"], svg path[d*="15.5 14"]') ? btn : null;
  }

  function openAppSearchOverlay(prefill) {
    closeAppSearchOverlay();
    unlockTopbar();
    const dark = isDarkPage(document.body);
    let seq = 0;

    const input = el('input', {
      id: 'ytp-safari-search-input',
      type: 'search',
      placeholder: 'Tìm kiếm trên YouTube',
      value: prefill || '',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: false
    });
    input.setAttribute('enterkeyhint', 'search');
    const clearBtn = el('button', { id: 'ytp-safari-search-clear', type: 'button', 'aria-label': 'Xóa từ khóa' }, [mkUiSvg('M18 6L6 18M6 6l12 12', 18)]);
    const listEl = el('div', { id: 'ytp-safari-search-list' });
    const syncClear = () => { clearBtn.style.display = input.value ? 'flex' : 'none'; };
    const focusInput = () => safe(() => { if (typeof input.focus === 'function') input.focus(); });

    const buildMatchSpan = (text, typed) => {
      const span = el('span', { className: 'ytp-search-text' });
      const q = String(typed || '').trim().toLowerCase();
      if (!q) { span.textContent = text; return span; }
      const lower = text.toLowerCase();
      if (lower.startsWith(q) && q.length < text.length) {
        span.appendChild(el('span', { textContent: text.slice(0, q.length) }));
        span.appendChild(el('span', { className: 'ytp-search-bold', textContent: text.slice(q.length) }));
      } else {
        span.appendChild(el('span', { className: 'ytp-search-bold', textContent: text }));
      }
      return span;
    };

    const renderRows = (items, typed) => {
      while (listEl.firstChild) listEl.firstChild.remove();
      const trimmed = String(typed || '').trim();
      if (!trimmed && items.length) {
        listEl.appendChild(el('div', { className: 'ytp-search-sec-hdr' }, [
          el('span', { textContent: 'Tìm kiếm gần đây' }),
          el('button', { type: 'button', className: 'ytp-search-clear-hist', textContent: 'Xóa tất cả', on: { click: () => { safe(() => window.localStorage && (window.localStorage.removeItem ? window.localStorage.removeItem(SEARCH_HIST_KEY) : window.localStorage.setItem(SEARCH_HIST_KEY, '[]'))); renderRows([], ''); focusInput(); } } })
        ]));
      }
      if (!items.length) {
        listEl.appendChild(el('div', { className: 'ytp-search-empty', textContent: trimmed ? `Nhấn Tìm để tìm "${trimmed}"` : 'Nhập từ khóa để tìm video trên YouTube' }));
        return;
      }
      items.forEach(({ text, isHistory }) => {
        const row = el('div', { className: 'ytp-search-row', role: 'button', tabIndex: 0 }, [
          el('span', { className: 'ytp-search-ico', 'aria-hidden': 'true' }, [
            mkUiSvg(isHistory ? 'M12 6v6l4 2M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z' : 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.35-4.35', 20)
          ]),
          buildMatchSpan(text, trimmed),
          el('button', {
            type: 'button',
            className: 'ytp-search-fill',
            'aria-label': 'Điền vào ô tìm kiếm',
            on: { click: (e) => { e.stopPropagation(); input.value = `${text} `; syncClear(); focusInput(); refreshList(); } }
          }, [mkUiSvg('M17 17L7 7M7 7v9M7 7h9', 18)])
        ]);
        row.addEventListener('click', () => submitAppSearch(text));
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); submitAppSearch(text); } });
        listEl.appendChild(row);
      });
    };

    const refreshList = async () => {
      const q = input.value.trim(), mySeq = ++seq, hist = loadSearchHistory();
      if (!q) { renderRows(hist.map((t) => ({ text: t, isHistory: true })), ''); return; }
      const lower = q.toLowerCase();
      const matchedHist = hist.filter((h) => h.toLowerCase().includes(lower)).slice(0, 4).map((t) => ({ text: t, isHistory: true }));
      renderRows(matchedHist, q);
      const remote = await fetchSearchSuggestions(q);
      if (mySeq !== seq || !document.getElementById('ytp-safari-search-overlay')) return;
      const seen = new Set(matchedHist.map((h) => h.text.toLowerCase()));
      const merged = [...matchedHist];
      for (const r of remote) { if (!seen.has(r.toLowerCase())) { seen.add(r.toLowerCase()); merged.push({ text: r, isHistory: false }); } }
      renderRows(merged.slice(0, 12), q);
    };

    clearBtn.addEventListener('click', () => { input.value = ''; syncClear(); refreshList(); focusInput(); });
    input.addEventListener('input', () => {
      syncClear();
      if (st.searchDebounceId) clearTimeout(st.searchDebounceId);
      st.searchDebounceId = setTimeout(() => { st.searchDebounceId = null; refreshList(); }, 130);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submitAppSearch(input.value); }
      else if (e.key === 'Escape') { e.preventDefault(); closeAppSearchOverlay(); }
    });

    const form = el('form', { className: 'ytp-search-pill', on: { submit: (e) => { e.preventDefault(); submitAppSearch(input.value); } } }, [
      input,
      clearBtn,
      el('button', { type: 'submit', className: 'ytp-search-go', 'aria-label': 'Tìm kiếm' }, [mkUiSvg('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.35-4.35', 19)])
    ]);

    const overlay = el('div', { id: 'ytp-safari-search-overlay', className: dark ? 'ytp-search-dark' : 'ytp-search-light' }, [
      el('div', { className: 'ytp-search-hdr' }, [
        el('button', { type: 'button', className: 'ytp-search-back', 'aria-label': 'Quay lại', on: { click: closeAppSearchOverlay } }, [mkUiSvg('M19 12H5M12 19l-7-7 7-7', 22)]),
        form
      ]),
      listEl
    ]);

    (document.body || document.documentElement).appendChild(overlay);
    syncBannerLockClass();
    syncClear();
    focusInput();
    refreshList();
  }

  function initAppSearchOverlay() {
    if (st.searchOverlayBound) return;
    st.searchOverlayBound = true;
    document.addEventListener('touchstart', (e) => {
      const t = e && e.target;
      if (t && typeof t.closest === 'function' && t.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar')) unlockTopbar();
    }, { passive: true, capture: true });
    document.addEventListener('click', (e) => {
      const btn = findSearchTrigger(e && e.target);
      if (!btn) return;
      unlockTopbar();
      e.preventDefault(); e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      openAppSearchOverlay(readCurrentSearchQuery());
    }, true);
  }

  function injectStyle() {
    ['ytp-shield-safari-css-v18', 'ytp-shield-safari-css-v19', 'ytp-shield-safari-css-v20', 'ytp-shield-safari-css-v21'].forEach((id) => { const n = document.getElementById(id); if (n) n.remove(); });
    if (document.getElementById('ytp-shield-safari-css')) return;
    (document.head || document.documentElement).appendChild(el('style', {
      id: 'ytp-shield-safari-css',
      textContent: [
        'ytm-ad-slot-renderer,ytm-in-feed-ad-layout-renderer,ytm-statement-banner-renderer,ytm-brand-video-shelf-renderer,ytm-brand-video-singleton-renderer,ytm-enforcement-message-view-model,ytm-promoted-sparkles-web-renderer,ytm-promoted-video-renderer,ytm-companion-ad-renderer,ytm-mealbar-promo-renderer,ytm-open-app-banner-renderer,ytm-app-banner,ytm-upsell-dialog-renderer,yt-mealbar-promo-renderer,ytd-ad-slot-renderer,.mobile-topbar-header-open-app-button,.open-app-button,a[href^="vnd.youtube"],a[href^="intent://"],a[href*="applinks"],#player-ads,#masthead-ad,.ad-showing .ytp-ad-overlay-container{display:none!important}',
        'html.ytp-safari-banner-lock,html.ytp-safari-banner-lock body{overscroll-behavior-y:none!important}',
        'html.ytp-safari-banner-lock body{padding-top:104px!important;min-height:calc(100vh + 120px)!important;box-sizing:border-box!important}',
        'html.ytp-safari-banner-lock ytm-mobile-topbar-renderer,html.ytp-safari-banner-lock header.mobile-topbar-header,html.ytp-safari-banner-lock ytm-mobile-topbar-renderer.out,html.ytp-safari-banner-lock header.mobile-topbar-header.out,html.ytp-safari-banner-lock #header-bar{position:fixed!important;top:0!important;left:0!important;right:0!important;transform:translateY(0) !important;-webkit-transform:translateY(0) !important;opacity:1!important;visibility:visible!important;pointer-events:auto!important;z-index:2020!important;transition:none!important}',
        'html.ytp-safari-banner-lock ytm-mobile-topbar-renderer button,html.ytp-safari-banner-lock header.mobile-topbar-header button,html.ytp-safari-banner-lock ytm-mobile-topbar-renderer a,html.ytp-safari-banner-lock header.mobile-topbar-header a,html.ytp-safari-banner-lock #header-bar button,html.ytp-safari-banner-lock #header-bar ytm-icon-button{pointer-events:auto!important;cursor:pointer!important}',
        'html.ytp-safari-pip-home-active #player-container-id,html.ytp-safari-pip-home-active .player-container,html.ytp-safari-pip-home-active #player,html.ytp-safari-pip-home-active #player[hidden],html.ytp-safari-pip-home-active #movie_player,html.ytp-safari-pip-home-active #shorts-container,html.ytp-safari-pip-home-active #shorts-player,html.ytp-safari-pip-home-active ytm-shorts-player,html.ytp-safari-pip-home-active .html5-video-container,html.ytp-safari-pip-home-active video.ytp-safari-pip-video{display:block!important;visibility:visible!important}',
        'html.ytp-safari-pip-home-active #player-container-id,html.ytp-safari-pip-home-active #shorts-container,html.ytp-safari-pip-home-active ytm-shorts-player,html.ytp-safari-pip-home-active #shorts-player{position:fixed!important;top:0!important;left:0!important;width:2px!important;height:2px!important;opacity:.01!important;pointer-events:none!important;overflow:hidden!important;z-index:-1!important}',
        '#ytp-safari-swipe-hint{position:fixed;top:calc(56px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483645;display:none;opacity:0;background:rgba(10,132,255,.94);color:#fff;border-radius:20px;padding:8px 16px;font:800 13px -apple-system,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none;white-space:nowrap}',
        '#ytp-safari-return-watch-btn{position:fixed;left:12px;bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:2147483641;background:#0A84FF!important;color:#fff!important;border:none!important;border-radius:20px;padding:9px 15px;font:800 13px -apple-system,sans-serif;box-shadow:0 4px 16px rgba(10,132,255,.45)}',
        '.ytp-safari-orig-logo-hidden{display:none!important}',
        '.ytp-safari-logo-host{display:inline-flex!important;align-items:center!important;min-width:97px!important;min-height:36px!important;width:auto!important;max-width:none!important;overflow:visible!important;pointer-events:auto!important;cursor:pointer!important;touch-action:manipulation!important}',
        '#ytp-safari-watch-bar.ytp-safari-bar-inline{display:flex!important;align-items:center;gap:10px;padding:10px 14px 6px;width:100%;box-sizing:border-box;position:relative;z-index:20}',
        '#ytp-safari-watch-bar.ytp-safari-bar-floating{position:fixed;top:calc(54px + env(safe-area-inset-top,0px));left:10px;z-index:2147483640;display:flex!important;align-items:center;gap:6px;padding:4px 6px;border-radius:22px;background:rgba(20,20,22,.72);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
        '#ytp-safari-watch-bar.ytp-safari-bar-floating button{padding:6px 10px!important;font-size:12px!important}',
        '#ytp-safari-speed-btn,#ytp-safari-pip-btn,#ytp-safari-sleep-btn{color:#fff!important;border-radius:20px;padding:8px 15px;font:800 13px -apple-system,sans-serif;letter-spacing:.2px}',
        '#ytp-safari-speed-btn{background:#FF0000!important;border:none!important;box-shadow:0 2px 10px rgba(255,0,0,.4)}',
        '#ytp-safari-pip-btn{background:#0A84FF!important;border:none!important;box-shadow:0 2px 10px rgba(10,132,255,.4)}',
        '#ytp-safari-sleep-btn{background:#2C2C2E!important;border:1px solid rgba(255,255,255,.22)!important;padding:8px 14px}',
        '#ytp-safari-sleep-btn.active{background:#5E5CE6!important;border-color:#818CF8!important;box-shadow:0 2px 10px rgba(94,92,230,.45)}',
        '#ytp-safari-sheet-backdrop,#ytp-safari-sleep-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:2147483646;display:flex;align-items:flex-end;justify-content:center}',
        '#ytp-safari-sleep-backdrop{z-index:2147483647}',
        '#ytp-safari-sheet,#ytp-safari-sleep-sheet{width:100%;max-width:440px;background:#181818;color:#fff;border-radius:18px 18px 0 0;padding:18px 16px calc(24px + env(safe-area-inset-bottom,0px));font-family:-apple-system,sans-serif;box-sizing:border-box}',
        '.ytp-ss-title{font-size:14px;font-weight:700;color:#aaa;text-align:center}',
        '.ytp-ss-speed-val{font-size:28px;font-weight:800;text-align:center;margin:6px 0 10px}',
        '.ytp-sleep-readout{color:#A5B4FC}.ytp-sleep-readout.active{color:#C4B5FD}',
        '.ytp-sleep-presets{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}',
        '.ytp-sleep-preset-btn{background:#2A2A2E;color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px 6px;font-size:14px;font-weight:800}',
        '.ytp-sleep-custom-row{display:flex;gap:8px;margin-bottom:8px}',
        '#ytp-safari-sleep-input{flex:1;background:#242426;color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:11px 12px;font-size:16px;font-weight:600;outline:none;box-sizing:border-box}',
        '#ytp-safari-sleep-start{background:#5E5CE6;color:#fff;border:none;border-radius:10px;padding:11px 18px;font-size:14px;font-weight:800}',
        '.ytp-sleep-err{min-height:16px;font-size:12px;color:#FCA5A5;margin-bottom:8px}',
        '.ytp-sleep-cancel-btn{width:100%;background:rgba(239,68,68,.18);color:#FCA5A5;border:1px solid rgba(239,68,68,.45);border-radius:10px;padding:11px;font-size:14px;font-weight:800;margin-bottom:10px;display:none}',
        '.ytp-ss-sleep-btn{width:100%;background:#26263A;color:#C4B5FD;border:1px solid rgba(165,180,252,.35);border-radius:10px;padding:10px;font-size:13px;font-weight:700;margin-bottom:10px}',
        '.ytp-ss-sleep-btn.active{background:#5E5CE6;color:#fff;border-color:#818CF8}',
        '#ytp-safari-sleep-toast{position:fixed;top:calc(56px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483647;background:rgba(28,28,30,.96);color:#E0E7FF;border:1px solid rgba(165,180,252,.45);border-radius:18px;padding:10px 16px;font:700 13px -apple-system,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.55);white-space:nowrap}',
        '#ytp-safari-update-popup{position:fixed;left:12px;right:12px;bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:2147483647;background:#1C1C1E;color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:16px;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.65);font-family:-apple-system,sans-serif;display:flex;flex-direction:column;gap:10px}',
        '.ytp-upd-title{font-size:15px;font-weight:800}.ytp-upd-sub{font-size:12px;color:#bbb;margin-top:2px;line-height:1.35}.ytp-upd-btns{display:flex;gap:8px}',
        '#ytp-safari-update-now{flex:1;background:#22C55E;color:#052E16;border:none;border-radius:10px;padding:10px 12px;font-size:13px;font-weight:800}',
        '#ytp-safari-update-later{background:#2C2C2E;color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:10px 14px;font-size:13px;font-weight:700}',
        '.ytp-ss-slider{width:100%;accent-color:#ff0000;margin-bottom:14px}',
        '.ytp-ss-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}',
        '.ytp-ss-chip{background:#2a2a2a;color:#fff;border:1px solid transparent;border-radius:10px;padding:9px 0;font-size:13px;font-weight:700}.ytp-ss-chip.active{background:#ff0000}',
        '.ytp-ss-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}',
        '.ytp-ss-action{background:#2a2a2a;color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:10px 8px;font-size:12px;font-weight:700}',
        '.ytp-ss-action-pip{background:#0A84FF;border-color:#0A84FF}.ytp-ss-action.active{border-color:#22c55e;color:#86efac}.ytp-ss-action-full{width:100%;margin-bottom:10px}',
        '.ytp-ss-update-btn{width:100%;background:#262626;color:#93C5FD;border:1px solid rgba(147,197,253,.3);border-radius:10px;padding:10px;font-size:13px;font-weight:700;margin-bottom:10px}',
        '.ytp-ss-close{width:100%;background:#333;color:#fff;border:none;border-radius:10px;padding:11px;font-size:14px;font-weight:700}',
        '#ytp-safari-search-overlay{position:fixed;inset:0;z-index:2147483644;display:flex;flex-direction:column;background:#0F0F0F;color:#F1F1F1;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Roboto,sans-serif}',
        '#ytp-safari-search-overlay.ytp-search-light{background:#FFFFFF;color:#0F0F0F}',
        '.ytp-search-hdr{display:flex;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) 10px 8px;border-bottom:1px solid rgba(255,255,255,.08)}',
        '#ytp-safari-search-overlay.ytp-search-light .ytp-search-hdr{border-bottom-color:rgba(0,0,0,.08)}',
        '.ytp-search-back,.ytp-search-fill,#ytp-safari-search-clear,.ytp-search-go{width:38px;height:38px;border:none;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;padding:0;flex-shrink:0;border-radius:50%;-webkit-tap-highlight-color:transparent}',
        '.ytp-search-pill{flex:1;min-width:0;height:40px;border-radius:20px;background:#272727;display:flex;align-items:center;padding:0 4px 0 14px;gap:2px}',
        '#ytp-safari-search-overlay.ytp-search-light .ytp-search-pill{background:#F2F2F2}',
        '#ytp-safari-search-input{flex:1;min-width:0;height:100%;border:none;background:transparent;color:inherit;font-size:16px;outline:none;-webkit-appearance:none;appearance:none}',
        '#ytp-safari-search-input::-webkit-search-cancel-button{display:none}',
        '#ytp-safari-search-list{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 0 calc(20px + env(safe-area-inset-bottom,0px))}',
        '.ytp-search-sec-hdr{display:flex;align-items:center;justify-content:space-between;padding:8px 14px 4px;font-size:12px;font-weight:700;color:#AAAAAA}',
        '#ytp-safari-search-overlay.ytp-search-light .ytp-search-sec-hdr{color:#606060}',
        '.ytp-search-clear-hist{border:none;background:transparent;color:#3EA6FF;font-size:12px;font-weight:600;padding:4px 6px}',
        '.ytp-search-row{min-height:48px;padding:0 6px 0 14px;display:flex;align-items:center;gap:14px;cursor:pointer;-webkit-tap-highlight-color:transparent}',
        '.ytp-search-row:active{background:rgba(255,255,255,.08)}',
        '#ytp-safari-search-overlay.ytp-search-light .ytp-search-row:active{background:rgba(0,0,0,.06)}',
        '.ytp-search-ico,.ytp-search-fill{color:#AAAAAA}',
        '#ytp-safari-search-overlay.ytp-search-light .ytp-search-ico,#ytp-safari-search-overlay.ytp-search-light .ytp-search-fill{color:#606060}',
        '.ytp-search-text{flex:1;min-width:0;font-size:16px;line-height:22px;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
        '.ytp-search-bold{font-weight:700}',
        '.ytp-search-empty{padding:24px 16px;text-align:center;font-size:14px;color:#AAAAAA}'
      ].join('\n')
    }));
  }

  // --- 4. Unified Boot & Windowed Event-Driven Route Watcher ---
  function boot() {
    if (!st.getRealHidden() && isWatchOrShortsPath()) claimActiveYouTubeTab('boot');
    removeSmartAppMeta(); hideOpenAppPrompts(); injectStyle();
    initBannerScrollLock(); triggerSafariToolbarCollapse(true);
    hookVideo(getActiveVideo(true));
    guardMoviePlayerForPip();
    bindAdPlayerObserver();
    setupMediaSession();
    applyPremiumLogo(); ensureInlineControls(); initSwipeDownToPip(); initAppSearchOverlay();

    [200, 900].forEach((ms) => setTimeout(() => { enforceTopScrollFloor(false); bindAdPlayerObserver(); applyPremiumLogo(false); ensureInlineControls(); }, ms));
    setTimeout(() => checkForGitHubUpdate(false), 3000);

    let domObs = null, domObsStopId = null, domDebounceId = null, selfMutating = false;
    const stopDomObserver = () => {
      if (domObsStopId) { clearTimeout(domObsStopId); domObsStopId = null; }
      if (domDebounceId) { clearTimeout(domDebounceId); domDebounceId = null; }
      if (domObs) { safe(() => domObs.disconnect()); domObs = null; }
    };
    const armDomObserver = (durationMs) => {
      const target = document.body || document.documentElement;
      if (!target || typeof MutationObserver !== 'function') return;
      if (!domObs) {
        domObs = new MutationObserver(() => {
          if (domDebounceId || selfMutating || st.getRealHidden()) return;
          domDebounceId = setTimeout(() => {
            domDebounceId = null;
            if (st.getRealHidden()) return;
            selfMutating = true;
            try {
              const v = getActiveVideo(true);
              if (v && !hookedVideos.has(v)) hookVideo(v);
              guardMoviePlayerForPip();
              bindAdPlayerObserver();
              applyPremiumLogo(false);
              ensureInlineControls();
            } finally {
              setTimeout(() => { selfMutating = false; }, 50);
            }
          }, 400);
        });
        domObs.observe(target, { childList: true, subtree: true });
      }
      if (domObsStopId) clearTimeout(domObsStopId);
      domObsStopId = setTimeout(stopDomObserver, durationMs || 4500);
    };
    armDomObserver(4500);

    safe(() => { const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)'); if (mq && mq.addEventListener) mq.addEventListener('change', () => applyPremiumLogo(true)); });
    setInterval(() => { if (!cfg.bgPlayEnabled) return; const v = getActiveVideo(true); if (v && !v.paused) window._lact = Date.now(); }, 4 * 60 * 1000);

    let lastRouteKey = `${window.location.href}|${window.location.pathname || ''}`;
    const handleRouteChange = () => {
      if (st.getRealHidden()) return;
      const curKey = `${window.location.href}|${window.location.pathname || ''}`;
      if (curKey === lastRouteKey) return;
      lastRouteKey = curKey;
      st.lastVideoLoadAt = Date.now();
      if (st.resetRecovery) st.resetRecovery();
      closeAppSearchOverlay();
      const curHref = window.location.href;
      if (st.fallbackAdActive && st.fallbackSavedVideo) {
        const sv = st.fallbackSavedVideo;
        safe(() => {
          sv.muted = st.fallbackSavedMuted;
          sv.loop = st.fallbackSavedLoop;
          if (Math.abs(sv.playbackRate - cfg.speed) > 0.01) {
            st.lastScriptRateSetAt = Date.now();
            sv.preservesPitch = true; sv.webkitPreservesPitch = true; sv.playbackRate = cfg.speed;
          }
        });
      }
      st.fallbackAdActive = false;
      st.fallbackSavedVideo = null;
      if (isWatchOrShortsPath()) {
        const nextVid = getWatchVideoId(curHref);
        if (st.protectedWatchVideoId && nextVid && nextVid !== st.protectedWatchVideoId) releasePipProtection(true);
        else syncPipHomeOverlayClass();
        const curV = getActiveVideo(true);
        if (curV) hookVideo(curV);
      } else {
        syncPipHomeOverlayClass();
      }
      bindAdPlayerObserver();
      armDomObserver(4500);
      setupMediaSession();
      if (isWatchOrShortsPath()) claimActiveYouTubeTab('route');
      hideOpenAppPrompts(); unlockTopbar(); triggerSafariToolbarCollapse(false);
      ensureInlineControls(); applyPremiumLogo(true);
    };
    st.onRouteChange = handleRouteChange;
    safe(() => window.addEventListener('popstate', () => { st.lastPopstateAt = Date.now(); handleRouteChange(); }));
    safe(() => window.addEventListener('yt-navigate-finish', handleRouteChange));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
