import { SLEEP_STORAGE_KEY } from '../core/constants.js';
import { safe } from '../core/helpers.js';
import { st } from '../core/state.js';
import { forcePauseVideo, getActiveVideo, showToast } from '../core/video.js';

let sleepTimeoutId = null, sleepIntervalId = null;

const saveSleepEnd = (ts) => safe(() => {
  if (!window.sessionStorage) return;
  if (ts > 0) window.sessionStorage.setItem(SLEEP_STORAGE_KEY, String(ts));
  else window.sessionStorage.removeItem(SLEEP_STORAGE_KEY);
});

const loadSleepEnd = () => safe(() => {
  const raw = window.sessionStorage && window.sessionStorage.getItem(SLEEP_STORAGE_KEY);
  const ts = Number(raw);
  if (Number.isFinite(ts) && ts > Date.now()) return ts;
  if (raw) window.sessionStorage.removeItem(SLEEP_STORAGE_KEY);
  return 0;
}, 0);

function formatCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n) => (n < 10 ? `0${n}` : String(n));
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

export function refreshSleepUi(force) {
  if (!force && st.getRealHidden()) return;
  const rem = st.sleepEndAt > 0 ? Math.max(0, st.sleepEndAt - Date.now()) : 0;
  const on = rem > 0, txt = on ? formatCountdown(rem) : '';
  const upd = (id, text, cls) => { const n = document.getElementById(id); if (n) { if (n.textContent !== text) n.textContent = text; if (cls !== undefined) n.classList.toggle('active', cls); } };
  upd('ytp-safari-sleep-btn', on ? `🌙 ${txt}` : '🌙 Hẹn giờ', on);
  upd('ytp-safari-sleep-readout', on ? txt : 'Đang tắt', on);
  upd('ytp-safari-ctrl-sleep-btn', on ? `🌙 Hẹn giờ ngủ: ${txt}` : '🌙 Hẹn giờ dừng video', on);
  const c = document.getElementById('ytp-safari-sleep-cancel');
  if (c) c.style.display = on ? 'block' : 'none';
}

function clearSleepInterval() {
  if (sleepIntervalId) { clearInterval(sleepIntervalId); sleepIntervalId = null; }
}

function clearSleepTimers() {
  if (sleepTimeoutId) { clearTimeout(sleepTimeoutId); sleepTimeoutId = null; }
  clearSleepInterval();
}

function ensureSleepUiInterval() {
  if (st.sleepEndAt <= 0 || sleepIntervalId || st.getRealHidden()) return;
  sleepIntervalId = setInterval(() => {
    if (st.getRealHidden()) { clearSleepInterval(); return; }
    checkSleepTick();
  }, 1000);
}

export function cancelSleepTimer() { st.sleepEndAt = 0; saveSleepEnd(0); clearSleepTimers(); refreshSleepUi(); }

export function triggerSleepStop(v) {
  if (st.sleepEndAt <= 0) return;
  st.sleepEndAt = 0; saveSleepEnd(0); clearSleepTimers(); st.shouldBePlaying = false;
  if (typeof st.markIntentionalStop === 'function') st.markIntentionalStop();
  const vids = new Set(v ? [v] : []);
  safe(() => document.querySelectorAll('video').forEach((x) => vids.add(x)));
  vids.forEach(forcePauseVideo);
  safe(() => { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'; });
  const sheet = document.getElementById('ytp-safari-sleep-backdrop');
  if (sheet) sheet.remove();
  refreshSleepUi(true);
  showToast('🌙 Đã tự động dừng video theo hẹn giờ ngủ', 6000);
}

export function checkSleepTick(v) {
  if (st.sleepEndAt <= 0) {
    if (!st.getRealHidden()) {
      const btn = document.getElementById('ytp-safari-sleep-btn');
      if (btn && btn.classList && btn.classList.contains('active')) refreshSleepUi(true);
    }
    return false;
  }
  if (Date.now() >= st.sleepEndAt) { triggerSleepStop(v || getActiveVideo(true)); return true; }
  if (!st.getRealHidden()) {
    ensureSleepUiInterval();
    refreshSleepUi();
  }
  return false;
}

function armSleepTimeout() {
  if (sleepTimeoutId) { clearTimeout(sleepTimeoutId); sleepTimeoutId = null; }
  if (st.sleepEndAt <= 0) return;
  const rem = Math.max(0, st.sleepEndAt - Date.now());
  sleepTimeoutId = setTimeout(() => {
    sleepTimeoutId = null;
    if (!checkSleepTick() && st.sleepEndAt > Date.now()) armSleepTimeout();
  }, rem + 50);
}

export function setSleepMinutes(mins) {
  const m = Number(mins);
  if (!Number.isFinite(m) || m <= 0 || m > 720) return false;
  st.sleepEndAt = Date.now() + Math.round(m * 60 * 1000);
  saveSleepEnd(st.sleepEndAt);
  clearSleepTimers();
  const rem = Math.max(0, st.sleepEndAt - Date.now());
  if (rem === 0) { triggerSleepStop(getActiveVideo(true)); return true; }
  armSleepTimeout();
  ensureSleepUiInterval();
  refreshSleepUi();
  return true;
}

export function initSleepTimer() {
  st.sleepEndAt = loadSleepEnd();
  if (st.sleepEndAt > 0) {
    armSleepTimeout();
    ensureSleepUiInterval();
  }
}
