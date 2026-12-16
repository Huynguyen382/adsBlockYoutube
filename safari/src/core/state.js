import { safe } from './helpers.js';
import { getActiveVideo } from './video.js';

export const st = {
  activeVideoRef: null,
  shouldBePlaying: false,
  lastVideoPauseAt: 0,
  lastVideoLoadAt: 0,
  lastMenuTapAt: 0,
  lastPipTransitionTime: 0,
  lastPipExitRestoreTime: 0,
  lastHomePipNavTime: 0,
  lastSpaHomeNavTime: 0,
  lastHomeNavigateEventTime: 0,
  allowExitPip: false,
  allowAdMute: false,
  pipReleasedAt: 0,
  protectedPipVideo: null,
  protectedWatchVideoId: '',
  protectedWatchIsShorts: false,
  lastPipOverlayState: null,
  pipOverlayIntervalId: null,
  adPlayerObs: null,
  adObservedPlayer: null,
  adObservedIsShorts: false,
  sleepEndAt: 0,
  sleepTimeoutId: null,
  sleepIntervalId: null,
  bannerLockBound: false,
  bannerRafPending: false,
  lastSnapAt: 0,
  toolbarHref: '',
  lastPopstateAt: 0,
  lastClaimAt: 0,
  lastYieldClaimKey: '',
  lastLogoTapAt: 0,
  globalLogoBound: false,
  swipeBound: false,
  searchOverlayBound: false,
  searchDebounceId: null,
  lastScriptRateSetAt: 0,
  fallbackAdActive: false,
  fallbackSavedMuted: false,
  fallbackSavedLoop: false,
  fallbackSavedVideo: null,
  origMediaPause: null,
  markIntentionalStop: null,
  onRouteChange: null,
  resetRecovery: null,
  getRealHidden: () => Boolean(document.hidden)
};

export const videoPrevMode = new WeakMap();
export const guardedPlayers = new WeakSet();
export const hookedVideos = new WeakSet();

export const isWatchOrShortsPath = (p) => /^\/(?:watch(?:\/|$)|shorts(?:\/|$)|live\/[^/?#]+)/.test(p != null ? p : ((window.location && window.location.pathname) || ''));

export const getMoviePlayer = () => {
  if (/^\/shorts/.test((window.location && window.location.pathname) || '')) {
    const av = getActiveVideo(true);
    const shortMp = document.getElementById('shorts-player') || (av && typeof av.closest === 'function' && av.closest('.html5-video-player, #shorts-player, ytm-shorts-player'));
    if (shortMp) return shortMp;
  }
  return document.getElementById('movie_player') || document.querySelector('.html5-video-player');
};

export const getWatchVideoId = (href) => {
  const raw = href || (window.location && window.location.href) || '';
  const parsed = safe(() => new URL(raw, window.location.href), null);
  if (parsed) {
    const v = parsed.searchParams.get('v');
    if (v) return v;
    const sm = parsed.pathname.match(/^\/(?:shorts|live)\/([^/?#]+)/);
    if (sm) return sm[1];
  }
  const vm = String(raw).match(/[?&]v=([^&#]+)/) || String(raw).match(/\/(?:shorts|live)\/([^/?#]+)/);
  return vm ? vm[1] : '';
};

export const isInPipMode = (v) => Boolean(v && (v.webkitPresentationMode === 'picture-in-picture' || document.pictureInPictureElement === v));

export const isYouTubeHref = (href) => {
  if (typeof href !== 'string' || !href.trim()) return false;
  return safe(() => {
    const u = new URL(href, window.location.href);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' || h.endsWith('.youtu.be');
  }, false);
};
