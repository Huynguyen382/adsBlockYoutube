(function () {
  'use strict';

  if (window.__ytpAndroidShieldLoaded) return;
  window.__ytpAndroidShieldLoaded = true;

  // =========================================================
  // 1. Sync Config with Native AndroidBridge
  // =========================================================
  const MIN_SPEED = 0.25;
  const MAX_SPEED = 4.0;
  const SPEED_STEP = 0.25;
  const SPEED_PRESETS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
  const SPEED_LABEL_REGEX = /playback speed|tốc độ phát|tốc độ|velocidad|vitesse|geschwindigkeit|velocità|velocidade|再生速度|재생 속도|播放速度|скорость/i;
  const VIDEO_SETTINGS_REGEX = /chất lượng|quality|phụ đề|captions|vòng lặp|loop video|tốc độ phát|playback speed/i;
  const ACCOUNT_SETTINGS_REGEX = /cài đặt|settings|tài khoản|your channel|kênh của bạn|giao diện|appearance|trợ giúp|help/i;
  const OPEN_APP_PROMPT_REGEX = /mở ứng dụng|mở bằng ứng dụng|dùng ứng dụng youtube|xem trong ứng dụng|tiếp tục trong ứng dụng|open app|use the youtube app|switch to the youtube app|get the youtube app/i;
  const DISMISS_APP_BTN_REGEX = /không phải bây giờ|ở lại|tiếp tục trên web|hủy|đóng|not now|stay on web|no thanks|cancel|dismiss|close/i;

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
    return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, n)) * 100) / 100;
  }

  function formatSpeed(v) {
    const clean = clampSpeed(v);
    const str = Number.isInteger(clean) ? String(clean) : String(Number(clean.toFixed(2)));
    return `${str}x`;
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

  function notifyNativeSpeedChanged(speed) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.onSpeedChanged === 'function') {
        window.AndroidBridge.onSpeedChanged(speed);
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
  // 3. Brave/uAssets-Style Zero-Stutter YouTube Ad & Open-App Pruning
  // =========================================================
  const AD_KEYS = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
    'adBreakParams',
    'adSafetyReason',
    'openAppPrompt',
    'appPromoRenderer',
    'mobileAppPromoRenderer',
    'upsellDialogRenderer'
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
    'playerLegacyDesktopWatchAdsRenderer',
    'appPromoRenderer',
    'mobileAppPromoRenderer',
    'upsellDialogRenderer'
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

  const AD_TEXT_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adClientParams|promotedSparkles|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer|primetimePromoRenderer|displayAdRenderer|videoMastheadAdV3Renderer|inFeedAdLayoutRenderer|engagement-panel-ads|upsellDialogRenderer|appPromoRenderer|openAppPrompt/;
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

  function setSpeedFromUi(nextSpeed, persistNative = true) {
    const clean = clampSpeed(nextSpeed);
    config.speed = clean;
    const video = getActiveVideo();
    if (video) applySpeed(video);
    updateInjectedSpeedUi();
    if (persistNative) notifyNativeSpeedChanged(clean);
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
  // 5. Dismiss "Open in YouTube App" Prompts & Banners
  // =========================================================
  function dismissOpenAppPrompts() {
    // Hide open-app links/buttons cleanly
    document.querySelectorAll('a[href^="intent://"], a[href^="vnd.youtube://"], a[href*="play.google.com/store/apps/details?id=com.google.android.youtube"]').forEach((el) => {
      const container = el.closest('ytm-open-app-button, ytm-mealbar-promo-renderer, ytm-upsell-dialog-renderer, .open-app-button, button-view-model');
      if (container) {
        container.classList.add('ytp-android-hidden');
      } else {
        el.classList.add('ytp-android-hidden');
      }
    });

    // Dismiss modal / bottom-sheet prompts asking to open the native YouTube app
    const dialogs = document.querySelectorAll('ytm-upsell-dialog-renderer, ytm-mealbar-promo-renderer, ytm-dialog-renderer, bottom-sheet-container, ytm-bottom-sheet-renderer');
    dialogs.forEach((dlg) => {
      if (dlg.classList.contains('ytp-android-hidden')) return;
      const text = (dlg.textContent || '').trim();
      if (!text || text.length > 500) return;
      // Never touch player Settings or Playback Speed sheets
      if (SPEED_LABEL_REGEX.test(text) || /chất lượng|quality|phụ đề|captions/i.test(text)) return;

      if (OPEN_APP_PROMPT_REGEX.test(text)) {
        const buttons = dlg.querySelectorAll('button, [role="button"]');
        let clicked = false;
        for (const btn of buttons) {
          const btnText = (btn.textContent || btn.getAttribute('aria-label') || '').trim();
          if (DISMISS_APP_BTN_REGEX.test(btnText)) {
            btn.click();
            clicked = true;
            break;
          }
        }
        if (!clicked) {
          dlg.classList.add('ytp-android-hidden');
        }
      }
    });
  }

  // =========================================================
  // 6. Native Mobile Player Settings (⚙) -> 4x Unified Speed Slider
  // =========================================================
  function buildUnifiedSpeedWidget() {
    const wrap = document.createElement('div');
    wrap.className = 'ytp-android-speed-widget';
    wrap.addEventListener('click', (e) => e.stopPropagation());

    const title = document.createElement('div');
    title.className = 'ytp-android-speed-title';
    title.textContent = 'Tốc độ phát (tối đa 4x)';

    const readout = document.createElement('div');
    readout.className = 'ytp-android-speed-readout';
    readout.textContent = formatSpeed(config.speed);

    const row = document.createElement('div');
    row.className = 'ytp-android-speed-row';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'ytp-android-circle-btn';
    decBtn.textContent = '−';
    decBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSpeedFromUi(config.speed - SPEED_STEP, true);
    });

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'ytp-android-range';
    slider.min = String(MIN_SPEED);
    slider.max = String(MAX_SPEED);
    slider.step = String(SPEED_STEP);
    slider.value = String(config.speed);
    slider.addEventListener('input', (e) => {
      e.stopPropagation();
      setSpeedFromUi(e.target.value, false);
    });
    slider.addEventListener('change', (e) => {
      e.stopPropagation();
      setSpeedFromUi(e.target.value, true);
    });

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'ytp-android-circle-btn';
    incBtn.textContent = '+';
    incBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSpeedFromUi(config.speed + SPEED_STEP, true);
    });

    row.appendChild(decBtn);
    row.appendChild(slider);
    row.appendChild(incBtn);

    const chips = document.createElement('div');
    chips.className = 'ytp-android-chips';
    SPEED_PRESETS.forEach((sp) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ytp-android-chip';
      chip.dataset.speed = String(sp);
      chip.textContent = formatSpeed(sp);
      if (Math.abs(sp - config.speed) < 0.01) chip.classList.add('is-active');
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        setSpeedFromUi(sp, true);
      });
      chips.appendChild(chip);
    });

    wrap.appendChild(title);
    wrap.appendChild(readout);
    wrap.appendChild(row);
    wrap.appendChild(chips);
    return wrap;
  }

  function updateInjectedSpeedUi() {
    const speedLabel = formatSpeed(config.speed);
    document.querySelectorAll('.ytp-android-video-speed-btn').forEach((btn) => {
      if (btn.textContent !== speedLabel) btn.textContent = speedLabel;
      btn.classList.toggle('is-fast', Math.abs(config.speed - 1.0) >= 0.01);
    });

    document.querySelectorAll('.ytp-android-speed-widget').forEach((w) => {
      const readout = w.querySelector('.ytp-android-speed-readout');
      if (readout) {
        if (readout.textContent !== speedLabel) readout.textContent = speedLabel;
      }
      const slider = w.querySelector('.ytp-android-range');
      if (slider) {
        if (Number(slider.value) !== config.speed) slider.value = String(config.speed);
        const pct = ((config.speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
        slider.style.setProperty('--ytp-pct', `${pct.toFixed(1)}%`);
      }
      w.querySelectorAll('.ytp-android-chip').forEach((chip) => {
        const active = Math.abs(Number(chip.dataset.speed) - config.speed) < 0.01;
        chip.classList.toggle('is-active', active);
      });
    });

    // Also update speed label inside mobile Settings main menu rows
    const menuItems = document.querySelectorAll('ytm-menu-item, yt-list-item-view-model, .menu-item-button, .ytp-menuitem');
    menuItems.forEach((item) => {
      const text = item.textContent || '';
      if (!SPEED_LABEL_REGEX.test(text)) return;
      const valueEl = item.querySelector('.ytp-menuitem-content, .yt-core-attributed-string--link-inherit-color, .menu-item-subtitle, [class*="subtitle"], [class*="secondary"]');
      if (valueEl && !valueEl.closest('.ytp-android-speed-widget')) {
        const expected = Math.abs(config.speed - 1.0) < 0.01 ? 'Chuẩn' : speedLabel;
        if (valueEl.textContent !== expected) {
          valueEl.textContent = expected;
        }
      }
    });
  }

  function isMobileSpeedSheet(container) {
    if (!container) return false;
    const text = container.textContent || '';
    if (!text) return false;
    // Exclude main settings sheet that also lists Quality/Captions
    const hasQualityOrCaptions = /chất lượng|quality|phụ đề|captions/i.test(text);
    const hasNativeRadioMarks =
      /0[.,]25/.test(text) && /0[.,]5/.test(text) && /1[.,]5/.test(text) && /\b2(?:[.,]0)?x?\b/.test(text);
    const hasSpeedSlider = Boolean(
      container.querySelector('input[type="range"]:not(.ytp-android-range), .ytp-speedslider, [class*="playback-rate-slider"], [class*="speed-slider"]')
    );
    const headerEl = container.querySelector('.ytp-panel-title, .bottom-sheet-title, .yt-sheet-view-model-header, h2, h3');
    const hasSpeedHeader = Boolean(headerEl && SPEED_LABEL_REGEX.test(headerEl.textContent || '') && !hasQualityOrCaptions);
    return hasNativeRadioMarks || (hasSpeedSlider && !hasQualityOrCaptions) || hasSpeedHeader;
  }

  function buildSettingsActionRow(iconText, titleText, subtitleText, onClick) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'ytp-android-menu-row';

    const icon = document.createElement('span');
    icon.className = 'ytp-android-menu-icon';
    icon.textContent = iconText;

    const textCol = document.createElement('span');
    textCol.className = 'ytp-android-menu-text';

    const t = document.createElement('span');
    t.className = 'ytp-android-menu-title';
    t.textContent = titleText;

    const sub = document.createElement('span');
    sub.className = 'ytp-android-menu-sub';
    sub.textContent = subtitleText;

    textCol.appendChild(t);
    textCol.appendChild(sub);
    row.appendChild(icon);
    row.appendChild(textCol);

    row.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      onClick();
    });
    return row;
  }

  function injectShieldActionsIntoSheet(container, isVideoSettings) {
    if (container.querySelector('.ytp-android-sheet-actions')) return;

    const box = document.createElement('div');
    box.className = 'ytp-android-sheet-actions';

    if (isVideoSettings) {
      box.appendChild(
        buildSettingsActionRow('⌄', 'Thu nhỏ tìm video khác', 'Phát miniplayer trong ứng dụng', () => {
          if (window.AndroidBridge?.enterMiniplayer) window.AndroidBridge.enterMiniplayer(false);
        })
      );
      box.appendChild(
        buildSettingsActionRow('⧉', 'Cửa sổ nổi (PiP)', 'Thu nhỏ ra màn hình chính', () => {
          if (window.AndroidBridge?.enterSystemPip) window.AndroidBridge.enterSystemPip();
        })
      );
    }

    box.appendChild(
      buildSettingsActionRow('🛡', 'Cài đặt YouTube Shield', 'Chặn QC • Phát nền • Logo Premium • 4x', () => {
        if (window.AndroidBridge?.openNativeSettings) window.AndroidBridge.openNativeSettings();
      })
    );

    container.appendChild(box);
  }

  function enhancePlayerSettingsSpeedMenu() {
    const sheetSelectors = [
      'yt-sheet-view-model',
      'bottom-sheet-container .bottom-sheet-content',
      'ytm-bottom-sheet-renderer .bottom-sheet-content',
      'ytm-bottom-sheet-renderer',
      'ytm-dialog-layout',
      'ytm-dialog-renderer',
      '.dialog-container',
      'tp-yt-paper-dialog',
      '.ytp-settings-menu .ytp-panel'
    ].join(', ');

    const candidates = document.querySelectorAll(sheetSelectors);

    candidates.forEach((panel) => {
      if (panel.parentElement?.closest('.ytp-android-speed-host, .ytp-android-settings-host')) return;
      const text = (panel.textContent || '').trim();
      if (!text) return;

      if (isMobileSpeedSheet(panel)) {
        panel.classList.add('ytp-android-speed-host');
        const children = Array.from(panel.children || []);
        for (const ch of children) {
          if (
            ch.classList.contains('ytp-panel-header') ||
            ch.classList.contains('bottom-sheet-header') ||
            ch.classList.contains('ytp-android-speed-widget')
          ) {
            continue;
          }
          ch.classList.add('ytp-android-hidden');
        }
        if (!panel.querySelector('.ytp-android-speed-widget')) {
          panel.appendChild(buildUnifiedSpeedWidget());
        }
      } else {
        if (panel.classList.contains('ytp-android-speed-host')) {
          panel.classList.remove('ytp-android-speed-host');
          const existing = panel.querySelector('.ytp-android-speed-widget');
          if (existing) existing.remove();
          panel.querySelectorAll('.ytp-android-hidden').forEach((el) => el.classList.remove('ytp-android-hidden'));
        }

        // Inject YouTube Shield entries into Video Settings sheet OR Account/App Settings sheet
        const isVideoSettings = VIDEO_SETTINGS_REGEX.test(text);
        const isAccountSettings = !isVideoSettings && ACCOUNT_SETTINGS_REGEX.test(text) && text.length < 900;
        if (isVideoSettings || isAccountSettings) {
          panel.classList.add('ytp-android-settings-host');
          injectShieldActionsIntoSheet(panel, isVideoSettings);
        }
      }
    });

    // Also inject into YouTube mobile Settings page (/account or ytm-settings)
    const settingsPage = document.querySelector('ytm-settings, ytm-account-settings-renderer');
    if (settingsPage) {
      injectShieldActionsIntoSheet(settingsPage, false);
    }

    // Fallback for m.youtube.com settings dialog with <select> dropdown for playback speed
    const selects = document.querySelectorAll('select.select, select[aria-label*="speed" i], select[aria-label*="tốc độ" i]');
    selects.forEach((sel) => {
      const opts = Array.from(sel.options || []).map((o) => o.value || o.textContent);
      const isSpeedSelect = opts.some((v) => /0[.,]25/.test(v)) && opts.some((v) => /1[.,]5/.test(v));
      if (!isSpeedSelect) return;

      const parent = sel.parentElement;
      if (!parent) return;
      sel.classList.add('ytp-android-hidden');
      if (!parent.querySelector('.ytp-android-speed-widget')) {
        parent.appendChild(buildUnifiedSpeedWidget());
      }
    });

    updateInjectedSpeedUi();
  }

  // =========================================================
  // 6b. In-Video Native Speed Button + Translucent Speed Modal
  // =========================================================
  let overlayHideTimer = null;
  let speedModalOpen = false;
  const hookedPlayerContainers = new WeakSet();

  function openInVideoSpeedModal() {
    closeInVideoSpeedModal();
    speedModalOpen = true;

    const backdrop = document.createElement('div');
    backdrop.id = 'ytp-android-speed-modal';
    backdrop.className = 'ytp-android-speed-modal';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeInVideoSpeedModal();
    });

    const card = document.createElement('div');
    card.className = 'ytp-android-speed-card';
    card.addEventListener('click', (e) => e.stopPropagation());

    const topBar = document.createElement('div');
    topBar.className = 'ytp-android-speed-card-top';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ytp-android-speed-close';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', closeInVideoSpeedModal);

    topBar.appendChild(closeBtn);
    card.appendChild(topBar);
    card.appendChild(buildUnifiedSpeedWidget());

    const footer = document.createElement('div');
    footer.className = 'ytp-android-speed-footer';

    const makeFootBtn = (txt, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ytp-android-foot-btn';
      b.textContent = txt;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeInVideoSpeedModal();
        fn();
      });
      return b;
    };

    footer.appendChild(makeFootBtn('⌄ Thu nhỏ', () => {
      if (window.AndroidBridge?.enterMiniplayer) window.AndroidBridge.enterMiniplayer(false);
    }));
    footer.appendChild(makeFootBtn('⧉ PiP', () => {
      if (window.AndroidBridge?.enterSystemPip) window.AndroidBridge.enterSystemPip();
    }));
    footer.appendChild(makeFootBtn('🛡 Cài đặt', () => {
      if (window.AndroidBridge?.openNativeSettings) window.AndroidBridge.openNativeSettings();
    }));

    card.appendChild(footer);
    backdrop.appendChild(card);

    // Mount inside fullscreen player if active so it works in fullscreen landscape too
    const mountParent = document.fullscreenElement || document.body || document.documentElement;
    mountParent.appendChild(backdrop);
    updateInjectedSpeedUi();
  }

  function closeInVideoSpeedModal() {
    speedModalOpen = false;
    const modal = document.getElementById('ytp-android-speed-modal');
    if (modal) modal.remove();
  }

  function showInVideoOverlayTemporarily() {
    const bar = document.getElementById('ytp-android-video-bar');
    if (!bar) return;
    bar.classList.add('is-visible');
    if (overlayHideTimer) clearTimeout(overlayHideTimer);
    overlayHideTimer = setTimeout(() => {
      if (!speedModalOpen) {
        bar.classList.remove('is-visible');
      }
    }, 3500);
  }

  // Embed both Minimize (⌄) and Speed (1x..4x) controls directly onto the video player (auto-hides while watching!)
  function injectMiniplayerButton() {
    const isWatch = window.location.pathname === '/watch' || window.location.href.includes('/watch?') || window.location.pathname.startsWith('/shorts/');
    const existingBar = document.getElementById('ytp-android-video-bar');
    const existingInlineSpeed = document.getElementById('ytp-android-inline-speed-btn');

    if (!isWatch || document.documentElement.classList.contains('ytp-android-video-only')) {
      if (existingBar) existingBar.remove();
      if (existingInlineSpeed) existingInlineSpeed.remove();
      closeInVideoSpeedModal();
      return;
    }

    // 1. If native mobile player top controls bar exists, inject speed button right next to ⚙ inside it!
    const nativeTopControls =
      document.querySelector('#player-control-overlay .player-controls-top') ||
      document.querySelector('.player-controls-top') ||
      document.querySelector('#movie_player .ytp-chrome-top-buttons');

    if (nativeTopControls) {
      if (!nativeTopControls.querySelector('#ytp-android-mini-btn') && !window.location.pathname.startsWith('/shorts/')) {
        const miniBtn = document.createElement('button');
        miniBtn.id = 'ytp-android-mini-btn';
        miniBtn.type = 'button';
        miniBtn.className = 'ytp-android-mini-btn';
        miniBtn.setAttribute('aria-label', 'Thu nhỏ video để tìm kiếm');
        miniBtn.textContent = '⌄';
        miniBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (window.AndroidBridge?.enterMiniplayer) window.AndroidBridge.enterMiniplayer(false);
        });
        nativeTopControls.insertBefore(miniBtn, nativeTopControls.firstChild);
      }

      if (!nativeTopControls.querySelector('#ytp-android-inline-speed-btn')) {
        const speedBtn = document.createElement('button');
        speedBtn.id = 'ytp-android-inline-speed-btn';
        speedBtn.type = 'button';
        speedBtn.className = 'ytp-android-video-speed-btn';
        speedBtn.setAttribute('aria-label', 'Tốc độ phát video');
        speedBtn.textContent = formatSpeed(config.speed);
        speedBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          openInVideoSpeedModal();
        });
        nativeTopControls.appendChild(speedBtn);
      }
      if (existingBar) existingBar.remove();
      updateInjectedSpeedUi();
      return;
    }

    // 2. Universal fallback: attach auto-hiding in-video overlay directly inside #player-container-id / #movie_player
    const playerHost =
      document.getElementById('player-container-id') ||
      document.getElementById('movie_player') ||
      getActiveVideo()?.parentElement;
    if (!playerHost) return;

    if (!hookedPlayerContainers.has(playerHost)) {
      hookedPlayerContainers.add(playerHost);
      playerHost.addEventListener('touchstart', showInVideoOverlayTemporarily, { passive: true });
      playerHost.addEventListener('click', showInVideoOverlayTemporarily, true);
    }

    if (!playerHost.querySelector('#ytp-android-video-bar')) {
      const bar = document.createElement('div');
      bar.id = 'ytp-android-video-bar';
      bar.className = 'ytp-android-video-bar is-visible';

      if (!window.location.pathname.startsWith('/shorts/')) {
        const miniBtn = document.createElement('button');
        miniBtn.type = 'button';
        miniBtn.className = 'ytp-android-mini-btn';
        miniBtn.setAttribute('aria-label', 'Thu nhỏ video để tìm kiếm');
        miniBtn.textContent = '⌄';
        miniBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (window.AndroidBridge?.enterMiniplayer) window.AndroidBridge.enterMiniplayer(false);
        });
        bar.appendChild(miniBtn);
      }

      const spacer = document.createElement('span');
      spacer.className = 'ytp-android-bar-spacer';
      bar.appendChild(spacer);

      const speedBtn = document.createElement('button');
      speedBtn.type = 'button';
      speedBtn.className = 'ytp-android-video-speed-btn';
      speedBtn.setAttribute('aria-label', 'Tốc độ phát video');
      speedBtn.textContent = formatSpeed(config.speed);
      speedBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        openInVideoSpeedModal();
      });
      bar.appendChild(speedBtn);

      playerHost.appendChild(bar);
      showInVideoOverlayTemporarily();
    }
    updateInjectedSpeedUi();
  }

  // Trigger quick check when user taps player Settings gear, menu items, OR Search icon while watching
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;

    // Tapping Search icon in topbar while watching a video minimizes video to bottom miniplayer instead of stopping it!
    const searchBtn = t.closest('ytm-mobile-topbar-renderer button[aria-label*="Tìm kiếm" i], ytm-mobile-topbar-renderer button[aria-label*="Search" i], .topbar-menu-button-avatar-button[aria-label*="Search" i]');
    if (searchBtn && window.location.href.includes('/watch?') && !document.documentElement.classList.contains('ytp-android-video-only')) {
      const video = getActiveVideo();
      if (video && !video.paused && window.AndroidBridge?.enterMiniplayer) {
        e.preventDefault();
        e.stopPropagation();
        window.AndroidBridge.enterMiniplayer(true);
        return;
      }
    }

    if (
      t.closest('.player-settings-icon, .ytp-settings-button, .ytp-settings-menu, yt-sheet-view-model, bottom-sheet-container, ytm-bottom-sheet-renderer, ytm-dialog-layout, ytm-dialog-renderer, ytm-menu-item, yt-list-item-view-model, ytm-mobile-topbar-renderer')
    ) {
      setTimeout(enhancePlayerSettingsSpeedMenu, 60);
      setTimeout(enhancePlayerSettingsSpeedMenu, 220);
      setTimeout(enhancePlayerSettingsSpeedMenu, 450);
    }
  }, true);

  // =========================================================
  // 7. Cosmetic CSS & Deduplicated Mobile YouTube Premium Logo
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
    // Prefer ONLY ytm-home-logo; fall back to .mobile-topbar-header-endpoint ONLY if it has no ytm-home-logo inside!
    const homeLogos = Array.from(document.querySelectorAll('ytm-home-logo'));
    const fallbackEndpoints = Array.from(document.querySelectorAll('.mobile-topbar-header-endpoint')).filter(
      (ep) => !ep.querySelector('ytm-home-logo') && !ep.closest('ytm-home-logo')
    );
    const hosts = homeLogos.length > 0 ? homeLogos : fallbackEndpoints;
    const targets = hosts.map((host) => host.querySelector('a') || host);

    // Clean up any stray duplicate logos outside our chosen targets
    document.querySelectorAll('.ytp-android-custom-logo').forEach((el) => {
      if (!targets.includes(el.parentElement)) el.remove();
    });

    const wordColor = detectDarkBg() ? '#FFFFFF' : '#212121';
    targets.forEach((target) => {
      const existing = target.querySelector(':scope > .ytp-android-custom-logo');
      const nativeChildren = Array.from(target.children || []).filter(
        (ch) => !ch.classList.contains('ytp-android-custom-logo')
      );

      if (!config.logoEnabled) {
        nativeChildren.forEach((el) => el.classList.remove('ytp-android-hidden'));
        if (existing) existing.remove();
        return;
      }

      nativeChildren.forEach((el) => el.classList.add('ytp-android-hidden'));
      const key = `${config.logoText}|${wordColor}`;
      if (existing && existing.dataset.key === key) return;
      if (existing) existing.remove();

      const span = document.createElement('span');
      span.className = 'ytp-android-custom-logo';
      span.dataset.key = key;
      span.appendChild(buildLogoSvg(config.logoText, wordColor));
      target.appendChild(span);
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
      'html:not([data-ytp-adblock="off"]) ytm-open-app-button,',
      'html:not([data-ytp-adblock="off"]) ytm-app-banner-renderer,',
      'html:not([data-ytp-adblock="off"]) ytm-upsell-dialog-renderer,',
      'html:not([data-ytp-adblock="off"]) .open-app-button,',
      'html:not([data-ytp-adblock="off"]) ytd-ad-slot-renderer,',
      'html:not([data-ytp-adblock="off"]) ytd-mealbar-promo-renderer,',
      'html:not([data-ytp-adblock="off"]) ytd-enforcement-message-view-model,',
      'html:not([data-ytp-adblock="off"]) .ytp-ad-overlay-container,',
      'html:not([data-ytp-adblock="off"]) #player-ads,',
      'html:not([data-ytp-adblock="off"]) #masthead-ad { display: none !important; }',
      '.ytp-android-hidden { display: none !important; }',
      '.ytp-android-custom-logo { display: inline-flex; align-items: center; height: 20px; padding-left: 4px; }',
      '.ytp-android-logo-svg { display: block; height: 20px; overflow: visible; flex-shrink: 0; }',
      '.ytp-android-speed-widget { padding: 14px 16px 18px 16px; display: flex; flex-direction: column; gap: 12px; color: #ffffff; font-family: Roboto, Arial, sans-serif; box-sizing: border-box; }',
      '.ytp-android-speed-title { font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.72); text-align: center; text-transform: uppercase; letter-spacing: 0.04em; }',
      '.ytp-android-speed-readout { text-align: center; font-size: 22px; font-weight: 700; color: #ffffff; line-height: 1.2; }',
      '.ytp-android-speed-row { display: flex; align-items: center; gap: 12px; }',
      '.ytp-android-circle-btn { width: 36px; height: 36px; border-radius: 50%; border: none; background: rgba(255,255,255,0.16); color: #ffffff; font-size: 20px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
      '.ytp-android-range { -webkit-appearance: none; appearance: none; flex: 1; height: 5px; border-radius: 999px; background: linear-gradient(to right, #ffffff 0%, #ffffff var(--ytp-pct, 20%), rgba(255,255,255,0.28) var(--ytp-pct, 20%), rgba(255,255,255,0.28) 100%); outline: none; }',
      '.ytp-android-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 18px; height: 18px; border-radius: 50%; background: #ffffff; }',
      '.ytp-android-chips { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }',
      '.ytp-android-chip { height: 34px; border-radius: 999px; border: none; background: rgba(255,255,255,0.14); color: #f1f1f1; font-size: 13px; font-weight: 600; }',
      '.ytp-android-chip.is-active { background: #ffffff; color: #0f0f0f; }',
      '.ytp-android-sheet-actions { border-top: 1px solid rgba(255,255,255,0.12); margin-top: 6px; padding: 6px 0; display: flex; flex-direction: column; }',
      '.ytp-android-menu-row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 11px 16px; background: transparent; border: none; color: #f1f1f1; text-align: left; font-family: Roboto, Arial, sans-serif; }',
      '.ytp-android-menu-row:active { background: rgba(255,255,255,0.1); }',
      '.ytp-android-menu-icon { width: 24px; text-align: center; font-size: 18px; line-height: 1; flex-shrink: 0; }',
      '.ytp-android-menu-text { display: flex; flex-direction: column; gap: 2px; }',
      '.ytp-android-menu-title { font-size: 14px; font-weight: 600; color: #ffffff; }',
      '.ytp-android-menu-sub { font-size: 11px; color: #aaaaaa; }',
      '.ytp-android-mini-btn { width: 38px; height: 38px; border-radius: 50%; border: none; background: rgba(0,0,0,0.45); color: #ffffff; font-size: 24px; line-height: 1; display: inline-flex; align-items: center; justify-content: center; margin-right: 6px; padding-bottom: 6px; pointer-events: auto; }',
      '.ytp-android-video-speed-btn { height: 30px; min-width: 44px; padding: 0 11px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.28); background: rgba(15,15,15,0.68); color: #ffffff; font-family: Roboto, Arial, sans-serif; font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; margin: 4px 6px; pointer-events: auto; }',
      '.ytp-android-video-speed-btn.is-fast { background: rgba(255,0,0,0.88); border-color: rgba(255,255,255,0.45); }',
      '.ytp-android-video-bar { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; align-items: center; z-index: 9990; pointer-events: none; opacity: 0; transition: opacity 0.2s ease; }',
      '.ytp-android-video-bar.is-visible { opacity: 1; }',
      '.ytp-android-video-bar:not(.is-visible) button { pointer-events: none; }',
      '.ytp-android-bar-spacer { flex: 1; }',
      '.ytp-android-speed-modal { position: fixed; inset: 0; background: rgba(0,0,0,0.58); z-index: 2147483646; display: flex; align-items: flex-end; justify-content: center; padding: 12px; box-sizing: border-box; }',
      '.ytp-android-speed-card { width: 100%; max-width: 420px; border-radius: 18px; background: rgba(24,24,24,0.96); border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 12px 32px rgba(0,0,0,0.6); overflow: hidden; }',
      '.ytp-android-speed-card-top { display: flex; justify-content: flex-end; padding: 8px 10px 0 10px; }',
      '.ytp-android-speed-close { width: 30px; height: 30px; border-radius: 50%; border: none; background: rgba(255,255,255,0.12); color: #ffffff; font-size: 14px; font-weight: 700; }',
      '.ytp-android-speed-footer { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 0 16px 16px 16px; }',
      '.ytp-android-foot-btn { height: 34px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.08); color: #f1f1f1; font-size: 12px; font-weight: 600; }',
      'html.ytp-android-video-only, html.ytp-android-video-only body { overflow: hidden !important; background: #000000 !important; }',
      'html.ytp-android-video-only ytm-mobile-topbar-renderer, html.ytp-android-video-only ytd-masthead, html.ytp-android-video-only ytm-watch-metadata, html.ytp-android-video-only ytm-item-section-renderer, html.ytp-android-video-only ytm-pivot-bar-renderer, html.ytp-android-video-only #player-control-overlay, html.ytp-android-video-only .player-controls-overlay, html.ytp-android-video-only .ytp-chrome-top, html.ytp-android-video-only .ytp-chrome-bottom, html.ytp-android-video-only .ytp-android-mini-btn, html.ytp-android-video-only .ytp-android-video-bar, html.ytp-android-video-only .ytp-android-video-speed-btn { display: none !important; }',
      'html.ytp-android-video-only #player-container-id, html.ytp-android-video-only #movie_player, html.ytp-android-video-only .html5-video-player, html.ytp-android-video-only .html5-video-container { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-width: 100vw !important; max-height: 100vh !important; margin: 0 !important; padding: 0 !important; z-index: 2147483647 !important; background: #000000 !important; }',
      'html.ytp-android-video-only video { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; object-fit: contain !important; background: #000000 !important; }'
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
    dismissOpenAppPrompts();
    applyMobileLogo();
    injectMiniplayerButton();
    enhancePlayerSettingsSpeedMenu();
  }

  window.__ytpAndroidSetVideoOnlyMode = function (enabled) {
    const root = document.documentElement;
    if (root) {
      root.classList.toggle('ytp-android-video-only', Boolean(enabled));
    }
    injectMiniplayerButton();
  };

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
      }, 280);
    });
    obs.observe(document.documentElement || document, { childList: true, subtree: true });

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
