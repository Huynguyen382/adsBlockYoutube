import { safe } from './helpers.js';
import { st } from './state.js';

export function dispatchSpaNav(href, endpoint, extra) {
  safe(() => {
    if (typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('navigate', { detail: Object.assign({ href, pushState: true, endpoint }, extra || {}) }));
    }
  });
}

export function restoreWatchPageFromPip(vid, sec, isShort) {
  if (!vid) {
    if (typeof st.releasePipProtection === 'function') st.releasePipProtection(false);
    return;
  }
  if (typeof st.releasePipProtection === 'function') st.releasePipProtection(true);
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
