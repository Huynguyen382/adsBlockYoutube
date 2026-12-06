(function () {
  'use strict';

  const CFG_KEY = '__uws_ext_cfg';
  const DEFAULTS = {
    adblockEnabled: true,
    universalAdblockEnabled: true,
    blockPopups: true,
    blockVideoAds: true,
    cleanReadingMode: true,
    hideAntiAdblock: true,
    disabledHosts: []
  };

  const AD_HOST_RE =
    /(?:^|\.)(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|taboola\.com|outbrain\.com|mgid\.com|popads\.net|popcash\.net|propellerads\.com|monetag\.com|adsterra\.com|highperformanceformat\.com|profitablegatecpm\.com|effectivegatecpm\.com|exoclick\.com|realsrv\.com|magsrv\.com|juicyads\.com|trafficjunky\.net|trafficstars\.com|hilltopads\.net|adcash\.com|acscdn\.com|galaksion\.com|clickadu\.com|admaven\.com|adspyglass\.com|tsyndicate\.com|admicro\.vn|eclick\.vn|ants\.vn|adtima\.vn|yomedia\.vn|vlitag\.com|blueseed\.tv|a-ads\.com|bet88|kubet|jun88|fb88|w88|188bet|hi88|shbet|new88|okvip|f8bet|789bet|mb66|qq88|go88|sunwin|rikvip|hitclub|ae888|sv388|vn88|m88|fun88|bk8|k8vn|qh88|sodo66|mu88|win79|b52club|iwin|789club)(?:\.|$|\/)/i;

  const AD_ATTR_TOKEN_RE =
    /(?:^|[-_\s])(?:catfish|quang-?cao|qc-?banner|banner-?qc|ads?-?banner|banner-?ads?|float(?:ing)?-?ads?|ads?-?float(?:ing)?|sticky-?ads?|ads?-?sticky|popup-?ads?|ads?-?popup|balloon-?ad|preload-?ad|adv-?box|ads?-?box|ads?-?wrapper|ads?-?container)(?:$|[-_\s])/i;

  const ANTI_ADBLOCK_TEXT_RE =
    /(?:tắt\s+(?:trình\s+)?chặn\s+quảng\s+cáo|tắt\s+adblock|phát\s+hiện\s+(?:bạn\s+đang\s+dùng\s+)?(?:trình\s+)?chặn\s+quảng\s+cáo|disable\s+(?:your\s+)?ad\s*block(?:er)?|turn\s+off\s+(?:your\s+)?ad\s*block(?:er)?|please\s+whitelist\s+this\s+site|ad\s*blocker\s+detected)/i;

  const SKIP_AD_TEXT_RE =
    /^(?:skip\s*ad(?:s)?|bỏ\s*qua\s*quảng\s*cáo|bỏ\s*qua|đóng\s*quảng\s*cáo|close\s*ad)$/i;

  function normalizeHost(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().toLowerCase().replace(/^www\./, '');
  }

  function isHostDisabled(host, disabledHosts) {
    const clean = normalizeHost(host);
    if (!clean || !Array.isArray(disabledHosts)) return false;
    return disabledHosts.some((entry) => {
      const h = normalizeHost(entry);
      return Boolean(h) && (clean === h || clean.endsWith(`.${h}`));
    });
  }

  function isLikelyAdBannerLink(href, currentOrigin) {
    if (!href || typeof href !== 'string') return false;
    try {
      const parsed = new URL(href, currentOrigin || 'https://example.com');
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (AD_HOST_RE.test(host)) return true;
      const curHost = currentOrigin ? new URL(currentOrigin).hostname.toLowerCase() : '';
      if (curHost && host !== curHost && /(?:\/(?:aff|click|go|out|redirect|promo|banner)\/|[?&](?:ref|aff|utm_campaign|banner|zoneid|clickid)=)/i.test(parsed.pathname + parsed.search)) {
        return true;
      }
      return false;
    } catch (err) {
      return AD_HOST_RE.test(href);
    }
  }

  function isAntiAdblockText(text) {
    if (!text || typeof text !== 'string') return false;
    return ANTI_ADBLOCK_TEXT_RE.test(text);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizeHost,
      isHostDisabled,
      isLikelyAdBannerLink,
      isAntiAdblockText
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const currentHost = normalizeHost(window.location && window.location.hostname || '');
  if (!currentHost || /(?:^|\.)youtube\.com$/.test(currentHost)) {
    return;
  }

  let currentCfg = Object.assign({}, DEFAULTS, { siteDisabled: false });

  function isActive() {
    return Boolean(currentCfg.adblockEnabled && currentCfg.universalAdblockEnabled && !currentCfg.siteDisabled);
  }

  function reportBlocked(count) {
    const n = Math.max(1, Number(count) || 1);
    try {
      chrome.runtime.sendMessage({ type: 'AD_BLOCKED_EVENT', count: n }, () => {
        void chrome.runtime.lastError;
      });
    } catch (err) {
      // Extension context may be invalidated
    }
  }

  function applyConfig(rawCfg) {
    const merged = Object.assign({}, DEFAULTS, rawCfg || {});
    const siteDisabled = isHostDisabled(currentHost, merged.disabledHosts);
    currentCfg = Object.assign({}, merged, { siteDisabled });

    const active = isActive();
    const payload = {
      adblockEnabled: Boolean(merged.adblockEnabled),
      universalAdblockEnabled: Boolean(merged.universalAdblockEnabled),
      blockPopups: Boolean(merged.blockPopups),
      blockVideoAds: Boolean(merged.blockVideoAds),
      cleanReadingMode: Boolean(merged.cleanReadingMode),
      hideAntiAdblock: Boolean(merged.hideAntiAdblock),
      siteDisabled
    };

    try {
      window.localStorage.setItem(CFG_KEY, JSON.stringify(payload));
    } catch (err) {
      // Ignore storage access errors in sandboxed iframes
    }

    const root = document.documentElement;
    if (root) {
      root.dataset.uwsAdblock = active ? 'on' : 'off';
      root.dataset.uwsReading = active && merged.cleanReadingMode ? 'on' : 'off';
      root.dataset.uwsVideo = active && merged.blockVideoAds ? 'on' : 'off';
      root.dataset.uwsAntiAdblock = active && merged.hideAntiAdblock ? 'on' : 'off';
      if (!active) {
        root.classList.remove('uws-scroll-unlocked');
      }
    }

    try {
      window.dispatchEvent(new CustomEvent('uws-ext-config-update', { detail: payload }));
    } catch (err) {
      // Ignore
    }

    if (active && document.body) {
      scheduleScan();
    }
  }

  function syncFromStorage() {
    try {
      chrome.storage.sync.get(DEFAULTS, (res) => {
        if (chrome.runtime.lastError) return;
        applyConfig(res || DEFAULTS);
      });
    } catch (err) {
      // Ignore
    }
  }

  syncFromStorage();

  window.addEventListener('uws-ext-ad-blocked', (evt) => {
    const count = Math.max(1, Number(evt && evt.detail && evt.detail.count) || 1);
    reportBlocked(count);
  });

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (
        changes.adblockEnabled ||
        changes.universalAdblockEnabled ||
        changes.blockPopups ||
        changes.blockVideoAds ||
        changes.cleanReadingMode ||
        changes.hideAntiAdblock ||
        changes.disabledHosts
      ) {
        syncFromStorage();
      }
    });
  } catch (err) {
    // Ignore
  }

  // =========================================================
  // Heuristic Cleaner: Catfish, Clickjack Overlays, Manga GIF Ads, Anti-Adblock Modals & Video Skip
  // =========================================================
  const hiddenSet = new WeakSet();

  function isProtectedStructuralElement(el) {
    if (!el || (el.nodeType !== undefined && el.nodeType !== 1)) return true;
    const tag = el.tagName;
    if (tag === 'HTML' || tag === 'BODY' || tag === 'HEAD' || tag === 'MAIN' || tag === 'ARTICLE' || tag === 'NAV' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'FORM' || tag === 'VIDEO' || tag === 'AUDIO') {
      return true;
    }
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'navigation' || role === 'main' || role === 'search') return true;
    if (typeof el.querySelector === 'function' && el.querySelector('video, main, article, nav, form')) {
      return true;
    }
    return false;
  }

  function markHidden(el) {
    if (!el || hiddenSet.has(el) || isProtectedStructuralElement(el)) return false;
    hiddenSet.add(el);
    el.classList.add('uws-hidden-ad');
    return true;
  }

  function runHeuristicScan() {
    if (!isActive() || !document.body) return;
    let newlyBlocked = 0;
    const origin = window.location.origin;

    // 1. Hide known third-party ad iframes
    const iframes = document.querySelectorAll('iframe[src]');
    for (let i = 0; i < iframes.length; i++) {
      const frame = iframes[i];
      if (hiddenSet.has(frame)) continue;
      const src = frame.getAttribute('src') || '';
      if (isLikelyAdBannerLink(src, origin)) {
        if (markHidden(frame)) newlyBlocked++;
      }
    }

    // 2. Manga / Novel inter-chapter ad & gambling GIF banner links
    if (currentCfg.cleanReadingMode) {
      const links = document.querySelectorAll('a[href]');
      for (let i = 0; i < links.length; i++) {
        const a = links[i];
        if (hiddenSet.has(a)) continue;
        const href = a.href || a.getAttribute('href') || '';
        if (!href || !isLikelyAdBannerLink(href, origin)) continue;

        const hasBannerMedia = Boolean(a.querySelector('img, picture, canvas, iframe'));
        const isKnownAdHost = AD_HOST_RE.test(href);
        if (hasBannerMedia || isKnownAdHost) {
          // If parent is a small ad wrapper (e.g. .catfish / .banner-qc), hide wrapper; else hide anchor
          const parent = a.parentElement;
          const parentSig = parent ? `${parent.id || ''} ${parent.className || ''}` : '';
          const targetToHide = parent && AD_ATTR_TOKEN_RE.test(parentSig) && !isProtectedStructuralElement(parent) ? parent : a;
          if (markHidden(targetToHide)) newlyBlocked++;
        }
      }
    }

    // 3. Fixed/sticky catfish banners, transparent clickjack overlays & anti-adblock modals
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const candidates = document.querySelectorAll('div, section, aside, a');

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (hiddenSet.has(el) || isProtectedStructuralElement(el)) continue;

      const sig = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
      if (currentCfg.cleanReadingMode && AD_ATTR_TOKEN_RE.test(sig)) {
        if (markHidden(el)) newlyBlocked++;
        continue;
      }

      let cs;
      try {
        cs = window.getComputedStyle(el);
      } catch (err) {
        continue;
      }
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;

      const pos = cs.position;
      if (pos !== 'fixed' && pos !== 'sticky' && pos !== 'absolute') continue;

      const zIndex = parseInt(cs.zIndex, 10) || 0;
      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      if (!rect || rect.width < 40 || rect.height < 24) continue;

      // 3a. Transparent click-hijack overlay covering a huge area or sitting at ultra-high z-index with no text
      if (currentCfg.blockPopups && zIndex >= 900 && rect.width >= vw * 0.45 && rect.height >= vh * 0.35) {
        const textLen = (el.textContent || '').trim().length;
        const opacity = Number(cs.opacity);
        const bg = String(cs.backgroundColor || '');
        const isTransparent = (Number.isFinite(opacity) && opacity < 0.06) || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)';
        if (textLen === 0 && isTransparent && !el.querySelector('img, svg, canvas, video, input, button')) {
          if (markHidden(el)) newlyBlocked++;
          continue;
        }
      }

      // 3b. Fixed/sticky catfish ad banner with external ad/gif link
      if (currentCfg.cleanReadingMode && (pos === 'fixed' || pos === 'sticky') && zIndex >= 10) {
        const adAnchor = el.querySelector('a[href]');
        if (adAnchor && isLikelyAdBannerLink(adAnchor.href || adAnchor.getAttribute('href') || '', origin)) {
          const allAnchors = el.querySelectorAll('a[href]');
          if (allAnchors.length <= 4 && markHidden(el)) {
            newlyBlocked++;
            continue;
          }
        }
      }

      // 3c. Anti-Adblock blocking modal & scroll-lock recovery
      if (currentCfg.hideAntiAdblock && pos === 'fixed' && zIndex >= 100 && rect.width >= vw * 0.25) {
        const text = (el.textContent || '').trim();
        if (text.length > 15 && text.length < 900 && isAntiAdblockText(text)) {
          if (markHidden(el)) {
            newlyBlocked++;
            if (document.documentElement) {
              document.documentElement.classList.add('uws-scroll-unlocked');
            }
            if (document.body && document.body.style && document.body.style.overflow === 'hidden') {
              document.body.style.overflow = '';
            }
          }
        }
      }
    }

    // 4. Non-YouTube video player "Skip Ad / Bỏ qua quảng cáo" auto-clicker
    if (currentCfg.blockVideoAds) {
      const skipCandidates = document.querySelectorAll(
        '.jw-skip, .vjs-skip-ad-button, .vast-skip-button, button[class*="skip-ad"], button[class*="skipAd"], a[class*="skip-ad"]'
      );
      for (let i = 0; i < skipCandidates.length; i++) {
        const btn = skipCandidates[i];
        const label = (btn.textContent || btn.getAttribute('aria-label') || '').trim();
        if (!label || SKIP_AD_TEXT_RE.test(label) || /skip|bỏ qua/i.test(label)) {
          try {
            btn.click();
            newlyBlocked++;
          } catch (err) {}
        }
      }
    }

    if (newlyBlocked > 0) {
      reportBlocked(newlyBlocked);
    }
  }

  let scanTimer = null;
  function scheduleScan() {
    if (scanTimer || !isActive()) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      runHeuristicScan();
    }, 280);
  }

  function startObserver() {
    runHeuristicScan();
    [500, 1500, 3500].forEach((ms) => setTimeout(runHeuristicScan, ms));

    const target = document.body || document.documentElement;
    if (target && typeof MutationObserver === 'function') {
      new MutationObserver(() => {
        if (!document.hidden) scheduleScan();
      }).observe(target, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
