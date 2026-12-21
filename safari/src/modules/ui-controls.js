// --- 3. iPhone Safari UI: Premium Logo, PiP+Home SPA, Swipe-Down, Watch Bar & Sheets ---
const SVG_NS = 'http://www.w3.org/2000/svg';
const PLAY_BG = 'M27.9704 3.12324C27.6411 1.89323 26.6745 0.926623 25.4445 0.597366C23.2173 0 14.2827 0 14.2827 0C14.2827 0 5.34807 0 3.12088 0.597366C1.89323 0.926623 0.924271 1.89323 0.595014 3.12324C0 5.35042 0 10 0 10C0 10 0 14.6496 0.597364 16.8768C0.926621 18.1068 1.89323 19.0734 3.12324 19.4026C5.35042 20 14.285 20 14.285 20C14.285 20 23.2197 20 25.4468 19.4026C26.6769 19.0734 27.6435 18.1068 27.9727 16.8768C28.5701 14.6496 28.5701 10 28.5701 10C28.5701 10 28.5677 5.35042 27.9704 3.12324Z';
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

const parseLum = (c, minAlpha = 0.5) => {
  const m = typeof c === 'string' && c.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)/i);
  if (!m) return null;
  let a = 1;
  if (m[4] !== undefined) {
    a = Number(m[4]);
    if (!Number.isFinite(a)) return null;
    if (m[5] === '%') a /= 100;
  }
  if (a < minAlpha) return null;
  return 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
};

const hasDarkFlag = (el) => {
  if (!el || el.nodeType !== 1) return false;
  if (el.classList && el.classList.contains('dark')) return true;
  if (el.hasAttribute && el.hasAttribute('dark')) {
    const v = String(el.getAttribute('dark') || '').trim().toLowerCase();
    if (v !== 'false' && v !== '0' && v !== 'no' && v !== 'light') return true;
  }
  return false;
};

function isDarkPage(host) {
  const h = document.documentElement, b = document.body;
  if (hasDarkFlag(h) || hasDarkFlag(b)) return true;
  for (let cur = host; cur && cur.nodeType === 1; cur = cur.parentElement) {
    if (hasDarkFlag(cur)) return true;
    const bg = safe(() => parseLum(window.getComputedStyle(cur).backgroundColor, 0.5), null);
    if (bg !== null) return bg < 128;
  }
  for (const n of [host, host && host.closest && host.closest('header, ytm-mobile-topbar-renderer')]) {
    const lum = n && safe(() => parseLum(window.getComputedStyle(n).color, 0.2), null);
    if (lum !== null && lum > 150) return true;
  }
  const hBg = h && safe(() => parseLum(window.getComputedStyle(h).backgroundColor, 0.5), null);
  if (hBg !== null) return hBg < 128;
  const bLum = b && safe(() => parseLum(window.getComputedStyle(b).color, 0.2), null);
  if (bLum !== null && bLum > 150) return true;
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

function triggerIosPip(forceEnter) {
  const v = getActiveVideo(false);
  if (!v) return false;
  hookVideo(v);
  return safe(() => {
    v.removeAttribute('disablepictureinpicture');
    const markEnter = () => {
      st.activeVideoRef = v;
      if (!v.paused && !v.ended) st.shouldBePlaying = true;
      st.pipReleasedAt = 0; st.lastPipTransitionTime = Date.now(); st.protectedPipVideo = v;
      if (!st.protectedWatchVideoId) {
        st.protectedWatchVideoId = getWatchVideoId();
        st.protectedWatchIsShorts = /^\/shorts/.test(window.location.pathname || '');
      }
      if (v.classList) v.classList.add('ytp-safari-pip-video');
      ensureAudioSession();
    };
    if (typeof v.webkitSetPresentationMode === 'function') {
      const already = v.webkitPresentationMode === 'picture-in-picture';
      if (forceEnter && already) { st.protectedPipVideo = v; videoPrevMode.set(v, 'picture-in-picture'); if (v.classList) v.classList.add('ytp-safari-pip-video'); return true; }
      if (!already) { markEnter(); videoPrevMode.set(v, 'picture-in-picture'); v.webkitSetPresentationMode('picture-in-picture'); }
      else { exitVideoPip(v); releasePipProtection(false); }
      return true;
    }
    if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
      if (document.pictureInPictureElement) { if (!forceEnter) { exitVideoPip(v); releasePipProtection(false); } }
      else { markEnter(); v.requestPictureInPicture().catch(() => {}); }
      return true;
    }
    return false;
  }, false);
}

function dispatchSpaNav(href, endpoint, extra) {
  safe(() => { if (typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('navigate', { detail: Object.assign({ href, pushState: true, endpoint }, extra || {}) })); });
}

function restoreWatchPageFromPip(vid, sec, isShort) {
  if (!vid) { releasePipProtection(false); return; }
  releasePipProtection(true);
  safe(() => { const p = document.getElementById('player'); if (p) p.hidden = false; });
  const before = window.location.href;
  if (isShort) {
    const shortUrl = `/shorts/${encodeURIComponent(vid)}`;
    dispatchSpaNav(shortUrl, { reelWatchEndpoint: { videoId: vid }, commandMetadata: { webCommandMetadata: { url: shortUrl, webPageType: 'WEB_PAGE_TYPE_SHORTS', rootVe: 37414 } } });
    setTimeout(() => { if (window.location.href === before && !/^\/shorts/.test(window.location.pathname || '')) window.location.assign(shortUrl); }, 650);
    return;
  }
  const url = `/watch?v=${encodeURIComponent(vid)}`;
  dispatchSpaNav(url, { watchEndpoint: { videoId: vid, startTimeSeconds: Math.max(0, Math.floor(sec || 0)) }, commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } } }, { params: { v: vid } });
  setTimeout(() => { if (window.location.href === before && !/^\/watch/.test(window.location.pathname || '')) window.location.assign(`${url}${sec > 1 ? `&t=${Math.floor(sec)}s` : ''}`); }, 650);
}

function ensureNavHome(beforeHref, tapTime) {
  if ((window.location.pathname || '') === '/' || st.lastSpaHomeNavTime >= tapTime || st.lastHomeNavigateEventTime >= tapTime) { syncPipHomeOverlayClass(); return; }
  dispatchSpaNav('/', { browseEndpoint: { browseId: 'FEwhat_to_watch' }, commandMetadata: { webCommandMetadata: { url: '/', webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 3854, apiUrl: '/youtubei/v1/browse' } } });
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
  }
  if (beforePath !== '/') setTimeout(() => ensureNavHome(beforeHref, tapTime), fromSwipe ? 120 : (enteredPip ? 320 : 120));
  return enteredPip;
}

function handleLogoTap(e) {
  const t = e && e.target;
  if (!t || typeof t.closest !== 'function' || !t.closest('.ytp-safari-premium-svg, .ytp-safari-logo-host, ytm-home-logo, button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint')) return;
  const now = Date.now();
  if (now - st.lastLogoTapAt < 300) return;
  st.lastLogoTapAt = now;
  const v = getActiveVideo(true);
  if (isWatchOrShortsPath() && v && !v.ended && (!v.paused || st.shouldBePlaying)) {
    // Prevent YouTube from tearing down the watch page before Safari locks into PiP
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    triggerPipAndNavHome(false);
  }
}

function initSwipeDownToPip() {
  if (st.swipeBound) return;
  st.swipeBound = true;
  let tracking = false, dragging = false, sx = 0, sy = 0, sAt = 0, ldx = 0, ldy = 0, moveOn = false;
  const hideHint = () => { const h = document.getElementById('ytp-safari-swipe-hint'); if (h) { h.style.display = 'none'; h.style.opacity = '0'; } };
  const stop = () => {
    tracking = false; dragging = false; hideHint();
    if (moveOn) { moveOn = false; safe(() => document.removeEventListener('touchmove', onMove, true)); }
  };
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
      if (h) { h.style.display = 'block'; h.style.opacity = String(Math.min(1, Math.max(0.25, ldy / 70))); h.textContent = ldy >= 65 ? '↓ Thả ngay → PiP & Trang chủ' : '↓ Vuốt xuống để thu nhỏ PiP'; }
    }
  }
  document.addEventListener('touchstart', (e) => {
    stop(); ldx = 0; ldy = 0;
    if (!/^\/(?:watch(?:\/|$)|live\/[^/?#]+)/.test(window.location.pathname || '') || !e.touches || e.touches.length !== 1 || document.fullscreenElement || document.webkitFullscreenElement) return;
    // Only track when page is at the top so scrolling up from comments never triggers PiP
    if ((window.scrollY || 0) > getTopScrollFloor() + 20) return;
    const v = getActiveVideo(true), tg = e.target;
    if (!v || v.paused || v.ended || v.webkitPresentationMode === 'fullscreen' || !tg || typeof tg.closest !== 'function') return;
    if (tg.closest('.ytp-progress-bar-container, .player-controls-bottom, [role="slider"], input, button, #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop') || !tg.closest('#player-container-id, #player, #movie_player, .html5-video-player')) return;
    tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; sAt = Date.now();
    if (!moveOn) { moveOn = true; document.addEventListener('touchmove', onMove, { passive: false, capture: true }); }
  }, { passive: true, capture: true });
  document.addEventListener('touchend', () => { const ok = tracking && dragging && ldy >= 65 && Math.abs(ldx) < ldy * 0.75 && Date.now() - sAt < 1200; stop(); if (ok) triggerPipAndNavHome(true); }, { passive: true, capture: true });
  document.addEventListener('touchcancel', stop, { passive: true, capture: true });
}

function restoreOriginalLogo() {
  safe(() => {
    document.querySelectorAll('.ytp-safari-premium-svg').forEach((n) => n.remove());
    document.querySelectorAll('.ytp-safari-orig-logo-hidden').forEach((n) => n.classList.remove('ytp-safari-orig-logo-hidden'));
    document.querySelectorAll('.ytp-safari-logo-host').forEach((n) => n.classList.remove('ytp-safari-logo-host'));
  });
}

function applyPremiumLogo(forceRefresh) {
  if (!st.globalLogoBound) { st.globalLogoBound = true; document.addEventListener('click', handleLogoTap, true); }
  if (!cfg.logoEnabled) { restoreOriginalLogo(); return; }
  const hdrs = document.querySelectorAll('ytm-mobile-topbar-renderer, header.mobile-topbar-header');
  const seen = new Set();
  (hdrs.length ? Array.from(hdrs) : [document]).forEach((hdr) => {
    if ((hdr !== document && hdr.parentElement && hdr.parentElement.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header')) || seen.has(hdr)) return;
    seen.add(hdr);
    const host = hdr.querySelector('ytm-home-logo button, ytm-home-logo a') || hdr.querySelector('button.mobile-topbar-header-endpoint, a.mobile-topbar-header-endpoint') || hdr.querySelector('ytm-home-logo') || hdr.querySelector('#home-icon');
    if (!host) return;
    const svgs = Array.from(hdr.querySelectorAll('.ytp-safari-premium-svg'));
    const fill = isDarkPage(host) ? '#FFFFFF' : '#212121';
    if (hdr !== document && typeof bindThemeObserver === 'function') bindThemeObserver(hdr);
    if (!forceRefresh && svgs.length === 1 && svgs[0].parentNode === host) { styleSvgWordmark(svgs[0], fill); return; }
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
  if (v) {
    st.lastScriptRateSetAt = Date.now();
    safe(() => { v.preservesPitch = true; v.webkitPreservesPitch = true; v.playbackRate = cfg.speed; });
  }
  const pill = document.getElementById('ytp-safari-speed-btn');
  if (pill) pill.textContent = `⚡ ${formatSpeed(cfg.speed)}`;
  syncWatchBarState();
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

  const opVal = el('span', { id: 'ytp-safari-opacity-val', textContent: `${Math.round(cfg.collapsedOpacity * 100)}%` });
  const opSlider = el('input', {
    id: 'ytp-safari-opacity-slider', type: 'range', min: '0.15', max: '1', step: '0.05',
    value: String(cfg.collapsedOpacity), className: 'ytp-ss-slider ytp-ss-opacity-slider'
  });
  opSlider.addEventListener('input', () => {
    cfg.collapsedOpacity = clampOpacity(opSlider.value);
    saveCfg();
    opSlider.value = String(cfg.collapsedOpacity);
    opVal.textContent = `${Math.round(cfg.collapsedOpacity * 100)}%`;
    syncWatchBarState();
  });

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
      el('div', { className: 'ytp-ss-opacity-box' }, [
        el('div', { className: 'ytp-ss-opacity-row' }, [el('span', { textContent: '👁 Độ mờ khi thu gọn' }), opVal]),
        opSlider
      ]),
      el('button', { id: 'ytp-safari-ctrl-sleep-btn', type: 'button', className: 'ytp-ss-sleep-btn', on: { click: () => { close(); openSleepSheet(); } } }),
      updBtn,
      el('button', { type: 'button', className: 'ytp-ss-close', textContent: 'Đóng', on: { click: close } })
    ])
  ]);
  (document.body || document.documentElement).appendChild(backdrop);
  refreshSleepUi();
}

const MENU_AUTO_COLLAPSE_MS = 5000;

function clearMenuAutoCollapse() {
  if (st.menuCollapseTimeoutId) {
    clearTimeout(st.menuCollapseTimeoutId);
    st.menuCollapseTimeoutId = null;
  }
}

function scheduleMenuAutoCollapse(reset = true) {
  if (cfg.menuCollapsed !== false) { clearMenuAutoCollapse(); return; }
  if (!reset && st.menuCollapseTimeoutId) return;
  clearMenuAutoCollapse();
  st.menuCollapseTimeoutId = setTimeout(() => {
    st.menuCollapseTimeoutId = null;
    if (cfg.menuCollapsed !== false) return;
    if (document.getElementById('ytp-safari-sheet-backdrop') || document.getElementById('ytp-safari-sleep-backdrop')) {
      scheduleMenuAutoCollapse(true);
      return;
    }
    if (!document.getElementById('ytp-safari-watch-bar')) return;
    cfg.menuCollapsed = true;
    saveCfg();
    syncWatchBarState();
  }, MENU_AUTO_COLLAPSE_MS);
}

function syncWatchBarState() {
  const bar = document.getElementById('ytp-safari-watch-bar');
  if (!bar) { clearMenuAutoCollapse(); return; }
  const collapsed = cfg.menuCollapsed !== false;
  if (collapsed) clearMenuAutoCollapse();
  const op = clampOpacity(cfg.collapsedOpacity);
  bar.classList.toggle('is-collapsed', collapsed);
  safe(() => bar.style.setProperty('--ytp-collapsed-opacity', String(op)));
  bar.style.opacity = collapsed ? String(op) : '1';
  const items = bar.querySelector('#ytp-safari-menu-items');
  if (items) {
    items.hidden = collapsed;
    safe(() => items.style.setProperty('display', collapsed ? 'none' : 'flex', 'important'));
  }
  const toggle = bar.querySelector('#ytp-safari-menu-toggle');
  if (toggle) {
    const sleepOn = st.sleepEndAt > Date.now();
    toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    toggle.setAttribute('aria-label', collapsed ? 'Mở menu điều khiển' : 'Thu gọn menu điều khiển');
    toggle.textContent = collapsed ? `⚡ ${formatSpeed(cfg.speed)}${sleepOn ? ' 🌙' : ''} ▸` : '◂';
  }
}

function ensureInlineControls() {
  const legacy = document.getElementById('ytp-safari-mini-bar');
  if (legacy) legacy.remove();
  const path = window.location.pathname || '', isWatch = /^\/(?:watch(?:\/|$)|live\/[^/?#]+)/.test(path), isShorts = /^\/shorts(?:\/|$)/.test(path);
  let bar = document.getElementById('ytp-safari-watch-bar');
  if (!isWatch && !isShorts) { clearMenuAutoCollapse(); if (bar) bar.remove(); return; }
  if (!document.getElementById('ytp-shield-safari-css') && typeof injectStyle === 'function') injectStyle();
  if (bar && (!bar.querySelector('#ytp-safari-menu-toggle') || !bar.querySelector('#ytp-safari-menu-items'))) {
    bar.remove();
    bar = null;
  }
  if (!bar) {
    bar = el('div', { id: 'ytp-safari-watch-bar', on: { click: (e) => e.stopPropagation() } }, [
      el('button', {
        id: 'ytp-safari-menu-toggle', type: 'button',
        on: {
          click: (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
            cfg.menuCollapsed = !(cfg.menuCollapsed !== false);
            saveCfg();
            syncWatchBarState();
            if (!cfg.menuCollapsed) scheduleMenuAutoCollapse(true);
          }
        }
      }),
      el('div', { id: 'ytp-safari-menu-items', className: 'ytp-safari-menu-items' }, [
        el('button', { id: 'ytp-safari-speed-btn', type: 'button', textContent: `⚡ ${formatSpeed(cfg.speed)}`, on: { click: (e) => { e.preventDefault(); e.stopPropagation(); scheduleMenuAutoCollapse(true); openControlSheet(); } } }),
        el('button', { id: 'ytp-safari-pip-btn', type: 'button', textContent: '⧉ PiP', on: { click: (e) => { e.preventDefault(); e.stopPropagation(); scheduleMenuAutoCollapse(true); triggerIosPip(false); } } }),
        el('button', { id: 'ytp-safari-sleep-btn', type: 'button', textContent: '🌙 Hẹn giờ', on: { click: (e) => { e.preventDefault(); e.stopPropagation(); scheduleMenuAutoCollapse(true); openSleepSheet(); } } })
      ])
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
      syncWatchBarState();
      if (cfg.menuCollapsed === false) scheduleMenuAutoCollapse(false);
      return;
    }
  }
  bar.classList.remove('ytp-safari-bar-inline'); bar.classList.add('ytp-safari-bar-floating');
  const body = document.body || document.documentElement;
  if (body && bar.parentNode !== body) body.appendChild(bar);
  syncWatchBarState();
  if (cfg.menuCollapsed === false) scheduleMenuAutoCollapse(false);
}
