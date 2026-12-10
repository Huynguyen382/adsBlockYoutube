const DEFAULT_SETTINGS = {
  adblockEnabled: true,
  hideAntiAdblock: true,
  safariBgPlay: true,
  singleYoutubeTab: true,
  speed: 1.0,
  rememberSpeed: true,
  logoEnabled: true,
  logoText: 'Premium',
  logoColor: '#FF0000',
  hideCountryCode: false,
  blockedCount: 0
};

const closingTabIds = new Set();
const YOUTUBE_URL_PATTERNS = [
  '*://youtube.com/*',
  '*://*.youtube.com/*',
  '*://youtu.be/*',
  '*://*.youtu.be/*'
];

function isYouTubeTabUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host.endsWith('.youtu.be');
  } catch (err) {
    return /^https?:\/\/(?:[^/]+\.)?(?:youtube\.com|youtu\.be)(?:[/?#]|$)/i.test(rawUrl);
  }
}

async function queryAllYouTubeTabs() {
  const byId = new Map();
  // Query with explicit URL patterns (matches any path: /, /watch?v=..., /shorts/..., /results?..., /@..., youtu.be/...)
  try {
    const matched = await chrome.tabs.query({ url: YOUTUBE_URL_PATTERNS });
    if (Array.isArray(matched)) {
      for (const t of matched) {
        if (t && typeof t.id === 'number' && isYouTubeTabUrl(t.url || t.pendingUrl || '')) {
          byId.set(t.id, t);
        }
      }
    }
  } catch (err) {
    // Fallback below
  }
  // Also scan all tabs to catch pendingUrl / suspended tabs on Safari Mobile
  try {
    const allTabs = await chrome.tabs.query({});
    if (Array.isArray(allTabs)) {
      for (const t of allTabs) {
        if (!t || typeof t.id !== 'number' || byId.has(t.id)) continue;
        if (isYouTubeTabUrl(t.url || t.pendingUrl || '')) {
          byId.set(t.id, t);
        }
      }
    }
  } catch (err) {
    // Ignore
  }
  return Array.from(byId.values());
}

async function isSingleYouTubeTabEnabled() {
  try {
    const data = await chrome.storage.sync.get({ singleYoutubeTab: DEFAULT_SETTINGS.singleYoutubeTab });
    return data.singleYoutubeTab !== false;
  } catch (err) {
    return true;
  }
}

async function enforceSingleYouTubeTab(keepTabId, candidateUrl) {
  if (typeof keepTabId !== 'number' || keepTabId < 0) return 0;
  if (closingTabIds.has(keepTabId)) return 0;
  if (candidateUrl !== undefined && !isYouTubeTabUrl(candidateUrl)) return 0;
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function' || typeof chrome.tabs.remove !== 'function') return 0;

  const enabled = await isSingleYouTubeTabEnabled();
  if (!enabled) return 0;

  try {
    const ytTabs = await queryAllYouTubeTabs();
    if (ytTabs.length === 0) return 0;

    // Verify keepTab is on YouTube (if candidateUrl was not provided)
    const keepTab = ytTabs.find((t) => t && t.id === keepTabId);
    const keepUrl = candidateUrl || (keepTab && (keepTab.url || keepTab.pendingUrl)) || '';
    if (!isYouTubeTabUrl(keepUrl)) return 0;

    const toClose = [];
    for (const tab of ytTabs) {
      if (!tab || typeof tab.id !== 'number' || tab.id === keepTabId) continue;
      if (closingTabIds.has(tab.id)) continue;
      toClose.push(tab.id);
    }

    if (toClose.length === 0) return 0;

    toClose.forEach((id) => closingTabIds.add(id));
    try {
      await chrome.tabs.remove(toClose);
    } catch (bulkErr) {
      // Fallback for Safari iOS versions that prefer removing one tab at a time
      for (const id of toClose) {
        try {
          await chrome.tabs.remove(id);
        } catch (singleErr) {
          // Tab may already be closed
        }
      }
    } finally {
      toClose.forEach((id) => closingTabIds.delete(id));
    }

    return toClose.length;
  } catch (err) {
    return 0;
  }
}

async function deduplicateYouTubeTabsOnStartup() {
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function') return;
  try {
    const allTabs = await chrome.tabs.query({});
    if (!Array.isArray(allTabs)) return;
    const ytTabs = allTabs.filter((t) => t && typeof t.id === 'number' && isYouTubeTabUrl(t.url || t.pendingUrl || ''));
    if (ytTabs.length <= 1) return;
    const keep = ytTabs.find((t) => t.active) || ytTabs[ytTabs.length - 1];
    await enforceSingleYouTubeTab(keep.id, keep.url || keep.pendingUrl);
  } catch (err) {
    // Safe fallback
  }
}

const RULESET_ID = 'youtube_ads_rules';
const SESSION_TAB_COUNTS_KEY = 'tabCounts';
const fallbackTabCounts = new Map();

function hasSessionStorage() {
  return Boolean(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session);
}

async function readSessionMap() {
  if (hasSessionStorage()) {
    try {
      const data = await chrome.storage.session.get({ [SESSION_TAB_COUNTS_KEY]: {} });
      const raw = data[SESSION_TAB_COUNTS_KEY];
      return raw && typeof raw === 'object' ? { ...raw } : {};
    } catch (err) {
      // Fallback below
    }
  }
  const obj = {};
  for (const [k, v] of fallbackTabCounts.entries()) {
    obj[String(k)] = v;
  }
  return obj;
}

async function writeSessionMap(mapObj) {
  if (hasSessionStorage()) {
    try {
      await chrome.storage.session.set({ [SESSION_TAB_COUNTS_KEY]: mapObj });
      return;
    } catch (err) {
      // Fallback below
    }
  }
  fallbackTabCounts.clear();
  for (const [k, v] of Object.entries(mapObj)) {
    fallbackTabCounts.set(k, v);
  }
}

async function getTabCount(tabId) {
  if (typeof tabId !== 'number' || tabId < 0) return 0;
  const mapObj = await readSessionMap();
  return Number(mapObj[String(tabId)]) || 0;
}

async function setTabCount(tabId, val) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  const mapObj = await readSessionMap();
  mapObj[String(tabId)] = Math.max(0, Number(val) || 0);
  await writeSessionMap(mapObj);
}

async function deleteTabCount(tabId) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  const mapObj = await readSessionMap();
  const key = String(tabId);
  if (key in mapObj) {
    delete mapObj[key];
    await writeSessionMap(mapObj);
  }
}

async function clearTabCounts() {
  await writeSessionMap({});
}

function formatBadgeText(count) {
  if (!count || count <= 0) return '';
  if (count > 999) return '999+';
  return String(count);
}

async function syncRuleset(enabled) {
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: enabled ? [RULESET_ID] : [],
      disableRulesetIds: enabled ? [] : [RULESET_ID]
    });
  } catch (err) {
    // Ignore if DNR API unavailable or already in sync
  }
}

async function updateTabBadge(tabId, count) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#CC0000' });
    await chrome.action.setBadgeText({ tabId, text: formatBadgeText(count) });
  } catch (err) {
    // Tab may have been closed
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const existing = await chrome.storage.sync.get(Object.keys(DEFAULT_SETTINGS));
    const toSet = {};
    for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
      if (existing[key] === undefined) {
        toSet[key] = val;
      }
    }
    if (Object.keys(toSet).length > 0) {
      await chrome.storage.sync.set(toSet);
    }

    const localData = await chrome.storage.local.get(['blockedCount']);
    if (typeof localData.blockedCount !== 'number') {
      await chrome.storage.local.set({ blockedCount: 0 });
    }

    const adblockEnabled = existing.adblockEnabled !== undefined ? existing.adblockEnabled : DEFAULT_SETTINGS.adblockEnabled;
    await syncRuleset(Boolean(adblockEnabled));
  } catch (err) {
    // Safe fallback
  }
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    const { adblockEnabled } = await chrome.storage.sync.get({ adblockEnabled: true });
    await syncRuleset(Boolean(adblockEnabled));
    await deduplicateYouTubeTabsOnStartup();
  } catch (err) {
    // Safe fallback
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.adblockEnabled) {
    syncRuleset(Boolean(changes.adblockEnabled.newValue));
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  closingTabIds.delete(tabId);
  deleteTabCount(tabId);
});

if (chrome.tabs.onCreated && typeof chrome.tabs.onCreated.addListener === 'function') {
  chrome.tabs.onCreated.addListener((tab) => {
    if (!tab || typeof tab.id !== 'number') return;
    const url = tab.pendingUrl || tab.url || '';
    if (isYouTubeTabUrl(url)) {
      enforceSingleYouTubeTab(tab.id, url);
    }
  });
}

if (chrome.tabs.onActivated && typeof chrome.tabs.onActivated.addListener === 'function') {
  chrome.tabs.onActivated.addListener(async (activeInfo) => {
    if (!activeInfo || typeof activeInfo.tabId !== 'number') return;
    try {
      let tab = null;
      if (typeof chrome.tabs.get === 'function') {
        tab = await chrome.tabs.get(activeInfo.tabId);
      } else {
        const list = await chrome.tabs.query({ active: true, windowId: activeInfo.windowId });
        tab = Array.isArray(list) ? list[0] : null;
      }
      const url = tab && (tab.url || tab.pendingUrl);
      if (tab && isYouTubeTabUrl(url)) {
        enforceSingleYouTubeTab(tab.id, url);
      }
    } catch (err) {
      // Tab may have been closed before activation resolved
    }
  });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    setTabCount(tabId, 0);
    updateTabBadge(tabId, 0);
  }
  const nextUrl =
    changeInfo.url ||
    ((changeInfo.status === 'loading' || changeInfo.status === 'complete') && tab && (tab.url || tab.pendingUrl)) ||
    '';
  if (nextUrl && isYouTubeTabUrl(nextUrl)) {
    enforceSingleYouTubeTab(tabId, nextUrl);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'CLAIM_ACTIVE_YOUTUBE_TAB') {
    const tabId = sender?.tab?.id;
    const tabUrl = sender?.tab?.url || message.url || '';
    (async () => {
      const closedCount = typeof tabId === 'number' ? await enforceSingleYouTubeTab(tabId, tabUrl || undefined) : 0;
      sendResponse({ ok: true, closedCount });
    })();
    return true;
  }

  if (message.type === 'AD_BLOCKED_EVENT') {
    const count = Math.max(1, Number(message.count) || 1);
    const tabId = sender?.tab?.id;

    (async () => {
      if (typeof tabId === 'number') {
        const currentTabCount = await getTabCount(tabId);
        const nextTabCount = currentTabCount + count;
        await setTabCount(tabId, nextTabCount);
        await updateTabBadge(tabId, nextTabCount);
      }

      const { blockedCount = 0 } = await chrome.storage.local.get(['blockedCount']);
      const nextTotal = blockedCount + count;
      await chrome.storage.local.set({ blockedCount: nextTotal });
      sendResponse({ ok: true, totalBlocked: nextTotal });
    })();

    return true;
  }

  if (message.type === 'GET_STATS') {
    (async () => {
      let tabId = message.tabId;
      if (typeof tabId !== 'number') {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        tabId = activeTab?.id;
      }
      const tabBlocked = typeof tabId === 'number' ? await getTabCount(tabId) : 0;
      const { blockedCount = 0 } = await chrome.storage.local.get(['blockedCount']);
      sendResponse({ tabBlocked, totalBlocked: blockedCount });
    })();

    return true;
  }

  if (message.type === 'RESET_STATS') {
    (async () => {
      await clearTabCounts();
      await chrome.storage.local.set({ blockedCount: 0 });
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs) {
        if (typeof tab.id === 'number') {
          await updateTabBadge(tab.id, 0);
        }
      }
      sendResponse({ ok: true });
    })();

    return true;
  }

  return false;
});
