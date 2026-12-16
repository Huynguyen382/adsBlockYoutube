import { SEARCH_HIST_KEY } from '../core/constants.js';
import { el, origFetch, origParse, safe, safeAsync } from '../core/helpers.js';
import { dispatchSpaNav } from '../core/navigation.js';
import { enforceTopScrollFloor, syncBannerLockClass, unlockTopbar } from './banner-lock.js';
import { isDarkPage, SVG_NS } from './ui-controls.js';

const suggestCache = new Map();
let suggestAbortCtrl = null, searchOverlayBound = false, searchDebounceId = null;

function mkUiSvg(d, size = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  [['viewBox', '0 0 24 24'], ['width', String(size)], ['height', String(size)], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']].forEach(([k, v]) => svg.setAttribute(k, v));
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', d);
  svg.appendChild(p);
  return svg;
}

function loadSearchHistory() {
  return safe(() => {
    const raw = window.localStorage && window.localStorage.getItem(SEARCH_HIST_KEY);
    const arr = raw ? origParse.call(JSON, raw) : [];
    return Array.isArray(arr) ? arr.filter((s) => typeof s === 'string' && s.trim()).slice(0, 15) : [];
  }, []);
}

function saveSearchHistory(q) {
  const term = String(q || '').trim();
  if (!term) return;
  safe(() => {
    const next = [term, ...loadSearchHistory().filter((s) => s.toLowerCase() !== term.toLowerCase())].slice(0, 15);
    if (window.localStorage) window.localStorage.setItem(SEARCH_HIST_KEY, JSON.stringify(next));
  });
}

function parseSuggestPayload(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  let body = raw.trim();
  if (body.startsWith(")]}'")) { const nl = body.indexOf('\n'); if (nl !== -1) body = body.slice(nl + 1).trim(); }
  if (!body.startsWith('[')) {
    const s = body.indexOf('['), e = body.lastIndexOf(']');
    if (s === -1 || e <= s) return [];
    body = body.slice(s, e + 1);
  }
  const parsed = safe(() => origParse.call(JSON, body), null);
  if (!Array.isArray(parsed) || !Array.isArray(parsed[1])) return [];
  const seen = new Set(), out = [];
  for (const item of parsed[1]) {
    const txt = typeof item === 'string' ? item : (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : '');
    const clean = txt.trim();
    if (clean && !seen.has(clean.toLowerCase())) { seen.add(clean.toLowerCase()); out.push(clean); }
    if (out.length >= 12) break;
  }
  return out;
}

async function fetchSearchSuggestions(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cacheKey = q.toLowerCase();
  if (suggestCache.has(cacheKey)) {
    const hit = suggestCache.get(cacheKey);
    suggestCache.delete(cacheKey);
    suggestCache.set(cacheKey, hit);
    return hit;
  }
  const fn = origFetch || (typeof window.fetch === 'function' ? window.fetch.bind(window) : null);
  if (!fn) return [];
  if (suggestAbortCtrl) { safe(() => suggestAbortCtrl.abort()); suggestAbortCtrl = null; }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  suggestAbortCtrl = ctrl;
  const hl = encodeURIComponent(String((document.documentElement && document.documentElement.lang) || 'vi').slice(0, 5));
  const url = `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&xhr=t&hl=${hl}&q=${encodeURIComponent(q)}`;
  const list = await safeAsync(async () => {
    const opts = ctrl ? { credentials: 'omit', signal: ctrl.signal } : { credentials: 'omit' };
    const res = await fn(url, opts);
    if (!res || res.ok === false || typeof res.text !== 'function') return [];
    return parseSuggestPayload(await res.text());
  }, []);
  if (suggestAbortCtrl === ctrl) suggestAbortCtrl = null;
  if (list.length) {
    if (suggestCache.size >= 40) suggestCache.delete(suggestCache.keys().next().value);
    suggestCache.set(cacheKey, list);
  }
  return list;
}

export function closeAppSearchOverlay() {
  if (searchDebounceId) {
    clearTimeout(searchDebounceId);
    searchDebounceId = null;
  }
  if (suggestAbortCtrl) {
    safe(() => suggestAbortCtrl.abort());
    suggestAbortCtrl = null;
  }
  const ov = document.getElementById('ytp-safari-search-overlay');
  if (ov) {
    ov.remove();
    syncBannerLockClass();
    enforceTopScrollFloor(false);
  }
}

function submitAppSearch(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return false;
  const alreadySameQuery = readCurrentSearchQuery() === q;
  saveSearchHistory(q);
  closeAppSearchOverlay();
  unlockTopbar();
  const targetUrl = `/results?search_query=${encodeURIComponent(q)}`;
  const beforeHref = window.location.href;
  const targetAbs = safe(() => new URL(targetUrl, beforeHref).href, targetUrl);
  dispatchSpaNav(targetUrl, { searchEndpoint: { query: q }, commandMetadata: { webCommandMetadata: { url: targetUrl, webPageType: 'WEB_PAGE_TYPE_SEARCH', rootVe: 4724 } } });
  setTimeout(() => {
    if (!alreadySameQuery && window.location.href === beforeHref && beforeHref !== targetAbs) window.location.assign(targetUrl);
  }, 700);
  return true;
}

function readCurrentSearchQuery() {
  return safe(() => {
    if ((window.location.pathname || '') !== '/results') return '';
    const m = String((window.location && window.location.search) || window.location.href || '').match(/[?&]search_query=([^&#]+)/);
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
  }, '');
}

function findSearchTrigger(t) {
  if (!t || typeof t.closest !== 'function') return null;
  if (t.closest('#ytp-safari-search-overlay, #ytp-safari-watch-bar, #ytp-safari-sheet-backdrop, #ytp-safari-sleep-backdrop, .ytp-safari-logo-host, ytm-home-logo')) return null;
  const btn = t.closest('button, a, ytm-icon-button, [role="button"], ytm-searchbox, #search-icon-legacy');
  if (!btn || !btn.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar, ytm-searchbox')) return null;
  const lbl = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`.toLowerCase();
  if (/giọng nói|voice|micr|microphone|tài khoản|account|avatar|menu|trình đơn|settings|cài đặt|create|tạo|notifications|thông báo|home|trang chủ|quay lại|back/.test(lbl)) return null;
  if (btn.tagName === 'YTM-SEARCHBOX' || btn.id === 'search-icon-legacy' || /search|tìm/.test(lbl)) return btn;
  if (btn.classList && (btn.classList.contains('topbar-menu-button-search') || btn.classList.contains('mobile-topbar-header-search'))) return btn;
  const key = String(btn.getAttribute('key') || btn.id || '').toLowerCase();
  if (key.includes('search')) return btn;
  return btn.querySelector && btn.querySelector('svg path[d*="20.87"], svg path[d*="16.296"], svg path[d*="15.5 14"]') ? btn : null;
}

function openAppSearchOverlay(prefill) {
  closeAppSearchOverlay();
  unlockTopbar();
  const dark = isDarkPage(document.body);
  let seq = 0;

  const input = el('input', {
    id: 'ytp-safari-search-input',
    type: 'search',
    placeholder: 'Tìm kiếm trên YouTube',
    value: prefill || '',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false
  });
  input.setAttribute('enterkeyhint', 'search');
  const clearBtn = el('button', { id: 'ytp-safari-search-clear', type: 'button', 'aria-label': 'Xóa từ khóa' }, [mkUiSvg('M18 6L6 18M6 6l12 12', 18)]);
  const listEl = el('div', { id: 'ytp-safari-search-list' });
  const syncClear = () => { clearBtn.style.display = input.value ? 'flex' : 'none'; };
  const focusInput = () => safe(() => { if (typeof input.focus === 'function') input.focus(); });

  const buildMatchSpan = (text, typed) => {
    const span = el('span', { className: 'ytp-search-text' });
    const q = String(typed || '').trim().toLowerCase();
    if (!q) { span.textContent = text; return span; }
    const lower = text.toLowerCase();
    if (lower.startsWith(q) && q.length < text.length) {
      span.appendChild(el('span', { textContent: text.slice(0, q.length) }));
      span.appendChild(el('span', { className: 'ytp-search-bold', textContent: text.slice(q.length) }));
    } else {
      span.appendChild(el('span', { className: 'ytp-search-bold', textContent: text }));
    }
    return span;
  };

  const renderRows = (items, typed) => {
    while (listEl.firstChild) listEl.firstChild.remove();
    const trimmed = String(typed || '').trim();
    if (!trimmed && items.length) {
      listEl.appendChild(el('div', { className: 'ytp-search-sec-hdr' }, [
        el('span', { textContent: 'Tìm kiếm gần đây' }),
        el('button', { type: 'button', className: 'ytp-search-clear-hist', textContent: 'Xóa tất cả', on: { click: () => { safe(() => window.localStorage && (window.localStorage.removeItem ? window.localStorage.removeItem(SEARCH_HIST_KEY) : window.localStorage.setItem(SEARCH_HIST_KEY, '[]'))); renderRows([], ''); focusInput(); } } })
      ]));
    }
    if (!items.length) {
      listEl.appendChild(el('div', { className: 'ytp-search-empty', textContent: trimmed ? `Nhấn Tìm để tìm "${trimmed}"` : 'Nhập từ khóa để tìm video trên YouTube' }));
      return;
    }
    items.forEach(({ text, isHistory }) => {
      const row = el('div', { className: 'ytp-search-row', role: 'button', tabIndex: 0 }, [
        el('span', { className: 'ytp-search-ico', 'aria-hidden': 'true' }, [
          mkUiSvg(isHistory ? 'M12 6v6l4 2M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z' : 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.35-4.35', 20)
        ]),
        buildMatchSpan(text, trimmed),
        el('button', {
          type: 'button',
          className: 'ytp-search-fill',
          'aria-label': 'Điền vào ô tìm kiếm',
          on: { click: (e) => { e.stopPropagation(); if (searchDebounceId) { clearTimeout(searchDebounceId); searchDebounceId = null; } input.value = `${text} `; syncClear(); focusInput(); refreshList(); } }
        }, [mkUiSvg('M17 17L7 7M7 7v9M7 7h9', 18)])
      ]);
      row.addEventListener('click', () => submitAppSearch(text));
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); submitAppSearch(text); } });
      listEl.appendChild(row);
    });
  };

  const refreshList = async () => {
    const q = input.value.trim(), mySeq = ++seq, hist = loadSearchHistory();
    if (!q) { renderRows(hist.map((t) => ({ text: t, isHistory: true })), ''); return; }
    const lower = q.toLowerCase();
    const matchedHist = hist.filter((h) => h.toLowerCase().includes(lower)).slice(0, 4).map((t) => ({ text: t, isHistory: true }));
    renderRows(matchedHist, q);
    const remote = await fetchSearchSuggestions(q);
    if (mySeq !== seq || !document.getElementById('ytp-safari-search-overlay')) return;
    const seen = new Set(matchedHist.map((h) => h.text.toLowerCase()));
    const merged = [...matchedHist];
    for (const r of remote) { if (!seen.has(r.toLowerCase())) { seen.add(r.toLowerCase()); merged.push({ text: r, isHistory: false }); } }
    renderRows(merged.slice(0, 12), q);
  };

  clearBtn.addEventListener('click', () => { if (searchDebounceId) { clearTimeout(searchDebounceId); searchDebounceId = null; } input.value = ''; syncClear(); refreshList(); focusInput(); });
  input.addEventListener('input', () => {
    syncClear();
    if (searchDebounceId) clearTimeout(searchDebounceId);
    searchDebounceId = setTimeout(() => { searchDebounceId = null; refreshList(); }, 130);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitAppSearch(input.value); }
    else if (e.key === 'Escape') { e.preventDefault(); closeAppSearchOverlay(); }
  });

  const form = el('form', { className: 'ytp-search-pill', on: { submit: (e) => { e.preventDefault(); submitAppSearch(input.value); } } }, [
    input,
    clearBtn,
    el('button', { type: 'submit', className: 'ytp-search-go', 'aria-label': 'Tìm kiếm' }, [mkUiSvg('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.35-4.35', 19)])
  ]);

  const overlay = el('div', { id: 'ytp-safari-search-overlay', className: dark ? 'ytp-search-dark' : 'ytp-search-light' }, [
    el('div', { className: 'ytp-search-hdr' }, [
      el('button', { type: 'button', className: 'ytp-search-back', 'aria-label': 'Quay lại', on: { click: closeAppSearchOverlay } }, [mkUiSvg('M19 12H5M12 19l-7-7 7-7', 22)]),
      form
    ]),
    listEl
  ]);

  (document.body || document.documentElement).appendChild(overlay);
  syncBannerLockClass();
  syncClear();
  focusInput();
  refreshList();
}

export function initAppSearchOverlay() {
  if (searchOverlayBound) return;
  searchOverlayBound = true;
  document.addEventListener('touchstart', (e) => {
    const t = e && e.target;
    if (t && typeof t.closest === 'function' && t.closest('ytm-mobile-topbar-renderer, header.mobile-topbar-header, #header-bar')) unlockTopbar();
  }, { passive: true, capture: true });
  document.addEventListener('click', (e) => {
    const btn = findSearchTrigger(e && e.target);
    if (!btn) return;
    unlockTopbar();
    e.preventDefault(); e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    openAppSearchOverlay(readCurrentSearchQuery());
  }, true);
}
