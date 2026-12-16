let themeObs = null;
const observedThemeNodes = new WeakSet();
function bindThemeObserver(node) {
  if (!node || node.nodeType !== 1 || observedThemeNodes.has(node) || typeof MutationObserver !== 'function') return;
  observedThemeNodes.add(node);
  if (!themeObs) {
    themeObs = new MutationObserver(() => { if (!st.getRealHidden()) applyPremiumLogo(true); });
  }
  safe(() => themeObs.observe(node, { attributes: true, attributeFilter: ['dark', 'class', 'style'] }));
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
  bindThemeObserver(document.documentElement);
  bindThemeObserver(document.body);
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
