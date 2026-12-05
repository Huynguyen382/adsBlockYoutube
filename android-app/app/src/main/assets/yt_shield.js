(function () {
  'use strict';

  if (window.__ytpAndroidShieldLoaded) return;
  window.__ytpAndroidShieldLoaded = true;

  // =========================================================
  // 1. Sync Config with Native AndroidBridge
  // =========================================================
  let config = {
    adblockEnabled: true,
    bgPlayEnabled: true,
    speed: 1.0,
    logoEnabled: true,
    logoText: 'Premium'
  };

  function clampSpeed(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 1.0;
    return Math.round(Math.min(4.0, Math.max(0.25, n)) * 100) / 100;
  }

  function loadInitialConfig() {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.getConfigJson === 'function') {
        const parsed = JSON.parse(window.AndroidBridge.getConfigJson());
        if (parsed && typeof parsed === 'object') {
          config.adblockEnabled = parsed.adblockEnabled !== false;
          config.bgPlayEnabled = parsed.bgPlayEnabled !== false;
          config.speed = clampSpeed(parsed.speed);
          config.logoEnabled = parsed.logoEnabled !== false;
          config.logoText = typeof parsed.logoText === 'string' && parsed.logoText.trim()
            ? parsed.logoText.trim().slice(0, 24)
            : 'Premium';
        }
      }
    } catch (e) {}
  }

  loadInitialConfig();

  function reportBlocked(count = 1) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.onAdBlocked === 'function') {
        window.AndroidBridge.onAdBlocked(Math.max(1, count | 0));
      }
    } catch (e) {}
  }

  // =========================================================
  // 2. Background Playback (Page Visibility + _lact keep-alive)
  // =========================================================
  const docProto = typeof Document !== 'undefined' ? Document.prototype : Object.getPrototypeOf(document);
  const origHiddenDesc = Object.getOwnPropertyDescriptor(docProto, 'hidden');
  const origVisDesc = Object.getOwnPropertyDescriptor(docProto, 'visibilityState');

  try {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      enumerable: true,
      get() {
        return config.bgPlayEnabled ? false : Boolean(origHiddenDesc?.get?.call(document));
      }
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      enumerable: true,
      get() {
        return config.bgPlayEnabled ? 'visible' : (origVisDesc?.get?.call(document) || 'visible');
      }
    });
  } catch (e) {}

  if (typeof document.hasFocus === 'function') {
    const origHasFocus = document.hasFocus.bind(document);
    try {
      document.hasFocus = function () {
        return config.bgPlayEnabled ? true : origHasFocus();
      };
    } catch (e) {}
  }

  ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze'].forEach((evtName) => {
    const blockBg = (evt) => {
      if (config.bgPlayEnabled) {
        evt.stopImmediatePropagation();
      }
    };
    window.addEventListener(evtName, blockBg, true);
    document.addEventListener(evtName, blockBg, true);
  });

  // =========================================================
  // 3. Brave/uAssets-Style Zero-Stutter YouTube Ad Pruning
  // =========================================================
  const AD_KEYS = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
    'adBreakParams',
    'adSafetyReason'
  ];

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
    'playerLegacyDesktopWatchAdsRenderer'
  ]);

  const FEED_ARRAY_KEYS = new Set(['contents', 'items', 'results', 'continuationItems', 'engagementPanels']);
  const SKIP_SUBTREE_KEYS = new Set([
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
    'playabilityStatus',
    'attestation'
  ]);

  const AD_TEXT_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adClientParams|promotedSparkles|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer|primetimePromoRenderer|displayAdRenderer|videoMastheadAdV3Renderer|inFeedAdLayoutRenderer|engagement-panel-ads/;
  const API_URL_REGEX = /(?:\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/reel_watch_sequence|navigation\/resolve_url)|\/watch\?|\/playlist\?)/;

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function hasAdRenderer(item) {
    if (!isPlainObject(item)) return false;
    for (const k of Object.keys(item)) {
      if (AD_RENDERERS.has(k)) return true;
    }
    if (isPlainObject(item.richItemRenderer) && isPlainObject(item.richItemRenderer.content)) {
      for (const k of Object.keys(item.richItemRenderer.content)) {
        if (AD_RENDERERS.has(k)) return true;
      }
    }
    if (item.engagementPanelSectionListRenderer?.panelIdentifier === 'engagement-panel-ads') {
      return true;
    }
    return false;
  }

  function pruneYouTubeData(root) {
    let removed = 0;
    if (!root || typeof root !== 'object') return { obj: root, removed: 0 };
    const seen = new WeakSet();

    function stripKeys(target) {
      for (let i = 0; i < AD_KEYS.length; i++) {
        const k = AD_KEYS[i];
        if (k in target) {
          delete target[k];
          removed++;
        }
      }
    }

    function walk(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          const item = node[i];
          if (item && typeof item === 'object') {
            if (isPlainObject(item.playerResponse)) stripKeys(item.playerResponse);
            walk(item);
          }
        }
        return;
      }

      stripKeys(node);
      if (isPlainObject(node.playerResponse)) stripKeys(node.playerResponse);
      const prefetch = node.endpoint?.watchEndpoint?.unserializedPrefetchData?.playerResponse;
      if (isPlainObject(prefetch)) stripKeys(prefetch);

      if (Array.isArray(node.entries)) {
        const before = node.entries.length;
        const next = node.entries.filter((e) => !e?.command?.reelWatchEndpoint?.adClientParams?.isAd);
        if (next.length !== before) {
          node.entries = next;
          removed += before - next.length;
        }
      }

      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const prop = keys[i];
        if (SKIP_SUBTREE_KEYS.has(prop)) continue;
        const child = node[prop];
        if (!child || typeof child !== 'object') continue;
        if (FEED_ARRAY_KEYS.has(prop) && Array.isArray(child)) {
          const before = child.length;
          const next = child.filter((entry) => !hasAdRenderer(entry));
          if (next.length !== before) {
            node[prop] = next;
            removed += before - next.length;
            walk(next);
            continue;
          }
        }
        walk(child);
      }
    }

    walk(root);
    return { obj: root, removed };
  }

  function pruneAndReport(data) {
    if (!config.adblockEnabled || !data || typeof data !== 'object') return data;
    const { obj, removed } = pruneYouTubeData(data);
    if (removed > 0) reportBlocked(removed);
    return obj;
  }

  ['ytInitialPlayerResponse', 'playerResponse', 'ytInitialData'].forEach((name) => {
    try {
      const desc = Object.getOwnPropertyDescriptor(window, name);
      if (desc && !desc.configurable) return;
      let val = window[name];
      if (val && typeof val === 'object') pruneAndReport(val);
      Object.defineProperty(window, name, {
        configurable: true,
        enumerable: true,
        get() { return val; },
        set(next) {
          if (next && typeof next === 'object') pruneAndReport(next);
          val = next;
        }
      });
    } catch (e) {}
  });

  const origJSONParse = JSON.parse;
  const origJSONStringify = JSON.stringify;
  JSON.parse = function (text, reviver) {
    const res = origJSONParse.call(this, text, reviver);
    if (config.adblockEnabled && typeof text === 'string' && text.length > 32 && AD_TEXT_REGEX.test(text) && res && typeof res === 'object') {
      pruneAndReport(res);
    }
    return res;
  };

  // WeakMap-cached onAbnormalityDetected neutralization
  const fnToString = Function.prototype.toString;
  const fnCache = new WeakMap();
  const noop = function () {};
  try {
    const origThen = Promise.prototype.then;
    Promise.prototype.then = new Proxy(origThen, {
      apply(target, thisArg, args) {
        if (config.adblockEnabled && typeof args[0] === 'function') {
          let bad = fnCache.get(args[0]);
          if (bad === undefined) {
            try { bad = fnToString.call(args[0]).includes('onAbnormalityDetected'); } catch (e) { bad = false; }
            fnCache.set(args[0], bad);
          }
          if (bad) args[0] = noop;
        }
        return Reflect.apply(target, thisArg, args);
      }
    });
  } catch (e) {}

  // Accelerate YouTube's 17s anti-adblock stall timer
  const nativeFnCache = new WeakMap();
  try {
    const origSetTimeout = window.setTimeout;
    window.setTimeout = function (handler, delay) {
      if (config.adblockEnabled && typeof delay === 'number' && delay >= 16500 && delay <= 17500 && typeof handler === 'function') {
        let isNat = nativeFnCache.get(handler);
        if (isNat === undefined) {
          try { isNat = fnToString.call(handler).includes('[native code]'); } catch (e) { isNat = false; }
          nativeFnCache.set(handler, isNat);
        }
        if (isNat) {
          const nextArgs = Array.prototype.slice.call(arguments);
          nextArgs[1] = 17;
          return origSetTimeout.apply(this, nextArgs);
        }
      }
      return origSetTimeout.apply(this, arguments);
    };
  } catch (e) {}

  // Lazy zero-copy fetch pruning
  const origFetch = window.fetch.bind(window);
  function wrapFetchResponse(response) {
    const origJson = typeof response.json === 'function' ? response.json.bind(response) : null;
    const origText = typeof response.text === 'function' ? response.text.bind(response) : null;
    if (origJson) {
      try {
        Object.defineProperty(response, 'json', {
          configurable: true,
          value: async () => {
            const data = await origJson();
            return config.adblockEnabled ? pruneAndReport(data) : data;
          }
        });
      } catch (e) {}
    }
    if (origText) {
      try {
        Object.defineProperty(response, 'text', {
          configurable: true,
          value: async () => {
            const raw = await origText();
            if (!config.adblockEnabled || !AD_TEXT_REGEX.test(raw)) return raw;
            try {
              const parsed = origJSONParse(raw);
              const { obj, removed } = pruneYouTubeData(parsed);
              if (removed > 0) {
                reportBlocked(removed);
                return origJSONStringify(obj);
              }
            } catch (e) {
              return raw.replace(/"adPlacements"/g, '"no_ads"').replace(/"adSlots"/g, '"no_ads"');
            }
            return raw;
          }
        });
      } catch (e) {}
    }
    return response;
  }

  window.fetch = async function (input, init) {
    const response = await origFetch(input, init);
    if (!config.adblockEnabled) return response;
    const url = typeof input === 'string' ? input : (input instanceof URL ? input.href : input?.url || response.url || '');
    if (!API_URL_REGEX.test(url)) return response;
    return wrapFetchResponse(response);
  };

  // =========================================================
  // 4. Video 4x Speed + Ad Fallback Skip + MediaSession Bridge
  // =========================================================
  const hookedVideos = new WeakSet();
  let savedMute = null;
  let handlingAd = false;

  function getActiveVideo() {
    return (
      document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('video.video-stream') ||
      document.querySelector('video')
    );
  }

  function isAdPlaying() {
    const player = document.getElementById('movie_player');
    return Boolean(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
  }

  function applySpeed(video) {
    if (!video || isAdPlaying()) return;
    try {
      if (Math.abs(video.playbackRate - config.speed) > 0.01) {
        video.playbackRate = config.speed;
      }
      if ('preservesPitch' in video) video.preservesPitch = true;
    } catch (e) {}
  }

  function extractMediaMeta() {
    const rawTitle =
      document.querySelector('h2.slim-video-information-title')?.textContent?.trim() ||
      document.querySelector('h1.ytd-watch-metadata')?.textContent?.trim() ||
      (document.title || '').replace(/\s*-\s*YouTube\s*$/i, '').trim() ||
      'YouTube Premium';
    const rawAuthor =
      document.querySelector('.slim-owner-channel-name')?.textContent?.trim() ||
      document.querySelector('#owner #channel-name a')?.textContent?.trim() ||
      'YouTube';
    return { title: rawTitle, author: rawAuthor };
  }

  function notifyNativeMediaState(video) {
    if (!video || !window.AndroidBridge || typeof window.AndroidBridge.onMediaStateChanged !== 'function') return;
    const meta = extractMediaMeta();
    try {
      window.AndroidBridge.onMediaStateChanged(meta.title, meta.author, !video.paused && !video.ended);
    } catch (e) {}
  }

  function hookVideo(video) {
    if (!video || hookedVideos.has(video)) return;
    hookedVideos.add(video);

    const onReady = () => {
      applySpeed(video);
      notifyNativeMediaState(video);
    };
    video.addEventListener('loadedmetadata', onReady);
    video.addEventListener('playing', onReady);
    video.addEventListener('play', () => notifyNativeMediaState(video));
    video.addEventListener('pause', () => notifyNativeMediaState(video));
    video.addEventListener('ended', () => notifyNativeMediaState(video));
    video.addEventListener('ratechange', () => {
      if (isAdPlaying()) return;
      if (Math.abs(video.playbackRate - config.speed) > 0.01) {
        applySpeed(video);
      }
    });

    applySpeed(video);
  }

  function checkAdFallback() {
    if (!config.adblockEnabled) return;
    const player = document.getElementById('movie_player');
    const video = getActiveVideo();
    if (!player || !video) return;

    const adActive = isAdPlaying();
    if (adActive) {
      if (!handlingAd) {
        savedMute = video.muted;
        handlingAd = true;
      }
      video.muted = true;
      try { video.playbackRate = 16; } catch (e) {}
      if (Number.isFinite(video.duration) && video.duration > 0) {
        try {
          if (typeof player.seekTo === 'function') player.seekTo(video.duration);
          else video.currentTime = video.duration;
        } catch (e) {}
      }
      const skipBtn = player.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, button[class*="skip-ad"]');
      if (skipBtn) skipBtn.click();
      reportBlocked(1);
    } else if (handlingAd) {
      if (savedMute !== null) video.muted = savedMute;
      savedMute = null;
      handlingAd = false;
      applySpeed(video);
    }
  }

  // =========================================================
  // 5. Cosmetic CSS & Mobile YouTube Premium Logo
  // =========================================================
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PLAY_BG =
    'M27.9704 3.12324C27.6411 1.89323 26.6745 0.926623 25.4445 0.597366C23.2173 2.24288e-07 14.2827 0 14.2827 0C14.2827 0 5.34807 2.24288e-07 3.12088 0.597366C1.89323 0.926623 0.924271 1.89323 0.595014 3.12324C-2.8036e-07 5.35042 0 10 0 10C0 10 -1.57002e-06 14.6496 0.597364 16.8768C0.926621 18.1068 1.89323 19.0734 3.12324 19.4026C5.35042 20 14.285 20 14.285 20C14.285 20 23.2197 20 25.4468 19.4026C26.6769 19.0734 27.6435 18.1068 27.9727 16.8768C28.5701 14.6496 28.5701 10 28.5701 10C28.5701 10 28.5677 5.35042 27.9704 3.12324Z';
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

  function detectDarkBg() {
    const header = document.querySelector('ytm-mobile-topbar-renderer, ytd-masthead');
    if (document.documentElement?.hasAttribute('dark') || header?.hasAttribute('dark')) return true;
    try {
      const bg = window.getComputedStyle(header || document.body || document.documentElement).backgroundColor;
      const m = bg && bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
      if (m && (m[4] === undefined || Number(m[4]) > 0)) {
        const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
        return lum < 128;
      }
    } catch (e) {}
    return false;
  }

  function buildLogoSvg(text, wordColor) {
    const isOfficial = text === 'Premium';
    const w = isOfficial ? 97 : Math.ceil(32 + Math.max(24, text.length * 9.5));
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} 20`);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', '20');
    svg.setAttribute('class', 'ytp-android-logo-svg');

    const bg = document.createElementNS(SVG_NS, 'path');
    bg.setAttribute('d', PLAY_BG);
    bg.setAttribute('fill', '#FF0000');
    const tri = document.createElementNS(SVG_NS, 'path');
    tri.setAttribute('d', PLAY_TRI);
    tri.setAttribute('fill', '#FFFFFF');
    svg.appendChild(bg);
    svg.appendChild(tri);

    if (isOfficial) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('fill', wordColor);
      for (const d of PREMIUM_PATHS) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', wordColor);
        g.appendChild(p);
      }
      svg.appendChild(g);
    } else {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('transform', 'translate(31.5, 16.4) scale(0.80, 1.05)');
      const t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('x', '0');
      t.setAttribute('y', '0');
      t.setAttribute('fill', wordColor);
      t.setAttribute('font-family', '"YouTube Sans", "Roboto Condensed", "Roboto", sans-serif');
      t.setAttribute('font-weight', '700');
      t.setAttribute('font-size', '19.5');
      t.setAttribute('letter-spacing', '-0.6');
      t.textContent = text;
      g.appendChild(t);
      svg.appendChild(g);
    }
    return svg;
  }

  function applyMobileLogo() {
    const hosts = document.querySelectorAll('ytm-home-logo, .mobile-topbar-header-endpoint');
    const wordColor = detectDarkBg() ? '#FFFFFF' : '#212121';
    hosts.forEach((host) => {
      const existing = host.querySelector('.ytp-android-custom-logo');
      const nativeIcons = host.querySelectorAll('c3-icon, yt-icon, svg:not(.ytp-android-logo-svg)');

      if (!config.logoEnabled) {
        nativeIcons.forEach((el) => el.classList.remove('ytp-android-hidden'));
        if (existing) existing.remove();
        return;
      }

      nativeIcons.forEach((el) => el.classList.add('ytp-android-hidden'));
      const key = `${config.logoText}|${wordColor}`;
      if (existing && existing.dataset.key === key) return;
      if (existing) existing.remove();

      const span = document.createElement('span');
      span.className = 'ytp-android-custom-logo';
      span.dataset.key = key;
      span.appendChild(buildLogoSvg(config.logoText, wordColor));
      host.appendChild(span);
    });
  }

  function injectCosmeticCss() {
    if (document.getElementById('ytp-android-shield-css')) return;
    const style = document.createElement('style');
    style.id = 'ytp-android-shield-css';
    style.textContent = [
      'html:not([data-ytp-adblock="off"]) ytm-promoted-sparkles-web-renderer,',
      'html:not([data-ytp-adblock="off"]) ytm-promoted-video-renderer,',
      'html:not([data-ytp-adblock="off"]) ytm-ad-slot-renderer,',
      'html:not([data-ytp-adblock="off"]) ad-slot-renderer,',
      'html:not([data-ytp-adblock="off"]) ytm-companion-ad-renderer,',
      'html:not([data-ytp-adblock="off"]) ytm-mealbar-promo-renderer,',
      'html:not([data-ytp-adblock="off"]) ytd-ad-slot-renderer,',
      'html:not([data-ytp-adblock="off"]) ytd-mealbar-promo-renderer,',
      'html:not([data-ytp-adblock="off"]) ytd-enforcement-message-view-model,',
      'html:not([data-ytp-adblock="off"]) .ytp-ad-overlay-container,',
      'html:not([data-ytp-adblock="off"]) #player-ads,',
      'html:not([data-ytp-adblock="off"]) #masthead-ad { display: none !important; }',
      '.ytp-android-hidden { display: none !important; }',
      '.ytp-android-custom-logo { display: inline-flex; align-items: center; height: 20px; padding-left: 4px; }',
      '.ytp-android-logo-svg { display: block; height: 20px; overflow: visible; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function syncDomState() {
    const root = document.documentElement;
    if (root) {
      root.dataset.ytpAdblock = config.adblockEnabled ? 'on' : 'off';
    }
    injectCosmeticCss();
    const video = getActiveVideo();
    if (video) hookVideo(video);
    checkAdFallback();
    applyMobileLogo();
  }

  // Expose native-to-JS control hooks called by MainActivity & MediaPlaybackService
  window.__ytpAndroidUpdateConfig = function (next) {
    if (!next || typeof next !== 'object') return;
    if (typeof next.adblockEnabled === 'boolean') config.adblockEnabled = next.adblockEnabled;
    if (typeof next.bgPlayEnabled === 'boolean') config.bgPlayEnabled = next.bgPlayEnabled;
    if (next.speed !== undefined) config.speed = clampSpeed(next.speed);
    if (typeof next.logoEnabled === 'boolean') config.logoEnabled = next.logoEnabled;
    if (typeof next.logoText === 'string' && next.logoText.trim()) {
      config.logoText = next.logoText.trim().slice(0, 24);
    }
    const video = getActiveVideo();
    if (video) applySpeed(video);
    syncDomState();
  };

  window.__ytpAndroidControl = function (cmd, arg) {
    const video = getActiveVideo();
    if (!video) return;
    if (cmd === 'play') {
      const p = video.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else if (cmd === 'pause') {
      video.pause();
    } else if (cmd === 'seek') {
      const delta = Number(arg) || 0;
      const dur = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.max(0, Math.min(dur, video.currentTime + delta));
    }
  };

  function startDomLifecycle() {
    syncDomState();
    let timer = null;
    const obs = new MutationObserver(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        syncDomState();
      }, 300);
    });
    obs.observe(document.documentElement || document, { childList: true, subtree: true });

    // Keep YouTube _lact activity fresh every 4 minutes so background playback never pauses
    setInterval(() => {
      const v = getActiveVideo();
      if (config.bgPlayEnabled && v && !v.paused) {
        window._lact = Date.now();
      }
    }, 4 * 60 * 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startDomLifecycle, { once: true });
  } else {
    startDomLifecycle();
  }
})();
