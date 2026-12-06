// Чистая логика игры: правила, генерация уровней, решатель. Без DOM.
// Состояние уровня: { tubes: number[][], hidden: number[], frozen: number, freezeNeed: number }
//   tubes[i]  — цвета снизу вверх
//   hidden[i] — сколько нижних порций скрыто («?»), открываются, когда становятся верхними
//   frozen    — индекс замороженной колбы (-1 нет); оттаивает, когда собрано freezeNeed других колб
export const CAP = 4;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const top = (t) => t[t.length - 1];

export function topRun(t) {
  if (!t.length) return 0;
  const c = top(t);
  let n = 0;
  for (let i = t.length - 1; i >= 0 && t[i] === c; i--) n++;
  return n;
}

export const isComplete = (t) => t.length === CAP && topRun(t) === CAP;
export const isSolved = (st) => st.tubes.every((t) => t.length === 0 || isComplete(t));

export function completedCount(st) {
  let n = 0;
  st.tubes.forEach((t, i) => { if (i !== st.frozen && isComplete(t)) n++; });
  return n;
}
export const isLocked = (st, i) => i === st.frozen && completedCount(st) < st.freezeNeed;

export function canPour(st, a, b) {
  if (a === b) return false;
  const A = st.tubes[a], B = st.tubes[b];
  if (!A.length || B.length >= CAP || isComplete(A)) return false;
  if (isLocked(st, a) || isLocked(st, b)) return false;
  return !B.length || top(B) === top(A);
}

export const pourAmount = (st, a, b) => Math.min(topRun(st.tubes[a]), CAP - st.tubes[b].length);

// Переливает и открывает скрытые порции. Возвращает число перелитых порций.
export function pour(st, a, b) {
  const A = st.tubes[a], B = st.tubes[b];
  const n = pourAmount(st, a, b);
  for (let i = 0; i < n; i++) B.push(A.pop());
  if (st.hidden) st.hidden[a] = Math.min(st.hidden[a], Math.max(0, A.length - 1));
  return n;
}

export const cloneState = (st) => ({ ...st, tubes: st.tubes.map((t) => t.slice()), hidden: st.hidden.slice() });

// Осмысленные ходы (без переливания однородной колбы в пустую), лучшие — первыми.
export function listMoves(st) {
  const good = [], toEmpty = [];
  const { tubes } = st;
  for (let a = 0; a < tubes.length; a++) {
    const A = tubes[a];
    if (!A.length || isComplete(A) || isLocked(st, a)) continue;
    const run = topRun(A);
    let triedEmpty = false;
    for (let b = 0; b < tubes.length; b++) {
      if (b === a || isLocked(st, b)) continue;
      const B = tubes[b];
      if (B.length >= CAP) continue;
      if (!B.length) {
        if (run === A.length || triedEmpty) continue;
        triedEmpty = true;
        toEmpty.push([a, b]);
      } else if (top(B) === top(A)) {
        good.push([a, b]);
      }
    }
  }
  return good.concat(toEmpty);
}

export const stateKey = (st) => st.tubes.map((t, i) => (i === st.frozen ? '*' : '') + JSON.stringify(t)).sort().join('|');

// Поиск решения в глубину. Возвращает список ходов или null.
export function solve(start, limit = 100000) {
  const st = { tubes: start.tubes.map((t) => t.slice()), frozen: start.frozen, freezeNeed: start.freezeNeed };
  const visited = new Set();
  const path = [];
  let nodes = 0;
  function dfs() {
    if (isSolved(st)) return true;
    if (++nodes > limit) return false;
    const key = stateKey(st);
    if (visited.has(key)) return false;
    visited.add(key);
    for (const [a, b] of listMoves(st)) {
      const n = pourAmount(st, a, b);
      for (let i = 0; i < n; i++) st.tubes[b].push(st.tubes[a].pop());
      path.push([a, b]);
      if (dfs()) return true;
      path.pop();
      for (let i = 0; i < n; i++) st.tubes[a].push(st.tubes[b].pop());
    }
    return false;
  }
  return dfs() ? path : null;
}

// Кривая сложности: +1 цвет каждые 3 уровня, каждый 5-й уровень — «передышка».
// Чехлы вводятся на 12-м, шлагбаум — отдельно на 26-м. До 34-го растёт только
// число затронутых полос, затем постепенно увеличивается их максимальная глубина.
export function levelParams(level) {
  const boss = level >= 10 && level % 10 === 0 ? (level % 20 === 10 ? 'time' : 'moves') : null;
  const rest = level > 5 && level % 5 === 0 && !boss;
  const evolving = level > 34 && !rest;
  const tight = evolving && level % 7 === 0;
  const roomy = evolving && level % 11 === 0;
  let colors = Math.min(3 + Math.floor((level - 1) / 3), 12);
  if (rest) colors = Math.max(4, colors - 3);
  if (tight) colors = Math.max(6, colors - 2); // одна пустая полоса не должна делать уровень непроходимым
  const empty = tight ? 1 : roomy ? 3 : 2;
  const hidden = level >= 12 && level !== 26 && !rest;
  const frozen = level >= 26 && level % 2 === 0 && !rest;
  const hiddenDepth = !hidden ? 0 : level <= 34 ? 1 : level < 50 ? 2 : 3;
  let hiddenLanes = 0;
  if (hidden) {
    const desired = level === 12 ? 1 : level < 20 ? 2 : 2 + Math.floor((level - 20) / 5);
    hiddenLanes = Math.min(Math.floor((colors + empty) / 3), colors, desired);
  }
  const freezeNeed = !frozen ? 0 : level <= 34 ? 1 : Math.max(1, Math.min(colors - 1, 1 + level % 3));
  return { colors, empty, rest, boss, hidden, hiddenDepth, hiddenLanes, frozen, freezeNeed };
}

function buildLevel(level, p, attempt, safe = false) {
  const rnd = mulberry32(level * 100003 + attempt * 7919 + 12345);
  const pool = [];
  for (let c = 0; c < p.colors; c++) for (let k = 0; k < CAP; k++) pool.push(c);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const tubes = [];
  for (let i = 0; i < p.colors; i++) tubes.push(pool.slice(i * CAP, (i + 1) * CAP));
  if (tubes.some(isComplete)) return null;
  for (let e = 0; e < p.empty + (safe ? 1 : 0); e++) tubes.push([]);

  const st = {
    tubes,
    hidden: tubes.map(() => 0),
    frozen: !safe && p.frozen ? Math.floor(rnd() * p.colors) : -1,
    freezeNeed: safe ? 0 : p.freezeNeed,
  };
  if (!safe && p.hidden) {
    // Выбор полос принадлежит seed текущей попытки, как и сама раскладка.
    const order = Array.from({ length: p.colors }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const laneLimit = Math.floor(tubes.length / 3);
    const carLimit = Math.floor(p.colors * CAP * 0.25);
    const count = Math.min(p.hiddenLanes, laneLimit, carLimit);
    if (count) {
      // Сначала равномерно распределяем общий лимит, затем остаток — по seed-порядку.
      const total = Math.min(carLimit, count * p.hiddenDepth);
      const base = Math.floor(total / count);
      const remainder = total % count;
      for (let i = 0; i < count; i++) {
        const lane = order[i];
        st.hidden[lane] = Math.min(tubes[lane].length - 1, base + (i < remainder ? 1 : 0));
      }
    }
  }
  return st;
}

// Гарантированно нерешённая, но решаемая с двумя пустыми полосами конструкция.
// В парах меняются верхние цвета, в последней тройке они циклически сдвигаются.
function constructiveFallback(p) {
  const tubes = Array.from({ length: p.colors }, (_, c) => Array(CAP).fill(c));
  const pair = (a, b) => {
    tubes[a][CAP - 1] = b;
    tubes[b][CAP - 1] = a;
  };
  let c = 0;
  while (p.colors - c > 3) { pair(c, c + 1); c += 2; }
  if (p.colors - c === 3) {
    tubes[c][CAP - 1] = c + 1;
    tubes[c + 1][CAP - 1] = c + 2;
    tubes[c + 2][CAP - 1] = c;
  } else if (p.colors - c === 2) pair(c, c + 1);
  for (let e = 0; e < p.empty + 1; e++) tubes.push([]);
  return { tubes, hidden: tubes.map(() => 0), frozen: -1, freezeNeed: 0 };
}

// Уровень N одинаков у всех игроков (детерминированный seed).
export function generateLevel(level) {
  const p = levelParams(level);
  // Второй проход — безопасный fallback этого же уровня, без рекурсии и механик.
  for (const safe of [false, true]) {
    for (let attempt = 0; attempt < 80; attempt++) {
      const st = buildLevel(level, p, attempt, safe);
      if (!st) continue;
      if (solve(st, 60000)) return st;
    }
  }
  // Даже при исчерпании всех попыток возвращается конечный результат того же уровня.
  return constructiveFallback(p);
}
