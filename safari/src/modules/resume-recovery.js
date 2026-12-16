import { safe } from '../core/helpers.js';
import { getWatchVideoId, isInPipMode, isWatchOrShortsPath, st } from '../core/state.js';
import { getActiveVideo, getMoviePlayer, showToast } from '../core/video.js';

// Post-lock Resume Recovery v3.1 (monotonic seq invalidation, swapped-video & /live/ safe)
let hiddenSince = 0;
let pausedAtHide = false;
let recoveryArmedUntil = 0;
let recoveryRunning = false;
let recoverySeq = 0;

export const isRecoveryArmed = () => recoveryArmedUntil > Date.now() && isWatchOrShortsPath();
export const isRecoveryRunning = () => recoveryRunning;
export const resetRecovery = () => {
  recoverySeq++;
  recoveryArmedUntil = 0;
  recoveryRunning = false;
};

export function markHideForRecovery(v) {
  if (!hiddenSince) {
    hiddenSince = Date.now();
    pausedAtHide = Boolean(v && v.paused && !v.ended && !isInPipMode(v));
  }
}

export function armRecoveryIfAway(v) {
  if (!hiddenSince) return;
  const away = Date.now() - hiddenSince;
  hiddenSince = 0;
  if ((pausedAtHide || Boolean(v && v.paused && !v.ended && !isInPipMode(v))) && away >= 15000) {
    recoveryArmedUntil = Date.now() + 3 * 60 * 1000;
  }
  pausedAtHide = false;
}

const isHealthy = (v, t0) => Boolean(v && !v.paused && !v.ended && (v.readyState || 0) >= 2 && (Number(v.currentTime) || 0) > t0 + 0.15);

export function scheduleResumeRecovery(v, { getLastPauseIntentAt, resetPauseTapAt, ensureAudioSession }) {
  if (!v || recoveryRunning || !isRecoveryArmed()) return;
  recoveryRunning = true;
  const mySeq = ++recoverySeq;
  const reqAt = Date.now(), t0 = Number(v.currentTime) || 0, vid = getWatchVideoId();
  const done = (ok) => {
    if (mySeq === recoverySeq) recoveryRunning = false;
    if (ok && mySeq === recoverySeq) recoveryArmedUntil = 0;
  };
  const aborted = (allowSwappedVideo) => Boolean(
    mySeq !== recoverySeq ||
    getLastPauseIntentAt() > reqAt ||
    (vid && getWatchVideoId() && getWatchVideoId() !== vid) ||
    (!allowSwappedVideo && v !== getActiveVideo(true))
  );

  const doReload = (cur, reloaded) => {
    if (aborted(reloaded)) return done(false);
    if (isHealthy(cur, reloaded ? 0 : t0) || (cur && !cur.paused && (cur.readyState || 0) >= 2)) return done(true);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return done(false);
    done(false); recoveryArmedUntil = 0;
    const pathname = (window.location && window.location.pathname) || '';
    const isShort = /^\/shorts/.test(pathname);
    const isLive = /^\/live\//.test(pathname);
    if (vid) {
      showToast('⟳ Đang khôi phục video sau khi khóa máy...', 4000);
      const t = Math.floor(t0);
      const url = safe(() => {
        const u = new URL(window.location.href);
        if (isShort) return `/shorts/${encodeURIComponent(vid)}`;
        if (isLive) return `/live/${encodeURIComponent(vid)}`;
        if (!u.searchParams.get('v')) u.searchParams.set('v', vid);
        if (t > 1) u.searchParams.set('t', `${t}s`);
        return `${u.pathname}${u.search}${u.hash}`;
      }, isShort ? `/shorts/${encodeURIComponent(vid)}` : (isLive ? `/live/${encodeURIComponent(vid)}` : `/watch?v=${encodeURIComponent(vid)}${t > 1 ? `&t=${t}s` : ''}`));
      safe(() => { if (typeof window.location.replace === 'function') window.location.replace(url); else window.location.assign(url); });
    }
  };

  setTimeout(() => {
    if (aborted(false)) return done(false);
    if (isHealthy(v, t0)) return done(true);
    st.shouldBePlaying = true; resetPauseTapAt(); ensureAudioSession();
    const mp = getMoviePlayer();
    safe(() => mp && mp.seekTo && mp.seekTo(t0, true));
    safe(() => mp && mp.playVideo && mp.playVideo());
    safe(() => { const p = v.play(); if (p && p.catch) p.catch(() => {}); });
    setTimeout(() => {
      if (aborted(false)) return done(false);
      if (isHealthy(v, t0)) return done(true);
      let reloaded = false;
      if (!/^\/shorts/.test(window.location.pathname || '')) {
        safe(() => { const mp2 = getMoviePlayer(); if (mp2 && vid && mp2.loadVideoById) { mp2.loadVideoById(vid, Math.floor(t0)); reloaded = true; } });
      }
      setTimeout(() => {
        if (aborted(reloaded)) return done(false);
        const cur = getActiveVideo(true) || v;
        if (isHealthy(cur, reloaded ? 0 : t0) || (cur && !cur.paused && (cur.readyState || 0) >= 2)) return done(true);
        if (cur && !cur.paused && cur.networkState === 2) { setTimeout(() => doReload(getActiveVideo(true) || cur, reloaded), 2500); return; }
        doReload(cur, reloaded);
      }, 2600);
    }, 1400);
  }, 600);
}
