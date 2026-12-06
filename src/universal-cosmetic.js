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

  // Legitimate social / reference / platform domains that must NEVER be mistaken for rotating ad banners
  const SAFE_EXTERNAL_HOST_RE =
    /(?:^|\.)(?:google\.com|googleapis\.com|gstatic\.com|youtube\.com|youtu\.be|facebook\.com|fb\.com|messenger\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|discord\.com|discord\.gg|t\.me|telegram\.me|telegram\.org|reddit\.com|github\.com|gitlab\.com|wikipedia\.org|myanimelist\.net|anilist\.co|imdb\.com|themoviedb\.org|mangadex\.org|patreon\.com|ko-fi\.com|paypal\.com|momo\.vn|zalopay\.vn|play\.google\.com|apps\.apple\.com|cloudflare\.com|vimeo\.com|dailymotion\.com|twitch\.tv|bilibili\.com)(?:$)/i;

  const AD_HOST_RE =
    /(?:^|\.)(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|taboola\.com|outbrain\.com|mgid\.com|popads\.net|popcash\.net|propellerads\.com|monetag\.com|adsterra\.com|highperformanceformat\.com|profitablegatecpm\.com|effectivegatecpm\.com|exoclick\.com|realsrv\.com|magsrv\.com|juicyads\.com|trafficjunky\.net|trafficstars\.com|hilltopads\.net|adcash\.com|acscdn\.com|galaksion\.com|clickadu\.com|admaven\.com|adspyglass\.com|tsyndicate\.com|admicro\.vn|eclick\.vn|ants\.vn|adtima\.vn|yomedia\.vn|vlitag\.com|blueseed\.tv|a-ads\.com|bet88|8xbet|vsbet|kubet|jun88|fb88|w88|188bet|hi88|shbet|new88|okvip|f8bet|789bet|mb66|qq88|go88|sunwin|rikvip|hitclub|ae888|sv388|vn88|m88|fun88|bk8|k8vn|qh88|sodo66|mu88|win79|b52club|iwin|789club|f168|ok9|rr88|78win|kwin|vn138|nohu|sin88|may88|sv88|five88|red88|lucky88|debet|nbet|ta88|uk88|zbet|lode88|mu9|sky88|xo88|one88|fc88|v9bet|dafabet|cmd368|bong88|tx88|manclub|gemwin|nhatvip|yo88|vip79|sumvip|bayvip|u888|j88|abc8|ww88|77win|8kbet|33win|69vn|99ok|hb88|kuwin|vipwin|king88|good88|mm99|cwin|pg88|tg88|123b|onbet|s666|tk88|typhu88|ee88|vwin|aw8|me88|eu9|388bet|bong99|mibet|fabet|oxbet|11bet|dabet|lu88|co88|vb88|net88|dom88|son88|tip88|soc88|rio66|vin777|sa88|ga88|keo88|top88|max88|big88|vn68|vin88|suncity|taixiu|xocdia|nhacai|keonhacai|gamebai|68gamebai|bancah5|casino)(?:\.|$|\/|[a-z0-9-]*\.)/i;

  // Catches rotating Vietnamese/Asian online gambling domains (e.g., *88.*, *bet.*, *win.*, *vip.*, *club.*, *168.*)
  const GAMBLING_DOMAIN_PATTERN_RE =
    /^(?:www\.|m\.|play\.|link\.|go\.)?[a-z0-9-]{2,14}(?:88|66|68|79|86|99|168|365|789|bet|win|vip|club|slot|casino)(?:\d{0,3})?\.[a-z]{2,10}$/i;

  const SAME_ORIGIN_AD_PATH_RE =
    /^\/(?:go|out|redirect|click|qc|ads?|adv|banner|partner|sponsor|promo)\b/i;

  const GAMBLING_MEDIA_RE =
    /(?:nha-?cai|ca-?cuoc|tai-?xiu|no-?hu|ban-?ca|xoc-?dia|da-?ga|lo-?de|game-?bai|casino|khuyen-?mai|nap-?dau|hoan-?tra|tang-?code|code-?tan-?thu|banner-?qc|quang-?cao|catfish|balloon|float-?ad|ads?-?\d+x\d+|\b\d{3,4}x(?:50|60|80|90|100|120|150|250|300|600)\b|bet88|8xbet|vsbet|kubet|jun88|hi88|shbet|new88|f8bet|789bet|okvip|go88|sunwin|hitclub|rikvip|mb66|f168|qq88|rr88|78win|u888|j88|abc8|ww88|8kbet|33win|69vn|99ok|hb88|kuwin|king88|good88|pg88|cwin|s666|tk88|ee88|vin88|suncity)/i;

  const AD_ATTR_TOKEN_RE =
    /(?:^|[-_\s])(?:catfish|pc-?catfish|mb-?catfish|quang-?cao|qc-?banner|banner-?qc|ads?-?banner|banner-?ads?|float(?:ing)?-?ads?|ads?-?float(?:ing)?|ads?-?left|ads?-?right|ads?-?top|ads?-?bottom|sticky-?ads?|ads?-?sticky|popup-?ads?|ads?-?popup|balloon-?ad|preload-?ad|preload-?banner|adv-?box|ads?-?box|box-?ads?|ads?-?wrapper|ads?-?container|under-?player-?ads?|above-?player-?ads?)(?:$|[-_\s])/i;

  const ANTI_ADBLOCK_TEXT_RE =
    /(?:tắt\s+(?:trình\s+)?chặn\s+quảng\s+cáo|tắt\s+adblock|phát\s+hiện\s+(?:bạn\s+đang\s+dùng\s+)?(?:trình\s+)?chặn\s+quảng\s+cáo|disable\s+(?:your\s+)?ad\s*block(?:er)?|turn\s+off\s+(?:your\s+)?ad\s*block(?:er)?|please\s+whitelist\s+this\s+site|ad\s*blocker\s+detected)/i;

  const SKIP_AD_TEXT_RE =
    /^(?:skip\s*ad(?:s)?|bỏ\s*qua\s*quảng\s*cáo|bỏ\s*qua|đóng\s*quảng\s*cáo|close\s*ad)$/i;

  const CLOSE_BTN_TEXT_RE = /^(?:x|×|✕|✖|đóng|close|tắt|bỏ qua|tắt quảng cáo|đóng quảng cáo)$/i;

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

  function isCrossOriginExternal(href, currentOrigin) {
    if (!href || typeof href !== 'string') return false;
    try {
      const parsed = new URL(href, currentOrigin || 'https://example.com');
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (SAFE_EXTERNAL_HOST_RE.test(host)) return false;
      if (!currentOrigin) return true;
      const curHost = normalizeHost(new URL(currentOrigin).hostname);
      const destHost = normalizeHost(host);
      if (!destHost || destHost === curHost || destHost.endsWith(`.${curHost}`) || curHost.endsWith(`.${destHost}`)) {
        return false;
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  function isLikelyAdBannerLink(href, currentOrigin) {
    if (!href || typeof href !== 'string') return false;
    try {
      const parsed = new URL(href, currentOrigin || 'https://example.com');
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (SAFE_EXTERNAL_HOST_RE.test(host)) return false;
      if (AD_HOST_RE.test(host)) return true;

      const curHost = currentOrigin ? normalizeHost(new URL(currentOrigin).hostname) : '';
      const destHost = normalizeHost(host);
      const isExternal = Boolean(curHost && destHost && destHost !== curHost && !destHost.endsWith(`.${curHost}`));

      if (isExternal && GAMBLING_DOMAIN_PATTERN_RE.test(host)) {
        return true;
      }
      if (!isExternal && SAME_ORIGIN_AD_PATH_RE.test(parsed.pathname)) {
        return true;
      }
      if (
        isExternal &&
        /(?:\/(?:aff|click|go|out|redirect|promo|banner|register|dang-ky)\/|[?&](?:ref|aff|aff_id|utm_campaign|banner|zoneid|clickid|a|u)=)/i.test(
          parsed.pathname + parsed.search
        )
      ) {
        return true;
      }
      return false;
    } catch (err) {
      return AD_HOST_RE.test(href);
    }
  }

  function isGamblingMediaSignal(src, alt) {
    const s = String(src || '');
    const a = String(alt || '');
    return GAMBLING_MEDIA_RE.test(s) || GAMBLING_MEDIA_RE.test(a);
  }

  function isAntiAdblockText(text) {
    if (!text || typeof text !== 'string') return false;
    return ANTI_ADBLOCK_TEXT_RE.test(text);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizeHost,
      isHostDisabled,
      isCrossOriginExternal,
      isLikelyAdBannerLink,
      isGamblingMediaSignal,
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

  function applyConfig(rawCfg, skipScan) {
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

    if (!skipScan && active && document.body) {
      scheduleScan();
    }
  }

  // Apply cached config SYNCHRONOUSLY at document_start (0ms, BEFORE first paint!)
  // so CSS cosmetic rules hide popups & banners immediately without waiting for async chrome.storage IPC.
  (function applyInitialSyncConfig() {
    let initial = DEFAULTS;
    try {
      const cachedRaw = window.localStorage && window.localStorage.getItem(CFG_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && typeof parsed === 'object') {
          initial = Object.assign({}, DEFAULTS, parsed);
          if (parsed.siteDisabled) {
            initial.disabledHosts = [currentHost];
          }
        }
      }
    } catch (err) {}
    applyConfig(initial, true);
  })();

  function syncFromStorage() {
    try {
      chrome.storage.sync.get(DEFAULTS, (res) => {
        if (chrome.runtime.lastError) return;
        applyConfig(res || DEFAULTS, false);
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
  // Precision Anti-Gambling & Banner Cleaner (Domain-Agnostic + Structural + Heuristic)
  // =========================================================
  const hiddenSet = new WeakSet();

  function isProtectedStructuralElement(el) {
    if (!el || (el.nodeType !== undefined && el.nodeType !== 1)) return true;
    const tag = el.tagName;
    if (
      tag === 'HTML' ||
      tag === 'BODY' ||
      tag === 'HEAD' ||
      tag === 'MAIN' ||
      tag === 'ARTICLE' ||
      tag === 'NAV' ||
      tag === 'HEADER' ||
      tag === 'FOOTER' ||
      tag === 'FORM' ||
      tag === 'VIDEO' ||
      tag === 'AUDIO'
    ) {
      return true;
    }
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'navigation' || role === 'main' || role === 'search') return true;
    if (typeof el.querySelector === 'function' && el.querySelector('video, main, article, nav, form, input[type="search"]')) {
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

  // If hiding an ad leaves its immediate wrapper holding only hidden ads + a tiny "X / Đóng" close button, collapse wrapper too
  function collapseEmptyAdWrapper(el) {
    let cur = el && (el.parentElement || el.parentNode);
    for (let depth = 0; depth < 2 && cur; depth++) {
      if (hiddenSet.has(cur) || isProtectedStructuralElement(cur)) break;
      const children = cur.children || [];
      let hasRealContent = false;
      for (let i = 0; i < children.length; i++) {
        const ch = children[i];
        if (hiddenSet.has(ch) || ch.classList.contains('uws-hidden-ad')) continue;
        const txt = (ch.textContent || '').trim();
        const isSmallClose =
          (ch.tagName === 'BUTTON' || ch.tagName === 'SPAN' || ch.tagName === 'A' || ch.tagName === 'DIV') &&
          (CLOSE_BTN_TEXT_RE.test(txt) || (txt.length <= 2 && /close|dismiss|hide|off/i.test(`${ch.id || ''} ${ch.className || ''}`)));
        if (!isSmallClose) {
          hasRealContent = true;
          break;
        }
      }
      if (!hasRealContent && (cur.textContent || '').trim().length <= 24) {
        markHidden(cur);
        cur = cur.parentElement || cur.parentNode;
      } else {
        break;
      }
    }
  }

  function getElementDimensions(el) {
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    const w = (rect && rect.width) || el.naturalWidth || el.width || 0;
    const h = (rect && rect.height) || el.naturalHeight || el.height || 0;
    return { w, h, rect };
  }

  function isBannerAspect(w, h) {
    if (w < 120 || h < 30) return false;
    const ratio = w / h;
    // Wide leaderboard / catfish strip (e.g. 728x90, 970x90, 1200x120, 320x100)
    if (w >= 220 && ratio >= 2.2) return true;
    // Tall skyscraper wing banner (e.g. 160x600, 120x600)
    if (h >= 220 && h / w >= 1.8) return true;
    // Standard IAB square/rectangle ad (e.g. 300x250, 336x280)
    if (w >= 250 && w <= 380 && h >= 200 && h <= 340) return true;
    return false;
  }

  function isGifSrc(src) {
    return /\.gif(?:$|[?#])/i.test(String(src || ''));
  }

  function isAnimatedOrBannerMedia(img) {
    if (!img) return false;
    const src = img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-original') || img.src || '';
    const alt = img.getAttribute('alt') || img.getAttribute('title') || '';
    if (isGifSrc(src) || isGamblingMediaSignal(src, alt)) return true;
    const { w, h } = getElementDimensions(img);
    return isBannerAspect(w, h);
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
        if (markHidden(frame)) {
          collapseEmptyAdWrapper(frame);
          newlyBlocked++;
        }
      }
    }

    // 2. Domain-agnostic Gambling / Banner Link Killer (catches rotating random gambling domains!)
    if (currentCfg.cleanReadingMode) {
      const links = document.querySelectorAll('a[href]');
      for (let i = 0; i < links.length; i++) {
        const a = links[i];
        if (hiddenSet.has(a)) continue;
        const href = a.href || a.getAttribute('href') || '';
        if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;

        const knownAdLink = isLikelyAdBannerLink(href, origin);
        const crossOrigin = isCrossOriginExternal(href, origin);
        if (!knownAdLink && !crossOrigin) continue;

        const img = a.querySelector('img');
        const hasMedia = Boolean(img || a.querySelector('picture, canvas, iframe'));
        const textLen = (a.textContent || '').trim().length;
        const targetBlank = (a.getAttribute('target') || '').toLowerCase() === '_blank';
        const relStr = (a.getAttribute('rel') || '').toLowerCase();
        const isAdRel = /nofollow|sponsored|ugc/.test(relStr);

        let shouldHide = false;
        if (knownAdLink && (hasMedia || textLen <= 40 || targetBlank)) {
          shouldHide = true;
        } else if (crossOrigin && img && textLen <= 28) {
          // Cross-origin image-only link (not on safe social list):
          // On anime/movie/manga sites, real content links are same-origin; cross-origin banner/GIF links are gambling ads!
          if (isAnimatedOrBannerMedia(img) || targetBlank || isAdRel) {
            shouldHide = true;
          }
        } else if (crossOrigin && !hasMedia && textLen === 0 && targetBlank) {
          // Background-image banner anchor with zero text
          try {
            const bgImg = window.getComputedStyle(a).backgroundImage;
            if (bgImg && bgImg !== 'none') shouldHide = true;
          } catch (e) {}
        }

        if (shouldHide) {
          const parent = a.parentElement || a.parentNode;
          const parentSig = parent ? `${parent.id || ''} ${typeof parent.className === 'string' ? parent.className : ''}` : '';
          const targetToHide = parent && AD_ATTR_TOKEN_RE.test(parentSig) && !isProtectedStructuralElement(parent) ? parent : a;
          if (markHidden(targetToHide)) {
            collapseEmptyAdWrapper(targetToHide);
            newlyBlocked++;
          }
        }
      }

      // 2b. Standalone gambling GIF / onclick-only banner images (no <a href> wrapper at all!)
      const imgs = document.querySelectorAll('img');
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        if (hiddenSet.has(img)) continue;
        const src = img.getAttribute('src') || img.getAttribute('data-src') || img.src || '';
        const alt = img.getAttribute('alt') || img.getAttribute('title') || '';
        const hasOnClick = Boolean(img.getAttribute('onclick') || ((img.parentElement || img.parentNode) && (img.parentElement || img.parentNode).getAttribute && (img.parentElement || img.parentNode).getAttribute('onclick')));
        const gamblingSignal = isGamblingMediaSignal(src, alt);
        const gifBanner = isGifSrc(src);
        const { w, h } = getElementDimensions(img);

        if (
          gamblingSignal ||
          (gifBanner && (hasOnClick || isBannerAspect(w, h))) ||
          (hasOnClick && isBannerAspect(w, h))
        ) {
          if (markHidden(img)) {
            collapseEmptyAdWrapper(img);
            newlyBlocked++;
          }
        }
      }
    }

    // 3. Fixed/sticky catfish, left/right wing skyscrapers, preload popups, transparent clickjack overlays & anti-adblock modals
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const candidates = document.querySelectorAll('div, section, aside, a');

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (hiddenSet.has(el) || isProtectedStructuralElement(el)) continue;

      const sig = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
      if (currentCfg.cleanReadingMode && AD_ATTR_TOKEN_RE.test(sig)) {
        if (markHidden(el)) {
          collapseEmptyAdWrapper(el);
          newlyBlocked++;
        }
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

      // 3a. Transparent click-hijack overlay covering a huge area at high z-index with no text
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

      // 3b. Fixed/sticky Catfish, Wing Skyscraper (2 bên cánh gà), or Center Preload Gambling Popup
      if (currentCfg.cleanReadingMode && (pos === 'fixed' || pos === 'sticky') && zIndex >= 5) {
        const img = el.querySelector('img');
        const adAnchor = el.querySelector('a[href]');
        const anchorHref = adAnchor ? adAnchor.href || adAnchor.getAttribute('href') || '' : '';
        const hasExternalOrAdLink = Boolean(
          anchorHref && (isLikelyAdBannerLink(anchorHref, origin) || isCrossOriginExternal(anchorHref, origin))
        );
        const hasGifOrGamblingImg = Boolean(
          img && (isGifSrc(img.getAttribute('src') || img.src || '') || isGamblingMediaSignal(img.getAttribute('src') || img.src || '', img.getAttribute('alt') || ''))
        );
        const hasOnClick = Boolean(el.getAttribute('onclick') || (img && img.getAttribute('onclick')));
        const isWingSkyscraper =
          pos === 'fixed' &&
          rect.width <= 260 &&
          rect.height >= 220 &&
          rect.height / rect.width >= 1.6 &&
          (rect.left <= 50 || vw - rect.right <= 50) &&
          Boolean(img || el.querySelector('iframe'));
        const isBottomOrTopCatfish =
          rect.width >= 240 &&
          rect.height <= 220 &&
          (vh - rect.bottom <= 40 || rect.top <= 40) &&
          (hasExternalOrAdLink || hasGifOrGamblingImg || hasOnClick);
        const isPreloadModal =
          pos === 'fixed' &&
          zIndex >= 50 &&
          (hasExternalOrAdLink || hasGifOrGamblingImg) &&
          (el.textContent || '').trim().length <= 60;

        const anchorCount = el.querySelectorAll('a[href]').length;
        if (anchorCount <= 6 && (isWingSkyscraper || isBottomOrTopCatfish || isPreloadModal)) {
          if (markHidden(el)) {
            if (isPreloadModal && document.documentElement) {
              document.documentElement.classList.add('uws-scroll-unlocked');
            }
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

  // Fast synchronous pre-paint inspection of newly added DOM nodes inside MutationObserver microtask!
  // Hides floating gambling popups, catfish bars, ad iframes, and GIF banners BEFORE a single frame paints (0ms flash!).
  function fastInspectAddedNode(node) {
    if (!node || (node.nodeType !== undefined && node.nodeType !== 1)) return 0;
    if (hiddenSet.has(node) || isProtectedStructuralElement(node)) return 0;

    let blocked = 0;
    const origin = window.location.origin;
    const sig = `${node.id || ''} ${typeof node.className === 'string' ? node.className : ''}`;

    // 1. Direct ad class/id match
    if (currentCfg.cleanReadingMode && AD_ATTR_TOKEN_RE.test(sig)) {
      if (markHidden(node)) {
        collapseEmptyAdWrapper(node);
        return 1;
      }
    }

    // 2. Direct third-party ad iframe
    if (node.tagName === 'IFRAME') {
      const src = node.getAttribute('src') || '';
      if (isLikelyAdBannerLink(src, origin) && markHidden(node)) {
        collapseEmptyAdWrapper(node);
        return 1;
      }
      return 0;
    }

    // 3. Inline-styled floating popup / catfish / wing banner (most JS-injected popups set inline position:fixed!)
    const inlinePos = node.style && node.style.position;
    if (currentCfg.cleanReadingMode && (inlinePos === 'fixed' || inlinePos === 'sticky')) {
      const adLink = node.tagName === 'A' ? node : node.querySelector && node.querySelector('a[href]');
      const href = adLink ? adLink.href || adLink.getAttribute('href') || '' : '';
      const img = node.tagName === 'IMG' ? node : node.querySelector && node.querySelector('img');
      const imgSrc = img ? img.getAttribute('src') || img.getAttribute('data-src') || img.src || '' : '';
      const imgAlt = img ? img.getAttribute('alt') || '' : '';
      const hasExternalOrAd = Boolean(href && (isLikelyAdBannerLink(href, origin) || isCrossOriginExternal(href, origin)));
      const hasGifOrGambling = Boolean(img && (isGifSrc(imgSrc) || isGamblingMediaSignal(imgSrc, imgAlt)));
      const hasOnClick = Boolean(node.getAttribute('onclick') || (img && img.getAttribute('onclick')));
      const txtLen = (node.textContent || '').trim().length;

      if ((hasExternalOrAd || hasGifOrGambling || hasOnClick) && txtLen <= 80) {
        if (markHidden(node)) {
          if (document.documentElement) document.documentElement.classList.add('uws-scroll-unlocked');
          return 1;
        }
      }
      if (currentCfg.hideAntiAdblock && txtLen > 15 && txtLen < 900 && isAntiAdblockText(node.textContent || '')) {
        if (markHidden(node)) {
          if (document.documentElement) document.documentElement.classList.add('uws-scroll-unlocked');
          return 1;
        }
      }
    }

    // 4. Inspect direct ad links / gambling GIFs / ad iframes inside the newly inserted subtree synchronously
    if (currentCfg.cleanReadingMode && typeof node.querySelectorAll === 'function') {
      const anchors = node.tagName === 'A' ? [node] : Array.from(node.querySelectorAll('a[href]'));
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        if (hiddenSet.has(a)) continue;
        const href = a.href || a.getAttribute('href') || '';
        if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;
        const knownAd = isLikelyAdBannerLink(href, origin);
        const crossOrigin = isCrossOriginExternal(href, origin);
        if (!knownAd && !crossOrigin) continue;

        const img = a.querySelector('img');
        const targetBlank = (a.getAttribute('target') || '').toLowerCase() === '_blank';
        const relStr = (a.getAttribute('rel') || '').toLowerCase();
        const txtLen = (a.textContent || '').trim().length;

        if (
          (knownAd && (img || txtLen <= 40 || targetBlank)) ||
          (crossOrigin && img && txtLen <= 28 && (targetBlank || /nofollow|sponsored|ugc/.test(relStr) || isAnimatedOrBannerMedia(img)))
        ) {
          if (markHidden(a)) {
            collapseEmptyAdWrapper(a);
            blocked++;
          }
        }
      }

      const imgs = node.tagName === 'IMG' ? [node] : Array.from(node.querySelectorAll('img'));
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        if (hiddenSet.has(img)) continue;
        const src = img.getAttribute('src') || img.getAttribute('data-src') || img.src || '';
        const alt = img.getAttribute('alt') || img.getAttribute('title') || '';
        const hasOnClick = Boolean(img.getAttribute('onclick') || ((img.parentElement || img.parentNode) && (img.parentElement || img.parentNode).getAttribute && (img.parentElement || img.parentNode).getAttribute('onclick')));
        if (isGamblingMediaSignal(src, alt) || (isGifSrc(src) && hasOnClick)) {
          if (markHidden(img)) {
            collapseEmptyAdWrapper(img);
            blocked++;
          }
        }
      }

      const iframes = node.querySelectorAll('iframe[src]');
      for (let i = 0; i < iframes.length; i++) {
        const frame = iframes[i];
        if (hiddenSet.has(frame)) continue;
        if (isLikelyAdBannerLink(frame.getAttribute('src') || '', origin) && markHidden(frame)) {
          collapseEmptyAdWrapper(frame);
          blocked++;
        }
      }
    }

    return blocked;
  }

  let scanTimer = null;
  function scheduleScan() {
    if (scanTimer || !isActive()) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      runHeuristicScan();
    }, 100);
  }

  // Start MutationObserver IMMEDIATELY at document_start (not waiting for DOMContentLoaded!)
  // so injected floating popups & banners are hidden in the pre-paint microtask with ZERO visual flash!
  let observerStarted = false;
  function startEarlyObserver() {
    if (observerStarted) return;
    const rootTarget = document.documentElement || document;
    if (!rootTarget || typeof MutationObserver !== 'function') return;
    observerStarted = true;

    new MutationObserver((records) => {
      if (!isActive() || document.hidden) return;
      let syncBlocked = 0;
      let sawAddedElement = false;
      if (Array.isArray(records)) {
        for (let i = 0; i < records.length; i++) {
          const added = records[i].addedNodes;
          if (!added || added.length === 0) continue;
          for (let j = 0; j < added.length; j++) {
            const n = added[j];
            if (n && (n.nodeType === 1 || (n.nodeType === undefined && n.tagName))) {
              sawAddedElement = true;
              syncBlocked += fastInspectAddedNode(n);
            }
          }
        }
      }
      if (syncBlocked > 0) {
        reportBlocked(syncBlocked);
      }
      if (sawAddedElement) {
        scheduleScan();
      }
    }).observe(rootTarget, { childList: true, subtree: true });
  }

  function startPostDomScans() {
    runHeuristicScan();
    [250, 900, 2200, 4500].forEach((ms) => setTimeout(runHeuristicScan, ms));
    window.addEventListener('load', () => setTimeout(runHeuristicScan, 100), { once: true });
  }

  startEarlyObserver();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startPostDomScans, { once: true });
  } else {
    startPostDomScans();
  }
})();
