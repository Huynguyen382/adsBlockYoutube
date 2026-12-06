(function () {
  'use strict';

  const MIN_SPEED = 0.25;
  const MAX_SPEED = 8.0;
  const STEP = 0.25;
  const PRESETS = [0.5, 1, 1.5, 2, 3, 4, 6, 8];
  const SPEED_LABEL_REGEX = /playback speed|tốc độ phát|tốc độ|velocidad|vitesse|geschwindigkeit|velocità|velocidade|再生速度|재생 속도|播放速度|скорость/i;

  function clampSpeed(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return 1.0;
    const clamped = Math.min(MAX_SPEED, Math.max(MIN_SPEED, num));
    return Math.round(clamped * 100) / 100;
  }

  function formatSpeed(val) {
    const clean = clampSpeed(val);
    const str = Number.isInteger(clean) ? String(clean) : String(Number(clean.toFixed(2)));
    return `${str}x`;
  }

  function parseNativeSpeedLabel(labelText) {
    if (typeof labelText !== 'string') return null;
    const trimmed = labelText.trim();
    if (/^(normal|chuẩn|normale|standard|標準|일반|正常|обычная)$/i.test(trimmed)) {
      return 1.0;
    }
    const match = trimmed.match(/^(\d+(?:[.,]\d+)?)x?$/i);
    if (!match) return null;
    const parsed = Number(match[1].replace(',', '.'));
    return Number.isFinite(parsed) && parsed >= MIN_SPEED && parsed <= MAX_SPEED ? parsed : null;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      MIN_SPEED,
      MAX_SPEED,
      STEP,
      PRESETS,
      clampSpeed,
      formatSpeed,
      parseNativeSpeedLabel
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  let currentSpeed = 1.0;
  let rememberSpeed = true;
  let lastCustomSpeed = 2.0;
  let osdTimer = null;
  let isPointerDownOnPlayer = false;
  let isSpaceHeldOnPlayer = false;
  let lastLoadTimestamp = Date.now();
  let isMutatingSettingsMenu = false;

  const hookedVideos = new WeakSet();
  let observedSettingsMenu = null;
  let settingsSyncTimer = null;
  let settingsFollowupTimer = null;
  let wasSettingsMenuOpen = false;

  function isAdCurrentlyPlaying() {
    const player = document.getElementById('movie_player');
    return Boolean(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
  }

  function getActiveVideos() {
    const videos = [];
    const mainVideo = document.querySelector('#movie_player video.html5-main-video');
    if (mainVideo) videos.push(mainVideo);

    const shortsVideo = document.querySelector('ytd-reel-video-renderer[is-active] video');
    if (shortsVideo && !videos.includes(shortsVideo)) {
      videos.push(shortsVideo);
    }

    if (videos.length === 0) {
      document.querySelectorAll('video').forEach((v) => {
        if (v.readyState > 0 || v.src) videos.push(v);
      });
    }
    return videos;
  }

  function applySpeedToVideo(video) {
    if (!video || isAdCurrentlyPlaying()) return;
    try {
      if (Math.abs(video.playbackRate - currentSpeed) > 0.01) {
        video.playbackRate = currentSpeed;
      }
      if ('preservesPitch' in video) {
        video.preservesPitch = true;
      }
    } catch (err) {
      // Ignore if media element rejects rate
    }
  }

  function hookVideoElement(video) {
    if (!video || hookedVideos.has(video)) return;
    hookedVideos.add(video);

    const enforce = () => {
      lastLoadTimestamp = Date.now();
      applySpeedToVideo(video);
    };
    video.addEventListener('loadedmetadata', enforce);
    video.addEventListener('playing', enforce);
    video.addEventListener('ratechange', () => {
      if (isAdCurrentlyPlaying()) return;
      if (
        currentSpeed === 1.0 &&
        Math.abs(video.playbackRate - 2.0) < 0.01 &&
        (isPointerDownOnPlayer || isSpaceHeldOnPlayer)
      ) {
        return;
      }
      if (Math.abs(video.playbackRate - currentSpeed) > 0.01) {
        if (currentSpeed > 2.0 || Date.now() - lastLoadTimestamp < 1500) {
          applySpeedToVideo(video);
        } else {
          const synced = clampSpeed(video.playbackRate);
          if (synced !== 1.0) lastCustomSpeed = synced;
          currentSpeed = synced;
          updateOpenSettingsValues();
          persistSpeed(synced);
        }
      }
    });

    applySpeedToVideo(video);
  }

  function applySpeedToAll() {
    const videos = getActiveVideos();
    videos.forEach((v) => {
      hookVideoElement(v);
      applySpeedToVideo(v);
    });
    updateOpenSettingsValues();
  }

  function showOsd(speed) {
    const container =
      document.getElementById('movie_player') ||
      document.querySelector('ytd-reel-video-renderer[is-active] #player-container') ||
      document.body;
    if (!container) return;

    let osd = container.querySelector('.ytp-ext-speed-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.className = 'ytp-ext-speed-osd';
      container.appendChild(osd);
    }

    osd.textContent = `⚡ ${formatSpeed(speed)}`;
    osd.classList.add('is-visible');

    if (osdTimer) clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      osd.classList.remove('is-visible');
    }, 700);
  }

  function persistSpeed(speed) {
    if (!rememberSpeed) return;
    try {
      chrome.storage.sync.set({ speed });
    } catch (err) {
      // Ignore
    }
  }

  function setSpeed(nextVal, options = {}) {
    const { showToast = true, persist = true } = options;
    const clamped = clampSpeed(nextVal);
    if (clamped !== 1.0) {
      lastCustomSpeed = clamped;
    }
    currentSpeed = clamped;
    lastLoadTimestamp = Date.now();
    applySpeedToAll();
    if (persist) persistSpeed(clamped);
    if (showToast) showOsd(clamped);
  }

  function isSpeedSubPanel(panel, panelMenu) {
    if (!panel) return false;
    const titleEl = panel.querySelector('.ytp-panel-title');
    const titleText = titleEl?.textContent || '';
    if (SPEED_LABEL_REGEX.test(titleText)) return true;

    // Detect YouTube's newer native speed slider UI
    if (
      panel.querySelector('.ytp-speedslider') ||
      panel.querySelector('.ytp-playback-rate-slider') ||
      panel.querySelector('.ytp-variable-speed-panel')
    ) {
      return true;
    }

    if (!panelMenu) return false;
    const radios = panelMenu.querySelectorAll('.ytp-menuitem[role="menuitemradio"]');
    let speedMatches = 0;
    radios.forEach((item) => {
      const lbl = item.querySelector('.ytp-menuitem-label')?.textContent || '';
      const val = parseNativeSpeedLabel(lbl);
      if (val === 0.25 || val === 0.5 || val === 1.5 || val === 2) {
        speedMatches++;
      }
    });
    return speedMatches >= 3;
  }

  function buildUnifiedSpeedControl() {
    const wrap = document.createElement('div');
    wrap.className = 'ytp-ext-unified-speed';
    wrap.addEventListener('click', (e) => e.stopPropagation());

    const readout = document.createElement('div');
    readout.className = 'ytp-ext-unified-readout';
    readout.textContent = formatSpeed(currentSpeed);

    const sliderRow = document.createElement('div');
    sliderRow.className = 'ytp-ext-unified-slider-row';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'ytp-ext-unified-circle-btn';
    decBtn.textContent = '−';
    decBtn.title = 'Giảm 0.25x ( [ )';
    decBtn.setAttribute('aria-label', 'Giảm tốc độ 0.25x');
    decBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSpeed(currentSpeed - STEP);
    });

    const sliderWrap = document.createElement('div');
    sliderWrap.className = 'ytp-ext-progress-slider';

    const sliderTrack = document.createElement('div');
    sliderTrack.className = 'ytp-ext-progress-track';

    const sliderFill = document.createElement('div');
    sliderFill.className = 'ytp-ext-progress-fill';
    sliderTrack.appendChild(sliderFill);

    const sliderThumb = document.createElement('span');
    sliderThumb.className = 'ytp-ext-progress-thumb';
    sliderThumb.setAttribute('aria-hidden', 'true');

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'ytp-ext-unified-slider';
    slider.min = String(MIN_SPEED);
    slider.max = String(MAX_SPEED);
    slider.step = String(STEP);
    slider.value = String(currentSpeed);
    slider.setAttribute('aria-label', 'Tốc độ phát video');
    slider.addEventListener('pointerdown', () => {
      sliderWrap.classList.add('is-dragging');
    });
    slider.addEventListener('pointerup', () => {
      sliderWrap.classList.remove('is-dragging');
    });
    slider.addEventListener('input', (e) => {
      e.stopPropagation();
      setSpeed(e.target.value, { showToast: false, persist: false });
    });
    slider.addEventListener('change', (e) => {
      e.stopPropagation();
      sliderWrap.classList.remove('is-dragging');
      setSpeed(e.target.value, { showToast: true, persist: true });
    });

    sliderWrap.appendChild(sliderTrack);
    sliderWrap.appendChild(sliderThumb);
    sliderWrap.appendChild(slider);

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'ytp-ext-unified-circle-btn';
    incBtn.textContent = '+';
    incBtn.title = 'Tăng 0.25x ( ] )';
    incBtn.setAttribute('aria-label', 'Tăng tốc độ 0.25x');
    incBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSpeed(currentSpeed + STEP);
    });

    sliderRow.appendChild(decBtn);
    sliderRow.appendChild(sliderWrap);
    sliderRow.appendChild(incBtn);

    const chipsGrid = document.createElement('div');
    chipsGrid.className = 'ytp-ext-unified-chips';

    PRESETS.forEach((sp) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ytp-ext-unified-chip';
      chip.dataset.speed = String(sp);
      chip.textContent = sp === 1 ? '1x' : formatSpeed(sp);
      if (Math.abs(sp - currentSpeed) < 0.01) {
        chip.classList.add('is-active');
      }
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        setSpeed(sp, { showToast: true, persist: true });
      });
      chipsGrid.appendChild(chip);
    });

    wrap.appendChild(readout);
    wrap.appendChild(sliderRow);
    wrap.appendChild(chipsGrid);
    return wrap;
  }

  function updateUnifiedControlReadout(panel) {
    const unified = panel.querySelector('.ytp-ext-unified-speed');
    if (!unified) return;

    const readout = unified.querySelector('.ytp-ext-unified-readout');
    if (readout) {
      const nextText = formatSpeed(currentSpeed);
      if (readout.textContent !== nextText) readout.textContent = nextText;
    }

    const slider = unified.querySelector('.ytp-ext-unified-slider');
    const ratio = Math.min(1, Math.max(0, (currentSpeed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)));
    const pct = ratio * 100;
    if (slider) {
      if (Number(slider.value) !== currentSpeed) {
        slider.value = String(currentSpeed);
      }
      if (slider.style && typeof slider.style.setProperty === 'function') {
        slider.style.setProperty('--ytp-ext-pct', `${pct.toFixed(1)}%`);
      }
    }

    const sliderFill = unified.querySelector('.ytp-ext-progress-fill');
    if (sliderFill && sliderFill.style && typeof sliderFill.style.setProperty === 'function') {
      sliderFill.style.setProperty('transform', `scaleX(${ratio.toFixed(4)})`);
    }

    const sliderThumb = unified.querySelector('.ytp-ext-progress-thumb');
    if (sliderThumb && sliderThumb.style && typeof sliderThumb.style.setProperty === 'function') {
      sliderThumb.style.setProperty('left', `${pct.toFixed(2)}%`);
    }

    unified.querySelectorAll('.ytp-ext-unified-chip').forEach((chip) => {
      const val = Number(chip.dataset.speed);
      const isActive = Math.abs(val - currentSpeed) < 0.01;
      if (chip.classList.contains('is-active') !== isActive) {
        chip.classList.toggle('is-active', isActive);
      }
    });
  }

  function enhanceSpeedSubPanel(panel) {
    panel.classList.add('ytp-ext-speed-panel');

    // Hide all native duplicate speed UI children inside .ytp-panel except .ytp-panel-header and our unified control
    const children = panel.children ? Array.from(panel.children) : [];
    for (const child of children) {
      if (
        child.classList.contains('ytp-panel-header') ||
        child.classList.contains('ytp-ext-unified-speed')
      ) {
        continue;
      }
      child.classList.add('ytp-ext-native-speed-hidden');
    }

    if (!panel.querySelector('.ytp-ext-unified-speed')) {
      panel.appendChild(buildUnifiedSpeedControl());
    }

    updateUnifiedControlReadout(panel);
  }

  function restoreNonSpeedPanel(panel) {
    if (!panel.classList.contains('ytp-ext-speed-panel')) return;
    panel.classList.remove('ytp-ext-speed-panel');

    const unified = panel.querySelector('.ytp-ext-unified-speed');
    if (unified) unified.remove();

    const hidden = panel.querySelectorAll('.ytp-ext-native-speed-hidden');
    hidden.forEach((el) => el.classList.remove('ytp-ext-native-speed-hidden'));
  }

  function updateMainSettingsSpeedRow(panelMenu) {
    const items = panelMenu.querySelectorAll('.ytp-menuitem');
    for (const item of items) {
      if (item.getAttribute('role') === 'menuitemradio') continue;
      const labelEl = item.querySelector('.ytp-menuitem-label');
      const contentEl = item.querySelector('.ytp-menuitem-content');
      if (!labelEl || !contentEl) continue;

      if (SPEED_LABEL_REGEX.test(labelEl.textContent || '')) {
        const currentText = (contentEl.textContent || '').trim();
        if (!contentEl.dataset.ytpExtNormalLabel && /^(normal|chuẩn|normale|standard|標準|일반|正常|обычная)$/i.test(currentText)) {
          contentEl.dataset.ytpExtNormalLabel = currentText;
        }

        const expectedText = Math.abs(currentSpeed - 1.0) < 0.01
          ? (contentEl.dataset.ytpExtNormalLabel || currentText || '1x')
          : formatSpeed(currentSpeed);

        if (contentEl.textContent !== expectedText) {
          contentEl.textContent = expectedText;
        }
        break;
      }
    }
  }

  function isSettingsMenuHidden(settingsMenu) {
    return Boolean(settingsMenu?.style && settingsMenu.style.display === 'none');
  }

  function updateOpenSettingsValues() {
    const settingsMenu = document.querySelector('#movie_player .ytp-settings-menu');
    if (!settingsMenu) return;

    const panels = settingsMenu.querySelectorAll('.ytp-panel');
    panels.forEach((panel) => {
      const panelMenu = panel.querySelector('.ytp-panel-menu');
      if (panel.classList.contains('ytp-ext-speed-panel') || isSpeedSubPanel(panel, panelMenu)) {
        updateUnifiedControlReadout(panel);
      } else if (panelMenu) {
        updateMainSettingsSpeedRow(panelMenu);
      }
    });
  }

  const settingsObserver = new MutationObserver(() => {
    if (isMutatingSettingsMenu) return;
    scheduleSettingsSync(50);
  });

  // Non-subtree attribute observer strictly on .ytp-settings-menu to catch open (display: none -> block) without animation lag
  const settingsVisibilityObserver = new MutationObserver(() => {
    if (isMutatingSettingsMenu || !observedSettingsMenu) return;
    const isOpen = !isSettingsMenuHidden(observedSettingsMenu);
    if (isOpen && !wasSettingsMenuOpen) {
      wasSettingsMenuOpen = true;
      syncSettingsMenuUI();
      scheduleSettingsSync(150);
    } else if (!isOpen) {
      wasSettingsMenuOpen = false;
    }
  });

  function observeSettingsMenu(settingsMenu) {
    if (!settingsMenu) return;
    observedSettingsMenu = settingsMenu;
    wasSettingsMenuOpen = !isSettingsMenuHidden(settingsMenu);
    settingsObserver.observe(settingsMenu, {
      childList: true,
      subtree: true
    });
    settingsVisibilityObserver.observe(settingsMenu, {
      attributes: true,
      attributeFilter: ['style']
    });
  }

  function syncSettingsMenuUI() {
    if (isMutatingSettingsMenu) return;
    const settingsMenu = document.querySelector('#movie_player .ytp-settings-menu');
    if (!settingsMenu) return;

    if (observedSettingsMenu !== settingsMenu) {
      settingsObserver.disconnect();
      settingsVisibilityObserver.disconnect();
      observeSettingsMenu(settingsMenu);
    }

    isMutatingSettingsMenu = true;
    settingsObserver.disconnect();
    try {
      const hidden = isSettingsMenuHidden(settingsMenu);
      const panels = settingsMenu.querySelectorAll('.ytp-panel');
      panels.forEach((panel) => {
        const panelMenu = panel.querySelector('.ytp-panel-menu');
        if (!hidden && isSpeedSubPanel(panel, panelMenu)) {
          enhanceSpeedSubPanel(panel);
        } else {
          if (!hidden) {
            restoreNonSpeedPanel(panel);
          }
          if (panelMenu) {
            updateMainSettingsSpeedRow(panelMenu);
          }
        }
      });
    } finally {
      settingsObserver.observe(settingsMenu, {
        childList: true,
        subtree: true
      });
      isMutatingSettingsMenu = false;
    }
  }

  function scheduleSettingsSync(delayMs = 50, withFollowup = false) {
    if (settingsSyncTimer) clearTimeout(settingsSyncTimer);
    settingsSyncTimer = setTimeout(() => {
      settingsSyncTimer = null;
      syncSettingsMenuUI();
    }, delayMs);

    if (withFollowup) {
      if (settingsFollowupTimer) clearTimeout(settingsFollowupTimer);
      settingsFollowupTimer = setTimeout(() => {
        settingsFollowupTimer = null;
        syncSettingsMenuUI();
      }, 180);
    }
  }

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  // Use capture phase so YouTube's stopPropagation() on .ytp-settings-button cannot block our sync
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('.ytp-settings-button') || target.closest('.ytp-settings-menu')) {
      scheduleSettingsSync(30, true);
    }
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (e.target.closest?.('#movie_player')) {
      isPointerDownOnPlayer = true;
    }
  });
  document.addEventListener('mouseup', () => {
    isPointerDownOnPlayer = false;
  });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) return;

    if (e.code === 'Space' || e.key === ' ') {
      isSpaceHeldOnPlayer = true;
    }

    if (e.key === ']') {
      e.preventDefault();
      setSpeed(currentSpeed + STEP);
    } else if (e.key === '[') {
      e.preventDefault();
      setSpeed(currentSpeed - STEP);
    } else if (e.key === '\\') {
      e.preventDefault();
      if (Math.abs(currentSpeed - 1.0) < 0.01) {
        setSpeed(lastCustomSpeed > 1.0 ? lastCustomSpeed : 2.0);
      } else {
        setSpeed(1.0);
      }
    }
  });

  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.key === ' ') {
      isSpaceHeldOnPlayer = false;
    }
  });

  function loadSettings() {
    try {
      chrome.storage.sync.get({ speed: 1.0, rememberSpeed: true }, (res) => {
        if (chrome.runtime.lastError) return;
        rememberSpeed = res.rememberSpeed !== false;
        currentSpeed = rememberSpeed ? clampSpeed(res.speed) : 1.0;
        if (currentSpeed !== 1.0) lastCustomSpeed = currentSpeed;
        applySpeedToAll();
      });
    } catch (err) {
      applySpeedToAll();
    }
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (changes.rememberSpeed) {
        rememberSpeed = changes.rememberSpeed.newValue !== false;
      }
      if (changes.speed && changes.speed.newValue !== undefined) {
        const next = clampSpeed(changes.speed.newValue);
        if (Math.abs(next - currentSpeed) > 0.01) {
          setSpeed(next, { showToast: false, persist: false });
        }
      }
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg.type !== 'string') return false;
      if (msg.type === 'SET_SPEED') {
        setSpeed(msg.speed, { showToast: true, persist: true });
        return false;
      }
      if (msg.type === 'SEEK_VIDEO') {
        const videos = getActiveVideos();
        const v = videos[0];
        if (v && !isAdCurrentlyPlaying()) {
          const delta = Number(msg.delta) || 0;
          const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
          const raw = Math.max(0, cur + delta);
          const next = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(v.duration, raw) : raw;
          try {
            v.currentTime = next;
          } catch (err) {}
          const container =
            document.getElementById('movie_player') ||
            document.querySelector('ytd-reel-video-renderer[is-active] #player-container') ||
            document.body;
          if (container) {
            let osd = container.querySelector('.ytp-ext-speed-osd');
            if (!osd) {
              osd = document.createElement('div');
              osd.className = 'ytp-ext-speed-osd';
              container.appendChild(osd);
            }
            osd.textContent = msg.label || (delta >= 0 ? `⏩ +${delta}s` : `⏪ ${delta}s`);
            osd.classList.add('is-visible');
            if (osdTimer) clearTimeout(osdTimer);
            osdTimer = setTimeout(() => osd.classList.remove('is-visible'), 700);
          }
          if (typeof sendResponse === 'function') sendResponse({ ok: true });
        }
        return false;
      }
      if (msg.type === 'GET_SPEED') {
        if (typeof sendResponse === 'function') {
          sendResponse({ speed: currentSpeed });
        }
        return false;
      }
      return false;
    });
  } catch (err) {
    // Ignore
  }

  let videoSyncTimer = null;
  function scheduleVideoHook() {
    if (videoSyncTimer) return;
    videoSyncTimer = setTimeout(() => {
      videoSyncTimer = null;
      const videos = getActiveVideos();
      videos.forEach((v) => hookVideoElement(v));
      const settingsMenu = document.querySelector('#movie_player .ytp-settings-menu');
      if (settingsMenu && observedSettingsMenu !== settingsMenu) {
        syncSettingsMenuUI();
      }
    }, 300);
  }

  loadSettings();

  const bodyObserver = new MutationObserver(scheduleVideoHook);
  if (document.body) {
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    applySpeedToAll();
    syncSettingsMenuUI();
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      if (document.body) {
        bodyObserver.observe(document.body, { childList: true, subtree: true });
      }
      applySpeedToAll();
      syncSettingsMenuUI();
    }, { once: true });
  }

  window.addEventListener('ytp-ext-ad-ended', () => {
    lastLoadTimestamp = Date.now();
    applySpeedToAll();
  });

  window.addEventListener('yt-navigate-finish', () => {
    lastLoadTimestamp = Date.now();
    if (!rememberSpeed) {
      currentSpeed = 1.0;
    }
    applySpeedToAll();
    syncSettingsMenuUI();
  });
})();
