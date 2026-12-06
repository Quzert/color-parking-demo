// Мета-прогресс: сохранение, гараж, кейсы, пассивный доход. Без DOM.
import { MODELS, MODEL, CLASSES, CASES, STARTER, MAX_CAR_LEVEL, MAXED_REFUND, levelMult, PASSIVE_CAP_HOURS, FREE_CASE_COOLDOWN_MIN } from './config.js';
import { mulberry32 } from './logic.js';

export const SAVE_VERSION = 2;

export function newSave(now) {
  return {
    v: SAVE_VERSION, rev: 0, savedAt: 0, deviceId: null,
    level: 1, coins: 0,
    garage: Object.fromEntries(STARTER.map((id) => [id, 1])), // id -> уровень машины
    lastCollect: now, freeCaseAt: 0,
    sound: true, music: true, lang: null, tutorial: false,
    stats: { cases: 0, levels: 0 },
    current: null,
  };
}

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
};
const integer = (v, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) => Math.floor(finite(v, fallback, min, max));

export function migrate(s, now) {
  const at = finite(now, Date.now());
  const base = newSave(at);
  if (!isObject(s)) return base;
  if (typeof s.v === 'number' && Number.isFinite(s.v) && s.v > SAVE_VERSION) {
    console.warn(`Unsupported save version: ${s.v}`);
    return base;
  }
  const out = base;
  out.level = integer(s.level, base.level, 1, 1000000);
  out.coins = integer(s.coins, base.coins);
  out.lastCollect = finite(s.lastCollect, base.lastCollect, 0, at);
  out.freeCaseAt = finite(s.freeCaseAt, 0, 0, at + FREE_CASE_COOLDOWN_MIN * 60000);
  out.sound = typeof s.sound === 'boolean' ? s.sound : base.sound;
  out.music = typeof s.music === 'boolean' ? s.music : base.music;
  out.tutorial = typeof s.tutorial === 'boolean' ? s.tutorial : base.tutorial;
  out.lang = s.lang === null || ['ru', 'en', 'tr'].includes(s.lang) ? s.lang : null;
  out.rev = integer(s.rev, 0);
  out.savedAt = finite(s.savedAt, 0);
  out.deviceId = typeof s.deviceId === 'string' && s.deviceId.length > 0 && s.deviceId.length <= 128 ? s.deviceId : null;

  out.garage = { ...base.garage };
  if (isObject(s.garage)) {
    for (const m of MODELS) {
      const raw = s.garage[m.id], fallback = base.garage[m.id];
      if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) out.garage[m.id] = integer(raw, fallback || 1, 1, MAX_CAR_LEVEL);
      else if (fallback) out.garage[m.id] = fallback;
      else delete out.garage[m.id];
    }
  }
  out.stats = { ...base.stats };
  if (isObject(s.stats)) {
    out.stats.cases = integer(s.stats.cases, 0);
    out.stats.levels = integer(s.stats.levels, 0);
  }
  // Глубокая проверка позиции выполняется отдельно, чтобы её повреждение не затрагивало мета-прогресс.
  out.current = isObject(s.current) ? s.current : null;
  return out;
}

const cls = (id) => CLASSES[MODEL[id].cls];
export const carCoin = (id, lvl) => Math.round(cls(id).coin * MODEL[id].k * levelMult(lvl));
export const carIncome = (id, lvl) => Math.round(cls(id).income * MODEL[id].k * levelMult(lvl));
export const carValue = (id, lvl) => Math.round(cls(id).value * MODEL[id].k * levelMult(lvl));

export const garageValue = (s) => Object.entries(s.garage).reduce((a, [id, l]) => a + carValue(id, l), 0);
export const incomePerHour = (s) => Object.entries(s.garage).reduce((a, [id, l]) => a + carIncome(id, l), 0);

export function pendingIncome(s, now) {
  const hours = Math.max(0, Math.min(PASSIVE_CAP_HOURS, (now - s.lastCollect) / 3600000));
  return Math.floor(hours * incomePerHour(s));
}
export function collectIncome(s, now, mult = 1) {
  const amount = pendingIncome(s, now) * mult;
  s.coins += amount;
  if (now > s.lastCollect) s.lastCollect = now; // перевод часов назад не должен отматывать точку отсчёта
  return amount;
}
export const passiveFull = (s, now) => now - s.lastCollect >= PASSIVE_CAP_HOURS * 3600000;

// Случайная модель для машины на уровне: из гаража, дорогие чуть реже, чтобы гараж ощущался «живым»
export function pickModel(s, rnd) {
  const ids = Object.keys(s.garage);
  const w = ids.map((id) => 1 / Math.sqrt(CLASSES[MODEL[id].cls].coin));
  let r = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return ids[i]; }
  return ids[ids.length - 1];
}

// D2-B: один и тот же уровень и гараж всегда дают одни модели и одну возможную награду.
export function levelModels(s, level, tubes) {
  const text = Object.entries(s.garage).sort(([a], [b]) => a.localeCompare(b)).map(([id, lvl]) => `${id}:${lvl}`).join('|');
  let seed = (level * 100003 + 12345) >>> 0;
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 16777619);
  const rnd = mulberry32(seed >>> 0);
  return tubes.map((tb) => tb.map(() => pickModel(s, rnd)));
}

// Розыгрыш кейса: сначала класс по шансам, затем модель внутри класса
export function rollCase(type, rnd = Math.random) {
  const odds = CASES[type].odds;
  let r = rnd() * 100, cl = 'common';
  for (const [c, p] of Object.entries(odds)) { if (p <= 0) continue; r -= p; cl = c; if (r <= 0) break; }
  const pool = MODELS.filter((m) => m.cls === cl);
  return pool[Math.floor(rnd() * pool.length)].id;
}

// D3-A: до изменения гаража старый накопленный доход переводится в монеты по прежней ставке.
// Применить выпавшую машину: новая → в гараж; дубликат → +уровень (на максимуме — монеты)
export function grantCar(s, id, now = Date.now()) {
  collectIncome(s, now, 1);
  const had = s.garage[id] || 0;
  if (!had) { s.garage[id] = 1; return { id, isNew: true, level: 1, coins: 0 }; }
  // компенсация всегда меньше цены кейса, иначе кейсы окупаются бесконечно
  if (had >= MAX_CAR_LEVEL) { const c = MAXED_REFUND[MODEL[id].cls]; s.coins += c; return { id, isNew: false, level: had, coins: c, maxed: true }; }
  s.garage[id] = had + 1;
  return { id, isNew: false, level: had + 1, coins: 0 };
}

export function buyCase(s, type, now = Date.now()) {
  const price = CASES[type].price;
  if (s.coins < price) return null;
  s.coins -= price;
  s.stats.cases++;
  return grantCar(s, rollCase(type), now);
}

export const freeCaseReady = (s, now) => now >= s.freeCaseAt;
export function useFreeCase(s, now) {
  s.freeCaseAt = now + FREE_CASE_COOLDOWN_MIN * 60000;
  s.stats.cases++;
  return grantCar(s, rollCase('common'), now);
}
