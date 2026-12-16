import { cfg, origFetch, origParse, patchMethod, patchProp, safe } from '../core/helpers.js';
import { st } from '../core/state.js';
import { forcePauseVideo, getActiveVideo, getMoviePlayer } from '../core/video.js';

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
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const AD_REGEX = new RegExp([...new Set([...AD_KEYS, ...AD_RENDERERS, 'adClientParams', 'engagement-panel-ads'])].map(escRe).join('|'));
const AD_BLOCK_URL_REGEX = /(?:^(?:https?:)?\/\/(?:[^/?#]*\.)?(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.com|s0\.2mdn\.net|googletagmanager\.com|google-analytics\.com)(?:[/:?#]|$)|^(?:https?:)?\/\/(?:[^/?#]*\.)?google\.com\/(?:pagead|ads)\/|^(?:https?:)?\/\/[^/?#]*googlevideo\.com\/initplayback\?(?:[^#]*&)?oad=|\/youtubei\/v1\/player\/ad_break|\/get_midroll_info|\/pagead\/|\/api\/stats\/ads|\/ptracking|\/pcs\/activeview|\/api\/stats\/qoe\?(?:[^#]*&)?adformat=|\/get_video_info\?(?:[^#]*&)?ad(?:_[a-z0-9_]+|format|sense|unit|tag)=)/i;
const AD_INITPLAYBACK_REGEX = /^(?:https?:)?\/\/[^/?#]*googlevideo\.com\/initplayback\?(?:[^#]*&)?oad=/i;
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
const sanitizedTextCache = new Map();
const SANITIZED_TTL_MS = 10000;

const textFingerprint = (norm) => { const mid = norm.length >> 1; return `${norm.length}|${norm.slice(0, 64)}|${norm.slice(mid, mid + 32)}|${norm.slice(-64)}`; };

function rememberSanitizedText(text) {
  if (typeof text !== 'string' || text.length <= 64) return;
  const norm = text.trimStart();
  if (norm.length <= 64) return;
  const now = Date.now();
  for (const [k, exp] of sanitizedTextCache) {
    if (exp <= now) sanitizedTextCache.delete(k);
  }
  if (sanitizedTextCache.size >= 8) sanitizedTextCache.delete(sanitizedTextCache.keys().next().value);
  sanitizedTextCache.set(textFingerprint(norm), now + SANITIZED_TTL_MS);
}

function consumeSanitizedText(text) {
  if (sanitizedTextCache.size === 0 || typeof text !== 'string' || text.length <= 64) return false;
  const norm = text.trimStart();
  if (norm.length <= 64) return false;
  const fp = textFingerprint(norm);
  const exp = sanitizedTextCache.get(fp);
  if (exp === undefined) return false;
  sanitizedTextCache.delete(fp);
  return exp > Date.now();
}

export function pruneData(root) {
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

const trappedYtPlayerConfigs = new WeakSet();
const trappedYtPlayers = new WeakSet();

function pruneYtPlayerArgs(args) {
  if (!isObj(args)) return;
  safe(() => {
    if (isObj(args.raw_player_response)) pruneData(args.raw_player_response);
    else if (typeof args.raw_player_response === 'string') args.raw_player_response = sanitizeApiText(args.raw_player_response, '/youtubei/v1/player');
    if (typeof args.player_response === 'string') args.player_response = sanitizeApiText(args.player_response, '/youtubei/v1/player');
  });
}

function pruneYtPlayerConfig(cfgObj) {
  if (!isObj(cfgObj)) return;
  if (trappedYtPlayerConfigs.has(cfgObj)) { pruneYtPlayerArgs(cfgObj.args); return; }
  trappedYtPlayerConfigs.add(cfgObj);
  safe(() => {
    let argsVal = cfgObj.args;
    if (isObj(argsVal)) pruneYtPlayerArgs(argsVal);
    Object.defineProperty(cfgObj, 'args', {
      configurable: true, enumerable: true,
      get: () => argsVal,
      set: (v) => { if (isObj(v)) pruneYtPlayerArgs(v); argsVal = v; }
    });
  });
}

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

function startsLikeJsonContainer(t) {
  for (let i = 0, len = t.length; i < len; i++) {
    const ch = t.charCodeAt(i);
    if (ch <= 32) continue;
    return ch === 123 || ch === 91 || ch === 41;
  }
  return false;
}

const needsPrune = (t) => typeof t === 'string' && t.length > 64 && startsLikeJsonContainer(t) && (
  AD_REGEX.test(t) ||
  (cfg.bgPlayEnabled && t.includes('playabilityStatus') && !t.includes('"backgroundable":true'))
);

function sanitizeApiText(text, url) {
  if (!needsPrune(text)) return text;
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

export function initAdblock() {
  ['ytInitialPlayerResponse', 'playerResponse', 'ytInitialData'].forEach((name) => safe(() => {
    let val = window[name];
    if (val && typeof val === 'object') pruneData(val);
    Object.defineProperty(window, name, { configurable: true, enumerable: true, get: () => val, set: (v) => { if (v && typeof v === 'object') pruneData(v); val = v; } });
  }));

  safe(() => {
    let ypVal = window.ytplayer;
    if (isObj(ypVal)) trapYtPlayerObj(ypVal);
    Object.defineProperty(window, 'ytplayer', { configurable: true, enumerable: true, get: () => ypVal, set: (v) => { if (isObj(v)) trapYtPlayerObj(v); ypVal = v; } });
  });

  JSON.parse = function (text, reviver) {
    const res = origParse.call(this, text, reviver);
    if (consumeSanitizedText(text)) {
      if (res && typeof res === 'object') prunedObjects.add(res);
      return res;
    }
    if (needsPrune(text) && res && typeof res === 'object') {
      pruneData(res);
    }
    return res;
  };

  if (origFetch) {
    window.fetch = async function (input, init) {
      const reqUrl = typeof input === 'string' ? input : (input instanceof URL ? input.href : (input && input.url) || '');
      if (AD_BLOCK_URL_REGEX.test(reqUrl)) {
        if (AD_INITPLAYBACK_REGEX.test(reqUrl)) {
          return typeof Response === 'function'
            ? new Response(null, { status: 204 })
            : { ok: true, status: 204, url: reqUrl, headers: { get: () => null }, json: async () => ({}), text: async () => '', arrayBuffer: async () => new ArrayBuffer(0), clone() { return this; } };
        }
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
        const wasBlocked = xBlocked.has(this);
        if (wasBlocked) {
          XHR_MOCK_PROPS.forEach((k) => safe(() => { delete this[k]; }));
        }
        if (AD_BLOCK_URL_REGEX.test(u)) {
          xBlocked.add(this);
        } else if (wasBlocked) {
          xBlocked.delete(this);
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
        const respType = safe(() => String(xhr.responseType || ''), '');
        const isInitPlaybackAd = AD_INITPLAYBACK_REGEX.test(u);
        const mockResp = respType === 'arraybuffer'
          ? (typeof ArrayBuffer === 'function' ? new ArrayBuffer(0) : '')
          : respType === 'blob'
            ? (typeof Blob === 'function' ? new Blob([]) : '')
            : respType === 'json'
              ? (isInitPlaybackAd ? null : {})
              : (isInitPlaybackAd ? '' : '{}');
        const def = (k, v) => safe(() => Object.defineProperty(xhr, k, { configurable: true, get: () => v }));
        def('readyState', 4);
        def('status', isInitPlaybackAd ? 204 : 200);
        def('statusText', isInitPlaybackAd ? 'No Content' : 'OK');
        def('responseURL', u);
        def('responseText', isInitPlaybackAd ? '' : '{}');
        def('response', mockResp);
        safe(() => Object.defineProperty(xhr, 'getResponseHeader', {
          configurable: true,
          value: isInitPlaybackAd ? () => null : (name) => String(name || '').toLowerCase() === 'content-type' ? 'application/json' : null
        }));
        safe(() => Object.defineProperty(xhr, 'getAllResponseHeaders', {
          configurable: true,
          value: isInitPlaybackAd ? () => '' : () => 'content-type: application/json\r\n'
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
      if (xhr.readyState !== 4) return raw;
      if (typeof raw === 'string') {
        if (xCache.has(xhr)) return xCache.get(xhr);
        const c = sanitizeApiText(raw, url);
        xCache.set(xhr, c);
        return c;
      }
      if (raw && typeof raw === 'object' && !isBinaryObj(raw)) {
        if (xCache.has(xhr)) return xCache.get(xhr);
        const p = pruneData(raw);
        xCache.set(xhr, p);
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
}

const SKIP_BTN_SEL = 'button.ytp-ad-skip-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, [id^="skip-button"] button';
const AD_DOM_MARKERS = `.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-text, .ytp-ad-preview-container, ${SKIP_BTN_SEL}`;
const SPONSORED_SHORT_SEL = 'ytm-ad-slot-renderer, ad-badge-view-model, .ad-badge-view-model, [is-ad], ytm-promoted-sparkles-web-renderer, ytm-in-feed-ad-layout-renderer';

const skippedSponsoredReels = new WeakSet();
let lastSponsoredSkipAt = 0;
let adPlayerObs = null, adObservedPlayer = null, adObservedIsShorts = false;
let sponsoredShortMutedVideo = null, sponsoredShortSavedMuted = false;

export function restoreSponsoredShortMute() {
  const sv = sponsoredShortMutedVideo;
  if (!sv) return;
  sponsoredShortMutedVideo = null;
  safe(() => { sv.muted = sponsoredShortSavedMuted; });
}

function findVerticalScrollContainer(startEl) {
  let cur = startEl && startEl.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (cur.scrollHeight > cur.clientHeight + 20 && typeof cur.scrollBy === 'function') return cur;
    cur = cur.parentElement;
  }
  return document.querySelector('ytm-shorts, #shorts-container');
}

export function skipSponsoredShort() {
  if (!/^\/shorts/.test((window.location && window.location.pathname) || '')) return false;
  const v = getActiveVideo(true);
  const reel = document.querySelector('ytm-reel-video-renderer[is-active]') ||
    (v && typeof v.closest === 'function' && v.closest('ytm-reel-video-renderer'));
  if (!reel) return false;

  const isSponsored = Boolean(
    (reel.hasAttribute && reel.hasAttribute('is-ad')) ||
    (typeof reel.querySelector === 'function' && reel.querySelector(SPONSORED_SHORT_SEL))
  );
  if (!isSponsored) {
    restoreSponsoredShortMute();
    return false;
  }
  if (skippedSponsoredReels.has(reel)) return false;

  const now = Date.now();
  if (now - lastSponsoredSkipAt < 400) return false;
  lastSponsoredSkipAt = now;
  skippedSponsoredReels.add(reel);

  const rv = (typeof reel.querySelector === 'function' && reel.querySelector('video')) || v;
  if (rv) {
    if (sponsoredShortMutedVideo !== rv) {
      sponsoredShortMutedVideo = rv;
      sponsoredShortSavedMuted = Boolean(rv.muted);
    }
    safe(() => {
      st.allowAdMute = true;
      try { if (!rv.muted) rv.muted = true; } finally { st.allowAdMute = false; }
      if (Number.isFinite(rv.duration) && rv.duration > 0.2) rv.currentTime = Math.max(0, rv.duration - 0.05);
      forcePauseVideo(rv);
    });
  }

  let nextBtn = document.querySelector('#navigation-button-down button, ytm-shorts button[aria-label*="Next"], ytm-shorts button[aria-label*="Tiếp"], #shorts-container button[aria-label*="Next"], #shorts-container button[aria-label*="Tiếp"]');
  if (nextBtn && typeof nextBtn.closest === 'function' && nextBtn.closest('#movie_player')) nextBtn = null;
  if (nextBtn && typeof nextBtn.click === 'function') {
    safe(() => nextBtn.click());
  } else {
    safe(() => {
      if (typeof KeyboardEvent === 'function') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
      }
    });
    safe(() => {
      const scroller = findVerticalScrollContainer(reel);
      const step = window.innerHeight || 800;
      if (scroller && typeof scroller.scrollBy === 'function') scroller.scrollBy(0, step);
      else if (typeof window.scrollBy === 'function') window.scrollBy(0, step);
    });
  }
  return true;
}

export function bindAdPlayerObserver() {
  if (typeof MutationObserver !== 'function') return;
  const isShortsNow = /^\/shorts/.test((window.location && window.location.pathname) || '');
  const mp = getMoviePlayer();
  if (!mp || (mp === adObservedPlayer && adObservedIsShorts === isShortsNow)) return;
  if (adPlayerObs) { safe(() => adPlayerObs.disconnect()); adPlayerObs = null; }
  adObservedPlayer = mp;
  adObservedIsShorts = isShortsNow;
  safe(() => {
    adPlayerObs = new MutationObserver(() => { runFallbackAdSkipper(); });
    adPlayerObs.observe(mp, { attributes: true, attributeFilter: ['class'] });
  });
}

export function runFallbackAdSkipper() {
  const isShortsNow = /^\/shorts/.test((window.location && window.location.pathname) || '');
  if (isShortsNow) skipSponsoredShort();
  const mp = (adObservedPlayer && adObservedPlayer.isConnected && adObservedIsShorts === isShortsNow) ? adObservedPlayer : getMoviePlayer();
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
    const restoreRate = (vid) => {
      if (Math.abs(vid.playbackRate - cfg.speed) > 0.01) {
        st.lastScriptRateSetAt = Date.now();
        vid.preservesPitch = true; vid.webkitPreservesPitch = true; vid.playbackRate = cfg.speed;
      }
    };
    if (savedV) safe(() => {
      savedV.muted = st.fallbackSavedMuted;
      savedV.loop = st.fallbackSavedLoop;
      restoreRate(savedV);
    });
    if (v && v !== savedV) safe(() => { restoreRate(v); });
  }
}
