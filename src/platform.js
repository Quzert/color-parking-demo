// Единая прослойка над SDK площадок. Игра вызывает только эти методы.
// Площадка задаётся при сборке: window.__PLATFORM__ = 'yandex' | 'crazygames' | 'local' | 'itch'
import { setAdPaused } from './audio.js';

const NAME = window.__PLATFORM__ || 'local';
const KEY = 'car-parking-save';
const BACKUP_KEY = `${KEY}-backup`;
const DEVICE_KEY = `${KEY}-device`;
const LEADERBOARD = 'garage'; // имя лидерборда в консоли Яндекса
let ysdk = null, yplayer = null, cg = null;
let lastScore = 0, lastScoreAt = 0, pendingScore = 0, scoreInFlight = 0, scoreTimer = null, scoreWriting = false, scoreRetries = 0;
let playing = false, sdkPlaying = false, activeAd = null;
let cloudTimer = null, cloudData = null, cloudChain = Promise.resolve(true), lastCloudAt = 0, cloudRetries = 0;
let cloudReadFailed = false; // облако не прочитано: локальные saves можно, cloud writes нельзя
let conflict = null, cachedDeviceId = '';
const CLOUD_EVERY = 4000; // лимит Яндекса: 100 запросов setData за 5 минут
const SCORE_EVERY = 2000, SCORE_RETRIES = 3;
const CLOUD_RETRIES = 3, AD_TIMEOUT = 60000;

const copy = (data) => JSON.parse(JSON.stringify(data));
const timeOf = (s) => Number.isFinite(Number(s?.savedAt)) ? Number(s.savedAt) : 0;
const revOf = (s) => Number.isFinite(Number(s?.rev)) ? Math.max(0, Math.floor(Number(s.rev))) : 0;

function deviceId() {
  if (cachedDeviceId) return cachedDeviceId;
  try { cachedDeviceId = localStorage.getItem(DEVICE_KEY) || ''; } catch {}
  if (!cachedDeviceId) {
    cachedDeviceId = window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    try { localStorage.setItem(DEVICE_KEY, cachedDeviceId); } catch {}
  }
  return cachedDeviceId;
}

function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

function progressKey(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return '';
  const data = { ...s };
  delete data.savedAt; delete data.rev; delete data.deviceId;
  return canonical(data);
}

function newerRevision(a, b) {
  if (revOf(a) !== revOf(b)) return revOf(a) > revOf(b) ? a : b;
  return timeOf(a) >= timeOf(b) ? a : b;
}

function chooseLoaded(local, cloud) {
  if (!local) return cloud;
  if (!cloud) return local;
  if (progressKey(local) === progressKey(cloud)) return newerRevision(local, cloud);
  if (!local.deviceId && !cloud.deviceId) return newerRevision(local, cloud); // две legacy v1 копии: различить нечем
  if (local.deviceId && local.deviceId === cloud.deviceId) return newerRevision(local, cloud);
  conflict = { local, cloud };
  return local; // временная копия до явного выбора игрока
}

function scheduleCloud(delay) {
  if (cloudTimer || cloudReadFailed || !cloudData || (!yplayer && !cg)) return;
  const wait = Number.isFinite(delay) ? delay : Math.max(0, CLOUD_EVERY - (Date.now() - lastCloudAt));
  cloudTimer = setTimeout(() => { flushCloud(); }, Math.max(0, wait));
}

function flushCloud() {
  if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
  if (cloudReadFailed) { cloudData = null; return cloudChain; }
  if (!cloudData) return cloudChain;
  const data = cloudData;
  cloudData = null;
  const job = cloudChain.then(async () => {
    lastCloudAt = Date.now();
    try {
      if (yplayer) await yplayer.setData({ save: data });
      if (cg?.data) await cg.data.setItem(KEY, JSON.stringify(data));
      cloudRetries = 0;
      return true;
    } catch (e) {
      console.warn('cloud save failed', e);
      if (!cloudData) cloudData = data; // не подменять более свежую копию, появившуюся во время записи
      cloudRetries++;
      return false;
    }
  });
  cloudChain = job;
  job.then((ok) => {
    if (ok) { if (cloudData) scheduleCloud(); return; }
    // ограниченный повтор с backoff; успех сбрасывает счётчик, старую копию не подкладываем вместо новой
    if (cloudData && cloudRetries <= CLOUD_RETRIES) scheduleCloud(Math.min(CLOUD_EVERY, 1000 * 2 ** (cloudRetries - 1)));
  });
  return job;
}

function scheduleScore(delay = Math.max(0, SCORE_EVERY - (Date.now() - lastScoreAt))) {
  if (scoreTimer || scoreWriting || !pendingScore || !ysdk) return;
  scoreTimer = setTimeout(() => { flushScore(); }, delay);
}

async function flushScore() {
  if (scoreTimer) { clearTimeout(scoreTimer); scoreTimer = null; }
  if (scoreWriting || !pendingScore || !ysdk) return;
  const score = pendingScore;
  pendingScore = 0; scoreWriting = true; scoreInFlight = score; lastScoreAt = Date.now();
  try {
    if (ysdk.leaderboards?.setScore) await ysdk.leaderboards.setScore(LEADERBOARD, score);
    else { const lb = await ysdk.getLeaderboards(); await lb.setLeaderboardScore(LEADERBOARD, score); }
    lastScore = Math.max(lastScore, score);
    scoreRetries = 0;
  } catch (e) {
    pendingScore = Math.max(pendingScore, score); // успешной считается только подтверждённая SDK запись
    scoreRetries++;
    console.warn('leaderboard', e);
  } finally {
    scoreWriting = false;
    scoreInFlight = 0;
    if (pendingScore && scoreRetries < SCORE_RETRIES) {
      const backoff = scoreRetries ? 250 * 2 ** (scoreRetries - 1) : 0;
      scheduleScore(Math.max(backoff, SCORE_EVERY - (Date.now() - lastScoreAt)));
    }
  }
}

// GameplayAPI и звук возобновляются только когда нет ни рекламы, ни скрытия страницы, ни экрана победы.
function syncGameplay() {
  const paused = !!activeAd || document.hidden;
  setAdPaused(paused);
  const shouldPlay = playing && !paused;
  if (shouldPlay === sdkPlaying) return;
  sdkPlaying = shouldPlay;
  try {
    if (shouldPlay) { ysdk?.features?.GameplayAPI?.start(); cg?.game?.gameplayStart(); }
    else { ysdk?.features?.GameplayAPI?.stop(); cg?.game?.gameplayStop(); }
  } catch {}
}

function beginAd() {
  if (activeAd) return null;
  activeAd = { done: false };
  syncGameplay();
  return activeAd;
}

document.addEventListener('visibilitychange', () => {
  syncGameplay();
  if (document.hidden && cloudData) flushCloud();
});

export const platform = {
  name: NAME,

  async init() {
    try {
      if (NAME === 'yandex' && window.YaGames) {
        ysdk = await window.YaGames.init();
        try { yplayer = await ysdk.getPlayer({ scopes: false }); } catch {}
      } else if (NAME === 'crazygames' && window.CrazyGames) {
        cg = window.CrazyGames.SDK;
        await cg.init();
      }
    } catch (e) { console.warn('SDK init failed', e); }
  },

  // Серверное время (защита сохранений и пассивного дохода от перевода часов), если площадка его даёт.
  now() {
    try { if (ysdk?.serverTime) return ysdk.serverTime(); } catch {}
    return Date.now();
  },

  lang() {
    try { if (ysdk) return ysdk.environment.i18n.lang; } catch {}
    return (navigator.language || 'en').slice(0, 2);
  },

  ready() { try { ysdk?.features?.LoadingAPI?.ready(); cg?.game?.loadingStop?.(); } catch {} },
  gameplayStart() { playing = true; syncGameplay(); },
  gameplayStop() { playing = false; syncGameplay(); },
  isAdActive: () => !!activeAd,

  async load() {
    conflict = null;
    cloudReadFailed = false;
    cloudRetries = 0;
    let local = null, cloud = null;
    try { local = JSON.parse(localStorage.getItem(KEY)); } catch {}
    if (yplayer) {
      try { const d = await yplayer.getData(['save']); cloud = d?.save || null; }
      catch (e) { cloudReadFailed = true; console.warn('cloud load failed', e); }
    } else if (cg?.data) {
      let raw = null;
      try { raw = cg.data.getItem(KEY); }
      catch (e) { cloudReadFailed = true; console.warn('cloud load failed', e); }
      if (!cloudReadFailed) { try { cloud = JSON.parse(raw); } catch {} }
    }
    return chooseLoaded(local, cloud);
  },

  getSaveConflict() { return conflict; },

  save(data) {
    data.rev = revOf(data) + 1;
    data.savedAt = this.now();
    data.deviceId = deviceId();
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
    if (!yplayer && !cg) return;
    // Облако не было прочитано: запись могла бы затереть неизвестный прогресс другого устройства.
    if (cloudReadFailed) { console.warn('cloud save blocked: cloud data was not read'); return; }
    cloudRetries = 0;
    cloudData = copy(data);
    scheduleCloud();
  },

  async resolveSaveConflict(data) {
    const current = conflict;
    if (current) {
      try { localStorage.setItem(BACKUP_KEY, JSON.stringify(current.local)); } catch {}
      data.rev = Math.max(revOf(current.local), revOf(current.cloud));
    }
    conflict = null;
    this.save(data);
    return flushCloud();
  },

  // Лидерборд «Самый дорогой гараж»: сохраняем последнее значение, отправляем не чаще раза в 2 с.
  setScore(score) {
    if (!ysdk || typeof score !== 'number' || !Number.isFinite(score) || score <= lastScore) return;
    const next = Math.floor(score);
    if (next <= scoreInFlight) return; // не ставим меньший результат, пока больший пишется
    if (next < pendingScore) return; // уже ждёт больший результат
    if (next > pendingScore) { pendingScore = next; scoreRetries = 0; } // новый рекорд начинает серию попыток
    // повторный persist с тем же значением не сбрасывает счётчик и не продлевает повторы
    if (scoreRetries < SCORE_RETRIES) scheduleScore();
  },

  showInterstitial() {
    return new Promise((res) => {
      if (!ysdk && !cg) { console.log('[ads] interstitial (stub)'); res(); return; }
      const token = beginAd();
      if (!token) { res(); return; }
      let timer = null;
      const done = () => {
        if (token.done) return;
        token.done = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (activeAd === token) activeAd = null;
        syncGameplay(); res();
      };
      timer = setTimeout(done, AD_TIMEOUT); // площадка может не прислать onClose/onError
      try {
        if (ysdk) ysdk.adv.showFullscreenAdv({ callbacks: { onOpen: syncGameplay, onClose: done, onError: done } });
        else cg.ad.requestAd('midgame', { adStarted: syncGameplay, adFinished: done, adError: done });
      } catch { done(); }
    });
  },

  // resolve(true) — игрок досмотрел и заслужил награду
  showRewarded() {
    return new Promise((res) => {
      if (!ysdk && !cg) { console.log('[ads] rewarded (stub)'); res(true); return; }
      const token = beginAd();
      if (!token) { res(false); return; }
      let rewarded = false, timer = null;
      const done = (ok) => {
        if (token.done) return;
        token.done = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (activeAd === token) activeAd = null;
        syncGameplay(); res(ok);
      };
      timer = setTimeout(() => done(false), AD_TIMEOUT); // зависшая реклама не должна держать игру и activeAd
      try {
        if (ysdk) {
          ysdk.adv.showRewardedVideo({ callbacks: {
            onOpen: syncGameplay,
            onRewarded: () => { rewarded = true; },
            onClose: () => done(rewarded),
            onError: () => done(false),
          } });
        } else cg.ad.requestAd('rewarded', { adStarted: syncGameplay, adFinished: () => done(true), adError: () => done(false) });
      } catch { done(false); }
    });
  },
};
