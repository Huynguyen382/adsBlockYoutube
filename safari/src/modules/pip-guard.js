import { cfg, el, patchMethod, safe } from '../core/helpers.js';
import { getMoviePlayer, guardedPlayers, isInPipMode, isWatchOrShortsPath, st } from '../core/state.js';
import { exitVideoPip, getActiveVideo } from '../core/video.js';
import { restoreWatchPageFromPip } from './ui-controls.js';

export const isPipProtectedNow = (v) => Boolean(
  v && cfg.bgPlayEnabled && !v.ended && Date.now() - st.pipReleasedAt >= 4000 &&
  (isInPipMode(v) || (v === st.protectedPipVideo && (Date.now() - st.lastHomePipNavTime < 6000 || Date.now() - st.lastPipTransitionTime < 4000)))
);

export const isPipStreamLocked = (v) => Boolean(v && isPipProtectedNow(v) && (!isWatchOrShortsPath() || Date.now() - st.lastHomePipNavTime < 5000));

export function guardMoviePlayerForPip() {
  safe(() => {
    const mp = getMoviePlayer();
    if (!mp || guardedPlayers.has(mp)) return;
    guardedPlayers.add(mp);
    ['loadVideoById', 'loadVideoByPlayerVars', 'loadVideoByUrl', 'cueVideoById', 'cueVideoByPlayerVars', 'stopVideo', 'clearVideo'].forEach((m) => {
      patchMethod(mp, m, (orig) => function () {
        const active = st.protectedPipVideo || getActiveVideo(true);
        if (active && isPipStreamLocked(active)) return;
        return orig.apply(this, arguments);
      });
    });
  });
}

function updateReturnToWatchPill(active) {
  const existing = document.getElementById('ytp-safari-return-watch-btn');
  if (!active || !st.protectedWatchVideoId) { if (existing) existing.remove(); return; }
  if (existing || !(document.body || document.documentElement)) return;
  (document.body || document.documentElement).appendChild(el('button', {
    id: 'ytp-safari-return-watch-btn',
    type: 'button',
    textContent: '↩ Mở lại video',
    on: {
      click: (e) => {
        e.preventDefault(); e.stopPropagation();
        const v = st.protectedPipVideo || getActiveVideo(true);
        const vid = st.protectedWatchVideoId, isShort = st.protectedWatchIsShorts, sec = Math.floor((v && v.currentTime) || 0);
        exitVideoPip(v);
        restoreWatchPageFromPip(vid, sec, isShort);
      }
    }
  }));
}

function stopPipOverlayWatcher() {
  if (st.pipOverlayIntervalId) {
    clearInterval(st.pipOverlayIntervalId);
    st.pipOverlayIntervalId = null;
  }
}

function startPipOverlayWatcher() {
  if (st.pipOverlayIntervalId) return;
  st.pipOverlayIntervalId = setInterval(() => {
    if (!st.protectedPipVideo) { stopPipOverlayWatcher(); return; }
    if (!st.getRealHidden()) syncPipHomeOverlayClass();
  }, 2000);
}

export function syncPipHomeOverlayClass() {
  const html = document.documentElement;
  if (!html) return;
  const active = Boolean(st.protectedPipVideo && isPipProtectedNow(st.protectedPipVideo) && !isWatchOrShortsPath());
  if (active) startPipOverlayWatcher();
  else if (!st.protectedPipVideo) stopPipOverlayWatcher();
  if (active !== st.lastPipOverlayState) {
    st.lastPipOverlayState = active;
    html.classList.toggle('ytp-safari-pip-home-active', active);
    updateReturnToWatchPill(active);
  }
}

export function releasePipProtection(forNewVideo) {
  if (forNewVideo) st.pipReleasedAt = Date.now();
  if (st.protectedPipVideo && st.protectedPipVideo.classList) st.protectedPipVideo.classList.remove('ytp-safari-pip-video');
  st.protectedPipVideo = null; st.protectedWatchVideoId = ''; st.protectedWatchIsShorts = false; st.lastHomePipNavTime = 0; st.lastPipOverlayState = false;
  stopPipOverlayWatcher();
  if (document.documentElement) document.documentElement.classList.remove('ytp-safari-pip-home-active');
  updateReturnToWatchPill(false);
}
