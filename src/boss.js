// Чистая логика босс-уровней: G-02 («Последняя смена» — время) и G-03 («Точный маршрут» — лимит ходов). Без DOM.
import { levelParams } from './logic.js';

// Лимит времени в секундах (кратен 5) для босса «Последняя смена».
export const bossTimeSec = (p) => Math.ceil((30 + p.colors * 10 + (p.hidden ? p.hiddenDepth * 8 : 0) + (p.frozen ? 15 : 0) + (p.empty === 1 ? 20 : 0)) / 5) * 5;

// Лимит ходов для босса «Точный маршрут».
export const bossMoveLimit = (p) => Math.ceil(p.colors * 5.5) + (p.hidden ? 6 : 0) + (p.frozen ? 6 : 0) + (p.empty === 1 ? 8 : 0);

// Создаёт начальное состояние босса по номеру уровня или null для обычного уровня.
export function createBossState(level) {
  const p = levelParams(level);
  if (!p.boss) return null;
  if (p.boss === 'time') {
    const limitMs = bossTimeSec(p) * 1000;
    return { type: 'time', limitMs, leftMs: limitMs, started: false, failed: false };
  }
  return { type: 'moves', limit: bossMoveLimit(p), used: 0, failed: false };
}

export const cloneBossState = (boss) => (boss ? { ...boss } : null);

// Обновляет состояние босса после совершённого хода игрока.
export function onBossMove(boss, solved) {
  if (!boss) return boss;
  if (boss.type === 'time') {
    boss.started = true; // таймер стартует только на первом ходе
  } else if (boss.type === 'moves') {
    boss.used += 1;
    // Победа на последнем ходе засчитывается, поражение ставится только если уровень не решён.
    if (!solved && boss.used >= boss.limit) boss.failed = true;
  }
  return boss;
}

// Сдвигает таймер босса на время. Возвращает true только в момент истечения времени.
export function tickBossTimer(boss, dtMs, solved) {
  if (!boss || boss.type !== 'time' || !boss.started || boss.failed || solved) return false;
  const dt = Math.max(0, Math.min(250, Number.isFinite(dtMs) ? dtMs : 0));
  boss.leftMs = Math.max(0, boss.leftMs - dt);
  if (boss.leftMs === 0) {
    boss.failed = true;
    return true;
  }
  return false;
}

// Откатывает состояние босса при отмене хода (для времени таймер назад не возвращается).
export function onBossUndo(boss, prevMovesUsed) {
  if (!boss) return boss;
  if (boss.type === 'moves') {
    boss.used = Math.max(0, Math.min(boss.limit, Number.isInteger(prevMovesUsed) ? prevMovesUsed : 0));
    if (boss.used < boss.limit) boss.failed = false;
  }
  return boss;
}

export function bossMovesLeft(boss) {
  return boss && boss.type === 'moves' ? Math.max(0, boss.limit - boss.used) : 0;
}

export function formatBossTime(ms) {
  const sec = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
