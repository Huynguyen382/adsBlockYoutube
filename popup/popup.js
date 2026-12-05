(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    adblockEnabled: true,
    hideAntiAdblock: true,
    safariBgPlay: true,
    speed: 1.0,
    rememberSpeed: true,
    logoEnabled: true,
    logoText: 'Premium',
    logoColor: '#FF0000',
    hideCountryCode: false
  };

  const els = {
    statusPill: document.getElementById('statusPill'),
    headerBadge: document.getElementById('headerBadge'),
    adblockEnabled: document.getElementById('adblockEnabled'),
    hideAntiAdblock: document.getElementById('hideAntiAdblock'),
    safariBgPlay: document.getElementById('safariBgPlay'),
    tabBlockedCount: document.getElementById('tabBlockedCount'),
    totalBlockedCount: document.getElementById('totalBlockedCount'),
    speedBadge: document.getElementById('speedBadge'),
    resetSpeedBtn: document.getElementById('resetSpeedBtn'),
    speedSlider: document.getElementById('speedSlider'),
    speedPresets: document.getElementById('speedPresets'),
    rememberSpeed: document.getElementById('rememberSpeed'),
    logoEnabled: document.getElementById('logoEnabled'),
    logoPreview: document.getElementById('logoPreview'),
    previewPremiumSvg: document.getElementById('previewPremiumSvg'),
    previewCustomWrap: document.getElementById('previewCustomWrap'),
    previewWordmark: document.getElementById('previewWordmark'),
    logoTextInput: document.getElementById('logoTextInput'),
    colorSwatches: document.getElementById('colorSwatches'),
    hideCountryCode: document.getElementById('hideCountryCode'),
    resetDefaultsBtn: document.getElementById('resetDefaultsBtn')
  };

  function clampSpeed(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return 1.0;
    const clamped = Math.min(8.0, Math.max(0.25, num));
    return Math.round(clamped * 100) / 100;
  }

  function formatSpeed(val) {
    const clean = clampSpeed(val);
    const str = Number.isInteger(clean) ? String(clean) : String(Number(clean.toFixed(2)));
    return `${str}x`;
  }

  function sanitizeLogoText(raw) {
    if (typeof raw !== 'string') return 'Premium';
    const trimmed = raw.trim();
    return trimmed ? trimmed.slice(0, 24) : 'Premium';
  }

  function updateStatusUI(enabled) {
    if (enabled) {
      els.statusPill.textContent = 'Đang bảo vệ';
      els.statusPill.classList.remove('is-paused');
    } else {
      els.statusPill.textContent = 'Đã tạm dừng';
      els.statusPill.classList.add('is-paused');
    }
  }

  function updateSpeedUI(speed) {
    const clean = clampSpeed(speed);
    els.speedBadge.textContent = formatSpeed(clean);
    els.speedSlider.value = String(clean);
    els.speedPresets.querySelectorAll('.preset-btn').forEach((btn) => {
      const val = Number(btn.dataset.speed);
      btn.classList.toggle('is-active', Math.abs(val - clean) < 0.01);
    });
  }

  function updateLogoPreview(text, color, enabled) {
    const clean = sanitizeLogoText(text);
    const fill = color || '#FF0000';
    const isOfficial = clean === 'Premium';

    els.previewPremiumSvg.hidden = !isOfficial;
    els.previewCustomWrap.hidden = isOfficial;
    els.previewWordmark.textContent = clean;

    els.logoPreview.querySelectorAll('.preview-icon-bg').forEach((pathEl) => {
      pathEl.setAttribute('fill', fill);
    });
    els.logoPreview.style.opacity = enabled ? '1' : '0.45';

    els.colorSwatches.querySelectorAll('.swatch').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.color?.toUpperCase() === fill.toUpperCase());
    });
  }

  function sendSpeedToActiveTab(speed) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') return;
      chrome.tabs.sendMessage(tab.id, { type: 'SET_SPEED', speed }, () => {
        void chrome.runtime.lastError;
      });
    });
  }

  function refreshStats() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs?.[0]?.id;
      chrome.runtime.sendMessage({ type: 'GET_STATS', tabId }, (res) => {
        if (chrome.runtime.lastError || !res) return;
        els.tabBlockedCount.textContent = String(res.tabBlocked || 0);
        els.totalBlockedCount.textContent = String(res.totalBlocked || 0);
        els.headerBadge.textContent = String(res.totalBlocked || 0);
      });
    });
  }

  function renderAll(settings) {
    const cfg = { ...DEFAULT_SETTINGS, ...settings };
    els.adblockEnabled.checked = Boolean(cfg.adblockEnabled);
    els.hideAntiAdblock.checked = Boolean(cfg.hideAntiAdblock);
    els.safariBgPlay.checked = Boolean(cfg.safariBgPlay);
    els.rememberSpeed.checked = Boolean(cfg.rememberSpeed);
    els.logoEnabled.checked = Boolean(cfg.logoEnabled);
    els.hideCountryCode.checked = Boolean(cfg.hideCountryCode);
    els.logoTextInput.value = cfg.logoText || 'Premium';

    updateStatusUI(Boolean(cfg.adblockEnabled));
    updateSpeedUI(cfg.speed);
    updateLogoPreview(cfg.logoText, cfg.logoColor, Boolean(cfg.logoEnabled));
  }

  function init() {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
      if (chrome.runtime.lastError) return;
      renderAll(res);
    });
    refreshStats();

    els.adblockEnabled.addEventListener('change', () => {
      const adblockEnabled = els.adblockEnabled.checked;
      updateStatusUI(adblockEnabled);
      chrome.storage.sync.set({ adblockEnabled });
    });

    els.hideAntiAdblock.addEventListener('change', () => {
      chrome.storage.sync.set({ hideAntiAdblock: els.hideAntiAdblock.checked });
    });

    els.safariBgPlay.addEventListener('change', () => {
      chrome.storage.sync.set({ safariBgPlay: els.safariBgPlay.checked });
    });

    els.rememberSpeed.addEventListener('change', () => {
      chrome.storage.sync.set({ rememberSpeed: els.rememberSpeed.checked });
    });

    function applySpeedChange(val) {
      const speed = clampSpeed(val);
      updateSpeedUI(speed);
      chrome.storage.sync.set({ speed });
      sendSpeedToActiveTab(speed);
    }

    els.speedSlider.addEventListener('input', () => {
      updateSpeedUI(els.speedSlider.value);
    });
    els.speedSlider.addEventListener('change', () => {
      applySpeedChange(els.speedSlider.value);
    });

    els.speedPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('.preset-btn');
      if (!btn) return;
      applySpeedChange(btn.dataset.speed);
    });

    els.resetSpeedBtn.addEventListener('click', () => {
      applySpeedChange(1.0);
    });

    els.logoEnabled.addEventListener('change', () => {
      const logoEnabled = els.logoEnabled.checked;
      chrome.storage.sync.set({ logoEnabled });
      chrome.storage.sync.get(['logoText', 'logoColor'], (res) => {
        updateLogoPreview(res.logoText, res.logoColor, logoEnabled);
      });
    });

    let textDebounce = null;
    function flushLogoText() {
      clearTimeout(textDebounce);
      const clean = sanitizeLogoText(els.logoTextInput.value);
      chrome.storage.sync.set({ logoText: clean });
    }

    els.logoTextInput.addEventListener('input', () => {
      const raw = els.logoTextInput.value;
      const clean = sanitizeLogoText(raw);
      chrome.storage.sync.get(['logoColor', 'logoEnabled'], (res) => {
        updateLogoPreview(clean, res.logoColor, res.logoEnabled !== false);
      });
      clearTimeout(textDebounce);
      textDebounce = setTimeout(() => {
        chrome.storage.sync.set({ logoText: clean });
      }, 60);
    });

    els.logoTextInput.addEventListener('change', flushLogoText);
    els.logoTextInput.addEventListener('blur', flushLogoText);
    window.addEventListener('pagehide', flushLogoText);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushLogoText();
      }
    });

    els.colorSwatches.addEventListener('click', (e) => {
      const swatch = e.target.closest('.swatch');
      if (!swatch) return;
      const logoColor = swatch.dataset.color || '#FF0000';
      chrome.storage.sync.set({ logoColor });
      updateLogoPreview(els.logoTextInput.value, logoColor, els.logoEnabled.checked);
    });

    els.hideCountryCode.addEventListener('change', () => {
      chrome.storage.sync.set({ hideCountryCode: els.hideCountryCode.checked });
    });

    els.resetDefaultsBtn.addEventListener('click', () => {
      chrome.storage.sync.set(DEFAULT_SETTINGS, () => {
        renderAll(DEFAULT_SETTINGS);
        sendSpeedToActiveTab(DEFAULT_SETTINGS.speed);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
