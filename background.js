const DEFAULT_SETTINGS = {
  adblockEnabled: true,
  universalAdblockEnabled: true,
  blockPopups: true,
  blockVideoAds: true,
  cleanReadingMode: true,
  hideAntiAdblock: true,
  disabledHosts: [],
  speed: 1.0,
  rememberSpeed: true,
  universalVideoControls: true,
  logoEnabled: true,
  logoText: 'Premium',
  logoColor: '#FF0000',
  hideCountryCode: false,
  uiMode: 'popup'
};

const YOUTUBE_RULESET_ID = 'youtube_ads_rules';
const UNIVERSAL_RULESET_ID = 'universal_ads_rules';
const WHITELIST_RULE_ID_BASE = 50000;
const SESSION_TAB_COUNTS_KEY = 'tabCounts';
const fallbackTabCounts = new Map();
let statsQueue = Promise.resolve();

function normalizeHost(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/^www\./, '');
}

function enqueueStatsTask(task) {
  const next = statsQueue.then(task, task);
  statsQueue = next.catch(() => {});
  return next;
}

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

async function syncRulesets(adblockEnabled, universalAdblockEnabled) {
  try {
    const enableRulesetIds = [];
    const disableRulesetIds = [];

    if (adblockEnabled) enableRulesetIds.push(YOUTUBE_RULESET_ID);
    else disableRulesetIds.push(YOUTUBE_RULESET_ID);

    if (adblockEnabled && universalAdblockEnabled) enableRulesetIds.push(UNIVERSAL_RULESET_ID);
    else disableRulesetIds.push(UNIVERSAL_RULESET_ID);

    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds,
      disableRulesetIds
    });
  } catch (err) {
    // Ignore if DNR API unavailable or already in sync
  }
}

async function syncWhitelistDynamicRules(disabledHosts) {
  try {
    if (
      !chrome.declarativeNetRequest ||
      typeof chrome.declarativeNetRequest.getDynamicRules !== 'function' ||
      typeof chrome.declarativeNetRequest.updateDynamicRules !== 'function'
    ) {
      return;
    }
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing
      .map((r) => r.id)
      .filter((id) => id >= WHITELIST_RULE_ID_BASE && id < WHITELIST_RULE_ID_BASE + 5000);

    const uniqueHosts = Array.from(
      new Set((Array.isArray(disabledHosts) ? disabledHosts : []).map(normalizeHost).filter(Boolean))
    ).slice(0, 500);

    const addRules = uniqueHosts.map((host, idx) => ({
      id: WHITELIST_RULE_ID_BASE + idx,
      priority: 100,
      action: { type: 'allow' },
      condition: {
        initiatorDomains: [host],
        resourceTypes: ['script', 'xmlhttprequest', 'sub_frame', 'image', 'media', 'ping', 'other']
      }
    }));

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules
    });
  } catch (err) {
    // Ignore if dynamic DNR API is unavailable
  }
}

async function syncSidePanelBehavior(uiMode) {
  try {
    if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === 'function') {
      await chrome.sidePanel.setPanelBehavior({
        openPanelOnActionClick: uiMode === 'sidebar'
      });
    }
  } catch (err) {
    // Ignore if sidePanel API unavailable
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

async function syncAllProtectionState(cfg) {
  const adblockEnabled = cfg.adblockEnabled !== false;
  const universalAdblockEnabled = cfg.universalAdblockEnabled !== false;
  const disabledHosts = Array.isArray(cfg.disabledHosts) ? cfg.disabledHosts : [];
  await syncRulesets(adblockEnabled, universalAdblockEnabled);
  await syncWhitelistDynamicRules(disabledHosts);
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

    const merged = { ...DEFAULT_SETTINGS, ...existing };
    await syncAllProtectionState(merged);
    await syncSidePanelBehavior(merged.uiMode);
  } catch (err) {
    // Safe fallback
  }
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    const cfg = await chrome.storage.sync.get({
      adblockEnabled: true,
      universalAdblockEnabled: true,
      disabledHosts: [],
      uiMode: DEFAULT_SETTINGS.uiMode
    });
    await syncAllProtectionState(cfg);
    await syncSidePanelBehavior(cfg.uiMode);
  } catch (err) {
    // Safe fallback
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  if (changes.adblockEnabled || changes.universalAdblockEnabled || changes.disabledHosts) {
    chrome.storage.sync.get(
      {
        adblockEnabled: true,
        universalAdblockEnabled: true,
        disabledHosts: []
      },
      (cfg) => {
        syncAllProtectionState(cfg || DEFAULT_SETTINGS);
      }
    );
  }
  if (changes.uiMode) {
    syncSidePanelBehavior(changes.uiMode.newValue);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  enqueueStatsTask(() => deleteTabCount(tabId));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    enqueueStatsTask(async () => {
      await setTabCount(tabId, 0);
      await updateTabBadge(tabId, 0);
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'AD_BLOCKED_EVENT') {
    const count = Math.max(1, Number(message.count) || 1);
    const tabId = sender?.tab?.id;

    enqueueStatsTask(async () => {
      try {
        if (typeof tabId === 'number') {
          const currentTabCount = await getTabCount(tabId);
          const nextTabCount = currentTabCount + count;
          await setTabCount(tabId, nextTabCount);
          await updateTabBadge(tabId, nextTabCount);
        }

        const { blockedCount = 0 } = await chrome.storage.local.get(['blockedCount']);
        const nextTotal = (Number(blockedCount) || 0) + count;
        await chrome.storage.local.set({ blockedCount: nextTotal });
        sendResponse({ ok: true, totalBlocked: nextTotal });
      } catch (err) {
        sendResponse({ ok: false, totalBlocked: 0 });
      }
    });

    return true;
  }

  if (message.type === 'GET_STATS') {
    enqueueStatsTask(async () => {
      try {
        let tabId = message.tabId;
        if (typeof tabId !== 'number') {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          tabId = activeTab?.id;
        }
        const tabBlocked = typeof tabId === 'number' ? await getTabCount(tabId) : 0;
        const { blockedCount = 0 } = await chrome.storage.local.get(['blockedCount']);
        sendResponse({ tabBlocked, totalBlocked: Number(blockedCount) || 0 });
      } catch (err) {
        sendResponse({ tabBlocked: 0, totalBlocked: 0 });
      }
    });

    return true;
  }

  if (message.type === 'RESET_STATS') {
    enqueueStatsTask(async () => {
      try {
        await clearTabCounts();
        await chrome.storage.local.set({ blockedCount: 0 });
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
          if (typeof tab.id === 'number') {
            await updateTabBadge(tab.id, 0);
          }
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false });
      }
    });

    return true;
  }

  return false;
});
