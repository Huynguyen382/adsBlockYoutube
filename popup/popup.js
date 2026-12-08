(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    adblockEnabled: true,
    universalAdblockEnabled: true,
    blockPopups: true,
    blockVideoAds: true,
    cleanReadingMode: true,
    hideAntiAdblock: true,
    disabledHosts: [],
    speed: 1.0,
    rememberSpeed: true,
    universalVideoControls: true,
    logoEnabled: true,
    logoText: 'Premium',
    logoColor: '#FF0000',
    hideCountryCode: false,
    uiMode: 'popup'
  };

  const SWATCH_COLORS = {
    '#FF0000': '#FF0000',
    '#D97706': '#D97706',
    '#0F766E': '#0F766E',
    '#00629F': '#00629F',
    '#111827': '#111827'
  };

  const urlParams = new URLSearchParams(window.location.search);
  const isSidebarView = urlParams.get('mode') === 'sidebar';
  let activeWindowId = null;
  let activeTabHost = '';
  let cachedDisabledHosts = [];

  function normalizeHost(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().toLowerCase().replace(/^www\./, '');
  }

  function isHostInList(host, list) {
    const clean = normalizeHost(host);
    if (!clean || !Array.isArray(list)) return false;
    return list.some((h) => normalizeHost(h) === clean);
  }

  const els = {
    statusPill: document.getElementById('statusPill'),
    headerBadge: document.getElementById('headerBadge'),
    modePopupBtn: document.getElementById('modePopupBtn'),
    modeSidebarBtn: document.getElementById('modeSidebarBtn'),
    tabButtons: Array.from(document.querySelectorAll('.tab-btn')),
    tabPanels: Array.from(document.querySelectorAll('.tab-panel')),
    currentSiteCard: document.getElementById('currentSiteCard'),
    currentSiteHost: document.getElementById('currentSiteHost'),
    currentSiteDesc: document.getElementById('currentSiteDesc'),
    currentSiteEnabled: document.getElementById('currentSiteEnabled'),
    adblockEnabled: document.getElementById('adblockEnabled'),
    universalAdblockEnabled: document.getElementById('universalAdblockEnabled'),
    blockPopups: document.getElementById('blockPopups'),
    blockVideoAds: document.getElementById('blockVideoAds'),
    cleanReadingMode: document.getElementById('cleanReadingMode'),
    hideAntiAdblock: document.getElementById('hideAntiAdblock'),
    resetStatsBtn: document.getElementById('resetStatsBtn'),
    tabBlockedCount: document.getElementById('tabBlockedCount'),
    totalBlockedCount: document.getElementById('totalBlockedCount'),
    statsShareLabel: document.getElementById('statsShareLabel'),
    statsSharePercent: document.getElementById('statsSharePercent'),
    statsProgressBar: document.getElementById('statsProgressBar'),
    statsProgressFill: document.getElementById('statsProgressFill'),
    legendTabText: document.getElementById('legendTabText'),
    legendOtherText: document.getElementById('legendOtherText'),
    speedBadge: document.getElementById('speedBadge'),
    resetSpeedBtn: document.getElementById('resetSpeedBtn'),
    speedProgressSlider: document.getElementById('speedProgressSlider'),
    speedProgressFill: document.getElementById('speedProgressFill'),
    speedProgressThumb: document.getElementById('speedProgressThumb'),
    speedSlider: document.getElementById('speedSlider'),
    speedPresets: document.getElementById('speedPresets'),
    quickSeekBtns: document.getElementById('quickSeekBtns'),
    boostBadge: document.getElementById('boostBadge'),
    resetBoostBtn: document.getElementById('resetBoostBtn'),
    boostProgressSlider: document.getElementById('boostProgressSlider'),
    boostProgressFill: document.getElementById('boostProgressFill'),
    boostProgressThumb: document.getElementById('boostProgressThumb'),
    boostSlider: document.getElementById('boostSlider'),
    boostPresets: document.getElementById('boostPresets'),
    boostNote: document.getElementById('boostNote'),
    universalVideoControls: document.getElementById('universalVideoControls'),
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

  if (isSidebarView) {
    document.body.classList.add('is-sidebar');
  }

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

  function paintSwatches() {
    els.colorSwatches.querySelectorAll('.swatch').forEach((btn) => {
      const c = btn.dataset.color;
      if (c && SWATCH_COLORS[c]) {
        btn.style.backgroundColor = SWATCH_COLORS[c];
      }
    });
  }

  function setActiveTab(tabKey) {
    els.tabButtons.forEach((btn) => {
      const active = btn.dataset.tab === tabKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    els.tabPanels.forEach((panel) => {
      const active = panel.dataset.panel === tabKey;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });
  }

  function updateDisplayModeUI(uiMode) {
    const mode = uiMode === 'sidebar' ? 'sidebar' : 'popup';
    const isPopup = mode === 'popup';
    els.modePopupBtn.classList.toggle('is-active', isPopup);
    els.modePopupBtn.setAttribute('aria-pressed', isPopup ? 'true' : 'false');
    els.modeSidebarBtn.classList.toggle('is-active', !isPopup);
    els.modeSidebarBtn.setAttribute('aria-pressed', !isPopup ? 'true' : 'false');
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
    const ratio = Math.min(1, Math.max(0, (clean - 0.25) / (8.0 - 0.25)));
    const pct = (ratio * 100).toFixed(2);
    els.speedBadge.textContent = formatSpeed(clean);
    els.speedSlider.value = String(clean);
    if (els.speedProgressFill) {
      els.speedProgressFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (els.speedProgressThumb) {
      els.speedProgressThumb.style.left = `${pct}%`;
    }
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

  function sendSeekToActiveTab(delta, label) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') return;
      chrome.tabs.sendMessage(tab.id, { type: 'SEEK_VIDEO', delta, label }, () => {
        void chrome.runtime.lastError;
      });
    });
  }

  function clampBoost(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 100;
    return Math.min(360, Math.max(100, Math.round(n / 10) * 10));
  }

  const BOOST_DEFAULT_NOTE = 'Mức trên 200% có thể gây rè — nên giảm âm lượng tai nghe trước khi tăng.';

  function updateBoostUI(percent, status) {
    if (!els.boostSlider) return;
    const clean = clampBoost(percent);
    const ratio = (clean - 100) / (360 - 100);
    els.boostBadge.textContent = `${clean}%`;
    els.boostSlider.value = String(clean);
    if (els.boostProgressFill) els.boostProgressFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    if (els.boostProgressThumb) els.boostProgressThumb.style.left = `${(ratio * 100).toFixed(2)}%`;
    els.boostPresets.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.boost) === clean);
    });
    if (els.boostNote && status) {
      if (status === 'unsupported') {
        els.boostNote.textContent = 'Video trên trang này phát từ tên miền khác nên trình duyệt không cho tăng âm.';
      } else if (status === 'no-video') {
        els.boostNote.textContent = 'Chưa tìm thấy video đang phát trên tab này.';
      } else if (status === 'needs-gesture') {
        els.boostNote.textContent = 'Bấm vào trang video một lần (ví dụ bấm Phát) để trình duyệt cho phép tăng âm.';
      } else {
        els.boostNote.textContent = BOOST_DEFAULT_NOTE;
      }
    }
  }

  function sendBoostToActiveTab(percent) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') return;
      chrome.tabs.sendMessage(tab.id, { type: 'SET_BOOST', percent }, (res) => {
        if (chrome.runtime.lastError || !res) {
          updateBoostUI(percent, 'no-video');
          return;
        }
        updateBoostUI(res.percent, res.status);
      });
    });
  }

  function syncLiveTabBoost() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') return;
      chrome.tabs.sendMessage(tab.id, { type: 'GET_BOOST' }, (res) => {
        if (chrome.runtime.lastError || !res || typeof res.percent !== 'number') return;
        updateBoostUI(res.percent);
      });
    });
  }

  function syncLiveTabSpeed() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') return;
      chrome.tabs.sendMessage(tab.id, { type: 'GET_SPEED' }, (res) => {
        if (chrome.runtime.lastError || !res || typeof res.speed !== 'number') return;
        updateSpeedUI(res.speed);
      });
    });
  }

  function renderStats(tabBlocked, totalBlocked) {
    const tabNum = Math.max(0, Number(tabBlocked) || 0);
    const totalNum = Math.max(tabNum, Number(totalBlocked) || 0);
    const otherNum = Math.max(0, totalNum - tabNum);
    const ratio = totalNum > 0 ? Math.min(1, tabNum / totalNum) : 0;
    const pct = Math.round(ratio * 100);

    els.tabBlockedCount.textContent = String(tabNum);
    els.totalBlockedCount.textContent = String(totalNum);
    els.headerBadge.textContent = String(totalNum);

    if (els.statsShareLabel) {
      els.statsShareLabel.textContent = totalNum > 0 ? 'Tỷ trọng trên tab hiện tại' : 'Chưa có lượt chặn nào';
    }
    if (els.statsSharePercent) {
      els.statsSharePercent.textContent = `${pct}%`;
    }
    if (els.statsProgressBar) {
      els.statsProgressBar.setAttribute('aria-valuenow', String(pct));
    }
    if (els.statsProgressFill) {
      els.statsProgressFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
    if (els.legendTabText) {
      els.legendTabText.textContent = `${tabNum} tab này`;
    }
    if (els.legendOtherText) {
      els.legendOtherText.textContent = `${otherNum} các tab khác`;
    }
  }

  function updateCurrentSiteUI() {
    if (!els.currentSiteCard || !els.currentSiteHost || !els.currentSiteEnabled) return;
    if (!activeTabHost) {
      els.currentSiteHost.textContent = 'Trang hệ thống trình duyệt';
      els.currentSiteDesc.textContent = 'Tiện ích hoạt động trên mọi trang web http/https.';
      els.currentSiteEnabled.checked = false;
      els.currentSiteEnabled.disabled = true;
      return;
    }

    const isYouTube = /(?:^|\.)youtube\.com$/.test(activeTabHost);
    const globalOn = els.adblockEnabled.checked;
    const sitePaused = isHostInList(activeTabHost, cachedDisabledHosts);
    els.currentSiteHost.textContent = activeTabHost;

    if (isYouTube) {
      els.currentSiteEnabled.checked = globalOn;
      els.currentSiteEnabled.disabled = false;
      els.currentSiteDesc.textContent = globalOn
        ? 'Đang bật chế độ YouTube Brave-style & chặn quảng cáo.'
        : 'Đang tạm tắt bảo vệ trên YouTube.';
      return;
    }

    const active = globalOn && els.universalAdblockEnabled.checked && !sitePaused;
    els.currentSiteEnabled.disabled = !globalOn;
    els.currentSiteEnabled.checked = !sitePaused && globalOn && els.universalAdblockEnabled.checked;
    els.currentSiteDesc.textContent = active
      ? 'Đang chặn quảng cáo, popunder & banner trên trang này.'
      : 'Đã tạm tắt bảo vệ riêng trên trang web này.';
  }

  function refreshStats() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs?.[0];
      if (tab && typeof tab.windowId === 'number') {
        activeWindowId = tab.windowId;
      }
      if (tab && typeof tab.url === 'string' && /^https?:\/\//i.test(tab.url)) {
        try {
          activeTabHost = normalizeHost(new URL(tab.url).hostname);
        } catch (err) {
          activeTabHost = '';
        }
      } else {
        activeTabHost = '';
      }
      updateCurrentSiteUI();
      const tabId = tab?.id;
      chrome.runtime.sendMessage({ type: 'GET_STATS', tabId }, (res) => {
        if (chrome.runtime.lastError || !res) return;
        renderStats(res.tabBlocked, res.totalBlocked);
      });
    });
  }

  function renderAll(settings) {
    const cfg = { ...DEFAULT_SETTINGS, ...settings };
    const rememberSpeed = Boolean(cfg.rememberSpeed);
    cachedDisabledHosts = Array.isArray(cfg.disabledHosts) ? cfg.disabledHosts : [];

    els.adblockEnabled.checked = Boolean(cfg.adblockEnabled);
    els.universalAdblockEnabled.checked = Boolean(cfg.universalAdblockEnabled);
    els.blockPopups.checked = Boolean(cfg.blockPopups);
    els.blockVideoAds.checked = Boolean(cfg.blockVideoAds);
    els.cleanReadingMode.checked = Boolean(cfg.cleanReadingMode);
    els.hideAntiAdblock.checked = Boolean(cfg.hideAntiAdblock);
    if (els.universalVideoControls) {
      els.universalVideoControls.checked = cfg.universalVideoControls !== false;
    }
    els.rememberSpeed.checked = rememberSpeed;
    els.logoEnabled.checked = Boolean(cfg.logoEnabled);
    els.hideCountryCode.checked = Boolean(cfg.hideCountryCode);
    els.logoTextInput.value = cfg.logoText || 'Premium';

    updateDisplayModeUI(cfg.uiMode);
    updateStatusUI(Boolean(cfg.adblockEnabled));
    updateCurrentSiteUI();
    updateSpeedUI(rememberSpeed ? cfg.speed : 1.0);
    updateLogoPreview(cfg.logoText, cfg.logoColor, Boolean(cfg.logoEnabled));
  }

  async function switchDisplayMode(nextMode) {
    const uiMode = nextMode === 'sidebar' ? 'sidebar' : 'popup';
    updateDisplayModeUI(uiMode);
    chrome.storage.sync.set({ uiMode });

    if (chrome.sidePanel) {
      try {
        // Call sidePanel.open() synchronously inside the user gesture before any await
        let openPromise = null;
        if (
          uiMode === 'sidebar' &&
          !isSidebarView &&
          typeof activeWindowId === 'number' &&
          typeof chrome.sidePanel.open === 'function'
        ) {
          openPromise = chrome.sidePanel.open({ windowId: activeWindowId });
        }
        if (typeof chrome.sidePanel.setPanelBehavior === 'function') {
          await chrome.sidePanel.setPanelBehavior({
            openPanelOnActionClick: uiMode === 'sidebar'
          });
        }
        if (openPromise) {
          await openPromise;
          window.close();
        }
      } catch (err) {
        // Ignore if sidePanel API is restricted on current browser version
      }
    }
  }

  function init() {
    paintSwatches();

    els.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveTab(btn.dataset.tab || 'adblock');
      });
    });

    els.modePopupBtn.addEventListener('click', () => switchDisplayMode('popup'));
    els.modeSidebarBtn.addEventListener('click', () => switchDisplayMode('sidebar'));

    chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
      if (chrome.runtime.lastError) return;
      renderAll(res);
      syncLiveTabSpeed();
    });
    refreshStats();

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
        if (!chrome.runtime.lastError && res) {
          renderAll(res);
          syncLiveTabSpeed();
        }
      });
    });

    els.currentSiteEnabled.addEventListener('change', () => {
      if (!activeTabHost) return;
      const isYouTube = /(?:^|\.)youtube\.com$/.test(activeTabHost);
      const wantEnabled = els.currentSiteEnabled.checked;
      if (isYouTube) {
        els.adblockEnabled.checked = wantEnabled;
        updateStatusUI(wantEnabled);
        chrome.storage.sync.set({ adblockEnabled: wantEnabled });
        updateCurrentSiteUI();
        return;
      }
      const nextList = cachedDisabledHosts.filter((h) => normalizeHost(h) !== activeTabHost);
      if (!wantEnabled) {
        nextList.push(activeTabHost);
      }
      cachedDisabledHosts = nextList;
      chrome.storage.sync.set({
        disabledHosts: nextList,
        ...(wantEnabled ? { universalAdblockEnabled: true } : {})
      });
      updateCurrentSiteUI();
    });

    els.adblockEnabled.addEventListener('change', () => {
      const adblockEnabled = els.adblockEnabled.checked;
      updateStatusUI(adblockEnabled);
      chrome.storage.sync.set({ adblockEnabled });
      updateCurrentSiteUI();
    });

    els.universalAdblockEnabled.addEventListener('change', () => {
      chrome.storage.sync.set({ universalAdblockEnabled: els.universalAdblockEnabled.checked });
      updateCurrentSiteUI();
    });

    els.blockPopups.addEventListener('change', () => {
      chrome.storage.sync.set({ blockPopups: els.blockPopups.checked });
    });

    els.blockVideoAds.addEventListener('change', () => {
      chrome.storage.sync.set({ blockVideoAds: els.blockVideoAds.checked });
    });

    els.cleanReadingMode.addEventListener('change', () => {
      chrome.storage.sync.set({ cleanReadingMode: els.cleanReadingMode.checked });
    });

    els.hideAntiAdblock.addEventListener('change', () => {
      chrome.storage.sync.set({ hideAntiAdblock: els.hideAntiAdblock.checked });
    });

    els.resetStatsBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'RESET_STATS' }, (res) => {
        if (chrome.runtime.lastError) return;
        if (!res || res.ok) {
          renderStats(0, 0);
        }
      });
    });

    if (els.universalVideoControls) {
      els.universalVideoControls.addEventListener('change', () => {
        chrome.storage.sync.set({ universalVideoControls: els.universalVideoControls.checked });
      });
    }

    if (els.quickSeekBtns) {
      els.quickSeekBtns.addEventListener('click', (e) => {
        const btn = e.target.closest('.seek-btn');
        if (!btn) return;
        const delta = Number(btn.dataset.delta);
        if (!Number.isFinite(delta)) return;
        sendSeekToActiveTab(delta, btn.dataset.label || undefined);
      });
    }

    if (els.boostSlider) {
      updateBoostUI(100);
      syncLiveTabBoost();
      els.boostSlider.addEventListener('pointerdown', () => els.boostProgressSlider?.classList.add('is-dragging'));
      window.addEventListener('pointerup', () => els.boostProgressSlider?.classList.remove('is-dragging'));
      els.boostSlider.addEventListener('focus', () => els.boostProgressSlider?.classList.add('is-focused'));
      els.boostSlider.addEventListener('blur', () => els.boostProgressSlider?.classList.remove('is-focused'));
      els.boostSlider.addEventListener('input', () => {
        updateBoostUI(els.boostSlider.value);
        sendBoostToActiveTab(clampBoost(els.boostSlider.value));
      });
      els.boostPresets.addEventListener('click', (e) => {
        const btn = e.target.closest('.preset-btn');
        if (!btn) return;
        const pct = clampBoost(btn.dataset.boost);
        updateBoostUI(pct);
        sendBoostToActiveTab(pct);
      });
      els.resetBoostBtn.addEventListener('click', () => {
        updateBoostUI(100);
        sendBoostToActiveTab(100);
      });
    }

    els.rememberSpeed.addEventListener('change', () => {
      const rememberSpeed = els.rememberSpeed.checked;
      const speed = rememberSpeed ? clampSpeed(els.speedSlider.value) : 1.0;
      chrome.storage.sync.set({ rememberSpeed, speed });
    });

    function applySpeedChange(val) {
      const speed = clampSpeed(val);
      updateSpeedUI(speed);
      if (els.rememberSpeed.checked) {
        chrome.storage.sync.set({ speed });
      }
      sendSpeedToActiveTab(speed);
    }

    els.speedSlider.addEventListener('pointerdown', () => {
      els.speedProgressSlider?.classList.add('is-dragging');
    });
    window.addEventListener('pointerup', () => {
      els.speedProgressSlider?.classList.remove('is-dragging');
    });
    els.speedSlider.addEventListener('focus', () => {
      els.speedProgressSlider?.classList.add('is-focused');
    });
    els.speedSlider.addEventListener('blur', () => {
      els.speedProgressSlider?.classList.remove('is-focused');
    });
    els.speedSlider.addEventListener('input', () => {
      updateSpeedUI(els.speedSlider.value);
    });
    els.speedSlider.addEventListener('change', () => {
      els.speedProgressSlider?.classList.remove('is-dragging');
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
