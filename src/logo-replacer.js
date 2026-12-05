(function () {
  'use strict';

  const DEFAULT_TEXT = 'Premium';
  const DEFAULT_COLOR = '#FF0000';
  const MAX_LOGO_TEXT_LENGTH = 24;

  // Official YouTube Play icon + Premium wordmark vector paths (viewBox 0 0 97 20)
  const PLAY_BG_PATH =
    'M27.9704 3.12324C27.6411 1.89323 26.6745 0.926623 25.4445 0.597366C23.2173 2.24288e-07 14.2827 0 14.2827 0C14.2827 0 5.34807 2.24288e-07 3.12088 0.597366C1.89323 0.926623 0.924271 1.89323 0.595014 3.12324C-2.8036e-07 5.35042 0 10 0 10C0 10 -1.57002e-06 14.6496 0.597364 16.8768C0.926621 18.1068 1.89323 19.0734 3.12324 19.4026C5.35042 20 14.285 20 14.285 20C14.285 20 23.2197 20 25.4468 19.4026C26.6769 19.0734 27.6435 18.1068 27.9727 16.8768C28.5701 14.6496 28.5701 10 28.5701 10C28.5701 10 28.5677 5.35042 27.9704 3.12324Z';
  const PLAY_TRIANGLE_PATH = 'M11.4275 14.2854L18.8475 10.0004L11.4275 5.71533V14.2854Z';

  const OFFICIAL_PREMIUM_PATHS = [
    // P
    'M40.0566 6.34524V7.03668C40.0566 10.4915 38.5255 12.5118 35.1742 12.5118H34.6638V18.5583H31.9263V1.42285H35.414C38.6078 1.42285 40.0566 2.7728 40.0566 6.34524ZM37.1779 6.59218C37.1779 4.09924 36.7287 3.50658 35.1765 3.50658H34.6662V10.4727H35.1365C36.6064 10.4727 37.1803 9.40968 37.1803 7.10253L37.1779 6.59218Z',
    // r
    'M46.5336 5.8345L46.3901 9.08238C45.2259 8.83779 44.264 9.02123 43.836 9.77382V18.5579H41.1196V6.0391H43.2857L43.5303 8.75312H43.6337C43.9183 6.77288 44.8379 5.771 46.0232 5.771C46.1949 5.7757 46.3666 5.79687 46.5336 5.8345Z',
    // e
    'M49.6567 13.2456V13.8782C49.6567 16.0842 49.779 16.8415 50.7198 16.8415C51.6182 16.8415 51.8228 16.1501 51.8439 14.7178L54.2734 14.8613C54.4568 17.5565 53.0481 18.763 50.6586 18.763C47.7588 18.763 46.9004 16.8627 46.9004 13.4126V11.223C46.9004 7.58707 47.8599 5.80908 50.7409 5.80908C53.6407 5.80908 54.3769 7.32131 54.3769 11.0984V13.2456H49.6567ZM49.6567 10.6703V11.5687H51.7193V10.675C51.7193 8.37258 51.5547 7.71172 50.6821 7.71172C49.8096 7.71172 49.6567 8.38669 49.6567 10.675V10.6703Z',
    // m
    'M68.4103 9.09902V18.5557H65.5928V9.30834C65.5928 8.28764 65.327 7.77729 64.7132 7.77729C64.2216 7.77729 63.7724 8.06186 63.4667 8.59338C63.4832 8.76271 63.4902 8.93439 63.4879 9.10373V18.5605H60.668V9.30834C60.668 8.28764 60.4022 7.77729 59.7884 7.77729C59.2969 7.77729 58.8665 8.06186 58.5631 8.57456V18.5628H55.7456V6.03929H57.9728L58.2221 7.63383H58.2621C58.8947 6.42969 59.9178 5.77588 61.1219 5.77588C62.3072 5.77588 62.9799 6.36854 63.288 7.43157C63.9418 6.34973 64.9225 5.77588 66.0443 5.77588C67.7564 5.77588 68.4103 7.00119 68.4103 9.09902Z',
    // i
    'M69.8191 2.8338C69.8191 1.4862 70.3106 1.09814 71.3501 1.09814C72.4132 1.09814 72.8812 1.54734 72.8812 2.8338C72.8812 4.22373 72.4108 4.57181 71.3501 4.57181C70.3106 4.56945 69.8191 4.22138 69.8191 2.8338ZM69.9837 6.03935H72.6789V18.5629H69.9837V6.03935Z',
    // u
    'M81.891 6.03955V18.5631H79.6849L79.4403 17.032H79.3792C78.7466 18.2573 77.827 18.7677 76.684 18.7677C75.0095 18.7677 74.2522 17.7046 74.2522 15.3975V6.0419H77.0697V15.2352C77.0697 16.3382 77.3002 16.7874 77.867 16.7874C78.3844 16.7663 78.8477 16.4582 79.0688 15.9902V6.0419H81.891V6.03955Z',
    // m
    'M96.1901 9.09893V18.5557H93.3726V9.30825C93.3726 8.28755 93.1068 7.7772 92.493 7.7772C92.0015 7.7772 91.5523 8.06177 91.2465 8.59329C91.263 8.76027 91.2701 8.9296 91.2677 9.09893V18.5557H88.4502V9.30825C88.4502 8.28755 88.1845 7.7772 87.5706 7.7772C87.0791 7.7772 86.6487 8.06177 86.3453 8.57447V18.5627H83.5278V6.0392H85.7527L85.9973 7.63139H86.0372C86.6699 6.42725 87.6929 5.77344 88.8971 5.77344C90.0824 5.77344 90.755 6.3661 91.0631 7.42913C91.7169 6.34729 92.6976 5.77344 93.8194 5.77344C95.541 5.77579 96.1901 7.0011 96.1901 9.09893Z'
  ];

  function sanitizeLogoText(raw) {
    if (typeof raw !== 'string') return DEFAULT_TEXT;
    const trimmed = raw.trim();
    if (!trimmed) return DEFAULT_TEXT;
    return trimmed.slice(0, MAX_LOGO_TEXT_LENGTH);
  }

  function sanitizeLogoColor(raw) {
    if (typeof raw === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.trim())) {
      return raw.trim();
    }
    return DEFAULT_COLOR;
  }

  function isOfficialPremiumText(raw) {
    return sanitizeLogoText(raw) === DEFAULT_TEXT;
  }

  function parseRgbLuminance(colorStr) {
    if (typeof colorStr !== 'string') return null;
    const match = colorStr.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)/i);
    if (!match) return null;
    const alpha = match[4] !== undefined ? Number(match[4]) : 1;
    if (!Number.isFinite(alpha) || alpha === 0) return null;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      sanitizeLogoText,
      sanitizeLogoColor,
      isOfficialPremiumText,
      parseRgbLuminance
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DEFAULTS = {
    logoEnabled: true,
    logoText: DEFAULT_TEXT,
    logoColor: DEFAULT_COLOR,
    hideCountryCode: false
  };

  let state = { ...DEFAULTS };

  function hasAttr(el, name) {
    if (!el) return false;
    if (typeof el.hasAttribute === 'function') return el.hasAttribute(name);
    return el.getAttribute?.(name) !== null;
  }

  function isDarkModeForRenderer(renderer) {
    const masthead = renderer?.closest?.('ytd-masthead') || document.getElementById('masthead');
    if (hasAttr(masthead, 'dark') || masthead?.classList?.contains?.('dark')) {
      return true;
    }

    const darkAncestor = renderer?.closest?.('[dark]');
    if (darkAncestor) {
      return true;
    }

    const root = document.documentElement;
    if (hasAttr(root, 'dark')) {
      return true;
    }

    if (typeof window.getComputedStyle === 'function') {
      const candidates = [masthead, document.body, root];
      for (const node of candidates) {
        if (!node) continue;
        try {
          const style = window.getComputedStyle(node);
          const bgLum = parseRgbLuminance(style.backgroundColor);
          if (bgLum !== null) {
            return bgLum < 128;
          }
        } catch (err) {
          // Ignore computed style errors
        }
      }
    }

    return false;
  }

  function createPlayIconGroup(color) {
    const g = document.createElementNS(SVG_NS, 'g');

    const bg = document.createElementNS(SVG_NS, 'path');
    bg.setAttribute('d', PLAY_BG_PATH);
    bg.setAttribute('fill', color);
    bg.setAttribute('class', 'ytp-ext-logo-bg');

    const tri = document.createElementNS(SVG_NS, 'path');
    tri.setAttribute('d', PLAY_TRIANGLE_PATH);
    tri.setAttribute('fill', '#FFFFFF');

    g.appendChild(bg);
    g.appendChild(tri);
    return g;
  }

  function createOfficialPremiumSvg(color) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 97 20');
    svg.setAttribute('width', '97');
    svg.setAttribute('height', '20');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'ytp-ext-premium-svg');

    svg.appendChild(createPlayIconGroup(color));

    const pathsGroup = document.createElementNS(SVG_NS, 'g');
    pathsGroup.setAttribute('class', 'ytp-ext-logo-wordmark-paths');
    pathsGroup.setAttribute('fill', 'currentColor');

    for (const d of OFFICIAL_PREMIUM_PATHS) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      pathsGroup.appendChild(p);
    }

    svg.appendChild(pathsGroup);
    return svg;
  }

  function estimateCustomSvgWidth(text) {
    const approxTextWidth = Math.max(24, text.length * 9.2);
    return Math.ceil(32 + approxTextWidth);
  }

  function createCustomTextSvg(text, color) {
    const initialWidth = estimateCustomSvgWidth(text);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${initialWidth} 20`);
    svg.setAttribute('width', String(initialWidth));
    svg.setAttribute('height', '20');
    svg.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'ytp-ext-custom-svg');

    svg.appendChild(createPlayIconGroup(color));

    const textGroup = document.createElementNS(SVG_NS, 'g');
    textGroup.setAttribute('transform', 'translate(31.5, 16.4) scale(0.80, 1.05)');
    textGroup.setAttribute('fill', 'currentColor');

    const textEl = document.createElementNS(SVG_NS, 'text');
    textEl.setAttribute('class', 'ytp-ext-logo-wordmark ytp-ext-logo-wordmark-text');
    textEl.setAttribute('x', '0');
    textEl.setAttribute('y', '0');
    textEl.setAttribute('fill', 'currentColor');
    textEl.setAttribute(
      'font-family',
      '"YouTube Sans Dark", "YouTube Sans", "Roboto Condensed", "Bahnschrift", "Arial Narrow", "Roboto", sans-serif'
    );
    textEl.setAttribute('font-weight', '700');
    textEl.setAttribute('font-size', '19.5');
    textEl.setAttribute('letter-spacing', '-0.6');
    textEl.textContent = text;

    textGroup.appendChild(textEl);
    svg.appendChild(textGroup);
    return svg;
  }

  function refineCustomSvgWidth(svg, text) {
    if (!svg) return;
    const textEl = svg.querySelector('.ytp-ext-logo-wordmark-text');
    let totalWidth = estimateCustomSvgWidth(text);
    if (textEl && typeof textEl.getComputedTextLength === 'function') {
      try {
        const measured = textEl.getComputedTextLength();
        if (Number.isFinite(measured) && measured > 0) {
          totalWidth = Math.ceil(31.5 + measured * 0.80 + 2);
        }
      } catch (err) {
        // Fallback to estimate
      }
    }
    svg.setAttribute('viewBox', `0 0 ${totalWidth} 20`);
    svg.setAttribute('width', String(totalWidth));
  }

  function createCustomLogoElement(text, color) {
    const wrapper = document.createElement('span');
    wrapper.className = 'ytp-ext-custom-logo';
    const officialMode = isOfficialPremiumText(text);
    wrapper.dataset.mode = officialMode ? 'premium' : 'custom';

    const svg = officialMode ? createOfficialPremiumSvg(color) : createCustomTextSvg(text, color);
    wrapper.appendChild(svg);
    return wrapper;
  }

  function applyThemeColor(wrapper, renderer) {
    const isDark = isDarkModeForRenderer(renderer);
    const wordmarkColor = isDark ? '#FFFFFF' : '#212121';
    wrapper.dataset.theme = isDark ? 'dark' : 'light';
    if (wrapper.style && typeof wrapper.style.setProperty === 'function') {
      wrapper.style.setProperty('color', wordmarkColor, 'important');
    }

    const pathsGroup = wrapper.querySelector('.ytp-ext-logo-wordmark-paths');
    if (pathsGroup) {
      pathsGroup.setAttribute('fill', wordmarkColor);
      if (pathsGroup.style && typeof pathsGroup.style.setProperty === 'function') {
        pathsGroup.style.setProperty('fill', wordmarkColor, 'important');
      }
      const paths = pathsGroup.querySelectorAll('path');
      paths.forEach((p) => {
        p.setAttribute('fill', wordmarkColor);
        if (p.style && typeof p.style.setProperty === 'function') {
          p.style.setProperty('fill', wordmarkColor, 'important');
        }
      });
    }

    const textEl = wrapper.querySelector('.ytp-ext-logo-wordmark-text');
    if (textEl) {
      textEl.setAttribute('fill', wordmarkColor);
      if (textEl.style && typeof textEl.style.setProperty === 'function') {
        textEl.style.setProperty('fill', wordmarkColor, 'important');
      }
    }

    const root = document.documentElement;
    if (root) {
      root.dataset.ytpTheme = isDark ? 'dark' : 'light';
    }
  }

  function applyLogoToRenderer(renderer) {
    const anchor = renderer.querySelector('a#logo, a#endpoint');
    if (!anchor) return;

    const nativeEls = renderer.querySelectorAll('ytd-logo, yt-icon#logo-icon, ytd-yoodle-renderer, #logo-icon-container');
    let existingCustom = anchor.querySelector('.ytp-ext-custom-logo');

    if (!state.logoEnabled) {
      nativeEls.forEach((el) => el.classList.remove('ytp-ext-logo-hidden'));
      if (existingCustom) {
        existingCustom.remove();
      }
      return;
    }

    const wordmarkText = sanitizeLogoText(state.logoText);
    const iconColor = sanitizeLogoColor(state.logoColor);
    const expectedMode = isOfficialPremiumText(wordmarkText) ? 'premium' : 'custom';

    nativeEls.forEach((el) => el.classList.add('ytp-ext-logo-hidden'));

    if (existingCustom && existingCustom.dataset.mode !== expectedMode) {
      existingCustom.remove();
      existingCustom = null;
    }

    if (existingCustom) {
      const bgPath = existingCustom.querySelector('.ytp-ext-logo-bg');
      if (bgPath && bgPath.getAttribute('fill') !== iconColor) {
        bgPath.setAttribute('fill', iconColor);
      }
      if (expectedMode === 'custom') {
        const wordmarkEl = existingCustom.querySelector('.ytp-ext-logo-wordmark-text');
        const svgEl = existingCustom.querySelector('.ytp-ext-custom-svg');
        if (wordmarkEl && wordmarkEl.textContent !== wordmarkText) {
          wordmarkEl.textContent = wordmarkText;
        }
        refineCustomSvgWidth(svgEl, wordmarkText);
      }
      applyThemeColor(existingCustom, renderer);
    } else {
      const customEl = createCustomLogoElement(wordmarkText, iconColor);
      const countryCode = anchor.querySelector('#country-code');
      if (countryCode) {
        anchor.insertBefore(customEl, countryCode);
      } else {
        anchor.appendChild(customEl);
      }
      if (expectedMode === 'custom') {
        refineCustomSvgWidth(customEl.querySelector('.ytp-ext-custom-svg'), wordmarkText);
      }
      applyThemeColor(customEl, renderer);
    }

    const expectedTitle = `${wordmarkText} Home`;
    if (anchor.getAttribute('title') !== expectedTitle) {
      anchor.setAttribute('title', expectedTitle);
    }
  }

  function applyAllLogos() {
    const root = document.documentElement;
    if (root) {
      root.dataset.ytpHideCountry = state.hideCountryCode ? 'on' : 'off';
    }
    const renderers = document.querySelectorAll('ytd-topbar-logo-renderer');
    renderers.forEach(applyLogoToRenderer);
  }

  function needsLogoUpdate() {
    const renderers = document.querySelectorAll('ytd-topbar-logo-renderer');
    if (renderers.length === 0) return false;
    for (const renderer of renderers) {
      const anchor = renderer.querySelector('a#logo, a#endpoint');
      if (!anchor) continue;
      const customEl = anchor.querySelector('.ytp-ext-custom-logo');
      if (state.logoEnabled && !customEl) return true;
      if (!state.logoEnabled && customEl) return true;
      if (customEl) {
        const expectedTheme = isDarkModeForRenderer(renderer) ? 'dark' : 'light';
        if (customEl.dataset.theme !== expectedTheme) return true;
      }
    }
    return false;
  }

  let applyThrottleTimer = null;
  function scheduleApply() {
    if (applyThrottleTimer) return;
    applyThrottleTimer = setTimeout(() => {
      applyThrottleTimer = null;
      applyAllLogos();
    }, 150);
  }

  function loadSettings() {
    try {
      chrome.storage.sync.get(DEFAULTS, (res) => {
        if (chrome.runtime.lastError) return;
        state = {
          logoEnabled: res.logoEnabled !== false,
          logoText: sanitizeLogoText(res.logoText),
          logoColor: sanitizeLogoColor(res.logoColor),
          hideCountryCode: Boolean(res.hideCountryCode)
        };
        applyAllLogos();
      });
    } catch (err) {
      applyAllLogos();
    }
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      let dirty = false;
      if (changes.logoEnabled) {
        state.logoEnabled = changes.logoEnabled.newValue !== false;
        dirty = true;
      }
      if (changes.logoText) {
        state.logoText = sanitizeLogoText(changes.logoText.newValue);
        dirty = true;
      }
      if (changes.logoColor) {
        state.logoColor = sanitizeLogoColor(changes.logoColor.newValue);
        dirty = true;
      }
      if (changes.hideCountryCode) {
        state.hideCountryCode = Boolean(changes.hideCountryCode.newValue);
        dirty = true;
      }
      if (dirty) {
        applyAllLogos();
      }
    });
  } catch (err) {
    // Ignore
  }

  loadSettings();

  // Watch theme changes on <html> and <ytd-masthead>
  let observedMasthead = null;
  const themeObserver = new MutationObserver(() => {
    applyAllLogos();
  });

  function attachThemeObservers() {
    if (document.documentElement) {
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['dark', 'class', 'style']
      });
    }
    const masthead = document.getElementById('masthead') || document.querySelector('ytd-masthead');
    if (masthead && masthead !== observedMasthead) {
      observedMasthead = masthead;
      themeObserver.observe(masthead, {
        attributes: true,
        attributeFilter: ['dark', 'theater', 'class', 'style']
      });
    }
  }

  attachThemeObservers();

  if (typeof window.matchMedia === 'function') {
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', applyAllLogos);
      }
    } catch (err) {
      // Ignore
    }
  }

  const domObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.addedNodes && m.addedNodes.length > 0) {
        attachThemeObservers();
        if (needsLogoUpdate()) {
          scheduleApply();
        }
        break;
      }
    }
  });

  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      attachThemeObservers();
      if (document.body) {
        domObserver.observe(document.body, { childList: true, subtree: true });
      }
      applyAllLogos();
    }, { once: true });
  }

  window.addEventListener('yt-navigate-finish', () => {
    attachThemeObservers();
    applyAllLogos();
  });
})();
