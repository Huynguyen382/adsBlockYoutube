import { el, safe } from './helpers.js';
import { isInPipMode, st } from './state.js';

export function getActiveVideo(noLayout) {
  return safe(() => {
    if (document.pictureInPictureElement && document.pictureInPictureElement.tagName === 'VIDEO') {
      return document.pictureInPictureElement;
    }
    if (st.protectedPipVideo && st.protectedPipVideo.isConnected && !st.protectedPipVideo.ended) {
      return st.protectedPipVideo;
    }
    if (st.activeVideoRef && st.activeVideoRef.isConnected && !st.activeVideoRef.ended && (!st.activeVideoRef.paused || isInPipMode(st.activeVideoRef))) {
      return st.activeVideoRef;
    }

    const all = document.querySelectorAll('video');
    for (let i = 0; i < all.length; i++) {
      if (all[i].webkitPresentationMode === 'picture-in-picture') return all[i];
    }

    // On YouTube Shorts, multiple <video> elements stay mounted in DOM
    if (/^\/shorts/.test((window.location && window.location.pathname) || '') && all.length > 1) {
      const activeReel = document.querySelector('ytm-reel-video-renderer[is-active] video');
      if (activeReel) return activeReel;
      for (let i = 0; i < all.length; i++) {
        if (!all[i].paused && !all[i].ended) return all[i];
      }
      if (!noLayout) {
        const vh = window.innerHeight || 800;
        let best = null, bestScore = -1;
        for (let i = 0; i < all.length; i++) {
          const v = all[i];
          const r = typeof v.getBoundingClientRect === 'function' ? v.getBoundingClientRect() : null;
          if (!r || r.height <= 0 || r.width <= 0) continue;
          const visibleH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
          const score = visibleH + (!v.paused && !v.ended ? vh : 0);
          if (score > bestScore) { bestScore = score; best = v; }
        }
        if (best) return best;
      }
    }

    const primary = document.querySelector('#movie_player video.html5-main-video') || document.querySelector('video.video-stream');
    if (primary) return primary;
    for (let i = 0; i < all.length; i++) if (!all[i].paused && !all[i].ended) return all[i];
    if (st.activeVideoRef && st.activeVideoRef.isConnected) return st.activeVideoRef;
    return all[0] || null;
  }, null);
}

export function getMoviePlayer() {
  if (/^\/shorts/.test((window.location && window.location.pathname) || '')) {
    const av = getActiveVideo(true);
    const shortMp = document.getElementById('shorts-player') || (av && typeof av.closest === 'function' && av.closest('.html5-video-player, #shorts-player, ytm-shorts-player'));
    if (shortMp) return shortMp;
  }
  return document.getElementById('movie_player') || document.querySelector('.html5-video-player');
}

export function forcePauseVideo(v) {
  if (!v) return;
  safe(() => { if (typeof st.origMediaPause === 'function') st.origMediaPause.call(v); else if (typeof v.pause === 'function') v.pause(); });
}

export function exitVideoPip(v) {
  if (!v || !isInPipMode(v)) return;
  st.allowExitPip = true;
  try {
    if (typeof v.webkitSetPresentationMode === 'function') v.webkitSetPresentationMode('inline');
    else if (typeof document.exitPictureInPicture === 'function') { const p = document.exitPictureInPicture(); if (p && p.catch) p.catch(() => {}); }
  } catch (e) {
  } finally { st.allowExitPip = false; }
}

export function showToast(msg, ms) {
  safe(() => {
    const old = document.getElementById('ytp-safari-sleep-toast');
    if (old) old.remove();
    const toast = el('div', { id: 'ytp-safari-sleep-toast', textContent: msg, on: { click: () => toast.remove() } });
    (document.body || document.documentElement).appendChild(toast);
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, ms || 5000);
  });
}
