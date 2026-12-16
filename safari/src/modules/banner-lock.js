import { BANNER_OFFSET } from '../core/constants.js';
import { cfg, isIosDevice, isSafari, safe } from '../core/helpers.js';
import { st } from '../core/state.js';

export const shouldLockTopScroll = () => Boolean(
  isSafari && isIosDevice && cfg.hideBannerScrollLock !== false &&
  !/^\/shorts/.test((window.location && window.location.pathname) || '') &&
  !(document.fullscreenElement || document.webkitFullscreenElement) &&
  !document.getElementById('ytp-safari-search-overlay')
);

export const getTopScrollFloor = () => (shouldLockTopScroll() ? BANNER_OFFSET : 0);

export const syncBannerLockClass = () => safe(() => {
  if (document.documentElement) document.documentElement.classList.toggle('ytp-safari-banner-lock', shouldLockTopScroll());
});

const canScrollToFloor = () => {
  const docH = document.documentElement && document.documentElement.scrollHeight;
  return !(docH > 0 && docH - (window.innerHeight || 0) < BANNER_OFFSET);
};

export const unlockTopbar = () => safe(() => document.querySelectorAll('ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar').forEach((h) => {
  if (h.classList && h.classList.contains('out')) h.classList.remove('out');
  if (h.hasAttribute && h.hasAttribute('inert')) h.removeAttribute('inert');
}));

let bannerLockBound = false;
let bannerRafPending = false;
let lastSnapAt = 0;
let toolbarHref = '';
let lastBannerScrollY = 0;
let lastScrollAt = 0;
let inertialFromTouch = false;
let touchendTimerId = null;
let statusBarTopUntil = 0;
let lastTouchActiveAt = 0;

export function enforceTopScrollFloor(force) {
  syncBannerLockClass();
  if (!shouldLockTopScroll() || st.getRealHidden() || !canScrollToFloor()) return;
  const now = Date.now();
  if (!force && (now - st.lastPopstateAt < 800 || now < statusBarTopUntil)) return;
  const curY = Number(window.scrollY || window.pageYOffset || 0);
  if ((force || curY < BANNER_OFFSET) && typeof window.scrollTo === 'function') {
    if (!force && now - lastSnapAt < 100) return;
    lastSnapAt = now;
    safe(() => window.scrollTo(0, BANNER_OFFSET));
  }
}

export function triggerSafariToolbarCollapse(force) {
  syncBannerLockClass();
  if (!shouldLockTopScroll() || st.getRealHidden() || !canScrollToFloor() || typeof window.scrollTo !== 'function') return;
  if (Date.now() - st.lastPopstateAt < 800) return;
  const href = (window.location && window.location.href) || '';
  const curY = Number(window.scrollY || window.pageYOffset || 0);
  if (!force && toolbarHref === href && curY >= BANNER_OFFSET) return;
  toolbarHref = href;
  safe(() => {
    if (curY < BANNER_OFFSET) {
      lastSnapAt = Date.now();
      window.scrollTo(0, BANNER_OFFSET);
    }
  });
}

export function initBannerScrollLock() {
  syncBannerLockClass();
  if (bannerLockBound) return;
  bannerLockBound = true;
  const snap = () => {
    const curY = Number(window.scrollY || window.pageYOffset || 0);
    const now = Date.now();
    if (inertialFromTouch && now - lastScrollAt > 350 && now - lastTouchActiveAt > 500) {
      inertialFromTouch = false;
    }
    lastScrollAt = now;
    // Allow smooth iPhone status-bar tap-to-top (abrupt jump OR animated scroll with NO touch/inertia)
    const isAbruptTopJump = !inertialFromTouch && curY <= 2 && lastBannerScrollY > 300 && (now - lastTouchActiveAt > 300);
    const isAnimatedStatusBarTop = !inertialFromTouch && curY < lastBannerScrollY && curY < BANNER_OFFSET &&
      (now - lastSnapAt > 150) && (now - lastTouchActiveAt > 500) &&
      (lastBannerScrollY > 180 || now - lastTouchActiveAt > 750);
    if (isAbruptTopJump || isAnimatedStatusBarTop) {
      statusBarTopUntil = now + 2000;
      lastBannerScrollY = curY;
      return;
    }
    if (curY >= BANNER_OFFSET) {
      statusBarTopUntil = 0;
      lastBannerScrollY = curY;
      return;
    }
    lastBannerScrollY = curY;
    if (!shouldLockTopScroll() || st.getRealHidden() || now < statusBarTopUntil) return;
    if (typeof window.requestAnimationFrame === 'function') {
      if (bannerRafPending) return;
      bannerRafPending = true;
      window.requestAnimationFrame(() => { bannerRafPending = false; enforceTopScrollFloor(false); });
    } else enforceTopScrollFloor(false);
  };
  safe(() => {
    const markTouch = () => { lastTouchActiveAt = Date.now(); inertialFromTouch = true; };
    window.addEventListener('touchstart', markTouch, { passive: true });
    window.addEventListener('touchmove', markTouch, { passive: true });
    window.addEventListener('scroll', snap, { passive: true });
    // Never scrollTo on touchstart (causes mis-taps on iPhone); only settle after touchend
    window.addEventListener('touchend', () => {
      lastTouchActiveAt = Date.now();
      inertialFromTouch = true;
      if (touchendTimerId) clearTimeout(touchendTimerId);
      if (shouldLockTopScroll()) {
        touchendTimerId = setTimeout(() => { touchendTimerId = null; unlockTopbar(); enforceTopScrollFloor(false); }, 80);
      }
    }, { passive: true });
  });
}

export const removeSmartAppMeta = () => safe(() => document.querySelectorAll('meta[name="apple-itunes-app"], meta[property="al:ios:url"], meta[property="al:ios:app_store_id"]').forEach((m) => m.remove()));

export const hideOpenAppPrompts = () => safe(() => document.querySelectorAll('ytm-open-app-banner-renderer, ytm-app-banner, ytm-mealbar-promo-renderer, ytm-upsell-dialog-renderer, .open-app-button, .mobile-topbar-header-open-app-button, a[href^="vnd.youtube"], a[href^="intent://"], a[href*="applinks"]').forEach((n) => n.style.setProperty('display', 'none', 'important')));

export function initBannerMetaObserver() {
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
}
