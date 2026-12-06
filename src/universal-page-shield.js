(function () {
  'use strict';

  const CFG_KEY = '__uws_ext_cfg';

  const SAFE_EXTERNAL_HOST_RE =
    /(?:^|\.)(?:google\.com|googleapis\.com|gstatic\.com|youtube\.com|youtu\.be|facebook\.com|fb\.com|messenger\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|discord\.com|discord\.gg|t\.me|telegram\.me|telegram\.org|reddit\.com|github\.com|gitlab\.com|wikipedia\.org|myanimelist\.net|anilist\.co|imdb\.com|themoviedb\.org|mangadex\.org|patreon\.com|ko-fi\.com|paypal\.com|momo\.vn|zalopay\.vn|play\.google\.com|apps\.apple\.com|cloudflare\.com|vimeo\.com|dailymotion\.com|twitch\.tv|bilibili\.com)(?:$)/i;

  const AD_REDIRECT_HOST_RE =
    /(?:^|\.)(?:popads\.net|popcash\.net|propellerads\.com|monetag\.com|adsterra\.com|highperformanceformat\.com|profitablegatecpm\.com|effectivegatecpm\.com|exoclick\.com|realsrv\.com|magsrv\.com|juicyads\.com|trafficjunky\.net|trafficstars\.com|hilltopads\.net|adcash\.com|acscdn\.com|galaksion\.com|clickadu\.com|admaven\.com|adspyglass\.com|tsyndicate\.com|onclickalgo\.com|alwingulla\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|taboola\.com|outbrain\.com|mgid\.com|admicro\.vn|eclick\.vn|ants\.vn|adtima\.vn|yomedia\.vn|vlitag\.com|blueseed\.tv|bet88|8xbet|vsbet|kubet|jun88|fb88|w88|188bet|hi88|shbet|new88|okvip|f8bet|789bet|mb66|qq88|go88|sunwin|rikvip|hitclub|ae888|sv388|vn88|m88|fun88|bk8|k8vn|qh88|sodo66|mu88|win79|b52club|iwin|789club|f168|ok9|rr88|78win|kwin|vn138|nohu|sin88|may88|sv88|five88|red88|lucky88|debet|nbet|ta88|uk88|zbet|lode88|mu9|sky88|xo88|one88|fc88|v9bet|dafabet|cmd368|bong88|tx88|manclub|gemwin|nhatvip|yo88|vip79|sumvip|bayvip|u888|j88|abc8|ww88|77win|8kbet|33win|69vn|99ok|hb88|kuwin|vipwin|king88|good88|mm99|cwin|pg88|tg88|123b|onbet|s666|tk88|typhu88|ee88|vwin|aw8|me88|eu9|388bet|bong99|mibet|fabet|oxbet|11bet|dabet|lu88|co88|vb88|net88|dom88|son88|tip88|soc88|rio66|vin777|sa88|ga88|keo88|top88|max88|big88|vn68|vin88|suncity|taixiu|xocdia|nhacai|keonhacai|gamebai|68gamebai|bancah5|casino)(?:\.|$|\/|[a-z0-9-]*\.)/i;

  const GAMBLING_DOMAIN_PATTERN_RE =
    /^(?:www\.|m\.|play\.|link\.|go\.)?[a-z0-9-]{2,14}(?:88|66|68|79|86|99|168|365|789|bet|win|vip|club|slot|casino)(?:\d{0,3})?\.[a-z]{2,10}$/i;

  const AD_REDIRECT_PATH_RE =
    /(?:\/(?:popunder|pop\.js|click\.php|afu\.php|adclick|redirect-ad|go-ad|out\.php|go\/|out\/|qc\/|banner-?click|adv\/)|[?&](?:zoneid|popunder|clickid|ad_domain|banner_id|aff_id)=)/i;

  const VAST_AD_URL_RE =
    /(?:imasdk\.googleapis\.com|pubads\.g\.doubleclick\.net|securepubads\.g\.doubleclick\.net|springserve\.com|spotxchange\.com|vidoomy\.com|aniview\.com|primis\.tech|vidazoo\.com|connatix\.com|\/(?:vast|vmap|adtag|preroll|midroll)(?:[/?._-]|$)|[?&](?:vast|vmap|ad_tag|adtag|preroll|midroll)=)/i;

  const HLS_AD_SEGMENT_RE =
    /(?:^|[/_.-])(?:ad-?break|pre-?roll|mid-?roll|post-?roll|sponsor(?:ed)?|quangcao|bet88|kubet|jun88|fb88|w88|okvip|hi88|shbet|new88|f8bet|789bet|go88|sunwin)(?:[/_.-]|$)/i;

  const EMPTY_VAST_XML = '<?xml version="1.0" encoding="UTF-8"?><VAST version="3.0"></VAST>';

  function isAdOrPopunderUrl(rawUrl, currentOrigin) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed === 'about:blank' || trimmed.startsWith('javascript:')) return false;

    try {
      const parsed = new URL(trimmed, currentOrigin || 'https://example.com');
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (SAFE_EXTERNAL_HOST_RE.test(host)) return false;
      if (AD_REDIRECT_HOST_RE.test(host)) return true;

      let curHost = '';
      if (currentOrigin) {
        try {
          curHost = new URL(currentOrigin).hostname.toLowerCase();
        } catch (e) {}
      }
      if (host !== curHost && GAMBLING_DOMAIN_PATTERN_RE.test(host)) return true;
      if (AD_REDIRECT_PATH_RE.test(parsed.pathname + parsed.search)) return true;
      return false;
    } catch (err) {
      return AD_REDIRECT_HOST_RE.test(trimmed);
    }
  }

  function isVastAdRequest(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    return VAST_AD_URL_RE.test(rawUrl);
  }

  function pruneHlsAdSegments(playlistText) {
    if (typeof playlistText !== 'string' || playlistText.indexOf('#EXTM3U') === -1) {
      return { text: playlistText, removed: 0 };
    }
    const lines = playlistText.split(/\r?\n/);
    const out = [];
    let removed = 0;
    let inCueOut = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith('#EXT-X-CUE-OUT')) {
        inCueOut = true;
        removed++;
        continue;
      }
      if (trimmed.startsWith('#EXT-X-CUE-IN')) {
        inCueOut = false;
        continue;
      }
      if (inCueOut) {
        if (trimmed && !trimmed.startsWith('#')) {
          removed++;
        }
        continue;
      }

      if (trimmed.startsWith('#EXTINF:') && i + 1 < lines.length) {
        const nextUri = lines[i + 1].trim();
        if (nextUri && !nextUri.startsWith('#') && HLS_AD_SEGMENT_RE.test(nextUri)) {
          removed++;
          i++; // skip both #EXTINF and the ad segment URI
          continue;
        }
      }

      out.push(line);
    }

    return { text: removed > 0 ? out.join('\n') : playlistText, removed };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      isAdOrPopunderUrl,
      isVastAdRequest,
      pruneHlsAdSegments,
      EMPTY_VAST_XML
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  // Skip YouTube hosts (handled by dedicated YouTube Brave-style engine)
  const hostNow = String(window.location && window.location.hostname || '').toLowerCase();
  if (/(?:^|\.)youtube\.com$/.test(hostNow)) {
    return;
  }

  let cfg = {
    adblockEnabled: true,
    universalAdblockEnabled: true,
    blockPopups: true,
    blockVideoAds: true,
    hideAntiAdblock: true,
    siteDisabled: false
  };

  function loadCfg() {
    try {
      const raw = window.localStorage && window.localStorage.getItem(CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          cfg = Object.assign({}, cfg, parsed);
        }
      }
    } catch (err) {
      // Ignore restricted storage
    }
  }
  loadCfg();

  function isShieldActive() {
    return Boolean(cfg.adblockEnabled && cfg.universalAdblockEnabled && !cfg.siteDisabled);
  }

  window.addEventListener('uws-ext-config-update', (evt) => {
    const detail = evt && evt.detail;
    if (detail && typeof detail === 'object') {
      cfg = Object.assign({}, cfg, detail);
    }
  });

  let pendingCount = 0;
  let reportTimer = null;
  function reportBlocked(n) {
    const delta = Math.max(1, Number(n) || 1);
    pendingCount += delta;
    if (reportTimer) return;
    reportTimer = setTimeout(() => {
      const batch = pendingCount;
      pendingCount = 0;
      reportTimer = null;
      try {
        window.dispatchEvent(new CustomEvent('uws-ext-ad-blocked', { detail: { count: batch } }));
      } catch (err) {
        // Ignore
      }
    }, 250);
  }

  // =========================================================
  // 1. Popunder & Click-Hijack New-Tab Blocker
  // =========================================================
  let lastLegitAnchorClickTime = 0;
  let lastLegitAnchorHref = '';

  document.addEventListener(
    'click',
    (evt) => {
      if (!evt || !evt.isTrusted) return;
      const target = evt.target;
      const anchor = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
      if (anchor) {
        const href = anchor.getAttribute('href') || '';
        if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
          const resolved = anchor.href || href;
          if (!isAdOrPopunderUrl(resolved, window.location.origin)) {
            lastLegitAnchorClickTime = Date.now();
            lastLegitAnchorHref = resolved;
          } else if (isShieldActive() && cfg.blockPopups) {
            evt.preventDefault();
            evt.stopPropagation();
            reportBlocked(1);
          }
        }
      }
    },
    true
  );

  const origWindowOpen = typeof window.open === 'function' ? window.open.bind(window) : null;
  if (origWindowOpen) {
    try {
      window.open = function (url, target, features) {
        if (!isShieldActive() || !cfg.blockPopups) {
          return origWindowOpen(url, target, features);
        }

        const urlStr = typeof url === 'string' ? url : (url && typeof url.href === 'string' ? url.href : '');
        const origin = window.location.origin;

        // Always block known ad/popunder/gambling URLs
        if (urlStr && isAdOrPopunderUrl(urlStr, origin)) {
          reportBlocked(1);
          return null;
        }

        // Check if this open() call matches a recent trusted click on a real non-ad <a> link, or same-origin URL
        let isSameOrigin = false;
        if (urlStr) {
          try {
            const parsed = new URL(urlStr, origin);
            isSameOrigin = parsed.origin === origin;
          } catch (err) {
            isSameOrigin = false;
          }
        }

        const recentLegitLink =
          Date.now() - lastLegitAnchorClickTime < 600 &&
          (!urlStr || urlStr === lastLegitAnchorHref);

        if (isSameOrigin || recentLegitLink) {
          return origWindowOpen(url, target, features);
        }

        // Block unprompted cross-origin / blank popunders commonly triggered when clicking video play or manga pages
        reportBlocked(1);
        return null;
      };
    } catch (err) {
      // Ignore non-configurable window.open
    }
  }

  // Block detached synthetic <a target="_blank">.click() popunder trick
  const origAnchorClick =
    typeof HTMLAnchorElement !== 'undefined' && HTMLAnchorElement.prototype && HTMLAnchorElement.prototype.click;
  if (typeof origAnchorClick === 'function') {
    try {
      HTMLAnchorElement.prototype.click = function () {
        if (isShieldActive() && cfg.blockPopups) {
          const href = this.href || this.getAttribute('href') || '';
          const isDetached = !this.isConnected;
          if (href && isAdOrPopunderUrl(href, window.location.origin)) {
            reportBlocked(1);
            return;
          }
          if (isDetached && this.target === '_blank' && href) {
            try {
              const parsed = new URL(href, window.location.origin);
              if (parsed.origin !== window.location.origin) {
                reportBlocked(1);
                return;
              }
            } catch (err) {
              reportBlocked(1);
              return;
            }
          }
        }
        return origAnchorClick.apply(this, arguments);
      };
    } catch (err) {
      // Ignore
    }
  }

  // =========================================================
  // 2. Video VAST / VMAP Pre-roll & HLS Ad-Stitch Neutralizer
  // =========================================================
  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (origFetch) {
    window.fetch = async function (input, init) {
      const reqUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : (input && input.url) || '';

      if (isShieldActive() && cfg.blockVideoAds && reqUrl && isVastAdRequest(reqUrl)) {
        reportBlocked(1);
        return new Response(EMPTY_VAST_XML, {
          status: 200,
          headers: { 'Content-Type': 'application/xml; charset=utf-8' }
        });
      }

      const response = await origFetch(input, init);
      if (!isShieldActive() || !cfg.blockVideoAds) return response;

      const finalUrl = reqUrl || (response && response.url) || '';
      const isHlsPlaylist = /\.m3u8(?:$|\?)/i.test(finalUrl);
      if (isHlsPlaylist && response && typeof response.text === 'function') {
        const origText = response.text.bind(response);
        try {
          Object.defineProperty(response, 'text', {
            configurable: true,
            value: async () => {
              const raw = await origText();
              const { text, removed } = pruneHlsAdSegments(raw);
              if (removed > 0) reportBlocked(removed);
              return text;
            }
          });
        } catch (err) {
          // Ignore non-configurable response.text
        }
      }
      return response;
    };
  }

  // Neutralize XHR VAST/VMAP requests used by JWPlayer / Video.js / FluidPlayer / Clappr
  if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__uwsUrl = typeof url === 'string' ? url : String(url || '');
      return origOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
      if (isShieldActive() && cfg.blockVideoAds && this.__uwsUrl && isVastAdRequest(this.__uwsUrl)) {
        reportBlocked(1);
        try {
          Object.defineProperty(this, 'readyState', { configurable: true, get: () => 4 });
          Object.defineProperty(this, 'status', { configurable: true, get: () => 200 });
          Object.defineProperty(this, 'responseText', { configurable: true, get: () => EMPTY_VAST_XML });
          Object.defineProperty(this, 'response', { configurable: true, get: () => EMPTY_VAST_XML });
          setTimeout(() => {
            try {
              if (typeof this.onreadystatechange === 'function') this.onreadystatechange();
              if (typeof this.onload === 'function') this.onload();
              this.dispatchEvent(new Event('load'));
            } catch (e) {}
          }, 0);
          return;
        } catch (err) {
          // Fallback to abort
          try { this.abort(); } catch (e) {}
          return;
        }
      }
      return origSend.apply(this, arguments);
    };
  }

  // =========================================================
  // 3. Anti-Adblock Defuser for Manga, Novel & Streaming Sites
  // =========================================================
  function applyAntiAdblockShims() {
    if (!isShieldActive() || !cfg.hideAntiAdblock) return;

    try {
      Object.defineProperty(window, 'canRunAds', {
        configurable: true,
        get: () => true,
        set: () => {}
      });
    } catch (err) {}

    try {
      Object.defineProperty(window, 'isAdBlockActive', {
        configurable: true,
        get: () => false,
        set: () => {}
      });
    } catch (err) {}

    try {
      Object.defineProperty(window, 'adblock', {
        configurable: true,
        get: () => false,
        set: () => {}
      });
    } catch (err) {}

    // Neutralize FuckAdBlock / BlockAdBlock detectors
    const noopDetector = {
      onDetected() { return this; },
      onNotDetected(fn) {
        if (typeof fn === 'function') setTimeout(() => { try { fn(); } catch (e) {} }, 0);
        return this;
      },
      on(detected, fn) {
        if (!detected && typeof fn === 'function') setTimeout(() => { try { fn(); } catch (e) {} }, 0);
        return this;
      },
      check() { return false; },
      setOption() { return this; },
      clearEvent() { return this; }
    };

    ['fuckAdBlock', 'blockAdBlock', 'sniffAdBlock'].forEach((prop) => {
      try {
        Object.defineProperty(window, prop, {
          configurable: true,
          get: () => noopDetector,
          set: () => {}
        });
      } catch (err) {}
    });
  }

  applyAntiAdblockShims();
})();
