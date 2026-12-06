// Сериализация и строгая проверка незавершённого уровня. Анимации здесь не сохраняются.
import { CAP, cloneState, isComplete, levelParams } from './logic.js';
import { COLORS, MODEL } from './config.js';
import { bossTimeSec, bossMoveLimit, cloneBossState, createBossState } from './boss.js';
import { cloneRelayState } from './relay.js';

export const LEVEL_SAVE_VERSION = 3;

const INVALID = Symbol('invalid');
const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const int = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(v) && v >= min && v <= max;

const packSnapshot = (s) => ({
  st: cloneState(s.st),
  models: s.models.map((m) => m.slice()),
  done: [...s.done],
  coins: s.coins,
  movesUsed: int(s.movesUsed) ? s.movesUsed : 0,
  ropeSpent: !!s.ropeSpent,
});

export function packLevelState(S, level) {
  return {
    v: LEVEL_SAVE_VERSION,
    level,
    st: cloneState(S.st),
    models: S.models.map((m) => m.slice()),
    history: S.history.slice(-30).map(packSnapshot), // ограничиваем размер облачного сохранения
    done: [...S.done],
    extraUsed: S.extraUsed,
    levelCoins: S.levelCoins,
    boss: cloneBossState(S.boss),
    relay: cloneRelayState(S.relay),
  };
}

function parseState(raw) {
  if (!object(raw) || !Array.isArray(raw.tubes) || raw.tubes.length < 2 || raw.tubes.length > 32) return null;
  if (!Array.isArray(raw.hidden) || raw.hidden.length !== raw.tubes.length) return null;
  const counts = new Map();
  const tubes = [];
  for (const tb of raw.tubes) {
    if (!Array.isArray(tb) || tb.length > CAP) return null;
    const lane = [];
    for (const c of tb) {
      if (!int(c, 0, COLORS.length - 1)) return null;
      lane.push(c); counts.set(c, (counts.get(c) || 0) + 1);
    }
    tubes.push(lane);
  }
  if (!counts.size || [...counts.values()].some((n) => n !== CAP)) return null;
  const hidden = raw.hidden.map((h, i) => int(h, 0, CAP) && h <= Math.max(0, tubes[i].length - 1) ? h : -1);
  if (hidden.some((h) => h < 0)) return null;
  const frozen = raw.frozen;
  if (!int(frozen, -1, tubes.length - 1) || !int(raw.freezeNeed, 0, 100) || (frozen >= 0 && raw.freezeNeed < 1)) return null;
  let broken = null;
  if (raw.broken !== undefined && raw.broken !== null) {
    if (!Array.isArray(raw.broken) || raw.broken.length !== tubes.length) return null;
    broken = [];
    for (let i = 0; i < tubes.length; i++) {
      const row = raw.broken[i];
      if (!Array.isArray(row) || row.length !== tubes[i].length || row.some((v) => typeof v !== 'boolean')) return null;
      broken.push(row.slice());
    }
  }
  return broken ? { tubes, hidden, frozen, freezeNeed: raw.freezeNeed, broken } : { tubes, hidden, frozen, freezeNeed: raw.freezeNeed };
}

function parseModels(raw, tubes) {
  if (!Array.isArray(raw) || raw.length !== tubes.length) return null;
  const models = [];
  for (let i = 0; i < tubes.length; i++) {
    if (!Array.isArray(raw[i]) || raw[i].length !== tubes[i].length || raw[i].some((id) => typeof id !== 'string' || !MODEL[id])) return null;
    models.push(raw[i].slice());
  }
  return models;
}

function parseDone(raw, st) {
  if (!Array.isArray(raw) || raw.some((i) => !int(i, 0, st.tubes.length - 1))) return null;
  const done = new Set(raw);
  if (done.size !== raw.length || [...done].some((i) => !isComplete(st.tubes[i]))) return null;
  return done;
}

function parseBoss(raw, level) {
  const p = levelParams(level);
  if (!p.boss) return raw === null || raw === undefined ? null : INVALID;
  if (!object(raw) || raw.type !== p.boss) return INVALID;
  if (p.boss === 'time') {
    const limitMs = bossTimeSec(p) * 1000;
    if (raw.limitMs !== limitMs) return INVALID;
    if (typeof raw.leftMs !== 'number' || !Number.isFinite(raw.leftMs) || raw.leftMs < 0 || raw.leftMs > limitMs) return INVALID;
    if (typeof raw.started !== 'boolean' || typeof raw.failed !== 'boolean') return INVALID;
    if ((raw.leftMs === 0) !== raw.failed) return INVALID;
    return { type: 'time', limitMs, leftMs: raw.leftMs, started: raw.started, failed: raw.failed };
  }
  const limit = bossMoveLimit(p);
  if (raw.limit !== limit || !int(raw.used, 0, limit) || typeof raw.failed !== 'boolean') return INVALID;
  return { type: 'moves', limit, used: raw.used, failed: raw.failed };
}

function parseRelay(raw, level, levelCoins) {
  const p = levelParams(level);
  if (!p.relayStages) return raw === null || raw === undefined ? null : INVALID;
  if (!object(raw) || raw.totalStages !== p.relayStages || !int(raw.stageIndex, 0, raw.totalStages - 1)) return INVALID;
  if (!int(raw.checkpointCoins, 0, levelCoins)) return INVALID;
  if (!Array.isArray(raw.stageExtraUsed) || raw.stageExtraUsed.length !== raw.totalStages || raw.stageExtraUsed.some((v) => typeof v !== 'boolean')) return INVALID;
  if (!Array.isArray(raw.completedStages) || raw.completedStages.some((idx) => !int(idx, 0, raw.totalStages - 1))) return INVALID;
  if (new Set(raw.completedStages).size !== raw.completedStages.length) return INVALID;
  if (!Array.isArray(raw.stages) || raw.stages.length !== raw.totalStages) return INVALID;
  const stages = [];
  for (const s of raw.stages) {
    if (!object(s)) return INVALID;
    const st = parseState(s.st);
    if (!st) return INVALID;
    const models = parseModels(s.models, st.tubes);
    if (!models) return INVALID;
    stages.push({ st, models });
  }
  return {
    stageIndex: raw.stageIndex,
    totalStages: raw.totalStages,
    completedStages: raw.completedStages.slice(),
    checkpointCoins: raw.checkpointCoins,
    stageExtraUsed: raw.stageExtraUsed.slice(),
    stages,
  };
}

function parseSnapshot(raw, lanes, bossType, maxMoves, version = LEVEL_SAVE_VERSION) {
  if (!object(raw) || !int(raw.coins)) return null;
  if (version >= 2 && bossType === 'moves' && !int(raw.movesUsed, 0, maxMoves)) return null;
  const ropeSpent = version >= 3 ? raw.ropeSpent : false;
  if (typeof ropeSpent !== 'boolean') return null;
  const st = parseState(raw.st);
  if (!st || st.tubes.length !== lanes) return null;
  const models = parseModels(raw.models, st.tubes), done = parseDone(raw.done, st);
  if (!models || !done) return null;
  const movesUsed = version >= 2 && bossType === 'moves' ? raw.movesUsed : 0;
  return { st, models, done, coins: raw.coins, movesUsed, ropeSpent };
}

export function unpackLevelState(raw, level) {
  try {
    if (!object(raw) || ![1, 2, LEVEL_SAVE_VERSION].includes(raw.v) || !int(level, 1) || raw.level !== level || !int(raw.levelCoins) || typeof raw.extraUsed !== 'boolean') return null;
    if (raw.v < 3 && levelParams(level).relayStages >= 2) return null;
    const boss = raw.v === 1 ? createBossState(level) : parseBoss(raw.boss, level);
    if (boss === INVALID) return null;
    const relay = raw.v < 3 ? null : parseRelay(raw.relay, level, raw.levelCoins);
    if (relay === INVALID) return null;
    const st = parseState(raw.st);
    if (!st) return null;
    const models = parseModels(raw.models, st.tubes), done = parseDone(raw.done, st);
    if (!models || !done || !Array.isArray(raw.history) || raw.history.length > 2000) return null;
    const bossType = boss ? boss.type : null;
    const maxMoves = boss?.type === 'moves' ? boss.limit : 0;
    const history = [];
    for (const h of raw.history) {
      const parsed = parseSnapshot(h, st.tubes.length, bossType, maxMoves, raw.v);
      if (!parsed) return null;
      history.push(parsed);
    }
    return { st, models, history, done, extraUsed: raw.extraUsed, levelCoins: raw.levelCoins, boss, relay };
  } catch {
    return null;
  }
}
