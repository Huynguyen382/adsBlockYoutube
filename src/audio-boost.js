(function () {
  'use strict';

  // Audio Boost 100% – 360% for YouTube and every video / movie site (runs in all frames, isolated world).
  // Routes the <video> element through Web Audio: source -> gain -> analyser -> soft limiter -> speakers.
  const BOOST_MIN = 100;
  const BOOST_MAX = 360;
  const BOOST_STEP = 10;

  function clampBoost(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return BOOST_MIN;
    const stepped = Math.round(n / BOOST_STEP) * BOOST_STEP;
    return Math.min(BOOST_MAX, Math.max(BOOST_MIN, stepped));
  }

  // Chrome only lets Web Audio read same-origin (or CORS-approved) media. Routing a tainted cross-origin
  // <video> through createMediaElementSource would output SILENCE permanently, so such videos are skipped.
  function isBoostableSource(src, pageOrigin, crossOriginAttr) {
    const s = String(src || '');
    if (!s) return true; // srcObject / MediaStream / not loaded yet
    if (/^(?:blob|data|mediastream):/i.test(s)) return true; // MSE (YouTube, HLS.js, DASH...) and inline data
    try {
      const u = new URL(s, pageOrigin || undefined);
      if (pageOrigin && u.origin === new URL(pageOrigin).origin) return true;
    } catch (e) {
      return false;
    }
    return Boolean(crossOriginAttr); // CORS-enabled media (crossorigin="anonymous" / "use-credentials")
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { clampBoost, isBoostableSource, BOOST_MIN, BOOST_MAX, BOOST_STEP };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  let boostPercent = BOOST_MIN;
  let audioCtx = null;
  let ctxReadyPromise = null;
  const graphs = new WeakMap();
  const blockedVideos = new WeakSet();
  let osdTimer = null;

  function pageOrigin() {
    try {
      return window.location.origin || window.location.href;
    } catch (e) {
      return '';
    }
  }

  function isBoostableVideo(video) {
    if (!video || blockedVideos.has(video)) return false;
    return isBoostableSource(video.currentSrc || video.src, pageOrigin(), video.crossOrigin);
  }

  function getVideos() {
    try {
      return Array.from(document.querySelectorAll('video'));
    } catch (e) {
      return [];
    }
  }

  function hasVideo() {
    return getVideos().some((v) => (v.readyState || 0) > 0 || v.currentSrc || v.src || !v.paused);
  }

  function setParam(param, value) {
    if (!param) return;
    try {
      param.value = value;
    } catch (e) {}
  }

  function showBoostOsd(text) {
    try {
      const host = document.fullscreenElement && document.fullscreenElement.tagName !== 'VIDEO'
        ? document.fullscreenElement
        : (document.body || document.documentElement);
      if (!host) return;
      let osd = document.getElementById('uws-boost-osd');
      if (!osd) {
        osd = document.createElement('div');
        osd.id = 'uws-boost-osd';
        osd.className = 'uws-boost-osd';
        // Inline styles so the badge looks the same on YouTube and every movie site / iframe player
        const css = {
          position: 'fixed',
          top: '18%',
          left: '50%',
          transform: 'translateX(-50%)',
          'z-index': '2147483646',
          background: 'rgba(15, 23, 42, 0.9)',
          color: '#FDE68A',
          border: '1px solid rgba(252, 211, 77, 0.45)',
          'border-radius': '999px',
          padding: '8px 16px',
          font: '500 14px "Segoe UI", system-ui, -apple-system, sans-serif',
          'pointer-events': 'none',
          'max-width': '86vw',
          'text-align': 'center',
          transition: 'opacity 0.2s ease',
          opacity: '0'
        };
        Object.keys(css).forEach((k) => {
          try { osd.style.setProperty(k, css[k], 'important'); } catch (e) {}
        });
      }
      if (osd.parentNode !== host) host.appendChild(osd);
      osd.textContent = text;
      try { osd.style.setProperty('opacity', '1', 'important'); } catch (e) {}
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => {
        try { osd.style.setProperty('opacity', '0', 'important'); } catch (e) {}
      }, 1600);
    } catch (e) {}
  }

  // Create + resume the AudioContext BEFORE routing any element: if the context could not start
  // (autoplay policy), the video keeps its native audio path instead of going silent.
  function ensureRunningContext() {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return Promise.resolve(null);
    if (audioCtx && audioCtx.state === 'running') return Promise.resolve(audioCtx);
    if (ctxReadyPromise) return ctxReadyPromise;
    try {
      if (!audioCtx) audioCtx = new Ctor();
    } catch (e) {
      return Promise.resolve(null);
    }
    ctxReadyPromise = Promise.resolve()
      .then(() => (audioCtx.state === 'running' ? null : audioCtx.resume()))
      .catch(() => {})
      .then(() => {
        ctxReadyPromise = null;
        return audioCtx && audioCtx.state === 'running' ? audioCtx : null;
      });
    return ctxReadyPromise;
  }

  function buildGraph(video, ctx) {
    const existing = graphs.get(video);
    if (existing) return existing;
    try {
      const source = ctx.createMediaElementSource(video);
      const gain = ctx.createGain();
      source.connect(gain);
      let head = gain;
      let analyser = null;
      if (typeof ctx.createAnalyser === 'function') {
        analyser = ctx.createAnalyser();
        try { analyser.fftSize = 2048; } catch (e) {}
        gain.connect(analyser);
        head = analyser;
      }
      if (typeof ctx.createDynamicsCompressor === 'function') {
        // Soft limiter: only bites near 0 dBFS so 360% stays loud without harsh clipping
        const limiter = ctx.createDynamicsCompressor();
        setParam(limiter.threshold, -2);
        setParam(limiter.knee, 6);
        setParam(limiter.ratio, 20);
        setParam(limiter.attack, 0.003);
        setParam(limiter.release, 0.25);
        head.connect(limiter);
        limiter.connect(ctx.destination);
      } else {
        head.connect(ctx.destination);
      }
      const graph = { source, gain, analyser, probing: false, verified: false };
      graphs.set(video, graph);
      return graph;
    } catch (e) {
      return null;
    }
  }

  function setGraphGain(graph, percent) {
    const target = percent / 100;
    const g = graph.gain.gain;
    try {
      if (audioCtx && typeof g.setTargetAtTime === 'function') {
        if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(audioCtx.currentTime || 0);
        g.setTargetAtTime(target, audioCtx.currentTime || 0, 0.03);
      }
    } catch (e) {}
    setParam(g, target);
  }

  function readPeak(analyser) {
    try {
      const buf = new Float32Array(analyser.fftSize || 2048);
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
      }
      return peak;
    } catch (e) {
      return -1;
    }
  }

  // Safety net: if a "same-origin" URL was redirected cross-origin, Chrome feeds pure digital silence.
  // Detect >= 3s of real playback with exact zeros and tell the user instead of silently muting.
  function probeGraph(video, graph) {
    if (!graph.analyser || graph.probing || graph.verified) return;
    graph.probing = true;
    let lastTime = Number(video.currentTime) || 0;
    let silentSec = 0;
    let ticks = 0;
    const tick = () => {
      ticks++;
      const now = Number(video.currentTime) || 0;
      const advanced = now - lastTime;
      lastTime = now;
      const audible = !video.paused && !video.ended && !video.muted && (video.volume === undefined || video.volume > 0);
      if (audible && audioCtx && audioCtx.state === 'running') {
        const peak = readPeak(graph.analyser);
        if (peak > 0.000001) {
          graph.verified = true;
          graph.probing = false;
          return;
        }
        if (peak === 0 && advanced > 0) silentSec += advanced;
        if (silentSec >= 3) {
          graph.probing = false;
          blockedVideos.add(video);
          setGraphGain(graph, BOOST_MIN);
          showBoostOsd('Trang này chặn tăng âm (bảo mật CORS). Tải lại trang nếu bị mất tiếng.');
          return;
        }
      }
      if (ticks > 480) {
        graph.probing = false;
        return;
      }
      setTimeout(tick, 250);
    };
    setTimeout(tick, 300);
  }

  // Returns a Promise of 'ok' | 'native' | 'unsupported' | 'blocked' | 'no-video'
  function applyBoostToVideo(video) {
    if (!video) return Promise.resolve('no-video');
    const existing = graphs.get(video);
    if (existing) {
      setGraphGain(existing, blockedVideos.has(video) ? BOOST_MIN : boostPercent);
      if (audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
      if (boostPercent > BOOST_MIN) probeGraph(video, existing);
      return Promise.resolve(blockedVideos.has(video) ? 'blocked' : 'ok');
    }
    // 100%: never touch the native audio path
    if (boostPercent <= BOOST_MIN) return Promise.resolve('native');
    if (!isBoostableVideo(video)) return Promise.resolve('unsupported');
    return ensureRunningContext().then((ctx) => {
      if (!ctx) return (window.AudioContext || window.webkitAudioContext) ? 'needs-gesture' : 'unsupported';
      if (boostPercent <= BOOST_MIN && !graphs.get(video)) return 'native';
      const graph = buildGraph(video, ctx);
      if (!graph) return 'unsupported';
      setGraphGain(graph, boostPercent);
      probeGraph(video, graph);
      return 'ok';
    });
  }

  function applyBoostToAll() {
    const vids = getVideos();
    if (vids.length === 0) return Promise.resolve('no-video');
    return Promise.all(vids.map((v) => applyBoostToVideo(v))).then((results) => {
      if (results.includes('ok')) return 'ok';
      if (results.includes('needs-gesture')) return 'needs-gesture';
      if (results.includes('blocked')) return 'blocked';
      if (results.includes('unsupported')) return 'unsupported';
      return results[0] || 'native';
    });
  }

  function setBoost(percent, opts) {
    const options = opts || {};
    boostPercent = clampBoost(percent);
    try {
      window.dispatchEvent(new CustomEvent('uws-boost-change', { detail: { percent: boostPercent } }));
    } catch (e) {}
    return applyBoostToAll().then((status) => {
      if (options.showOsd !== false && hasVideo()) {
        if (status === 'unsupported') {
          showBoostOsd('Video này không hỗ trợ tăng âm (nguồn khác tên miền)');
        } else if (status === 'needs-gesture') {
          showBoostOsd('Bấm vào trang video một lần để bật tăng âm');
        } else {
          showBoostOsd(`🔊 ${boostPercent}%`);
        }
      }
      return status;
    });
  }

  // Keep the boost on newly started / swapped videos (YouTube SPA, next episode, ad -> content)
  document.addEventListener(
    'play',
    (evt) => {
      const t = evt && evt.target;
      if (!t || t.tagName !== 'VIDEO') return;
      if (boostPercent > BOOST_MIN || graphs.get(t)) applyBoostToVideo(t);
    },
    true
  );

  // Chrome autoplay policy: if the AudioContext could not start yet, apply the boost on the next user gesture
  ['pointerdown', 'keydown', 'touchend'].forEach((t) => {
    document.addEventListener(
      t,
      () => {
        if (boostPercent <= BOOST_MIN) return;
        if (audioCtx && audioCtx.state === 'running' && getVideos().every((v) => graphs.get(v) || !isBoostableVideo(v))) return;
        applyBoostToAll();
      },
      { capture: true, passive: true }
    );
  });

  try {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;
      if (message.type === 'SET_BOOST') {
        if (!hasVideo()) {
          boostPercent = clampBoost(message.percent);
          return false;
        }
        setBoost(message.percent, { showOsd: true }).then((status) => {
          sendResponse({ ok: status === 'ok' || status === 'native', percent: boostPercent, status });
        });
        return true;
      }
      if (message.type === 'GET_BOOST') {
        if (hasVideo()) sendResponse({ percent: boostPercent, hasVideo: true });
        return false;
      }
      return false;
    });
  } catch (e) {}

  window.__uwsAudioBoost = {
    get: () => boostPercent,
    set: (p, opts) => setBoost(p, opts),
    min: BOOST_MIN,
    max: BOOST_MAX,
    step: BOOST_STEP
  };
})();
