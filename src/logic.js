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

export const isBrokenAt = (st, lane, slot) => Boolean(st?.broken?.[lane]?.[slot]);
export const isTopBroken = (st, lane) => {
  const tb = st?.tubes?.[lane];
  return Boolean(tb?.length && isBrokenAt(st, lane, tb.length - 1));
};
export const hasBroken = (st) => Array.isArray(st?.broken) && st.broken.some((row) => Array.isArray(row) && row.some(Boolean));

// Сколько машин можно перевезти за один ход (сломанная машина сверху едет только одна).
export function movableRun(st, a) {
  const t = st.tubes[a];
  if (!t.length) return 0;
  if (isTopBroken(st, a)) return 1;
  const c = top(t);
  let n = 0;
  for (let i = t.length - 1; i >= 0 && t[i] === c && !isBrokenAt(st, a, i); i--) n++;
  return n;
}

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

export const pourAmount = (st, a, b) => Math.min(movableRun(st, a), CAP - st.tubes[b].length);

// Переливает и открывает скрытые порции. Возвращает число перелитых порций.
export function pour(st, a, b) {
  const A = st.tubes[a], B = st.tubes[b];
  const n = pourAmount(st, a, b);
  for (let i = 0; i < n; i++) {
    B.push(A.pop());
    if (st.broken?.[a] && st.broken?.[b]) st.broken[b].push(st.broken[a].pop());
  }
  if (st.hidden) st.hidden[a] = Math.min(st.hidden[a], Math.max(0, A.length - 1));
  return n;
}

// Трос G-07: буксировка одной сломанной машины к любой неполной открытой полосе другого цвета.
export function canTowWithRope(st, a, b) {
  if (a === b || isLocked(st, a) || isLocked(st, b)) return false;
  const A = st.tubes[a], B = st.tubes[b];
  if (!A?.length || isComplete(A) || !isTopBroken(st, a)) return false;
  return Boolean(B?.length && B.length < CAP && !isComplete(B) && !isTopBroken(st, b) && top(B) !== top(A));
}

export function pourWithRope(st, a, b) {
  if (!canTowWithRope(st, a, b)) return 0;
  const A = st.tubes[a], B = st.tubes[b];
  B.push(A.pop());
  if (st.broken?.[a] && st.broken?.[b]) st.broken[b].push(st.broken[a].pop());
  if (st.hidden) st.hidden[a] = Math.min(st.hidden[a], Math.max(0, A.length - 1));
  return 1;
}

export const cloneState = (st) => ({
  ...st,
  tubes: st.tubes.map((t) => t.slice()),
  hidden: st.hidden.slice(),
  ...(st.broken ? { broken: st.broken.map((b) => b.slice()) } : {}),
});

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

export const stateKey = (st) => {
  const brk = hasBroken(st);
  return st.tubes.map((t, i) => {
    let k = (i === st.frozen ? '*' : '') + JSON.stringify(t);
    if (brk) {
      const row = st.broken[i];
      let mask = 0;
      if (row) for (let j = 0; j < row.length; j++) if (row[j]) mask |= 1 << j;
      k += `:${mask}`;
    }
    return k;
  }).sort().join('|');
};

// Несортированный точный ключ позиции для проверки актуальности подсказки (сохраняет индексы полос).
export const exactPlanKey = (st) => JSON.stringify([st.tubes, st.frozen, st.freezeNeed, st.broken || null]);

// Строгая проверка плана ходов: каждый ход разрешён и приводит к победе в пределах maxMoves.
export function verifyPlan(start, plan, maxMoves = Infinity) {
  if (!Array.isArray(plan) || plan.length > maxMoves) return false;
  const play = cloneState(start);
  for (const mv of plan) {
    if (!Array.isArray(mv) || mv.length !== 2) return false;
    const [a, b] = mv;
    if (!canPour(play, a, b)) return false;
    pour(play, a, b);
  }
  return isSolved(play);
}

// Допустимая нижняя оценка числа оставшихся ходов: один ход убирает не более 1 цветовой границы.
export function transitions(st) {
  let count = 0;
  for (const t of st.tubes) {
    for (let j = 1; j < t.length; j++) if (t[j] !== t[j - 1]) count++;
  }
  return count;
}

function hintHeuristic(st) {
  let h = transitions(st);
  const colors = new Set();
  let nonEmpty = 0;
  for (let i = 0; i < st.tubes.length; i++) {
    const t = st.tubes[i];
    if (!t.length) continue;
    nonEmpty++;
    for (let j = 0; j < t.length; j++) {
      colors.add(t[j]);
      if (j > 0 && t[j] === t[j - 1] && isBrokenAt(st, i, j - 1)) h += 1;
    }
  }
  h += Math.max(0, nonEmpty - colors.size);
  if (st.frozen >= 0 && completedCount(st) < st.freezeNeed) h += Math.max(1, st.freezeNeed - completedCount(st));
  return h;
}

// Упорядочивает легальные ходы для понятных подсказок: сначала полные группы и сборки, без дробления и возвратов.
function listHintMoves(st, prevMove = null) {
  const buckets = [[], [], [], [], []];
  const { tubes } = st;
  for (let a = 0; a < tubes.length; a++) {
    const A = tubes[a];
    if (!A.length || isComplete(A) || isLocked(st, a)) continue;
    const run = topRun(A), mov = movableRun(st, a);
    let triedEmpty = false;
    for (let b = 0; b < tubes.length; b++) {
      if (b === a || isLocked(st, b)) continue;
      const B = tubes[b];
      if (B.length >= CAP) continue;
      const isBounce = Boolean(prevMove && a === prevMove[1] && b === prevMove[0]);
      if (!B.length) {
        if (run === A.length || triedEmpty) continue;
        triedEmpty = true;
        buckets[isBounce ? 4 : 3].push({ mv: [a, b], score: A.length - mov });
      } else if (top(B) === top(A)) {
        const n = Math.min(mov, CAP - B.length);
        const partial = n < mov;
        const monoB = topRun(B) === B.length;
        if (isBounce || partial) {
          buckets[4].push({ mv: [a, b], score: partial ? -10 : -5 });
        } else if (monoB && B.length + n === CAP) {
          buckets[0].push({ mv: [a, b], score: B.length });
        } else if (monoB) {
          buckets[1].push({ mv: [a, b], score: B.length * 10 + (n === A.length ? 5 : 0) });
        } else {
          buckets[2].push({ mv: [a, b], score: (n === A.length ? 20 : 0) + n * 4 - B.length });
        }
      }
    }
  }
  const out = [];
  for (const list of buckets) {
    if (list.length > 1) list.sort((x, y) => y.score - x.score);
    for (const item of list) out.push(item.mv);
  }
  return out;
}

function heapPush(heap, item) {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p].f <= heap[i].f) break;
    [heap[p], heap[i]] = [heap[i], heap[p]];
    i = p;
  }
}

function heapPop(heap) {
  const topItem = heap[0], last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let i = 0;
    while (true) {
      let m = i, l = i * 2 + 1, r = l + 1;
      if (l < heap.length && heap[l].f < heap[m].f) m = l;
      if (r < heap.length && heap[r].f < heap[m].f) m = r;
      if (m === i) break;
      [heap[i], heap[m]] = [heap[m], heap[i]];
      i = m;
    }
  }
  return topItem;
}

// Решатель для подсказок: ищет короткий чистый план и проверяет его через verifyPlan.
export function solveHint(start, { limit = 200000, maxMoves = Infinity } = {}) {
  if (isSolved(start)) return [];
  if (transitions(start) > maxMoves) return null;

  // 1. Взвешенный поиск (Best-First) для коротких чистых ходов без лишних возвратов и дроблений.
  const bestLimit = Math.min(limit, 40000);
  const nodes = [{ parent: -1, mv: null, g: 0, st: cloneState(start) }];
  const heap = [{ idx: 0, f: hintHeuristic(start) * 2, g: 0 }];
  const bestG = new Map([[stateKey(start), 0]]);
  let expanded = 0;
  while (heap.length && ++expanded <= bestLimit) {
    const { idx, g } = heapPop(heap);
    const cur = nodes[idx];
    const key = stateKey(cur.st);
    if (g > (bestG.get(key) ?? Infinity)) continue;
    if (isSolved(cur.st)) {
      const plan = [];
      for (let p = idx; p > 0; p = nodes[p].parent) plan.push(nodes[p].mv);
      plan.reverse();
      if (verifyPlan(start, plan, maxMoves)) return plan;
    }
    if (g >= maxMoves) continue;
    for (const [a, b] of listHintMoves(cur.st, cur.mv)) {
      const child = cloneState(cur.st);
      pour(child, a, b);
      const ng = g + 1;
      if (ng + transitions(child) > maxMoves) continue;
      const ck = stateKey(child);
      if (ng >= (bestG.get(ck) ?? Infinity)) continue;
      bestG.set(ck, ng);
      const cIdx = nodes.length;
      nodes.push({ parent: idx, mv: [a, b], g: ng, st: child });
      heapPush(heap, { idx: cIdx, f: ng + hintHeuristic(child) * 2, g: ng });
    }
  }

  // 2. Резервный чистый DFS с отсечением по maxMoves и transitions.
  const dfsSt = cloneState(start);
  const brk = hasBroken(dfsSt);
  const dfsSeen = new Map();
  const path = [];
  let dfsNodes = 0;
  function dfs(prevMove) {
    if (isSolved(dfsSt)) return true;
    if (++dfsNodes > limit || path.length + transitions(dfsSt) > maxMoves) return false;
    const k = stateKey(dfsSt);
    if (path.length >= (dfsSeen.get(k) ?? Infinity)) return false;
    dfsSeen.set(k, path.length);
    for (const [a, b] of listHintMoves(dfsSt, prevMove)) {
      const n = pourAmount(dfsSt, a, b);
      const oldHidden = dfsSt.hidden[a];
      for (let i = 0; i < n; i++) {
        dfsSt.tubes[b].push(dfsSt.tubes[a].pop());
        if (brk) dfsSt.broken[b].push(dfsSt.broken[a].pop());
      }
      dfsSt.hidden[a] = Math.min(oldHidden, Math.max(0, dfsSt.tubes[a].length - 1));
      path.push([a, b]);
      if (dfs([a, b])) return true;
      path.pop();
      for (let i = 0; i < n; i++) {
        dfsSt.tubes[a].push(dfsSt.tubes[b].pop());
        if (brk) dfsSt.broken[a].push(dfsSt.broken[b].pop());
      }
      dfsSt.hidden[a] = oldHidden;
    }
    return false;
  }
  if (dfs(null) && verifyPlan(start, path, maxMoves)) return path;

  // 3. Финальный резерв для позиций без ограничения ходов.
  if (maxMoves === Infinity) {
    const raw = solve(start, limit);
    if (verifyPlan(start, raw, maxMoves)) return raw;
  }
  return null;
}

// Поиск решения в глубину. Возвращает список ходов или null.
export function solve(start, limit = 100000) {
  const brk = hasBroken(start);
  const st = {
    tubes: start.tubes.map((t) => t.slice()),
    frozen: start.frozen,
    freezeNeed: start.freezeNeed,
    ...(brk ? { broken: start.broken.map((b) => b.slice()) } : {}),
  };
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
      for (let i = 0; i < n; i++) {
        st.tubes[b].push(st.tubes[a].pop());
        if (brk) st.broken[b].push(st.broken[a].pop());
      }
      path.push([a, b]);
      if (dfs()) return true;
      path.pop();
      for (let i = 0; i < n; i++) {
        st.tubes[a].push(st.tubes[b].pop());
        if (brk) st.broken[a].push(st.broken[b].pop());
      }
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
  const relayStages = level >= 18 && (level - 18) % 15 === 0 ? (level >= 48 ? 3 : 2) : 0;
  const brokenCount = (level < 22 || level === 26 || rest || boss || relayStages > 0)
    ? 0
    : level === 22 ? 1
    : (level % 3 === 1 || level % 3 === 2) ? Math.min(3, 1 + Math.floor((level - 22) / 15)) : 0;
  return { colors, empty, rest, boss, hidden, hiddenDepth, hiddenLanes, frozen, freezeNeed, relayStages, brokenCount };
}

function buildLevel(level, p, attempt, safe = false, seedOffset = 0) {
  const rnd = mulberry32(level * 100003 + seedOffset + attempt * 7919 + 12345);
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
  if (!safe && p.brokenCount > 0) {
    st.broken = tubes.map((t) => t.map(() => false));
    const openSlots = [];
    for (let i = 0; i < p.colors; i++) {
      for (let j = st.hidden[i]; j < tubes[i].length; j++) {
        openSlots.push([i, j, j === tubes[i].length - 1 ? 1 : 0]);
      }
    }
    for (let i = openSlots.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [openSlots[i], openSlots[j]] = [openSlots[j], openSlots[i]];
    }
    // На вводном 22-м уровне сломанная машина сразу доступна у выезда.
    if (level === 22) openSlots.sort((a, b) => b[2] - a[2]);
    for (let k = 0; k < Math.min(p.brokenCount, openSlots.length); k++) {
      const [lane, slot] = openSlots[k];
      st.broken[lane][slot] = true;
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

// Генерация отдельной площадки с заданными параметрами и сдвигом seed (для стадий эстафеты G-04).
export function generateBoard(level, p, seedOffset = 0) {
  for (const safe of [false, true]) {
    for (let attempt = 0; attempt < 80; attempt++) {
      const st = buildLevel(level, p, attempt, safe, seedOffset);
      if (!st) continue;
      if (solve(st, 60000)) return st;
    }
  }
  return constructiveFallback(p);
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
