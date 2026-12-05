// ==UserScript==
// @name         YouTube Premium Shield (Safari iOS / macOS)
// @namespace    https://github.com/Huynguyen382/adsBlockYoutube
// @version      1.0.0
// @description  Phát YouTube khi tắt màn hình dành riêng cho Safari, chặn quảng cáo kiểu Brave và hiển thị logo YouTube Premium.
// @author       Huynguyen382
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://music.youtube.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const ua = String(navigator.userAgent || '');
  const isSafari =
    !/Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|EdgA|OPR|OPiOS|Brave|Firefox|SamsungBrowser|Vivaldi/i.test(ua) &&
    (/Safari/i.test(ua) || (/(?:iPhone|iPad|iPod)/i.test(ua) && /AppleWebKit/i.test(ua)));

  // =========================================================
  // 1. Safari-Only Background Playback (Screen Off / App Switch)
  // =========================================================
  if (isSafari) {
    const docProto = typeof Document !== 'undefined' ? Document.prototype : Object.getPrototypeOf(document);
    const origHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'hidden') || Object.getOwnPropertyDescriptor(document, 'hidden');
    const origWebkitHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'webkitHidden') || Object.getOwnPropertyDescriptor(document, 'webkitHidden');

    function getRealHidden() {
      try {
        if (origHiddenDesc?.get) return Boolean(origHiddenDesc.get.call(document));
        if (origWebkitHiddenDesc?.get) return Boolean(origWebkitHiddenDesc.get.call(document));
      } catch (e) {}
      return false;
    }

    const spoof = (prop, val) => {
      try {
        Object.defineProperty(document, prop, { configurable: true, enumerable: true, get: () => val });
      } catch (e) {}
    };
    spoof('hidden', false);
    spoof('webkitHidden', false);
    spoof('visibilityState', 'visible');
    spoof('webkitVisibilityState', 'visible');
    if (typeof document.hasFocus === 'function') {
      try { document.hasFocus = () => true; } catch (e) {}
    }

    let lastBackgroundTime = 0;
    let lastUserActionTime = 0;
    let resumeAttempts = 0;
    let intentionalMediaSessionPause = false;

    ['touchstart', 'pointerdown', 'mousedown', 'keydown'].forEach((t) => {
      window.addEventListener(t, () => { lastUserActionTime = Date.now(); }, true);
    });

    const onBgEvent = (evt) => {
      if (evt.type === 'pagehide' || evt.type === 'freeze' || getRealHidden()) {
        lastBackgroundTime = Date.now();
        resumeAttempts = 0;
      }
      evt.stopImmediatePropagation();
    };
    ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze'].forEach((t) => {
      window.addEventListener(t, onBgEvent, true);
      document.addEventListener(t, onBgEvent, true);
    });

    const hookedVideos = new WeakSet();
    const getActiveVideo = () =>
      document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('video.video-stream') ||
      document.querySelector('video');

    const hookVideo = (video) => {
      if (!video || hookedVideos.has(video)) return;
      hookedVideos.add(video);
      video.addEventListener('pause', () => {
        if (video.ended) return;
        if (intentionalMediaSessionPause) {
          intentionalMediaSessionPause = false;
          return;
        }
        const now = Date.now();
        if (now - lastBackgroundTime < 1500 && now - lastUserActionTime > 450 && resumeAttempts < 2) {
          resumeAttempts++;
          setTimeout(() => {
            if (video.paused && !video.ended) {
              const p = video.play();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            }
          }, 120);
        }
      });
      video.addEventListener('play', () => { resumeAttempts = 0; });
    };

    const setupMediaSession = () => {
      const ms = navigator.mediaSession;
      if (!ms || typeof ms.setActionHandler !== 'function') return;
      const setH = (a, fn) => { try { ms.setActionHandler(a, fn); } catch (e) {} };
      setH('play', () => { const v = getActiveVideo(); if (v) v.play().catch(() => {}); });
      setH('pause', () => { intentionalMediaSessionPause = true; const v = getActiveVideo(); if (v) v.pause(); });
      setH('seekbackward', (d) => { const v = getActiveVideo(); if (v) v.currentTime = Math.max(0, v.currentTime - (d?.seekOffset || 10)); });
      setH('seekforward', (d) => { const v = getActiveVideo(); if (v) v.currentTime = Math.min(v.duration || Infinity, v.currentTime + (d?.seekOffset || 10)); });
    };

    const initBgDom = () => {
      hookVideo(getActiveVideo());
      setupMediaSession();
      const target = document.body || document.documentElement;
      if (target) {
        let timer = null;
        new MutationObserver(() => {
          if (timer) return;
          timer = setTimeout(() => { timer = null; hookVideo(getActiveVideo()); }, 400);
        }).observe(target, { childList: true, subtree: true });
      }
      setInterval(() => {
        const v = getActiveVideo();
        if (v && !v.paused) window._lact = Date.now();
      }, 4 * 60 * 1000);
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBgDom, { once: true });
    } else {
      initBgDom();
    }
  }

  // =========================================================
  // 2. Brave-Style Zero-Stutter YouTube Ad Pruning
  // =========================================================
  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams', 'adSafetyReason'];
  const SKIP_KEYS = new Set(['streamingData', 'videoDetails', 'captions', 'storyboards', 'microformat', 'playbackTracking', 'thumbnails', 'adaptiveFormats', 'formats']);
  const AD_RENDERERS = new Set(['adSlotRenderer', 'promotedSparklesWebRenderer', 'promotedSparklesTextSearchRenderer', 'displayAdRenderer', 'bannerPromoRenderer', 'videoMastheadAdV3Renderer', 'inFeedAdLayoutRenderer', 'mealbarPromoRenderer', 'compactPromotedVideoRenderer', 'promotedVideoRenderer']);
  const AD_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adClientParams|promotedSparkles|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer/;
  const API_REGEX = /(?:\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/reel_watch_sequence)|\/watch\?|\/playlist\?)/;

  function pruneData(root) {
    if (!root || typeof root !== 'object') return root;
    const seen = new WeakSet();
    function walk(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) walk(node[i]);
        return;
      }
      for (const k of AD_KEYS) {
        if (k in node) delete node[k];
      }
      if (Array.isArray(node.entries)) {
        node.entries = node.entries.filter((e) => !e?.command?.reelWatchEndpoint?.adClientParams?.isAd);
      }
      for (const prop of Object.keys(node)) {
        if (SKIP_KEYS.has(prop)) continue;
        const child = node[prop];
        if (!child || typeof child !== 'object') continue;
        if ((prop === 'contents' || prop === 'items' || prop === 'results' || prop === 'continuationItems') && Array.isArray(child)) {
          node[prop] = child.filter((item) => {
            if (!item || typeof item !== 'object') return true;
            for (const k of Object.keys(item)) if (AD_RENDERERS.has(k)) return false;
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
    if (typeof text === 'string' && text.length > 32 && AD_REGEX.test(text) && res && typeof res === 'object') {
      pruneData(res);
    }
    return res;
  };

  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const response = await origFetch(input, init);
    const url = typeof input === 'string' ? input : (input instanceof URL ? input.href : input?.url || response.url || '');
    if (!API_REGEX.test(url)) return response;
    const origJson = response.json?.bind(response);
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

  // Inject lightweight cosmetic ad-hiding stylesheet for mobile & desktop YouTube
  const injectStyle = () => {
    if (document.getElementById('ytp-shield-safari-css')) return;
    const style = document.createElement('style');
    style.id = 'ytp-shield-safari-css';
    style.textContent = [
      'ytd-ad-slot-renderer, ytm-promoted-sparkles-web-renderer, ytm-promoted-video-renderer,',
      'ytm-companion-ad-renderer, ytm-mealbar-promo-renderer, ytd-mealbar-promo-renderer,',
      'ytd-banner-promo-renderer, #player-ads, #masthead-ad, .ad-showing .ytp-ad-overlay-container {',
      '  display: none !important;',
      '}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  };

  if (document.head || document.documentElement) {
    injectStyle();
  } else {
    document.addEventListener('DOMContentLoaded', injectStyle, { once: true });
  }
})();
