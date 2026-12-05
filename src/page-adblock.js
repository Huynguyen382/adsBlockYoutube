(function () {
  'use strict';

  const AD_KEYS = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
    'adBreakParams',
    'adSafetyReason'
  ];

  const AD_RENDERER_KEYS = new Set([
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

  const FEED_ARRAY_KEYS = new Set([
    'contents',
    'items',
    'results',
    'continuationItems',
    'engagementPanels'
  ]);

  // Huge media/metadata subtrees that never contain ad slots — skipping them avoids GC/CPU stutters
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

  const AD_TEXT_FAST_REGEX = /adPlacements|playerAds|adSlots|adSlotRenderer|adClientParams|promotedSparkles|adBreakHeartbeatParams|adBreakParams|mealbarPromoRenderer|primetimePromoRenderer|displayAdRenderer|videoMastheadAdV3Renderer|inFeedAdLayoutRenderer|engagement-panel-ads/;

  function isPlainObject(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
  }

  function hasAdRenderer(item) {
    if (!isPlainObject(item)) return false;
    for (const key of Object.keys(item)) {
      if (AD_RENDERER_KEYS.has(key)) return true;
    }
    if (isPlainObject(item.richItemRenderer) && isPlainObject(item.richItemRenderer.content)) {
      for (const key of Object.keys(item.richItemRenderer.content)) {
        if (AD_RENDERER_KEYS.has(key)) return true;
      }
    }
    if (item.engagementPanelSectionListRenderer?.panelIdentifier === 'engagement-panel-ads') {
      return true;
    }
    return false;
  }

  function isShortsAdEntry(item) {
    return Boolean(
      item &&
      typeof item === 'object' &&
      item.command &&
      item.command.reelWatchEndpoint &&
      item.command.reelWatchEndpoint.adClientParams &&
      item.command.reelWatchEndpoint.adClientParams.isAd
    );
  }

  function pruneYouTubeData(root) {
    let removedCount = 0;
    if (!root || typeof root !== 'object') {
      return { obj: root, removedCount: 0 };
    }

    const visited = new WeakSet();

    function stripAdKeysFrom(target) {
      for (let i = 0; i < AD_KEYS.length; i++) {
        const key = AD_KEYS[i];
        if (key in target) {
          delete target[key];
          removedCount++;
        }
      }
    }

    function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (visited.has(node)) return;
      visited.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          const item = node[i];
          if (item && typeof item === 'object') {
            if (isPlainObject(item.playerResponse)) {
              stripAdKeysFrom(item.playerResponse);
            }
            walk(item);
          }
        }
        return;
      }

      stripAdKeysFrom(node);

      if (isPlainObject(node.playerResponse)) {
        stripAdKeysFrom(node.playerResponse);
      }

      const prefetchPlayerResp = node.endpoint?.watchEndpoint?.unserializedPrefetchData?.playerResponse;
      if (isPlainObject(prefetchPlayerResp)) {
        stripAdKeysFrom(prefetchPlayerResp);
      }

      if (typeof node.player_response === 'string' && AD_TEXT_FAST_REGEX.test(node.player_response)) {
        try {
          const parsedPlayerResp = JSON.parse(node.player_response);
          const { obj: cleanedObj, removedCount: innerRemoved } = pruneYouTubeData(parsedPlayerResp);
          if (innerRemoved > 0) {
            node.player_response = JSON.stringify(cleanedObj);
            removedCount += innerRemoved;
          }
        } catch (err) {
          // Ignore malformed player_response string
        }
      }

      if (Array.isArray(node.entries)) {
        const beforeLen = node.entries.length;
        const filtered = node.entries.filter((entry) => !isShortsAdEntry(entry));
        if (filtered.length !== beforeLen) {
          node.entries = filtered;
          removedCount += beforeLen - filtered.length;
        }
      }

      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const prop = keys[i];
        if (SKIP_SUBTREE_KEYS.has(prop)) continue;

        const child = node[prop];
        if (!child || typeof child !== 'object') continue;

        if (FEED_ARRAY_KEYS.has(prop) && Array.isArray(child)) {
          const beforeLen = child.length;
          const filtered = child.filter((entry) => !hasAdRenderer(entry));
          if (filtered.length !== beforeLen) {
            node[prop] = filtered;
            removedCount += beforeLen - filtered.length;
            walk(filtered);
            continue;
          }
        }

        walk(child);
      }
    }

    walk(root);
    return { obj: root, removedCount };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { pruneYouTubeData, SKIP_SUBTREE_KEYS };
  }

  if (typeof window === 'undefined') {
    return;
  }

  const CFG_KEY = '__ytp_ext_cfg';
  const API_URL_REGEX = /(?:\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/reel_watch_sequence|navigation\/resolve_url)|\/watch\?|\/playlist\?)/;

  let config = {
    adblockEnabled: true,
    hideAntiAdblock: true
  };

  try {
    const raw = window.localStorage?.getItem(CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        config.adblockEnabled = parsed.adblockEnabled !== false;
        config.hideAntiAdblock = parsed.hideAntiAdblock !== false;
      }
    }
  } catch (err) {
    // Ignore storage access restrictions
  }

  window.addEventListener('ytp-ext-config-update', (event) => {
    const detail = event && event.detail;
    if (!detail || typeof detail !== 'object') return;
    if (typeof detail.adblockEnabled === 'boolean') {
      config.adblockEnabled = detail.adblockEnabled;
    }
    if (typeof detail.hideAntiAdblock === 'boolean') {
      config.hideAntiAdblock = detail.hideAntiAdblock;
    }
  });

  let pendingBlockedCount = 0;
  let notifyTimer = null;

  function notifyBlocked(count = 1) {
    if (!count || count <= 0) return;
    pendingBlockedCount += count;
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      const batch = pendingBlockedCount;
      pendingBlockedCount = 0;
      notifyTimer = null;
      try {
        window.dispatchEvent(new CustomEvent('ytp-ext-ad-blocked', { detail: { count: batch } }));
      } catch (err) {
        // Ignore event errors
      }
    }, 300);
  }

  function pruneAndReport(data) {
    if (!config.adblockEnabled || !data || typeof data !== 'object') return data;
    const { obj, removedCount } = pruneYouTubeData(data);
    if (removedCount > 0) {
      notifyBlocked(removedCount);
    }
    return obj;
  }

  // Detect native paid Premium account before altering globals
  let nativePremiumDetected = false;
  function checkNativePremium(data) {
    try {
      const iconType = data?.topbar?.desktopTopbarRenderer?.logo?.topbarLogoRenderer?.iconImage?.iconType;
      if (iconType === 'YOUTUBE_PREMIUM_LOGO') {
        nativePremiumDetected = true;
      }
      const mastheadAttr = document.getElementById('masthead')?.getAttribute('logo-type');
      if (mastheadAttr === 'YOUTUBE_PREMIUM_LOGO') {
        nativePremiumDetected = true;
      }
    } catch (err) {
      // Ignore
    }
    return nativePremiumDetected;
  }

  // 1. Trap global initial response objects
  function trapGlobalObject(name, onSetExtra) {
    try {
      const desc = Object.getOwnPropertyDescriptor(window, name);
      if (desc && !desc.configurable) return;
      let internalVal = window[name];
      if (internalVal && typeof internalVal === 'object') {
        if (onSetExtra) onSetExtra(internalVal);
        pruneAndReport(internalVal);
      }
      Object.defineProperty(window, name, {
        configurable: true,
        enumerable: true,
        get() {
          return internalVal;
        },
        set(newVal) {
          if (newVal && typeof newVal === 'object') {
            if (onSetExtra) onSetExtra(newVal);
            pruneAndReport(newVal);
          }
          internalVal = newVal;
        }
      });
    } catch (err) {
      // Ignore if already locked
    }
  }

  trapGlobalObject('ytInitialPlayerResponse');
  trapGlobalObject('playerResponse');
  trapGlobalObject('ytInitialData', checkNativePremium);

  // 2. Wrap JSON.parse with fast string gate
  const origJSONParse = JSON.parse;
  function wrappedJSONParse(text, reviver) {
    const result = origJSONParse.call(this, text, reviver);
    if (
      config.adblockEnabled &&
      typeof text === 'string' &&
      text.length > 32 &&
      AD_TEXT_FAST_REGEX.test(text) &&
      result &&
      typeof result === 'object'
    ) {
      pruneAndReport(result);
    }
    return result;
  }

  try {
    Object.defineProperty(JSON, 'parse', {
      value: wrappedJSONParse,
      writable: true,
      configurable: true
    });
  } catch (err) {
    JSON.parse = wrappedJSONParse;
  }

  // 3. Anti-adblock & stall recovery state (modeled on Brave/uAssets quick-fixes)
  const fallbackModes = ['channel', 'oaeb', 'eafg'];
  let activeFallbackMode = '';
  let originalUserAgent = null;
  let stallSignalDetected = false;
  const recoveryAttemptsByVideo = new Map();

  function getOriginalUA() {
    if (!originalUserAgent) {
      originalUserAgent = window.ytcfg?.data_?.INNERTUBE_CONTEXT?.client?.userAgent || '';
    }
    return originalUserAgent;
  }

  function setClientUserAgentTag(tag) {
    try {
      const client = window.ytcfg?.data_?.INNERTUBE_CONTEXT?.client;
      if (!client) return;
      const baseUA = getOriginalUA();
      if (!baseUA) return;
      if (tag) {
        const match = baseUA.match(/Mozilla\/5\.0 \([^)]+/);
        client.userAgent = match ? baseUA.replace(match[0], `${match[0]}; ${tag}`) : baseUA;
      } else {
        client.userAgent = baseUA;
      }
      activeFallbackMode = tag || '';
    } catch (err) {
      // Ignore
    }
  }

  // 4. Outbound JSON.stringify hook (non-mutating shallow clone)
  const origJSONStringify = JSON.stringify;
  function wrappedJSONStringify(value, replacer, space) {
    if (config.adblockEnabled && config.hideAntiAdblock && value && typeof value === 'object') {
      try {
        const ua = value?.context?.client?.userAgent || '';
        const mode = activeFallbackMode || (
          ua.includes('channel') ? 'channel' :
          ua.includes('oaeb') ? 'oaeb' :
          ua.includes('eafg') ? 'eafg' : ''
        );

        if (value.createCommentParams && value.context?.client?.userAgent) {
          const clone = {
            ...value,
            context: {
              ...value.context,
              client: {
                ...value.context.client,
                userAgent: value.context.client.userAgent.replace(/; (channel|oaeb|eafg|yaf4)\b/g, '')
              }
            }
          };
          return origJSONStringify.call(this, clone, replacer, space);
        }

        if (mode && (value.attestationRequest || value.serializedThirdPartyEmbedConfig)) {
          const modified = { ...value };
          if (mode === 'channel' && modified.context?.client) {
            const clientName = modified.context.client.clientName;
            if (clientName === 'WEB' || clientName === 'WEB_EMBEDDED_PLAYER') {
              modified.context = {
                ...modified.context,
                client: {
                  ...modified.context.client,
                  clientScreen: 'CHANNEL'
                }
              };
            }
          } else if (mode === 'oaeb') {
            modified.params = 'oAEBogYBLg';
          } else if (mode === 'eafg') {
            modified.params = 'eAFgAQ';
          }

          const contentCtx = modified.playbackContext?.contentPlaybackContext;
          if (contentCtx && typeof contentCtx.referer === 'string' && !contentCtx.referer.endsWith('#reloadxhr')) {
            modified.playbackContext = {
              ...modified.playbackContext,
              contentPlaybackContext: {
                ...contentCtx,
                referer: `${contentCtx.referer}#reloadxhr`
              }
            };
          }
          return origJSONStringify.call(this, modified, replacer, space);
        }
      } catch (err) {
        // Fallback to original stringify
      }
    }
    return origJSONStringify.call(this, value, replacer, space);
  }

  try {
    Object.defineProperty(JSON, 'stringify', {
      value: wrappedJSONStringify,
      writable: true,
      configurable: true
    });
  } catch (err) {
    JSON.stringify = wrappedJSONStringify;
  }

  // 5. Zero-allocation Promise.prototype.then hook (WeakMap-cached) to neutralize onAbnormalityDetected
  const fnToString = Function.prototype.toString;
  const abnormalityFnCache = new WeakMap();
  const noopFn = function () {};

  function isAbnormalityFn(fn) {
    const cached = abnormalityFnCache.get(fn);
    if (cached !== undefined) return cached;
    let isMatch = false;
    try {
      isMatch = fnToString.call(fn).includes('onAbnormalityDetected');
    } catch (err) {
      isMatch = false;
    }
    abnormalityFnCache.set(fn, isMatch);
    return isMatch;
  }

  try {
    const origPromiseThen = window.Promise.prototype.then;
    window.Promise.prototype.then = new Proxy(origPromiseThen, {
      apply(target, thisArg, args) {
        if (config.adblockEnabled && config.hideAntiAdblock && typeof args[0] === 'function') {
          if (isAbnormalityFn(args[0])) {
            args[0] = noopFn;
          }
        }
        return Reflect.apply(target, thisArg, args);
      }
    });
  } catch (err) {
    // Ignore
  }

  // 5b. Accelerate YouTube's artificial 17s anti-adblock stall timer (uAssets nano-stb rule)
  const nativeTimerFnCache = new WeakMap();
  function isNativeCodeFn(fn) {
    const cached = nativeTimerFnCache.get(fn);
    if (cached !== undefined) return cached;
    let isNative = false;
    try {
      isNative = fnToString.call(fn).includes('[native code]');
    } catch (err) {
      isNative = false;
    }
    nativeTimerFnCache.set(fn, isNative);
    return isNative;
  }

  try {
    const origSetTimeout = window.setTimeout;
    window.setTimeout = function (handler, delay) {
      if (
        config.adblockEnabled &&
        config.hideAntiAdblock &&
        typeof delay === 'number' &&
        delay >= 16500 &&
        delay <= 17500 &&
        typeof handler === 'function' &&
        isNativeCodeFn(handler)
      ) {
        const nextArgs = Array.prototype.slice.call(arguments);
        nextArgs[1] = 17;
        return origSetTimeout.apply(this, nextArgs);
      }
      return origSetTimeout.apply(this, arguments);
    };
  } catch (err) {
    // Ignore
  }

  // 5c. Lightweight stall signal hook (from Brave/uAssets quick-fixes)
  try {
    const origMapHas = window.Map.prototype.has;
    window.Map.prototype.has = new Proxy(origMapHas, {
      apply(target, thisArg, args) {
        if (config.adblockEnabled && config.hideAntiAdblock && args[0] === 'onSnackbarMessage' && !stallSignalDetected) {
          stallSignalDetected = true;
          schedulePlayerCheckImmediate();
        }
        return Reflect.apply(target, thisArg, args);
      }
    });
  } catch (err) {
    // Ignore
  }

  // 6. Zero-copy lazy window.fetch pruning (avoids double JSON parse+stringify spikes!)
  const origFetch = window.fetch.bind(window);

  function extractUrl(input) {
    if (typeof input === 'string') return input;
    if (typeof URL !== 'undefined' && input instanceof URL) return input.href;
    if (input && typeof input.url === 'string') return input.url;
    return '';
  }

  function sanitizeResponseText(text) {
    if (!text || !AD_TEXT_FAST_REGEX.test(text)) {
      return { text, changed: false };
    }
    try {
      const parsed = origJSONParse(text);
      const { obj, removedCount } = pruneYouTubeData(parsed);
      if (removedCount > 0) {
        notifyBlocked(removedCount);
        return { text: origJSONStringify(obj), changed: true };
      }
      return { text, changed: false };
    } catch (err) {
      const replaced = text
        .replace(/"adPlacements"/g, '"no_ads"')
        .replace(/"adSlots"/g, '"no_ads"')
        .replace(/"playerAds"/g, '"no_player_ads"');
      if (replaced !== text) {
        notifyBlocked(1);
        return { text: replaced, changed: true };
      }
      return { text, changed: false };
    }
  }

  function wrapResponseLazily(response) {
    const origJson = typeof response.json === 'function' ? response.json.bind(response) : null;
    const origText = typeof response.text === 'function' ? response.text.bind(response) : null;
    const origClone = typeof response.clone === 'function' ? response.clone.bind(response) : null;

    if (origJson) {
      try {
        Object.defineProperty(response, 'json', {
          configurable: true,
          value: async function () {
            const data = await origJson();
            return config.adblockEnabled ? pruneAndReport(data) : data;
          }
        });
      } catch (err) {
        // Fallback if non-configurable
      }
    }

    if (origText) {
      try {
        Object.defineProperty(response, 'text', {
          configurable: true,
          value: async function () {
            const raw = await origText();
            if (!config.adblockEnabled) return raw;
            return sanitizeResponseText(raw).text;
          }
        });
      } catch (err) {
        // Fallback if non-configurable
      }
    }

    if (origClone) {
      try {
        Object.defineProperty(response, 'clone', {
          configurable: true,
          value: function () {
            return wrapResponseLazily(origClone());
          }
        });
      } catch (err) {
        // Ignore
      }
    }

    return response;
  }

  async function wrappedFetch(input, init) {
    const response = await origFetch(input, init);
    if (!config.adblockEnabled) return response;

    const url = extractUrl(input) || response.url || '';
    if (!API_URL_REGEX.test(url)) return response;

    try {
      const contentType = response.headers?.get?.('content-type') || '';
      if (contentType && !contentType.includes('json') && !contentType.includes('text')) {
        return response;
      }
      return wrapResponseLazily(response);
    } catch (err) {
      return response;
    }
  }

  try {
    Object.defineProperty(window, 'fetch', {
      value: wrappedFetch,
      writable: true,
      configurable: true
    });
  } catch (err) {
    window.fetch = wrappedFetch;
  }

  // 7. Wrap XMLHttpRequest
  const xhrMeta = new WeakMap();
  const origXHROpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    xhrMeta.set(this, { url: String(url || ''), prunedText: null, prunedJson: undefined });
    return origXHROpen.apply(this, arguments);
  };

  const origResponseTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
  const origResponseDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');

  if (origResponseTextDesc && origResponseTextDesc.get) {
    Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
      configurable: true,
      get() {
        const raw = origResponseTextDesc.get.call(this);
        const meta = xhrMeta.get(this);
        if (!config.adblockEnabled || !meta || !API_URL_REGEX.test(meta.url) || this.readyState !== 4) {
          return raw;
        }
        if (meta.prunedText !== null) return meta.prunedText;
        const { text } = sanitizeResponseText(raw);
        meta.prunedText = text;
        return text;
      }
    });
  }

  if (origResponseDesc && origResponseDesc.get) {
    Object.defineProperty(XMLHttpRequest.prototype, 'response', {
      configurable: true,
      get() {
        const raw = origResponseDesc.get.call(this);
        const meta = xhrMeta.get(this);
        if (!config.adblockEnabled || !meta || !API_URL_REGEX.test(meta.url) || this.readyState !== 4) {
          return raw;
        }
        if (meta.prunedJson !== undefined) return meta.prunedJson;

        if (typeof raw === 'string') {
          const { text } = sanitizeResponseText(raw);
          meta.prunedJson = text;
          return text;
        }
        if (raw && typeof raw === 'object' && this.responseType === 'json') {
          pruneAndReport(raw);
          meta.prunedJson = raw;
          return raw;
        }
        return raw;
      }
    });
  }

  // 8. Prevent DOM iframe bypass via contentWindow/contentDocument getters
  // (avoids wrapping Node.prototype.appendChild, which causes Chrome to attribute YouTube's sandboxed about:blank warnings to this script)
  function patchIframeWin(win, iframeEl) {
    if (!win) return;
    try {
      if (iframeEl && typeof iframeEl.hasAttribute === 'function' && iframeEl.hasAttribute('sandbox')) {
        const sb = iframeEl.getAttribute('sandbox') || '';
        if (!sb.includes('allow-same-origin') || !sb.includes('allow-scripts')) {
          return;
        }
      }
      if (win.fetch && win.fetch !== wrappedFetch) {
        win.fetch = wrappedFetch;
      }
      if (win.JSON && win.JSON.parse !== wrappedJSONParse) {
        win.JSON.parse = wrappedJSONParse;
      }
      if (win.JSON && win.JSON.stringify !== wrappedJSONStringify) {
        win.JSON.stringify = wrappedJSONStringify;
      }
    } catch (err) {
      // Cross-origin or opaque sandboxed iframe; ignore safely
    }
  }

  if (typeof HTMLIFrameElement !== 'undefined' && HTMLIFrameElement.prototype) {
    try {
      const cwDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
      if (cwDesc && typeof cwDesc.get === 'function' && cwDesc.configurable) {
        const origContentWindowGet = cwDesc.get;
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
          configurable: true,
          enumerable: cwDesc.enumerable,
          get() {
            const win = origContentWindowGet.call(this);
            if (config.adblockEnabled && win) {
              patchIframeWin(win, this);
            }
            return win;
          }
        });

        const cdDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentDocument');
        if (cdDesc && typeof cdDesc.get === 'function' && cdDesc.configurable) {
          const origContentDocumentGet = cdDesc.get;
          Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', {
            configurable: true,
            enumerable: cdDesc.enumerable,
            get() {
              if (config.adblockEnabled) {
                const win = origContentWindowGet.call(this);
                if (win) patchIframeWin(win, this);
              }
              return origContentDocumentGet.call(this);
            }
          });
        }
      }
    } catch (err) {
      // Ignore if descriptor cannot be wrapped
    }
  }

  // 9. Low-overhead Player Watcher: instant SSAP/DOM ad skip + anti-adblock stall recovery
  let savedMuteState = null;
  let wasHandlingAd = false;
  let adReportedForCurrentAd = false;
  const dismissedEnforcementEls = new WeakSet();
  let lastNavigateTime = Date.now();
  let lastDeepCheckTime = 0;

  function clickSkipButton(player) {
    const selectors = [
      '.ytp-skip-ad-button',
      '.ytp-ad-skip-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-skip-ad-button-modern',
      'button[class*="skip-ad"]',
      '.ytp-ad-overlay-close-button'
    ];
    for (const sel of selectors) {
      const btn = player.querySelector(sel);
      if (btn && typeof btn.click === 'function') {
        btn.click();
        return true;
      }
    }
    return false;
  }

  function dismissEnforcementModal() {
    if (!config.hideAntiAdblock) return;
    const popupContainer = document.querySelector('ytd-popup-container');
    if (!popupContainer) return;
    const enforcement = popupContainer.querySelector('ytd-enforcement-message-view-model');
    if (!enforcement) return;

    const dialog = enforcement.closest('tp-yt-paper-dialog');
    if (dialog) {
      const dismissBtn = dialog.querySelector('#dismiss-button button, button[aria-label*="Close"], button[aria-label*="Đóng"]');
      if (dismissBtn) {
        dismissBtn.click();
      } else {
        dialog.style.setProperty('display', 'none', 'important');
        if (typeof dialog.close === 'function') {
          try { dialog.close(); } catch (err) { /* ignore */ }
        }
      }
    }

    const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop.opened');
    if (backdrop) {
      backdrop.style.setProperty('display', 'none', 'important');
      backdrop.classList.remove('opened');
    }

    const video = document.querySelector('#movie_player video.html5-main-video');
    if (video && video.paused) {
      video.play().catch(() => {});
    }
    if (!dismissedEnforcementEls.has(enforcement)) {
      dismissedEnforcementEls.add(enforcement);
      notifyBlocked(1);
    }
  }

  function triggerVideoRecovery(player, response) {
    const videoId = response?.videoDetails?.videoId || new URLSearchParams(window.location.search).get('v');
    if (!videoId) return false;
    const attempts = recoveryAttemptsByVideo.get(videoId) || 0;
    if (attempts >= fallbackModes.length) {
      setClientUserAgentTag('');
      stallSignalDetected = false;
      return false;
    }

    const nextMode = fallbackModes[attempts];
    recoveryAttemptsByVideo.set(videoId, attempts + 1);
    setClientUserAgentTag(nextMode);
    stallSignalDetected = false;

    const params = new URLSearchParams(window.location.search);
    const startSeconds = response?.playerConfig?.playbackStartConfig?.startSeconds || parseInt(params.get('t'), 10) || 0;
    if (typeof player.loadVideoById === 'function') {
      player.loadVideoById(videoId, startSeconds);
      notifyBlocked(1);
      return true;
    }
    return false;
  }

  function checkPlayerState(forceDeep = false) {
    if (!config.adblockEnabled) return;

    dismissEnforcementModal();

    const href = window.location.href;
    if (!href.includes('/watch') && !href.includes('/embed/')) return;
    if (href.startsWith('https://www.youtube.com/tv#/')) return;

    const player = document.getElementById('movie_player');
    if (!player) return;

    const video = player.querySelector('video.html5-main-video');
    const isDomAd = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');

    // Fast path: when video is smoothly playing with no ad class and no stall signal, avoid expensive stats queries!
    const now = Date.now();
    const isSmoothPlaying = Boolean(
      !isDomAd &&
      !wasHandlingAd &&
      !stallSignalDetected &&
      video &&
      !video.paused &&
      video.readyState >= 3 &&
      now - lastNavigateTime > 6000 &&
      now - lastDeepCheckTime < 1500
    );
    if (!forceDeep && isSmoothPlaying) {
      return;
    }
    lastDeepCheckTime = now;

    const stats = typeof player.getStatsForNerds === 'function' ? player.getStatsForNerds() : null;
    const progress = typeof player.getProgressState === 'function' ? player.getProgressState() : null;
    const isSSAPAd = Boolean(stats?.debug_info?.startsWith?.('SSAP, AD'));

    if (isSSAPAd || isDomAd) {
      if (!adReportedForCurrentAd) {
        adReportedForCurrentAd = true;
        notifyBlocked(1);
      }
      if (video) {
        if (!wasHandlingAd) {
          savedMuteState = video.muted;
          wasHandlingAd = true;
        }
        video.muted = true;
        try {
          if (video.playbackRate < 16) video.playbackRate = 16;
        } catch (err) {
          // Ignore rate error
        }
        const targetDur = (progress && Number.isFinite(progress.duration) && progress.duration > 0)
          ? progress.duration
          : (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0);

        if (targetDur > 0) {
          if (typeof player.seekTo === 'function') {
            player.seekTo(targetDur);
          } else {
            video.currentTime = targetDur;
          }
        }
      }
      clickSkipButton(player);
      return;
    }

    adReportedForCurrentAd = false;

    if (wasHandlingAd && video) {
      if (savedMuteState !== null) {
        video.muted = savedMuteState;
      }
      savedMuteState = null;
      wasHandlingAd = false;
      try {
        window.dispatchEvent(new CustomEvent('ytp-ext-ad-ended'));
      } catch (err) {
        // Ignore
      }
    }

    if (!config.hideAntiAdblock || checkNativePremium(window.ytInitialData)) return;

    const response = typeof player.getPlayerResponse === 'function' ? player.getPlayerResponse() : null;

    // 1) Buffer-stall recovery (0.00 s buffer health & 0x0 resolution caused by anti-adblock)
    const isBuffering = Boolean(player.getPlayerStateObject?.()?.isBuffering);
    const isZeroBufferStall = Boolean(
      isBuffering &&
      stats?.buffer_health_seconds === '0.00 s' &&
      stats?.resolution === '0x0'
    );
    if (isZeroBufferStall && stallSignalDetected) {
      triggerVideoRecovery(player, response);
      return;
    }

    // 2) UNPLAYABLE anti-adblock error (support.google.com/youtube/answer/3037019) recovery
    if (response?.playabilityStatus?.status === 'UNPLAYABLE') {
      const errorScreen = response.playabilityStatus?.errorScreen;
      if (errorScreen?.playerErrorMessageRenderer?.playerCaptchaViewModel) return;

      const reasonStr = origJSONStringify(
        errorScreen?.playerErrorMessageRenderer?.subreason?.runs ||
        errorScreen?.playerInterstitialRenderer?.content?.interstitialViewModel?.description?.commandRuns ||
        ''
      );

      if (
        reasonStr.includes('WEB_PAGE_TYPE_UNKNOWN') &&
        reasonStr.includes('https://support.google.com/youtube/answer/3037019')
      ) {
        triggerVideoRecovery(player, response);
      }
    }
  }

  let checkScheduled = false;
  let docThrottleTimer = null;
  let observedPlayerEl = null;

  function schedulePlayerCheckImmediate() {
    if (checkScheduled) return;
    checkScheduled = true;
    queueMicrotask(() => {
      checkScheduled = false;
      checkPlayerState(true);
    });
  }

  const playerAttrObserver = new MutationObserver(schedulePlayerCheckImmediate);

  function attachPlayerObserver() {
    const player = document.getElementById('movie_player');
    if (player && player !== observedPlayerEl) {
      playerAttrObserver.disconnect();
      observedPlayerEl = player;
      playerAttrObserver.observe(player, {
        attributes: true,
        attributeFilter: ['class']
      });
    } else if (!player && observedPlayerEl) {
      playerAttrObserver.disconnect();
      observedPlayerEl = null;
    }
  }

  function scheduleDocCheck() {
    if (docThrottleTimer) return;
    docThrottleTimer = setTimeout(() => {
      docThrottleTimer = null;
      attachPlayerObserver();
      checkPlayerState(false);
    }, 350);
  }

  function startObserver() {
    attachPlayerObserver();
    checkPlayerState(true);
    const target = document.documentElement || document;
    const docObserver = new MutationObserver(scheduleDocCheck);
    docObserver.observe(target, {
      childList: true,
      subtree: true
    });
    window.addEventListener('yt-navigate-finish', () => {
      lastNavigateTime = Date.now();
      stallSignalDetected = false;
      adReportedForCurrentAd = false;
      setClientUserAgentTag('');
      attachPlayerObserver();
      schedulePlayerCheckImmediate();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
