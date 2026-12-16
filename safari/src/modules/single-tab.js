import { ACTIVE_TAB_CH, ACTIVE_TAB_KEY, DEFAULT_CFG, STORAGE_KEY, TAB_ID } from '../core/constants.js';
import { cfg, clampSpeed, formatSpeed, origParse, patchMethod, safe, writeJson } from '../core/helpers.js';
import { isInPipMode, isWatchOrShortsPath, isYouTubeHref, st } from '../core/state.js';
import { exitVideoPip, forcePauseVideo, getActiveVideo } from '../core/video.js';
import { syncBannerLockClass } from './banner-lock.js';
import { releasePipProtection, syncPipHomeOverlayClass } from './pip-guard.js';

let tabCh = null, lastClaimAt = 0, lastYieldClaimKey = '';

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
  if (lastYieldClaimKey === key) return;
  lastYieldClaimKey = key;
  yieldToNewerTab();
};

export function claimActiveYouTubeTab(reason) {
  if (cfg.singleTabEnabled === false) return;
  const now = Date.now();
  if (now - lastClaimAt < 250 && reason !== 'boot') return;
  lastClaimAt = now;
  const payload = { type: 'CLAIM_YT_TAB', tabId: TAB_ID, ts: now, reason: reason || 'active' };
  safe(() => { if (tabCh) tabCh.postMessage(payload); });
  writeJson(ACTIVE_TAB_KEY, payload);
}

export function initSingleTab() {
  tabCh = safe(() => typeof BroadcastChannel === 'function' ? new BroadcastChannel(ACTIVE_TAB_CH) : null, null);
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
          if (prevLogo !== cfg.logoEnabled && typeof st.syncLogoFromCfg === 'function') {
            st.syncLogoFromCfg();
          }
        }
      });
    }
  }));

  patchMethod(window, 'open', (orig) => function (url) {
    const href = (typeof URL !== 'undefined' && url instanceof URL) ? url.href : url;
    const activeV = getActiveVideo(true);
    if (cfg.singleTabEnabled !== false && typeof href === 'string' && href.trim() !== '' && isYouTubeHref(href) && !(activeV && isInPipMode(activeV))) {
      safe(() => window.location.assign(href));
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

  // Global SPA History Hook (works across all browsers, not Safari-only)
  if (window.history) {
    ['pushState', 'replaceState'].forEach((m) => patchMethod(window.history, m, (orig) => function (s, t, url) {
      const before = window.location.pathname || '';
      const beforeHref = window.location.href;
      const res = orig.apply(window.history, arguments);
      safe(() => {
        const after = url != null ? new URL(String(url), beforeHref).pathname : (window.location.pathname || '');
        if (after === '/' && before !== '/') st.lastSpaHomeNavTime = Date.now();
      });
      syncPipHomeOverlayClass();
      syncBannerLockClass();
      if (st.onRouteChange) st.onRouteChange();
      return res;
    }));
  }
}
