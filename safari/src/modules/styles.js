import { el, safe } from '../core/helpers.js';

const CSS_RULES = [
  'ytm-ad-slot-renderer,ytm-in-feed-ad-layout-renderer,ytm-statement-banner-renderer,ytm-brand-video-shelf-renderer,ytm-brand-video-singleton-renderer,ytm-enforcement-message-view-model,ytm-promoted-sparkles-web-renderer,ytm-promoted-video-renderer,ytm-companion-ad-renderer,ytm-mealbar-promo-renderer,ytm-open-app-banner-renderer,ytm-app-banner,ytm-upsell-dialog-renderer,yt-mealbar-promo-renderer,.mobile-topbar-header-open-app-button,.open-app-button,a[href^="vnd.youtube"],a[href^="intent://"],a[href*="applinks"],#player-ads,#masthead-ad,.ad-showing .ytp-ad-overlay-container{display:none!important}',
  'html.ytp-safari-banner-lock,html.ytp-safari-banner-lock body{overscroll-behavior-y:none!important}',
  'html.ytp-safari-banner-lock body{padding-top:104px!important;min-height:calc(100vh + 120px)!important;box-sizing:border-box!important}',
  'html.ytp-safari-banner-lock :is(ytm-mobile-topbar-renderer,header.mobile-topbar-header,#header-bar){position:fixed!important;top:0!important;left:0!important;right:0!important;transform:translateY(0)!important;-webkit-transform:translateY(0)!important;opacity:1!important;visibility:visible!important;pointer-events:auto!important;z-index:2020!important;transition:none!important}',
  'html.ytp-safari-banner-lock :is(ytm-mobile-topbar-renderer,header.mobile-topbar-header,#header-bar) :is(button,a,ytm-icon-button){pointer-events:auto!important;cursor:pointer!important}',
  'html.ytp-safari-pip-home-active :is(#player-container-id,.player-container,#player,#player[hidden],#movie_player,#shorts-container,#shorts-player,ytm-shorts-player,.html5-video-container,video.ytp-safari-pip-video){display:block!important;visibility:visible!important}',
  'html.ytp-safari-pip-home-active :is(#player-container-id,#shorts-container,ytm-shorts-player,#shorts-player){position:fixed!important;top:0!important;left:0!important;width:2px!important;height:2px!important;opacity:.01!important;pointer-events:none!important;overflow:hidden!important;z-index:-1!important}',
  '#ytp-safari-swipe-hint{position:fixed;top:calc(56px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483645;display:none;opacity:0;background:rgba(10,132,255,.94);color:#fff;border-radius:20px;padding:8px 16px;font:800 13px -apple-system,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none;white-space:nowrap}',
  '#ytp-safari-return-watch-btn{position:fixed;left:12px;bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:2147483641;background:#0A84FF!important;color:#fff!important;border:none!important;border-radius:20px;padding:9px 15px;font:800 13px -apple-system,sans-serif;box-shadow:0 4px 16px rgba(10,132,255,.45)}',
  '.ytp-safari-orig-logo-hidden{display:none!important}',
  '.ytp-safari-logo-host{display:inline-flex!important;align-items:center!important;min-width:97px!important;min-height:36px!important;width:auto!important;max-width:none!important;overflow:visible!important;pointer-events:auto!important;cursor:pointer!important;touch-action:manipulation!important}',
  '#ytp-safari-watch-bar.ytp-safari-bar-inline{display:flex!important;align-items:center;gap:10px;padding:10px 14px 6px;width:100%;box-sizing:border-box;position:relative;z-index:20}',
  '#ytp-safari-watch-bar.ytp-safari-bar-floating{position:fixed;top:calc(54px + env(safe-area-inset-top,0px));left:10px;z-index:2147483640;display:flex!important;align-items:center;gap:6px;padding:4px 6px;border-radius:22px;background:rgba(20,20,22,.72);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
  '#ytp-safari-watch-bar.ytp-safari-bar-floating button{padding:6px 10px!important;font-size:12px!important}',
  ':is(#ytp-safari-speed-btn,#ytp-safari-pip-btn,#ytp-safari-sleep-btn){color:#fff!important;border-radius:20px;padding:8px 15px;font:800 13px -apple-system,sans-serif;letter-spacing:.2px}',
  '#ytp-safari-speed-btn{background:#FF0000!important;border:none!important;box-shadow:0 2px 10px rgba(255,0,0,.4)}',
  '#ytp-safari-pip-btn{background:#0A84FF!important;border:none!important;box-shadow:0 2px 10px rgba(10,132,255,.4)}',
  '#ytp-safari-sleep-btn{background:#2C2C2E!important;border:1px solid rgba(255,255,255,.22)!important;padding:8px 14px}',
  '#ytp-safari-sleep-btn.active{background:#5E5CE6!important;border-color:#818CF8!important;box-shadow:0 2px 10px rgba(94,92,230,.45)}',
  ':is(#ytp-safari-sheet-backdrop,#ytp-safari-sleep-backdrop){position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:2147483646;display:flex;align-items:flex-end;justify-content:center}',
  '#ytp-safari-sleep-backdrop{z-index:2147483647}',
  ':is(#ytp-safari-sheet,#ytp-safari-sleep-sheet){width:100%;max-width:440px;background:#181818;color:#fff;border-radius:18px 18px 0 0;padding:18px 16px calc(24px + env(safe-area-inset-bottom,0px));font-family:-apple-system,sans-serif;box-sizing:border-box}',
  '.ytp-ss-title{font-size:14px;font-weight:700;color:#aaa;text-align:center}',
  '.ytp-ss-speed-val{font-size:28px;font-weight:800;text-align:center;margin:6px 0 10px}',
  '.ytp-sleep-readout{color:#A5B4FC}.ytp-sleep-readout.active{color:#C4B5FD}',
  '.ytp-sleep-presets{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}',
  '.ytp-sleep-preset-btn{background:#2A2A2E;color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:12px 6px;font-size:14px;font-weight:800}',
  '.ytp-sleep-custom-row{display:flex;gap:8px;margin-bottom:8px}',
  '#ytp-safari-sleep-input{flex:1;background:#242426;color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:11px 12px;font-size:16px;font-weight:600;outline:none;box-sizing:border-box}',
  '#ytp-safari-sleep-start{background:#5E5CE6;color:#fff;border:none;border-radius:10px;padding:11px 18px;font-size:14px;font-weight:800}',
  '.ytp-sleep-err{min-height:16px;font-size:12px;color:#FCA5A5;margin-bottom:8px}',
  '.ytp-sleep-cancel-btn{width:100%;background:rgba(239,68,68,.18);color:#FCA5A5;border:1px solid rgba(239,68,68,.45);border-radius:10px;padding:11px;font-size:14px;font-weight:800;margin-bottom:10px;display:none}',
  '.ytp-ss-sleep-btn{width:100%;background:#26263A;color:#C4B5FD;border:1px solid rgba(165,180,252,.35);border-radius:10px;padding:10px;font-size:13px;font-weight:700;margin-bottom:10px}',
  '.ytp-ss-sleep-btn.active{background:#5E5CE6;color:#fff;border-color:#818CF8}',
  '#ytp-safari-sleep-toast{position:fixed;top:calc(56px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483647;background:rgba(28,28,30,.96);color:#E0E7FF;border:1px solid rgba(165,180,252,.45);border-radius:18px;padding:10px 16px;font:700 13px -apple-system,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.55);white-space:nowrap}',
  '#ytp-safari-update-popup{position:fixed;left:12px;right:12px;bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:2147483647;background:#1C1C1E;color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:16px;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.65);font-family:-apple-system,sans-serif;display:flex;flex-direction:column;gap:10px}',
  '.ytp-upd-title{font-size:15px;font-weight:800}.ytp-upd-sub{font-size:12px;color:#bbb;margin-top:2px;line-height:1.35}.ytp-upd-btns{display:flex;gap:8px}',
  '#ytp-safari-update-now{flex:1;background:#22C55E;color:#052E16;border:none;border-radius:10px;padding:10px 12px;font-size:13px;font-weight:800}',
  '#ytp-safari-update-later{background:#2C2C2E;color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:10px 14px;font-size:13px;font-weight:700}',
  '.ytp-ss-slider{width:100%;accent-color:#ff0000;margin-bottom:14px}',
  '.ytp-ss-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}',
  '.ytp-ss-chip{background:#2a2a2a;color:#fff;border:1px solid transparent;border-radius:10px;padding:9px 0;font-size:13px;font-weight:700}.ytp-ss-chip.active{background:#ff0000}',
  '.ytp-ss-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}',
  '.ytp-ss-action{background:#2a2a2a;color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:10px 8px;font-size:12px;font-weight:700}',
  '.ytp-ss-action-pip{background:#0A84FF;border-color:#0A84FF}.ytp-ss-action.active{border-color:#22c55e;color:#86efac}.ytp-ss-action-full{width:100%;margin-bottom:10px}',
  '.ytp-ss-update-btn{width:100%;background:#262626;color:#93C5FD;border:1px solid rgba(147,197,253,.3);border-radius:10px;padding:10px;font-size:13px;font-weight:700;margin-bottom:10px}',
  '.ytp-ss-close{width:100%;background:#333;color:#fff;border:none;border-radius:10px;padding:11px;font-size:14px;font-weight:700}',
  '#ytp-safari-search-overlay{position:fixed;inset:0;z-index:2147483644;display:flex;flex-direction:column;background:#0F0F0F;color:#F1F1F1;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",Roboto,sans-serif}',
  '#ytp-safari-search-overlay.ytp-search-light{background:#FFFFFF;color:#0F0F0F}',
  '.ytp-search-hdr{display:flex;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) 10px 8px;border-bottom:1px solid rgba(255,255,255,.08)}',
  '.ytp-search-light .ytp-search-hdr{border-bottom-color:rgba(0,0,0,.08)}',
  ':is(.ytp-search-back,.ytp-search-fill,#ytp-safari-search-clear,.ytp-search-go){width:38px;height:38px;border:none;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;padding:0;flex-shrink:0;border-radius:50%;-webkit-tap-highlight-color:transparent}',
  '.ytp-search-pill{flex:1;min-width:0;height:40px;border-radius:20px;background:#272727;display:flex;align-items:center;padding:0 4px 0 14px;gap:2px}',
  '.ytp-search-light .ytp-search-pill{background:#F2F2F2}',
  '#ytp-safari-search-input{flex:1;min-width:0;height:100%;border:none;background:transparent;color:inherit;font-size:16px;outline:none;-webkit-appearance:none;appearance:none}',
  '#ytp-safari-search-input::-webkit-search-cancel-button{display:none}',
  '#ytp-safari-search-list{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 0 calc(20px + env(safe-area-inset-bottom,0px))}',
  '.ytp-search-sec-hdr{display:flex;align-items:center;justify-content:space-between;padding:8px 14px 4px;font-size:12px;font-weight:700;color:#AAAAAA}',
  '.ytp-search-light :is(.ytp-search-sec-hdr,.ytp-search-ico,.ytp-search-fill){color:#606060}',
  '.ytp-search-clear-hist{border:none;background:transparent;color:#3EA6FF;font-size:12px;font-weight:600;padding:4px 6px}',
  '.ytp-search-row{min-height:48px;padding:0 6px 0 14px;display:flex;align-items:center;gap:14px;cursor:pointer;-webkit-tap-highlight-color:transparent}',
  '.ytp-search-row:active{background:rgba(255,255,255,.08)}',
  '.ytp-search-light .ytp-search-row:active{background:rgba(0,0,0,.06)}',
  ':is(.ytp-search-ico,.ytp-search-fill){color:#AAAAAA}',
  '.ytp-search-text{flex:1;min-width:0;font-size:16px;line-height:22px;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.ytp-search-bold{font-weight:700}',
  '.ytp-search-empty{padding:24px 16px;text-align:center;font-size:14px;color:#AAAAAA}'
].join('');

export function injectStyle() {
  const host = document.head || document.documentElement;
  if (!host) return false;
  ['ytp-shield-safari-css-v18', 'ytp-shield-safari-css-v19', 'ytp-shield-safari-css-v20', 'ytp-shield-safari-css-v21'].forEach((id) => { const n = document.getElementById(id); if (n) n.remove(); });
  if (document.getElementById('ytp-shield-safari-css')) return true;
  host.appendChild(el('style', { id: 'ytp-shield-safari-css', textContent: CSS_RULES }));
  return true;
}

export function initStyles() {
  if (injectStyle()) return;
  safe(() => {
    if (typeof MutationObserver !== 'function') return;
    const obs = new MutationObserver(() => {
      if (injectStyle()) obs.disconnect();
    });
    const root = document.documentElement || document;
    if (root) {
      obs.observe(root, { childList: true, subtree: false });
      setTimeout(() => obs.disconnect(), 8000);
    }
  });
}
