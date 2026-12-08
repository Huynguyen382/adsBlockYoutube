(function () {
  'use strict';

  const MIN_SPEED = 0.25;
  const MAX_SPEED = 8.0;
  const STEP = 0.25;
  const SEEK_STEP = 10;
  const INTRO_SKIP_SEC = 85;
  const PRESETS = [0.5, 1, 1.25, 1.5, 2, 3, 4, 8];

  const DEFAULTS = {
    speed: 1.0,
    rememberSpeed: true,
    universalVideoControls: true
  };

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

  function computeSeekTarget(currentTime, duration, deltaSec) {
    const cur = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0;
    const delta = Number.isFinite(Number(deltaSec)) ? Number(deltaSec) : 0;
    const raw = Math.max(0, cur + delta);
    if (Number.isFinite(Number(duration)) && Number(duration) > 0) {
      return Math.min(Number(duration), raw);
    }
    return raw;
  }

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = String(target.tagName || '').toUpperCase();
    return Boolean(
      target.isContentEditable ||
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT'
    );
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      clampSpeed,
      formatSpeed,
      computeSeekTarget,
      isEditableTarget,
      SEEK_STEP,
      INTRO_SKIP_SEC
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  // Skip YouTube (uses dedicated src/speed-controller.js integrated into YouTube gear menu)
  const hostNow = String((window.location && window.location.hostname) || '').toLowerCase();
  if (!hostNow || /(?:^|\.)youtube\.com$/.test(hostNow)) {
    return;
  }

  let currentSpeed = 1.0;
  let lastCustomSpeed = 2.0;
  let rememberSpeed = true;
  let hudEnabled = true;
  let activeVideo = null;
  let popoverOpen = false;
  let hudIdleTimer = null;
  let osdTimer = null;

  const hookedVideos = new WeakSet();

  function isUsableVideo(v) {
    if (!v || v.tagName !== 'VIDEO') return false;
    if (v.classList && v.classList.contains('uws-hidden-ad')) return false;
    const rect = typeof v.getBoundingClientRect === 'function' ? v.getBoundingClientRect() : null;
    const hasSize = Boolean(rect && rect.width >= 180 && rect.height >= 100);
    const hasMedia = Boolean(v.readyState >= 1 || v.currentSrc || v.src || v.srcObject || !v.paused);
    return hasSize || hasMedia;
  }

  function findMainVideo() {
    const videos = document.querySelectorAll('video');
    if (!videos || videos.length === 0) return null;
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (!isUsableVideo(v)) continue;
      const rect = typeof v.getBoundingClientRect === 'function' ? v.getBoundingClientRect() : null;
      const area = rect ? rect.width * rect.height : 0;
      const playingBonus = !v.paused && !v.ended ? 1000000 : 0;
      const score = playingBonus + area + (v.readyState || 0) * 1000;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  function applySpeedToVideo(video, speed) {
    if (!video) return;
    const clean = clampSpeed(speed);
    try {
      video.preservesPitch = true;
      if ('mozPreservesPitch' in video) video.mozPreservesPitch = true;
      if ('webkitPreservesPitch' in video) video.webkitPreservesPitch = true;
      if (Math.abs((video.playbackRate || 1) - clean) > 0.005) {
        video.playbackRate = clean;
      }
    } catch (err) {
      // Ignore playbackRate errors on uninitialized media
    }
  }

  function showOsd(text) {
    const host = getOverlayMountHost();
    if (!host) return;
    let osd = document.getElementById('uws-video-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.id = 'uws-video-osd';
      osd.className = 'uws-video-osd';
    }
    if (osd.parentNode !== host) {
      host.appendChild(osd);
    }
    osd.textContent = text;
    osd.classList.add('is-visible');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      osd.classList.remove('is-visible');
    }, 900);
  }

  function setSpeed(nextSpeed, opts) {
    const options = opts || {};
    const clean = clampSpeed(nextSpeed);
    if (clean !== 1.0) {
      lastCustomSpeed = clean;
    }
    currentSpeed = clean;

    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) {
      if (isUsableVideo(videos[i])) {
        applySpeedToVideo(videos[i], clean);
      }
    }

    updateHudState();

    if (options.persist !== false && rememberSpeed) {
      try {
        chrome.storage.sync.set({ speed: clean });
      } catch (err) {}
    }
    if (options.showOsd !== false) {
      showOsd(`⚡ ${formatSpeed(clean)}`);
    }
  }

  function seekActiveVideo(deltaSec, customLabel) {
    const v = activeVideo && activeVideo.isConnected ? activeVideo : findMainVideo();
    if (!v) return false;
    activeVideo = v;
    const nextTime = computeSeekTarget(v.currentTime, v.duration, deltaSec);
    try {
      v.currentTime = nextTime;
    } catch (err) {
      return false;
    }
    const label = customLabel || (deltaSec >= 0 ? `⏩ +${deltaSec}s` : `⏪ ${deltaSec}s`);
    showOsd(label);
    wakeHud();
    return true;
  }

  function getOverlayMountHost() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl && fsEl.tagName !== 'VIDEO') return fsEl;
    return document.body || document.documentElement;
  }

  function wakeHud() {
    const hud = document.getElementById('uws-video-hud');
    if (!hud) return;
    hud.classList.remove('is-dimmed');
    clearTimeout(hudIdleTimer);
    if (!popoverOpen) {
      hudIdleTimer = setTimeout(() => {
        if (!popoverOpen) hud.classList.add('is-dimmed');
      }, 2600);
    }
  }

  function updateHudState() {
    const speedBtn = document.getElementById('uws-hud-speed-btn');
    if (speedBtn) {
      speedBtn.textContent = `⚡ ${formatSpeed(currentSpeed)}`;
      speedBtn.classList.toggle('is-boosted', Math.abs(currentSpeed - 1.0) > 0.01);
    }
    const readout = document.getElementById('uws-pop-readout');
    if (readout) {
      readout.textContent = formatSpeed(currentSpeed);
    }
    const slider = document.getElementById('uws-pop-slider');
    if (slider) {
      slider.value = String(currentSpeed);
    }
    const chips = document.querySelectorAll('#uws-video-popover .uws-pop-chip');
    for (let i = 0; i < chips.length; i++) {
      const val = Number(chips[i].dataset.speed);
      chips[i].classList.toggle('is-active', Math.abs(val - currentSpeed) < 0.01);
    }
  }

  function positionHud() {
    const hud = document.getElementById('uws-video-hud');
    if (!hud) return;
    const v = activeVideo && activeVideo.isConnected ? activeVideo : findMainVideo();
    if (!v || !hudEnabled) {
      hud.style.display = 'none';
      return;
    }
    activeVideo = v;

    const host = getOverlayMountHost();
    if (host && hud.parentNode !== host) {
      host.appendChild(hud);
    }

    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    const rect = typeof v.getBoundingClientRect === 'function' ? v.getBoundingClientRect() : null;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;

    if (fsEl || !rect || rect.width === 0 || rect.height === 0) {
      hud.style.display = 'flex';
      hud.style.top = '12px';
      hud.style.right = '12px';
      hud.style.left = 'auto';
      return;
    }

    // Hide HUD if video is scrolled completely out of the viewport
    if (rect.bottom < 30 || rect.top > vh - 30 || rect.right < 30 || rect.left > vw - 30) {
      hud.style.display = 'none';
      return;
    }

    hud.style.display = 'flex';
    const topPx = Math.max(8, Math.round(rect.top + 10));
    const rightPx = Math.max(8, Math.round(vw - rect.right + 10));
    hud.style.top = `${topPx}px`;
    hud.style.right = `${rightPx}px`;
    hud.style.left = 'auto';
  }

  function createHudElement() {
    const hud = document.createElement('div');
    hud.id = 'uws-video-hud';
    hud.className = 'uws-video-hud';
    hud.addEventListener('pointerenter', wakeHud);
    hud.addEventListener('pointermove', wakeHud);
    hud.addEventListener('pointerdown', (e) => e.stopPropagation());
    hud.addEventListener('mousedown', (e) => e.stopPropagation());
    hud.addEventListener('dblclick', (e) => e.stopPropagation());
    hud.addEventListener('click', (e) => e.stopPropagation());

    const bar = document.createElement('div');
    bar.className = 'uws-hud-bar';

    const rwBtn = document.createElement('button');
    rwBtn.id = 'uws-hud-rw-btn';
    rwBtn.type = 'button';
    rwBtn.className = 'uws-hud-btn';
    rwBtn.title = `Tua lùi ${SEEK_STEP} giây (J hoặc Shift + ←)`;
    rwBtn.textContent = `«${SEEK_STEP}s`;
    rwBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      seekActiveVideo(-SEEK_STEP);
    });

    const speedBtn = document.createElement('button');
    speedBtn.id = 'uws-hud-speed-btn';
    speedBtn.type = 'button';
    speedBtn.className = 'uws-hud-btn uws-hud-speed';
    speedBtn.title = 'Tốc độ phát 0.25x – 8x (phím [ ] \\)';
    speedBtn.textContent = `⚡ ${formatSpeed(currentSpeed)}`;

    const ffBtn = document.createElement('button');
    ffBtn.id = 'uws-hud-ff-btn';
    ffBtn.type = 'button';
    ffBtn.className = 'uws-hud-btn';
    ffBtn.title = `Tua tới ${SEEK_STEP} giây (L hoặc Shift + →)`;
    ffBtn.textContent = `${SEEK_STEP}s»`;
    ffBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      seekActiveVideo(SEEK_STEP);
    });

    const introBtn = document.createElement('button');
    introBtn.id = 'uws-hud-intro-btn';
    introBtn.type = 'button';
    introBtn.className = 'uws-hud-btn uws-hud-intro';
    introBtn.title = `Bỏ qua Intro / Opening (+${INTRO_SKIP_SEC}s)`;
    introBtn.textContent = `+${INTRO_SKIP_SEC}s`;
    introBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      seekActiveVideo(INTRO_SKIP_SEC, `⏭ +${INTRO_SKIP_SEC}s Intro`);
    });

    bar.appendChild(rwBtn);
    bar.appendChild(speedBtn);
    bar.appendChild(ffBtn);
    bar.appendChild(introBtn);

    // Speed Popover Panel (hidden until user clicks speed pill)
    const popover = document.createElement('div');
    popover.id = 'uws-video-popover';
    popover.className = 'uws-video-popover';
    popover.hidden = true;

    const popHead = document.createElement('div');
    popHead.className = 'uws-pop-head';

    const popTitle = document.createElement('span');
    popTitle.className = 'uws-pop-title';
    popTitle.textContent = 'Tốc độ phát';

    const popStepper = document.createElement('div');
    popStepper.className = 'uws-pop-stepper';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'uws-pop-step-btn';
    decBtn.textContent = '−';
    decBtn.addEventListener('click', () => setSpeed(currentSpeed - STEP));

    const readout = document.createElement('span');
    readout.id = 'uws-pop-readout';
    readout.className = 'uws-pop-readout';
    readout.textContent = formatSpeed(currentSpeed);

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'uws-pop-step-btn';
    incBtn.textContent = '+';
    incBtn.addEventListener('click', () => setSpeed(currentSpeed + STEP));

    popStepper.appendChild(decBtn);
    popStepper.appendChild(readout);
    popStepper.appendChild(incBtn);
    popHead.appendChild(popTitle);
    popHead.appendChild(popStepper);

    const slider = document.createElement('input');
    slider.id = 'uws-pop-slider';
    slider.type = 'range';
    slider.min = String(MIN_SPEED);
    slider.max = String(MAX_SPEED);
    slider.step = String(STEP);
    slider.value = String(currentSpeed);
    slider.className = 'uws-pop-slider';
    slider.addEventListener('input', () => {
      setSpeed(Number(slider.value), { showOsd: false });
    });

    const chipGrid = document.createElement('div');
    chipGrid.className = 'uws-pop-grid';
    PRESETS.forEach((sp) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'uws-pop-chip';
      chip.dataset.speed = String(sp);
      chip.textContent = formatSpeed(sp);
      chip.addEventListener('click', () => {
        setSpeed(sp);
      });
      chipGrid.appendChild(chip);
    });

    const seekRow = document.createElement('div');
    seekRow.className = 'uws-pop-seek-row';
    [
      { label: '-30s', delta: -30 },
      { label: '-10s', delta: -10 },
      { label: '+10s', delta: 10 },
      { label: '+30s', delta: 30 }
    ].forEach(({ label, delta }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'uws-pop-seek-btn';
      b.textContent = label;
      b.addEventListener('click', () => seekActiveVideo(delta));
      seekRow.appendChild(b);
    });

    popover.appendChild(popHead);
    popover.appendChild(slider);
    popover.appendChild(chipGrid);
    popover.appendChild(seekRow);

    // Audio boost 100% – 360% (provided by src/audio-boost.js in the same isolated world)
    const boostApi = window.__uwsAudioBoost;
    if (boostApi) {
      const boostHead = document.createElement('div');
      boostHead.className = 'uws-pop-head uws-pop-boost-head';
      const boostTitle = document.createElement('span');
      boostTitle.className = 'uws-pop-title';
      boostTitle.textContent = '🔊 Tăng âm lượng';
      const boostReadout = document.createElement('span');
      boostReadout.id = 'uws-pop-boost-readout';
      boostReadout.className = 'uws-pop-readout';
      boostReadout.textContent = `${boostApi.get()}%`;
      boostHead.appendChild(boostTitle);
      boostHead.appendChild(boostReadout);

      const boostSlider = document.createElement('input');
      boostSlider.id = 'uws-pop-boost-slider';
      boostSlider.type = 'range';
      boostSlider.min = String(boostApi.min);
      boostSlider.max = String(boostApi.max);
      boostSlider.step = String(boostApi.step);
      boostSlider.value = String(boostApi.get());
      boostSlider.className = 'uws-pop-slider uws-pop-boost-slider';
      boostSlider.addEventListener('input', () => {
        boostApi.set(Number(boostSlider.value), { showOsd: false });
        boostReadout.textContent = `${boostApi.get()}%`;
      });
      boostSlider.addEventListener('change', () => {
        boostApi.set(Number(boostSlider.value), { showOsd: true });
      });

      popover.appendChild(boostHead);
      popover.appendChild(boostSlider);
    }

    speedBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      popoverOpen = !popoverOpen;
      popover.hidden = !popoverOpen;
      updateHudState();
      wakeHud();
    });

    hud.appendChild(bar);
    hud.appendChild(popover);
    return hud;
  }

  function ensureHud() {
    const v = findMainVideo();
    if (!v || !hudEnabled) {
      const old = document.getElementById('uws-video-hud');
      if (old) old.style.display = 'none';
      return;
    }
    activeVideo = v;
    hookVideo(v);

    let hud = document.getElementById('uws-video-hud');
    if (!hud) {
      hud = createHudElement();
      const host = getOverlayMountHost();
      if (host) host.appendChild(hud);
    }
    updateHudState();
    positionHud();
    wakeHud();
  }

  function hookVideo(video) {
    if (!video || hookedVideos.has(video)) return;
    hookedVideos.add(video);

    const syncRate = () => {
      if (Math.abs((video.playbackRate || 1) - currentSpeed) > 0.01) {
        applySpeedToVideo(video, currentSpeed);
      }
    };

    video.addEventListener('loadedmetadata', () => {
      syncRate();
      positionHud();
    });
    video.addEventListener('play', () => {
      activeVideo = video;
      syncRate();
      ensureHud();
    });
    video.addEventListener('ratechange', () => {
      // Re-assert user speed > 2x if player clamps playbackRate down to 1x or 2x
      if (currentSpeed > 2.0 && video.playbackRate <= 2.0 && Math.abs(video.playbackRate - currentSpeed) > 0.01) {
        syncRate();
      }
    });

    syncRate();
  }

  // Close popover when clicking outside HUD
  window.addEventListener('uws-boost-change', (evt) => {
    const pct = evt && evt.detail && evt.detail.percent;
    if (typeof pct !== 'number') return;
    const readout = document.getElementById('uws-pop-boost-readout');
    if (readout) readout.textContent = `${pct}%`;
    const s = document.getElementById('uws-pop-boost-slider');
    if (s && Number(s.value) !== pct) s.value = String(pct);
  });

  document.addEventListener(
    'click',
    (evt) => {
      if (!popoverOpen) return;
      const hud = document.getElementById('uws-video-hud');
      if (hud && evt.target && typeof hud.contains === 'function' && !hud.contains(evt.target)) {
        popoverOpen = false;
        const pop = document.getElementById('uws-video-popover');
        if (pop) pop.hidden = true;
        wakeHud();
      }
    },
    true
  );

  // Global keyboard shortcuts when a video exists in this frame
  document.addEventListener(
    'keydown',
    (evt) => {
      if (!hudEnabled || !evt || evt.ctrlKey || evt.metaKey || evt.altKey) return;
      if (isEditableTarget(evt.target)) return;
      const v = activeVideo && activeVideo.isConnected ? activeVideo : findMainVideo();
      if (!v) return;

      if (evt.key === ']') {
        evt.preventDefault();
        setSpeed(currentSpeed + STEP);
      } else if (evt.key === '[') {
        evt.preventDefault();
        setSpeed(currentSpeed - STEP);
      } else if (evt.key === '\\') {
        evt.preventDefault();
        setSpeed(Math.abs(currentSpeed - 1.0) < 0.01 ? lastCustomSpeed : 1.0);
      } else if ((evt.shiftKey && evt.key === 'ArrowRight') || (!evt.shiftKey && (evt.key === 'l' || evt.key === 'L'))) {
        evt.preventDefault();
        seekActiveVideo(SEEK_STEP);
      } else if ((evt.shiftKey && evt.key === 'ArrowLeft') || (!evt.shiftKey && (evt.key === 'j' || evt.key === 'J'))) {
        evt.preventDefault();
        seekActiveVideo(-SEEK_STEP);
      } else if (evt.shiftKey && (evt.key === '>' || evt.key === '.')) {
        evt.preventDefault();
        seekActiveVideo(INTRO_SKIP_SEC, `⏭ +${INTRO_SKIP_SEC}s Intro`);
      }
    },
    false
  );

  // Sync with Popup / Sidebar messages (works across cross-origin video iframes!)
  try {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;
      const v = activeVideo && activeVideo.isConnected ? activeVideo : findMainVideo();

      if (message.type === 'SET_SPEED') {
        setSpeed(message.speed, { persist: false, showOsd: Boolean(v) });
        if (v) sendResponse({ ok: true, speed: currentSpeed });
        return false;
      }

      if (message.type === 'SEEK_VIDEO') {
        if (v) {
          const ok = seekActiveVideo(Number(message.delta) || 0, message.label);
          sendResponse({ ok });
        }
        return false;
      }

      if (message.type === 'GET_SPEED') {
        if (v) {
          sendResponse({ speed: currentSpeed, hasVideo: true });
        }
        return false;
      }

      return false;
    });
  } catch (err) {
    // Ignore
  }

  function applySettings(cfg) {
    const merged = Object.assign({}, DEFAULTS, cfg || {});
    rememberSpeed = merged.rememberSpeed !== false;
    hudEnabled = merged.universalVideoControls !== false;
    const targetSpeed = rememberSpeed ? clampSpeed(merged.speed) : 1.0;
    if (targetSpeed !== 1.0) lastCustomSpeed = targetSpeed;
    currentSpeed = targetSpeed;

    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) {
      if (isUsableVideo(videos[i])) {
        applySpeedToVideo(videos[i], currentSpeed);
      }
    }
    ensureHud();
  }

  try {
    chrome.storage.sync.get(DEFAULTS, (res) => {
      if (chrome.runtime.lastError) return;
      applySettings(res || DEFAULTS);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (changes.speed || changes.rememberSpeed || changes.universalVideoControls) {
        chrome.storage.sync.get(DEFAULTS, (res) => {
          if (!chrome.runtime.lastError && res) applySettings(res);
        });
      }
    });
  } catch (err) {
    // Ignore
  }

  // Keep HUD aligned on resize, scroll, fullscreen toggle & dynamic player injection
  let posTimer = null;
  function scheduleReposition() {
    if (posTimer) return;
    posTimer = setTimeout(() => {
      posTimer = null;
      positionHud();
    }, 100);
  }

  window.addEventListener('resize', scheduleReposition, { passive: true });
  window.addEventListener('scroll', scheduleReposition, { passive: true });
  document.addEventListener('fullscreenchange', () => setTimeout(positionHud, 60));
  document.addEventListener('webkitfullscreenchange', () => setTimeout(positionHud, 60));

  function startVideoDiscovery() {
    ensureHud();
    [500, 1500, 3500].forEach((ms) => setTimeout(ensureHud, ms));
    const root = document.body || document.documentElement;
    if (root && typeof MutationObserver === 'function') {
      let mutTimer = null;
      new MutationObserver(() => {
        if (mutTimer || document.hidden) return;
        mutTimer = setTimeout(() => {
          mutTimer = null;
          ensureHud();
        }, 400);
      }).observe(root, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startVideoDiscovery, { once: true });
  } else {
    startVideoDiscovery();
  }
})();
