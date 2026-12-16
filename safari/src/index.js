import { SCRIPT_VERSION } from './core/constants.js';
import { initHelpers } from './core/helpers.js';
import { initBannerMetaObserver } from './modules/banner-lock.js';
import { initStyles } from './modules/styles.js';
import { initPipGuard } from './modules/pip-guard.js';
import { initSleepTimer } from './modules/sleep-timer.js';
import { initSingleTab } from './modules/single-tab.js';
import { initBgPlay } from './modules/bg-play-core.js';
import { initAdblock } from './modules/adblock.js';
import { initBoot } from './boot.js';

function main() {
  // Strict early-exit guards BEFORE any DOM/window/prototype side effects
  try {
    if (window.top && window.self && window.self !== window.top) return;
    if (window.location && window.location.hostname === 'music.youtube.com') return;
    if (window.__ytpSafariShieldActiveVersion) return;
    window.__ytpSafariShieldActiveVersion = SCRIPT_VERSION;
  } catch (e) {
    return;
  }

  initHelpers();
  initBannerMetaObserver();
  initStyles();
  initPipGuard();
  initSleepTimer();
  initSingleTab();
  initBgPlay();
  initAdblock();
  initBoot();
}

main();
