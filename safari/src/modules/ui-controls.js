import { SCRIPT_VERSION } from '../core/constants.js';
import { cfg, clampSpeed, el, formatSpeed, safe, saveCfg } from '../core/helpers.js';
import { dispatchSpaNav } from '../core/navigation.js';
import { getWatchVideoId, isInPipMode, isWatchOrShortsPath, st, videoPrevMode } from '../core/state.js';
import { exitVideoPip, getActiveVideo } from '../core/video.js';
import { enforceTopScrollFloor, getTopScrollFloor, syncBannerLockClass } from './banner-lock.js';
import { hookVideo } from './bg-play-core.js';
import { guardMoviePlayerForPip, releasePipProtection, syncPipHomeOverlayClass } from './pip-guard.js';
import { cancelSleepTimer, refreshSleepUi, setSleepMinutes } from './sleep-timer.js';
import { checkForGitHubUpdate } from './updater.js';

export const SVG_NS = 'http://www.w3.org/2000/svg';
const PLAY_BG = 'M28 3.1C27.6 1.9 26.7.9 25.4.6 23.2 0 14.3 0 14.3 0S5.3 0 3.1.6C1.9.9.9 1.9.6 3.1 0 5.4 0 10 0 10s0 4.6.6 6.9c.3 1.2 1.3 2.2 2.5 2.5C5.4 20 14.3 20 14.3 20s8.9 0 11.2-.6c1.2-.3 2.2-1.3 2.5-2.5.6-2.2.6-6.9.6-6.9s0-4.6-.6-6.9Z';
const PLAY_TRI = 'M11.4 14.3L18.8 10 11.4 5.7v8.6Z';
const PREMIUM_PATHS = [
  'M40.1 6.3V7c0 3.5-1.5 5.5-4.9 5.5h-.5v6.1h-2.7V1.4h3.5c3.2 0 4.6 1.4 4.6 4.9Zm-2.9.2c0-2.5-.4-3.1-2-3.1h-.5v7h.5c1.5 0 2-1.1 2-3.4v-.5Z',
  'M46.5 5.8l-.1 3.2c-1.2-.2-2.1 0-2.6.7v8.8h-2.7V6h2.2l.2 2.7h.1c.3-2 1.2-3 2.4-3 .2 0 .4 0 .5.1Z',
  'M49.7 13.2v.6c0 2.2.1 3 1.1 3 .9 0 1.1-.7 1.1-2.1l2.4.1c.2 2.7-1.2 3.9-3.6 3.9-2.9 0-3.8-1.9-3.8-5.4v-2.2c0-3.6 1-5.4 3.8-5.4 2.9 0 3.6 1.5 3.6 5.3v2.1h-4.6Zm0-2.6v.9h2.1v-.9c0-2.3-.2-3-1-3-.9 0-1 .7-1 3Z',
  'M68.4 9.1v9.5h-2.8V9.3c0-1-.3-1.5-.9-1.5-.5 0-.9.3-1.2.8v10h-2.8V9.3c0-1-.3-1.5-.9-1.5-.5 0-.9.3-1.2.8v10h-2.8V6H58l.2 1.6h0c.6-1.2 1.7-1.9 2.9-1.9 1.2 0 1.9.6 2.2 1.7.7-1.1 1.6-1.7 2.8-1.7 1.7 0 2.4 1.2 2.4 3.3Z',
  'M69.8 2.8c0-1.3.5-1.7 1.5-1.7 1.1 0 1.5.4 1.5 1.7s-.5 1.7-1.5 1.7c-1 0-1.5-.3-1.5-1.7ZM70 6h2.7v12.5H70V6Z',
  'M81.9 6v12.5h-2.2l-.2-1.5h-.1c-.6 1.2-1.6 1.7-2.7 1.7-1.7 0-2.4-1.1-2.4-3.4V6h2.8v9.2c0 1.1.2 1.6.8 1.6.5 0 1-.3 1.2-.8V6h2.8Z',
  'M96.2 9.1v9.5h-2.8V9.3c0-1-.3-1.5-.9-1.5-.5 0-.9.3-1.2.8v10h-2.8V9.3c0-1-.3-1.5-.9-1.5-.5 0-.9.3-1.2.8v10h-2.8V6h2.2l.2 1.6h0c.6-1.2 1.7-1.9 2.9-1.9 1.2 0 1.9.6 2.2 1.7.7-1.1 1.6-1.7 2.8-1.7 1.7 0 2.4 1.2 2.4 3.3Z'
];

const parseLum = (c) => {
  const m = typeof c === 'string' && c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m || (m[4] !== undefined && (!Number.isFinite(Number(m[4])) || Number(m[4]) === 0))) return null;
  return 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
};

export function isDarkPage(host) {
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

export function triggerIosPip(forceEnter) {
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
      if (!already) {
        if (typeof v.webkitSupportsPresentationMode === 'function' && !v.webkitSupportsPresentationMode('picture-in-picture')) return false;
        markEnter();
        videoPrevMode.set(v, 'picture-in-picture');
        try {
          v.webkitSetPresentationMode('picture-in-picture');
        } catch (err) {
          releasePipProtection(false);
          return false;
        }
      } else {
        exitVideoPip(v); releasePipProtection(false);
      }
      return true;
    }
    if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
      if (document.pictureInPictureElement) { if (!forceEnter) { exitVideoPip(v); releasePipProtection(false); } }
      else {
        markEnter();
        const p = v.requestPictureInPicture();
        if (p && typeof p.catch === 'function') p.catch(() => { releasePipProtection(false); });
      }
      return true;
    }
    return false;
  }, false);
}

function ensureNavHome(beforeHref, tapTime) {
  if ((window.location.pathname || '') === '/' || st.lastSpaHomeNavTime >= tapTime || st.lastHomeNavigateEventTime >= tapTime) { syncPipHomeOverlayClass(); return; }
  const homeEndpoint = { browseEndpoint: { browseId: 'FEwhat_to_watch' }, commandMetadata: { webCommandMetadata: { url: '/', webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 3854, apiUrl: '/youtubei/v1/browse' } } };
  dispatchSpaNav('/', homeEndpoint);
  safe(() => {
    const app = document.querySelector('ytm-app');
    if (app && typeof CustomEvent === 'function' && (window.location.pathname || '') !== '/') {
      app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: homeEndpoint } }));
    }
  });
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

let lastLogoTapAt = 0;
let globalLogoBound = false;
let swipeBound = false;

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
    if (!enteredPip) releasePipProtection(false);
  }
  if (beforePath !== '/' && (!fromSwipe || enteredPip)) setTimeout(() => ensureNavHome(beforeHref, tapTime), fromSwipe ? 120 : (enteredPip ? 320 : 120));
  return enteredPip;
}

function handleLogoTap(e) {
  const t = e && e.target;
  if (!t || typeof t.closest !== 'function' || !t.closest('.ytp-safari-premium-svg, .ytp-safari-logo-host, ytm-home-logo, button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint')) return;
  const now = Date.now();
  if (now - lastLogoTapAt < 300) return;
  lastLogoTapAt = now;
  const v = getActiveVideo(true);
  if (isWatchOrShortsPath() && v && !v.ended && (!v.paused || st.shouldBePlaying)) {
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    triggerPipAndNavHome(false);
  }
}

export function initSwipeDownToPip() {
  if (swipeBound) return;
  swipeBound = true;
  let tracking = false, dragging = false, sx = 0, sy = 0, sAt = 0, ldx = 0, ldy = 0, moveOn = false;
  const hideHint = () => { const h = document.getElementById('ytp-safari-swipe-hint'); if (h) { h.style.display = 'none'; h.style.opacity = '0'; } };
  const stop = () => {
    tracking = false; dragging = false; hideHint();
    if (moveOn) { moveOn = false; safe(() => document.removeEventListener('touchmove', onMove, true)); }
  };
  const isSwipeReady = (now) => ldy >= 65 && Math.abs(ldx) < ldy * 0.75 && now - sAt < 2500;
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
      if (h) { h.style.display = 'block'; h.style.opacity = String(Math.min(1, Math.max(0.25, ldy / 70))); h.textContent = isSwipeReady(Date.now()) ? '↓ Thả ngay → PiP & Trang chủ' : '↓ Vuốt xuống để thu nhỏ PiP'; }
    }
  }
  document.addEventListener('touchstart', (e) => {
    stop(); ldx = 0; ldy = 0;
    if (!/^\/(?:watch(?:\/|$)|live\/[^/?#]+)/.test(window.location.pathname || '') || !e.touches || e.touches.length !== 1 || document.fullscreenElement || document.webkitFullscreenElement) return;
    if ((window.scrollY || 0) > getTopScrollFloor() + 20) return;
    const v = getActiveVideo(true), tg = e.target;
    if (!v || v.paused || v.ended || v.webkitPresentationMode === 'fullscreen' || !tg || typeof tg.closest !== 'function') return;
    if (tg.closest('.ytp-progress-bar-container, .player-controls-bottom, [role="slider"], input, button, #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop') || !tg.closest('#player-container-id, #player, #movie_player, .html5-video-player')) return;
    tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; sAt = Date.now();
    if (!moveOn) { moveOn = true; document.addEventListener('touchmove', onMove, { passive: false, capture: true }); }
  }, { passive: true, capture: true });
  document.addEventListener('touchend', () => { const ok = tracking && dragging && isSwipeReady(Date.now()); stop(); if (ok) triggerPipAndNavHome(true); }, { passive: true, capture: true });
  document.addEventListener('touchcancel', stop, { passive: true, capture: true });
}

export function restoreOriginalLogo() {
  safe(() => {
    document.querySelectorAll('.ytp-safari-premium-svg').forEach((n) => n.remove());
    document.querySelectorAll('.ytp-safari-orig-logo-hidden').forEach((n) => n.classList.remove('ytp-safari-orig-logo-hidden'));
    document.querySelectorAll('.ytp-safari-logo-host').forEach((n) => n.classList.remove('ytp-safari-logo-host'));
  });
}

export function applyPremiumLogo(forceRefresh) {
  if (!st.syncLogoFromCfg) {
    st.syncLogoFromCfg = () => { if (cfg.logoEnabled) applyPremiumLogo(true); else restoreOriginalLogo(); };
  }
  if (!globalLogoBound) { globalLogoBound = true; document.addEventListener('click', handleLogoTap, true); }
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
  if (v && !st.fallbackAdActive) {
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
      if (updBtn.disabled) return;
      updBtn.disabled = true;
      updBtn.textContent = 'Đang kiểm tra...';
      try {
        const r = await checkForGitHubUpdate(true);
        if (r.status === 'update-available') close();
        else updBtn.textContent = r.status === 'up-to-date' ? `✓ Đang dùng bản mới nhất (v${SCRIPT_VERSION})` : 'Không thể kết nối GitHub — thử lại';
      } finally {
        updBtn.disabled = false;
      }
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

export function ensureInlineControls() {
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
