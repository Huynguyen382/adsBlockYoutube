import { SCRIPT_VERSION, UPDATE_META_KEY, UPDATE_RAW_URL, UPDATE_TTL_MS, UPDATE_VERSION_JSON } from '../core/constants.js';
import { compareVersions, el, extractRemoteVersion, isSafeUpdateUrl, origFetch, readJson, safe, safeAsync, writeJson } from '../core/helpers.js';

export function showUpdatePopup(ver, url) {
  const old = document.getElementById('ytp-safari-update-popup');
  if (old) old.remove();
  const safeUrl = isSafeUpdateUrl(url) ? url : `${UPDATE_RAW_URL}?v=${encodeURIComponent(ver)}`;
  const popup = el('div', { id: 'ytp-safari-update-popup' }, [
    el('div', { className: 'ytp-upd-text' }, [
      el('div', { className: 'ytp-upd-title', textContent: `Có bản cập nhật mới v${ver}` }),
      el('div', { className: 'ytp-upd-sub', textContent: `Bản hiện tại v${SCRIPT_VERSION} • Chạm "Cập nhật ngay" để cài bản mới nhất từ GitHub` })
    ]),
    el('div', { className: 'ytp-upd-btns' }, [
      el('button', {
        id: 'ytp-safari-update-now', type: 'button', textContent: 'Cập nhật ngay',
        on: { click: (e) => {
          e.preventDefault(); e.stopPropagation(); popup.remove();
          const opened = safe(() => {
            if (typeof window.open !== 'function') return false;
            const w = window.open(safeUrl, '_blank');
            if (w) { safe(() => { w.opener = null; }); return true; }
            return false;
          }, false);
          if (!opened) window.location.href = safeUrl;
        } }
      }),
      el('button', {
        id: 'ytp-safari-update-later', type: 'button', textContent: 'Để sau',
        on: { click: (e) => {
          e.preventDefault(); e.stopPropagation();
          const m = readJson(UPDATE_META_KEY, {}); m.dismissedVersion = ver; writeJson(UPDATE_META_KEY, m);
          popup.remove();
        } }
      })
    ])
  ]);
  (document.body || document.documentElement).appendChild(popup);
}

export async function checkForGitHubUpdate(forceManual) {
  if (!origFetch) return { status: 'unsupported' };
  const meta = readJson(UPDATE_META_KEY, {}), now = Date.now();
  if (!forceManual && meta.lastCheckedAt && now - meta.lastCheckedAt < UPDATE_TTL_MS) {
    if (meta.latestVersion && compareVersions(meta.latestVersion, SCRIPT_VERSION) > 0 && meta.dismissedVersion !== meta.latestVersion) {
      showUpdatePopup(meta.latestVersion, isSafeUpdateUrl(meta.latestUrl) ? meta.latestUrl : '');
    }
    return { status: 'cached', latestVersion: meta.latestVersion || SCRIPT_VERSION };
  }
  try {
    let remoteVer = null, cleanUrl = UPDATE_RAW_URL;
    const light = await safeAsync(async () => {
      const r = await origFetch(`${UPDATE_VERSION_JSON}?t=${now}`, { cache: 'no-store' });
      if (!r || !r.ok || typeof r.json !== 'function') return null;
      const d = await r.json();
      if (!d || !/^[0-9]+(?:\.[0-9]+)*$/.test(String(d.version || ''))) return null;
      return { version: String(d.version), url: isSafeUpdateUrl(d.rawUrl) ? d.rawUrl : UPDATE_RAW_URL };
    }, null);
    if (light) {
      remoteVer = light.version; cleanUrl = light.url;
    } else {
      const rawText = await safeAsync(async () => {
        const r = await origFetch(`${UPDATE_RAW_URL}?t=${now}`, { cache: 'no-store' });
        if (!r || !r.ok || typeof r.text !== 'function') return null;
        return await r.text();
      }, null);
      if (!rawText) return { status: 'error' };
      remoteVer = extractRemoteVersion(rawText);
      cleanUrl = UPDATE_RAW_URL;
    }
    meta.lastCheckedAt = now;
    if (remoteVer) { meta.latestVersion = remoteVer; meta.latestUrl = isSafeUpdateUrl(cleanUrl) ? cleanUrl : UPDATE_RAW_URL; }
    writeJson(UPDATE_META_KEY, meta);
    if (remoteVer && compareVersions(remoteVer, SCRIPT_VERSION) > 0) {
      if (forceManual || meta.dismissedVersion !== remoteVer) showUpdatePopup(remoteVer, meta.latestUrl);
      return { status: 'update-available', latestVersion: remoteVer };
    }
    return { status: 'up-to-date', latestVersion: remoteVer || SCRIPT_VERSION };
  } catch (e) { return { status: 'error' }; }
}
