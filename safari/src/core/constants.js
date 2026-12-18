const SCRIPT_VERSION = '__SCRIPT_VERSION__';
const STORAGE_KEY = '__ytp_safari_shield_v1';
const SEARCH_HIST_KEY = '__ytp_safari_search_hist_v1';
const SLEEP_STORAGE_KEY = '__ytp_safari_sleep_end_v1';
const ACTIVE_TAB_KEY = '__ytp_safari_active_tab_v1';
const ACTIVE_TAB_CH = '__ytp_safari_single_tab_v1';
const UPDATE_META_KEY = '__ytp_safari_update_meta_v1';
const ALLOWED_UPDATE_PREFIX = 'https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/';
const UPDATE_VERSION_JSON = `${ALLOWED_UPDATE_PREFIX}feat/safari-background-play/safari/version.json`;
const UPDATE_RAW_URL = `${ALLOWED_UPDATE_PREFIX}feat/safari-background-play/safari/youtube-premium-shield.user.js`;
const UPDATE_TTL_MS = 6 * 60 * 60 * 1000;
const BANNER_OFFSET = 104;
const TAB_ID = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const DEFAULT_CFG = {
  bgPlayEnabled: true,
  hideBannerScrollLock: true,
  singleTabEnabled: true,
  speed: 1.0,
  logoEnabled: true,
  menuCollapsed: true,
  collapsedOpacity: 0.45
};
