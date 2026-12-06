import { CAP, generateLevel, canPour, pour, pourAmount, isSolved, isComplete, isLocked, completedCount, listMoves, solve, cloneState } from './logic.js';
import { LEVEL_BONUS, BOSS_BONUS, INTERSTITIAL_EVERY } from './config.js';
import { createBossState, onBossMove, tickBossTimer, onBossUndo } from './boss.js';
import { migrate, carCoin, levelModels, garageValue } from './meta.js';
import { packLevelState, unpackLevelState } from './level-save.js';
import { computeLayout, slotPos, laneAt, movePath, exitPath, samplePath, drawLot, drawLane, drawCar, drawBarrier, drawCoin, drawTutorialHand, tutorialTipPos, drawCarrier, preload } from './render.js';
import { platform } from './platform.js';
import { t, setLang } from './i18n.js';
import { sfx, setMuted } from './audio.js';
import { ui } from './ui.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), g = cv.getContext('2d');
const params = new URLSearchParams(location.search);
const DEV = platform.name === 'local';
const FAST = DEV && params.has('fast') ? 4 : 1; // ускорение анимаций для тестов

export let save = null;
let L = null, dpr = 1;
const S = {
  st: null, models: [], history: [], selected: -1, won: false, extraUsed: false, boss: null,
  moving: [], departing: [], carriers: [], reserved: new Set(), done: new Set(),
  hint: null, plan: null, planIdx: 0, shake: null, floaters: [], levelCoins: 0, barrierLift: null, busy: 0, dirty: true,
  cursor: -1, // видимая клавиатурная полоса (индекс L.lanes), -1 — курсор скрыт
};

// BUG-11: busy — точное число активных машин, а не число ходов/групп.
// Это исключает утечки при параллельных ходах в одну полосу и при нескольких автовозах.
function syncBusy() { S.busy = S.moving.length + S.departing.length; }

let levelWorker = null, workerRequest = null, solveRequest = null, workerRequestId = 0, workerError = null;
let preparedLevel = 0, preparedState = null;
let hintPending = false, bossLastTick = null, lastTimerPersistSec = -1, loseShown = false;

function failLevelWorker(worker, error) {
  if (worker !== levelWorker) return;
  worker.terminate();
  levelWorker = null;
  workerRequest = null;
  workerError = String(error || 'Level worker failed');
  if (solveRequest) {
    const req = solveRequest;
    solveRequest = null;
    req.resolve(solve(req.st, req.limit));
  }
}

function createLevelWorker() {
  const worker = new Worker(new URL('./level-worker.js', import.meta.url), { type: 'module' });
  levelWorker = worker;
  worker.onmessage = (e) => {
    const data = e.data;
    if (worker !== levelWorker || !data) return;
    if (data.type === 'solve') {
      const req = solveRequest;
      if (!req || data.id !== req.id) return;
      solveRequest = null;
      if (data.error) { workerError = String(data.error); req.resolve(solve(req.st, req.limit)); return; }
      workerError = null;
      req.resolve(data.plan ?? null);
      return;
    }
    const request = workerRequest;
    if (!request || data.id !== request.id || data.type !== 'generate' || data.level !== request.level) return;
    workerRequest = null;
    if (data.error) { workerError = String(data.error); return; }
    preparedLevel = request.level; preparedState = data.st;
    workerError = null;
  };
  worker.onerror = (e) => {
    e.preventDefault();
    failLevelWorker(worker, e.message);
  };
  worker.onmessageerror = () => failLevelWorker(worker, 'Level worker message could not be deserialized');
  return worker;
}

function solveAsync(st, limit = 200000) {
  const snap = cloneState(st);
  if (typeof Worker === 'undefined') return Promise.resolve(solve(snap, limit));
  if (solveRequest) {
    const prev = solveRequest;
    solveRequest = null;
    prev.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const worker = levelWorker || createLevelWorker();
      const id = ++workerRequestId;
      solveRequest = { id, resolve, st: snap, limit };
      worker.postMessage({ id, type: 'solve', st: snap, limit });
    } catch (error) {
      solveRequest = null;
      if (levelWorker) failLevelWorker(levelWorker, error);
      else { workerError = String(error); resolve(solve(snap, limit)); }
    }
  });
}

function prepareLevel(level) {
  if (typeof Worker === 'undefined' || (preparedLevel === level && preparedState) || workerRequest?.level === level) return;
  try {
    const worker = levelWorker || createLevelWorker();
    const request = { id: ++workerRequestId, level };
    workerRequest = request;
    worker.postMessage({ ...request, type: 'generate' });
  } catch (error) {
    if (levelWorker) failLevelWorker(levelWorker, error);
    else { workerRequest = null; workerError = String(error); }
  }
}

function workerSnapshot() {
  return {
    supported: typeof Worker !== 'undefined', running: !!levelWorker,
    request: workerRequest ? { ...workerRequest } : null,
    preparedLevel, preparedState: preparedState ? cloneState(preparedState) : null,
    lastError: workerError,
  };
}

// ---------- сохранение ----------
let rewardedPending = false;
export function persist() { platform.save(save); platform.setScore(garageValue(save)); ui.refresh(); }
export const game = {
  get save() { return save; }, persist, pendingCoins: () => S.levelCoins, busy: () => S.busy > 0,
  rewardedPending: () => rewardedPending, hintPending: () => hintPending, boss: () => S.boss, runRewarded,
};

function isBossTimerRunning() {
  return S.boss?.type === 'time' && S.boss.started && !S.won && !S.boss.failed
    && !isSolved(S.st) && !document.hidden && !platform.isAdActive()
    && !rewardedPending && !hintPending && !ui.isOpen();
}

function persistLevel() {
  if (!S.st) return;
  save.current = packLevelState(S, save.level);
  persist();
}

async function runRewarded(apply) {
  if (rewardedPending) return false;
  rewardedPending = true;
  ui.refresh();
  try {
    if (!(await platform.showRewarded())) { ui.toast(t('adFail')); return false; }
    await apply();
    return true;
  } finally {
    rewardedPending = false;
    ui.refresh();
  }
}

// ---------- уровень ----------
async function startLevel(fresh = false) {
  const restored = fresh ? null : unpackLevelState(save.current, save.level);
  if (save.current && !restored) save.current = null;
  const prepared = !restored && preparedLevel === save.level ? preparedState : null;
  const st = restored ? restored.st : prepared || generateLevel(save.level);
  // Restart текущего уровня не должен выбрасывать заранее готовый следующий.
  if (prepared) { preparedLevel = 0; preparedState = null; }
  S.st = st;
  S.models = restored ? restored.models : levelModels(save, save.level, st.tubes);
  S.history = restored ? restored.history : [];
  S.selected = -1; S.won = false; S.extraUsed = restored ? restored.extraUsed : false; S.hint = null; S.plan = null;
  S.boss = restored ? restored.boss : createBossState(save.level);
  S.moving = []; S.departing = []; S.carriers = []; S.reserved.clear(); S.done = restored ? restored.done : new Set();
  S.cursor = -1;
  S.levelCoins = restored ? restored.levelCoins : 0;
  S.barrierLift = null; S.busy = 0;
  hintPending = false; bossLastTick = null; loseShown = false;
  lastTimerPersistSec = S.boss?.type === 'time' ? Math.floor(S.boss.leftMs / 5000) : -1;
  const pairs = [];
  st.tubes.forEach((tb, i) => tb.forEach((c, j) => pairs.push([S.models[i][j], c])));
  await preload(pairs);
  layout();
  ui.hideWin(); ui.hideLose(); ui.refresh(); ui.refreshBoss(S.boss);
  if (save.level === 12 && st.hidden.some((h) => h > 0)) ui.toast(t('introHidden'), 4000, 'intro');
  if (save.level === 26 && st.frozen >= 0) ui.toast(t('introFrozen'), 4000, 'intro');
  if (!restored && save.level === 10 && S.boss?.type === 'time') ui.toast(t('introBossTime'), 4200, 'intro');
  if (!restored && save.level === 20 && S.boss?.type === 'moves') ui.toast(t('introBossMoves'), 4200, 'intro');
  if (S.boss?.failed) {
    lose(S.boss.type);
  } else {
    platform.gameplayStart();
    if (restored) {
      const pending = st.tubes.map((tb, i) => isComplete(tb) && !S.done.has(i) ? i : -1).filter((i) => i >= 0);
      pending.forEach(depart);
      if (!pending.length && isSolved(st) && st.tubes.every((tb, i) => !tb.length || S.done.has(i))) win();
    } else persistLevel();
  }
  prepareLevel(save.level + 1);
  S.dirty = true;
}

function layout() {
  if (!S.st) return;
  L = computeLayout(S.st.tubes.length, cv.clientWidth, cv.clientHeight);
  if (S.cursor > L.lanes.length - 1) S.cursor = L.lanes.length - 1; // безопасные границы после смены числа полос
  S.dirty = true;
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(cv.clientWidth * dpr); cv.height = Math.round(cv.clientHeight * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout();
}

// Следующий ход по сохранённому плану решения (иначе DFS может водить по кругу)
function nextMove() {
  if (!S.plan || S.planIdx >= S.plan.length) { S.plan = solve(S.st, 200000); S.planIdx = 0; }
  return S.plan ? S.plan[S.planIdx] : null;
}

async function nextMoveAsync() {
  if (!S.plan || S.planIdx >= S.plan.length) { S.plan = await solveAsync(S.st, 200000); S.planIdx = 0; }
  return S.plan ? S.plan[S.planIdx] : null;
}

const snapshot = () => ({
  st: cloneState(S.st),
  models: S.models.map((m) => m.slice()),
  done: new Set(S.done),
  coins: S.levelCoins,
  movesUsed: S.boss?.type === 'moves' ? S.boss.used : 0,
});

// ---------- ввод ----------
function onPointer(e) {
  if (S.won || S.boss?.failed || rewardedPending || hintPending || !L || ui.isOpen()) return;
  const b = cv.getBoundingClientRect();
  tapLane(laneAt(L, e.clientX - b.left, e.clientY - b.top));
}

// ---------- ввод с клавиатуры ----------
// Как и pointer, допускает следующий ход во время анимации (BUG-11).
const KEY_DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function keyboardActive() {
  return !!L && !!S.st && !S.won && !S.boss?.failed && !rewardedPending && !hintPending && !ui.isOpen()
    && document.activeElement === cv;
}

// Сколько индексов занимает ряд: L.perRow из render.js, иначе выводится из числа рядов.
function rowStep(n) {
  if (Number.isInteger(L.perRow) && L.perRow > 0) return L.perRow;
  const rows = Number.isInteger(L.rows) && L.rows > 0 ? L.rows : 1;
  return Math.ceil(n / rows);
}

function onKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!keyboardActive()) return;
  const n = L.lanes.length;
  if (!n) return;
  const dir = KEY_DIRS[e.key];
  if (dir) {
    e.preventDefault();
    const step = rowStep(n);
    // ходим на ±perRow (±1 по горизонтали), границы — безопасные, в пределах L.lanes
    const i = S.cursor < 0 ? 0 : S.cursor + dir[0] + dir[1] * step;
    S.cursor = Math.max(0, Math.min(n - 1, i));
    S.dirty = true;
    return;
  }
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
    e.preventDefault();
    if (S.cursor < 0 || S.cursor >= n) S.cursor = 0;
    S.dirty = true;
    tapLane(S.cursor);
  }
}

export function tapLane(i) {
  if (S.won || S.boss?.failed || hintPending) return;
  S.hint = null; S.dirty = true;
  if (i < 0) { S.selected = -1; return; }
  const st = S.st, sel = S.selected;
  if (isLocked(st, i)) {
    shake(i); sfx.horn();
    ui.toast(t('barrier', { n: st.freezeNeed - completedCount(st) }));
    S.selected = -1; return;
  }
  const selectable = st.tubes[i].length && !isComplete(st.tubes[i]);
  if (sel < 0) { if (selectable) { S.selected = i; sfx.tap(); } return; }
  if (i === sel) { S.selected = -1; return; }
  if (canPour(st, sel, i)) { move(sel, i); return; }
  if (selectable) { S.selected = i; sfx.tap(); return; }
  shake(i); sfx.horn(); S.selected = -1;
}

function shake(i) { S.shake = { i, t0: performance.now() }; }

const STAGGER = 130;
function move(a, b) {
  S.history.push(snapshot());
  S.selected = -1;
  if (S.plan && S.plan[S.planIdx] && S.plan[S.planIdx][0] === a && S.plan[S.planIdx][1] === b) S.planIdx++; else S.plan = null;
  const st = S.st, n = pourAmount(st, a, b);
  const lenA = st.tubes[a].length, lenB = st.tubes[b].length;
  const now = performance.now(), speed = L.cw * 0.028 * FAST; // пикселей в мс
  for (let k = 0; k < n; k++) {
    const path = movePath(L, a, lenA - 1 - k, b, lenB + k);
    const dur = Math.max(380 / FAST, Math.min(800, path.total / speed));
    S.moving.push({ path, t0: now + (k * STAGGER) / FAST, dur, color: st.tubes[a][lenA - 1 - k], model: S.models[a][lenA - 1 - k], lane: b, slot: lenB + k });
    S.reserved.add(`${b}:${lenB + k}`);
  }
  pour(st, a, b);
  for (let k = 0; k < n; k++) S.models[b].push(S.models[a].pop());
  onBossMove(S.boss, isSolved(st));
  if (S.boss?.failed) platform.gameplayStop();
  ui.refreshBoss(S.boss);
  syncBusy();
  sfx.engine();
  persistLevel(); // логическое состояние уже изменилось; движение машин при загрузке не восстанавливается
}

function onMoveFinished(lane) {
  const st = S.st;
  if (isComplete(st.tubes[lane]) && !S.done.has(lane)) depart(lane);
}

function depart(lane) {
  const before = completedCount(S.st) - 1; // до этого ряда
  S.done.add(lane);
  const coins = S.models[lane].reduce((a, id) => a + carCoin(id, save.garage[id] || 1), 0);
  S.levelCoins += coins;
  const ln = L.lanes[lane], dir = ln.cx < L.W / 2 ? -1 : 1;
  const tStart = performance.now(), now = tStart + 220 / FAST, speed = L.cw * 0.032 * FAST;
  let maxDur = 0;
  for (let k = 0; k < CAP; k++) {
    const j = CAP - 1 - k, path = exitPath(L, lane, j, dir);
    const dur = Math.max(500 / FAST, path.total / speed);
    if (dur > maxDur) maxDur = dur;
    S.departing.push({ path, t0: now + (k * 110) / FAST, dur, color: S.st.tubes[lane][j], model: S.models[lane][j] });
  }
  S.carriers.push({ lane, dir, t0: tStart, tEnd: now + (3 * 110) / FAST + maxDur });
  syncBusy();
  S.floaters.push({ coins, x: ln.cx, y: (ln.y0 + ln.y1) / 2, t0: performance.now() });
  setTimeout(sfx.complete, 120);
  setTimeout(sfx.coin, 450);
  const st = S.st;
  if (st.frozen >= 0 && before < st.freezeNeed && completedCount(st) >= st.freezeNeed) {
    S.barrierLift = performance.now() + 300;
    setTimeout(sfx.barrier, 300);
  }
  persistLevel();
}

function afterAnimations() {
  if (S.busy) return;
  if (isSolved(S.st) && S.st.tubes.every((tb, i) => !tb.length || S.done.has(i))) win();
  else if (S.boss?.failed) lose(S.boss.type);
  else if (!listMoves(S.st).length) ui.toast(t('noMoves'));
}

function win() {
  if (S.won || loseShown) return;
  S.won = true;
  bossLastTick = null;
  platform.gameplayStop();
  persistLevel();
  sfx.win();
  const bossBonus = S.boss ? BOSS_BONUS(save.level) : 0;
  const total = S.levelCoins + LEVEL_BONUS(save.level) + bossBonus;
  setTimeout(() => { if (S.won) ui.showWin(total, bossBonus); }, 500);
}

function lose(reason) {
  if (S.won || loseShown) return;
  loseShown = true;
  bossLastTick = null;
  S.selected = -1; S.hint = null; S.dirty = true;
  platform.gameplayStop();
  sfx.lose();
  persistLevel();
  ui.refreshBoss(S.boss);
  setTimeout(() => { if (!S.won && loseShown) ui.showLose(reason); }, 350);
}

// вызывается из ui: начислить награду и перейти дальше
export async function finishLevel(total) {
  save.coins += total;
  save.level++; save.stats.levels++;
  save.current = null;
  const firstWin = !save.tutorial;
  save.tutorial = true;
  persist();
  if (firstWin) { await ui.openGift(); }
  else if (save.level > 3 && save.level % INTERSTITIAL_EVERY === 0) await platform.showInterstitial();
  await startLevel();
}

// ---------- кнопки уровня ----------
export const actions = {
  undo() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending || !S.history.length) return;
    const h = S.history.pop();
    S.st = h.st; S.models = h.models; S.done = h.done; S.levelCoins = h.coins;
    onBossUndo(S.boss, h.movesUsed ?? 0);
    S.selected = -1; S.hint = null; S.barrierLift = null; S.plan = null;
    layout(); persistLevel();
  },
  restart() { if (!S.busy && !rewardedPending && !hintPending) startLevel(true); },
  async hint() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending) return;
    hintPending = true; ui.refresh();
    let solvedMove = null;
    try {
      solvedMove = await nextMoveAsync();
    } finally {
      hintPending = false; ui.refresh();
    }
    if (!solvedMove) return ui.toast(t('noHint'));
    await runRewarded(async () => {
      if (S.busy || S.won || S.boss?.failed) return;
      const mv = await nextMoveAsync();
      if (!mv) return ui.toast(t('noHint'));
      S.hint = { a: mv[0], b: mv[1], until: performance.now() + 5000 };
      S.selected = -1; S.dirty = true;
    });
  },
  async extraLane() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending) return;
    if (S.extraUsed) return ui.toast(t('laneUsed'));
    await runRewarded(() => {
      if (S.busy || S.won || S.boss?.failed) return;
      if (S.extraUsed) return ui.toast(t('laneUsed'));
      S.extraUsed = true;
      S.st.tubes.push([]); S.st.hidden.push(0); S.models.push([]); S.plan = null;
      S.history = []; // структура изменилась — старые снимки не подходят
      layout(); persistLevel();
    });
  },
  canUndo: () => S.history.length > 0 && !S.won && !S.boss?.failed && !rewardedPending && !hintPending,
  extraUsed: () => S.extraUsed,
  level: () => save.level,
};

// ---------- кадр ----------
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

function tutorialTarget() {
  if (save.tutorial || save.level !== 1 || S.won || !S.st) return -1;
  const m = nextMove();
  if (!m) return -1;
  return S.selected === m[0] ? m[1] : m[0];
}
let tutCache = { key: '', tip: null };

// BUG-10: точка кончика пальца — верхняя машина источника или первый свободный слот назначения.
// Условия показа те же, что у tutorialTarget(); во время анимации указывает следующий логический ход.
function tutorialTipTarget() {
  if (tutorialTarget() < 0) return null;
  return tutorialTipPos(L, S.st, S.selected, nextMove());
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!L) return;
  if (isBossTimerRunning()) {
    if (bossLastTick === null) bossLastTick = now;
    const dt = now - bossLastTick;
    bossLastTick = now;
    const expired = tickBossTimer(S.boss, dt, isSolved(S.st));
    ui.refreshBoss(S.boss);
    const sec = Math.floor(S.boss.leftMs / 5000);
    if (sec !== lastTimerPersistSec) {
      lastTimerPersistSec = sec;
      persistLevel();
    }
    if (expired) {
      S.selected = -1; S.hint = null; S.dirty = true;
      platform.gameplayStop();
      persistLevel();
      if (!S.busy) lose('time');
    }
  } else {
    bossLastTick = null;
  }
  const animating = S.moving.length || S.departing.length || S.carriers.length || S.floaters.length || S.shake || S.hint || S.barrierLift || (!save.tutorial && save.level === 1);
  if (!animating && !S.dirty) return;
  S.dirty = false;
  const st = S.st;
  const cursorOn = document.activeElement === cv;
  g.clearRect(0, 0, L.W, L.H);
  drawLot(g, L);

  const hintOn = S.hint && now < S.hint.until;
  if (S.hint && !hintOn) S.hint = null;
  let shakeX = 0;
  if (S.shake) {
    const e = now - S.shake.t0;
    if (e > 350) S.shake = null; else shakeX = Math.sin(e / 22) * L.cw * 0.12 * (1 - e / 350);
  }
  let lift = 0;
  if (S.barrierLift) { lift = Math.max(0, Math.min(1, (now - S.barrierLift) / 400)); }

  for (let i = 0; i < st.tubes.length; i++) {
    const sh = S.shake && S.shake.i === i ? shakeX : 0;
    drawLane(g, L, i, { done: S.done.has(i), selected: S.selected === i, hint: hintOn && (i === S.hint.a || i === S.hint.b) && Math.sin(now / 140) > -0.3, shake: sh, cursor: cursorOn && S.cursor === i });
    if (S.done.has(i)) continue;
    const tb = st.tubes[i], run = S.selected === i ? Math.min(tb.length, topRunLen(tb)) : 0;
    for (let j = 0; j < tb.length; j++) {
      if (S.reserved.has(`${i}:${j}`)) continue;
      const p = slotPos(L, i, j);
      const isLifted = !!(run && j >= tb.length - run);
      const lifted = isLifted ? L.cw * 0.18 * (L.lanes[i].exitUp ? -1 : 1) : 0;
      const hidden = j < st.hidden[i];
      drawCar(g, L, dpr, S.models[i][j], hidden ? -1 : tb[j], p.x + sh, p.y + lifted, hidden ? 0 : p.h, 1, isLifted ? 0.55 : 0);
    }
  }
  for (let i = 0; i < st.tubes.length; i++) {
    if (i !== st.frozen) continue;
    const locked = isLocked(st, i);
    if (locked || (S.barrierLift && lift < 1)) drawBarrier(g, L, i, { need: Math.max(0, st.freezeNeed - completedCount(st)), lift: locked ? 0 : lift }, S.shake && S.shake.i === i ? shakeX : 0);
  }
  if (S.barrierLift && lift >= 1) S.barrierLift = null;

  // многослойные автовозы
  S.carriers = S.carriers.filter((c) => now <= c.tEnd);
  for (const c of S.carriers) drawCarrier(g, L, c, now);

  // едущие машины
  const r = L.cw * 0.9;
  for (const list of [S.moving, S.departing]) {
    for (let k = list.length - 1; k >= 0; k--) {
      const m = list[k], e = (now - m.t0) / m.dur;
      if (e < 0) { const p = samplePath(m.path, 0, r); drawCar(g, L, dpr, m.model, m.color, p.x, p.y, p.h); continue; }
      if (e >= 1) {
        list.splice(k, 1);
        if (list === S.moving) {
          S.reserved.delete(`${m.lane}:${m.slot}`);
          if (!S.moving.some((x) => x.lane === m.lane)) onMoveFinished(m.lane);
        }
        syncBusy();
        S.dirty = true;
        afterAnimations();
        continue;
      }
      const p = samplePath(m.path, ease(e) * m.path.total, r);
      drawCar(g, L, dpr, m.model, m.color, p.x, p.y, p.h, 1, 0.75);
    }
  }

  // всплывающие монеты: аккуратно центрированное «+N» рядом с нарисованной монетой (без emoji)
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = `800 ${Math.max(16, L.cw * 0.45)}px system-ui, sans-serif`;
  S.floaters = S.floaters.filter((f) => {
    const e = (now - f.t0) / 1200;
    if (e >= 1) return false;
    const y = f.y - e * L.cw * 1.5;
    const text = f.text !== undefined ? f.text : `+${f.coins ?? 0}`;
    const icon = f.text === undefined; // только для числовых монет рисуем рядом нарисованную монету
    const r = icon ? Math.max(7, L.cw * 0.3) : 0, gap = icon ? L.cw * 0.1 : 0;
    const w = g.measureText(text).width;
    const x = f.x - (w + gap + r * 2) / 2; // вся группа по центру точки появления
    g.globalAlpha = 1 - e * e;
    g.fillStyle = '#ffd166'; g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 4;
    g.strokeText(text, x, y);
    g.fillText(text, x, y);
    if (icon) drawCoin(g, x + w + gap + r, y, r);
    g.globalAlpha = 1;
    return true;
  });
  g.textAlign = 'center';

  // обучение: рука — кончик пальца точно на целевой машине/слоте (BUG-10)
  if (!save.tutorial && save.level === 1) {
    const key = JSON.stringify(st.tubes) + S.selected;
    if (key !== tutCache.key) tutCache = { key, tip: tutorialTipTarget() };
    const tip = tutCache.tip;
    if (tip) {
      const bob = Math.sin(now / 220) * L.cw * 0.15; // bob вдоль направления пальца
      drawTutorialHand(g, tip.x + bob * tip.dx, tip.y + bob * tip.dy, L.cw * 1.1, tip.angle);
    }
  }
}

function topRunLen(tb) {
  let n = 0; for (let j = tb.length - 1; j >= 0 && tb[j] === tb[tb.length - 1]; j--) n++; return n;
}

// ---------- автоигра для видео и e2e-тестов (только локально: ?autoplay=N) ----------
async function autoplay(levels) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let l = 0; l < levels; l++) {
    while (!S.won) {
      await wait(250 / FAST);
      if (S.busy) continue;
      const m = nextMove();
      if (!m) { console.error('autoplay: no solution'); return; }
      tapLane(m[0]); await wait(200 / FAST); tapLane(m[1]);
      while (S.busy) await wait(60);
    }
    await wait(1200);
    await ui.clickNext();
    await wait(800);
  }
  window.__autoplayDone = true;
}

// ---------- старт ----------
(async function boot() {
  await platform.init();
  const now = platform.now();
  const loaded = await platform.load();
  save = migrate(loaded, now);
  setLang(save.lang || platform.lang());
  const conflict = platform.getSaveConflict();
  if (conflict) {
    const local = migrate(conflict.local, now), cloud = migrate(conflict.cloud, now);
    save = await ui.chooseSave(local, cloud);
    if (!(await platform.resolveSaveConflict(save))) ui.toast(t('saveFail'), 4000);
  }
  if (DEV && params.get('level')) save.level = Number(params.get('level'));
  if (DEV && params.get('coins')) save.coins = Number(params.get('coins'));
  if (DEV && params.has('tutorial')) save.tutorial = params.get('tutorial') !== '0';
  setLang(save.lang || platform.lang());
  setMuted(!save.sound);
  document.title = t('title');
  ui.init({ save: () => save, persist, actions, finishLevel, game });
  cv.addEventListener('pointerdown', onPointer);
  cv.addEventListener('focus', () => { S.dirty = true; });
  cv.addEventListener('blur', () => { S.dirty = true; }); // курсор рисуется только при фокусе canvas
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      bossLastTick = null;
      if (S.boss?.type === 'time' && S.boss.started && !S.won) persistLevel();
      S.dirty = true;
    }
  });
  window.addEventListener('pagehide', () => {
    bossLastTick = null;
    if (S.boss?.type === 'time' && S.boss.started && !S.won) persistLevel();
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  resize();
  await startLevel();
  requestAnimationFrame(frame);
  platform.ready();
  if (DEV) window.__dbg = { S, get L() { return L; }, get save() { return save; }, worker: workerSnapshot, prepareLevel, solveAsync };
  if (DEV && params.get('autoplay')) autoplay(Number(params.get('autoplay')));
})();
