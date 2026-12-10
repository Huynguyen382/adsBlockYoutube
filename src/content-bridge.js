(function () {
  'use strict';

  const CFG_KEY = '__ytp_ext_cfg';
  const DEFAULTS = {
    adblockEnabled: true,
    hideAntiAdblock: true,
    safariBgPlay: true
  };

  function applyConfig(cfg) {
    const adblockEnabled = cfg.adblockEnabled !== false;
    const hideAntiAdblock = cfg.hideAntiAdblock !== false;
    const safariBgPlay = cfg.safariBgPlay !== false;
    const payload = { adblockEnabled, hideAntiAdblock, safariBgPlay };

    try {
      window.localStorage.setItem(CFG_KEY, JSON.stringify(payload));
    } catch (err) {
      // Ignore storage access errors
    }

    const root = document.documentElement;
    if (root) {
      root.dataset.ytpAdblock = adblockEnabled ? 'on' : 'off';
      root.dataset.ytpAntiAdblock = hideAntiAdblock ? 'on' : 'off';
    }

    try {
      window.dispatchEvent(new CustomEvent('ytp-ext-config-update', { detail: payload }));
    } catch (err) {
      // Ignore event errors
    }
  }

  function syncFromStorage() {
    try {
      chrome.storage.sync.get(DEFAULTS, (res) => {
        if (chrome.runtime.lastError) return;
        applyConfig(res || DEFAULTS);
      });
    } catch (err) {
      // Extension context may be invalidated after reload
    }
  }

  syncFromStorage();

  window.addEventListener('ytp-ext-ad-blocked', (event) => {
    const count = Math.max(1, Number(event?.detail?.count) || 1);
    try {
      chrome.runtime.sendMessage({ type: 'AD_BLOCKED_EVENT', count }, () => {
        void chrome.runtime.lastError;
      });
    } catch (err) {
      // Ignore invalidated context
    }
  });

  function notifyClaimSingleTab() {
    if (window.top !== window) return;
    if (document.hidden) return;
    try {
      chrome.runtime.sendMessage({ type: 'CLAIM_SINGLE_YOUTUBE_TAB', url: window.location.href }, () => {
        void chrome.runtime.lastError;
      });
    } catch (err) {
      // Ignore invalidated context
    }
  }

  notifyClaimSingleTab();
  window.addEventListener('pageshow', notifyClaimSingleTab);
  window.addEventListener('yt-navigate-finish', notifyClaimSingleTab);
  window.addEventListener('popstate', notifyClaimSingleTab);
  window.addEventListener('ytp-ext-claim-single-tab', notifyClaimSingleTab);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) notifyClaimSingleTab();
  });

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (changes.adblockEnabled || changes.hideAntiAdblock || changes.safariBgPlay) {
        syncFromStorage();
      }
    });
  } catch (err) {
    // Ignore
  }

  // Scoped, throttled enforcement backdrop check (only inspects ytd-popup-container to avoid playback stutter)
  let backdropCheckTimer = null;
  let observedPopupContainer = null;

  function checkEnforcementBackdrop() {
    const root = document.documentElement;
    if (!root) return;
    const enabled = root.dataset.ytpAdblock !== 'off' && root.dataset.ytpAntiAdblock !== 'off';
    const container = document.querySelector('ytd-popup-container');
    const hasEnforcement = Boolean(enabled && container && container.querySelector('ytd-enforcement-message-view-model'));
    if (root.classList.contains('ytp-ext-hide-backdrop') !== hasEnforcement) {
      root.classList.toggle('ytp-ext-hide-backdrop', hasEnforcement);
    }
  }

  function scheduleBackdropCheck() {
    if (backdropCheckTimer) return;
    backdropCheckTimer = setTimeout(() => {
      backdropCheckTimer = null;
      attachPopupObserver();
      checkEnforcementBackdrop();
    }, 300);
  }

  const popupObserver = new MutationObserver(scheduleBackdropCheck);

  function attachPopupObserver() {
    const container = document.querySelector('ytd-popup-container');
    if (container && container !== observedPopupContainer) {
      popupObserver.disconnect();
      observedPopupContainer = container;
      popupObserver.observe(container, { childList: true, subtree: true });
    }
  }

  function startBackdropObserver() {
    attachPopupObserver();
    checkEnforcementBackdrop();
    if (!observedPopupContainer) {
      const mountObserver = new MutationObserver(() => {
        attachPopupObserver();
        if (observedPopupContainer) {
          mountObserver.disconnect();
          checkEnforcementBackdrop();
        }
      });
      mountObserver.observe(document.documentElement || document, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startBackdropObserver, { once: true });
  } else {
    startBackdropObserver();
  }
})();
