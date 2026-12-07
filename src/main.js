import { CAP, generateLevel, canPour, pour, pourAmount, isSolved, isComplete, isLocked, completedCount, listMoves, solve, solveHint, exactPlanKey, cloneState, levelParams, movableRun, isBrokenAt, isTopBroken, hasBroken, canTowWithRope, pourWithRope } from './logic.js';
import { LEVEL_BONUS, BOSS_BONUS, RELAY_BONUS, MAX_ROPES, INTERSTITIAL_EVERY, COMBO_WINDOW_MS, COMBO_BONUS } from './config.js';
import { createBossState, bossMovesLeft, onBossMove, tickBossTimer, onBossUndo } from './boss.js';
import { createRelayState } from './relay.js';
import { migrate, carCoin, levelModels, garageValue, buyTowRope, grantTowRope } from './meta.js';
import { packLevelState, unpackLevelState } from './level-save.js';
import { computeLayout, slotPos, laneAt, movePath, ropePaths, roadY, carrierMetrics, carrierStopX, boardPath, carrierPos, samplePath, turnDir, getTheme, setSpriteReadyCallback, drawLot, drawLane, drawCar, drawBarrier, drawCoin, drawTutorialHand, tutorialTipPos, drawCarrier, drawTowTruck, drawTowRope, drawRelayTransition, drawHintArrow, preload } from './render.js';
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
  relay: null, relayTransition: null, ropeMode: false,
  moving: [], departing: [], carriers: [], reserved: new Set(), done: new Set(),
  hint: null, plan: null, planIdx: 0, planKey: '', shake: null, floaters: [], sparks: [], coinFlights: [], landings: [], combo: { count: 0, until: 0 }, levelCoins: 0, barrierLift: null, busy: 0, dirty: true,
  cursor: -1, // видимая клавиатурная полоса (индекс L.lanes), -1 — курсор скрыт
};

setSpriteReadyCallback(() => { S.dirty = true; });
const currentTheme = () => getTheme(save?.level || 1, { boss: S.boss, relay: S.relay });

// BUG-11: busy — точное число активных машин, а не число ходов/групп.
// Это исключает утечки при параллельных ходах в одну полосу и при нескольких автовозах.
function syncBusy() { S.busy = S.moving.length + S.departing.length; }

let levelWorker = null, workerRequest = null, solveRequest = null, workerRequestId = 0, workerError = null;
let preparedLevel = 0, preparedState = null, preparedRelayStages = null;
let hintPending = false, bossLastTick = null, lastTimerPersistSec = -1, loseShown = false, stageLoading = false;
let winTimer = null, loseTimer = null;
const isTransitioning = () => Boolean(S.relayTransition || stageLoading);

function failLevelWorker(worker, error) {
  if (worker !== levelWorker) return;
  worker.terminate();
  levelWorker = null;
  workerRequest = null;
  workerError = String(error || 'Level worker failed');
  if (solveRequest) {
    const req = solveRequest;
    solveRequest = null;
    req.resolve(req.mode === 'hint' ? solveHint(req.st, { limit: req.limit, maxMoves: req.maxMoves }) : solve(req.st, req.limit));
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
      if (data.error) {
        workerError = String(data.error);
        req.resolve(req.mode === 'hint' ? solveHint(req.st, { limit: req.limit, maxMoves: req.maxMoves }) : solve(req.st, req.limit));
        return;
      }
      workerError = null;
      req.resolve(data.plan ?? null);
      return;
    }
    const request = workerRequest;
    if (!request || data.id !== request.id || data.type !== 'generate' || data.level !== request.level) return;
    workerRequest = null;
    if (data.error) { workerError = String(data.error); return; }
    preparedLevel = request.level; preparedState = data.st; preparedRelayStages = data.relayStages || null;
    workerError = null;
  };
  worker.onerror = (e) => {
    e.preventDefault();
    failLevelWorker(worker, e.message);
  };
  worker.onmessageerror = () => failLevelWorker(worker, 'Level worker message could not be deserialized');
  return worker;
}

function solveAsync(st, limit = 200000, opts = {}) {
  const snap = cloneState(st);
  const mode = opts.mode || 'solve';
  const maxMoves = Number.isFinite(opts.maxMoves) ? opts.maxMoves : Infinity;
  const syncSolve = () => (mode === 'hint' ? solveHint(snap, { limit, maxMoves }) : solve(snap, limit));
  if (typeof Worker === 'undefined') return Promise.resolve(syncSolve());
  if (solveRequest) {
    const prev = solveRequest;
    solveRequest = null;
    prev.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const worker = levelWorker || createLevelWorker();
      const id = ++workerRequestId;
      solveRequest = { id, resolve, st: snap, limit, mode, maxMoves };
      worker.postMessage({ id, type: 'solve', st: snap, limit, mode, ...(Number.isFinite(maxMoves) ? { maxMoves } : {}) });
    } catch (error) {
      solveRequest = null;
      if (levelWorker) failLevelWorker(levelWorker, error);
      else { workerError = String(error); resolve(syncSolve()); }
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
function ropeInfo() {
  const visible = Boolean(S.st && hasBroken(S.st));
  return {
    visible,
    active: S.ropeMode,
    count: typeof save?.ropes === 'number' ? save.ropes : 0,
    disabled: !visible || S.won || Boolean(S.boss?.failed) || rewardedPending || hintPending || isTransitioning(),
  };
}
export const game = {
  get save() { return save; }, persist, pendingCoins: () => S.levelCoins, busy: () => S.busy > 0,
  rewardedPending: () => rewardedPending, hintPending: () => hintPending, boss: () => S.boss,
  relay: () => S.relay, transitioning: isTransitioning,
  finishing: () => Boolean(S.won || loseShown || S.boss?.failed || (S.st && isSolved(S.st)) || platform.isAdActive()),
  ropeInfo, runRewarded,
};

function isBossTimerRunning() {
  return S.boss?.type === 'time' && S.boss.started && !S.won && !S.boss.failed
    && !isSolved(S.st) && !document.hidden && !platform.isAdActive()
    && !rewardedPending && !hintPending && !isTransitioning() && !ui.isOpen();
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
  clearTimeout(winTimer); winTimer = null;
  clearTimeout(loseTimer); loseTimer = null;
  stageLoading = true;
  ui.refresh();
  try {
    const restored = fresh ? null : unpackLevelState(save.current, save.level);
    if (save.current && !restored) save.current = null;
    const p = levelParams(save.level);
    const usePrepared = !restored && preparedLevel === save.level && preparedState;
    const prepared = usePrepared ? preparedState : null;
    const preparedRelay = usePrepared ? preparedRelayStages : null;
    // Restart текущего уровня не должен выбрасывать заранее готовый следующий.
    if (usePrepared) { preparedLevel = 0; preparedState = null; preparedRelayStages = null; }
    if (p.relayStages >= 2) {
      if (restored?.relay) {
        S.relay = restored.relay;
        S.st = restored.st;
        S.models = restored.models;
        S.extraUsed = restored.extraUsed;
      } else {
        S.relay = createRelayState(save.level, save, preparedRelay);
        S.st = cloneState(S.relay.stages[0].st);
        S.models = S.relay.stages[0].models.map((m) => m.slice());
        S.extraUsed = false;
      }
    } else {
      S.relay = null;
      S.st = restored ? restored.st : prepared || generateLevel(save.level);
      S.models = restored ? restored.models : levelModels(save, save.level, S.st.tubes);
      S.extraUsed = restored ? restored.extraUsed : false;
    }
    const st = S.st;
    S.history = restored ? restored.history : [];
    S.selected = -1; S.won = false; S.hint = null; S.plan = null; S.planIdx = 0; S.planKey = ''; S.ropeMode = false; S.relayTransition = null;
    S.boss = restored ? restored.boss : createBossState(save.level);
    S.moving = []; S.departing = []; S.carriers = []; S.reserved.clear(); S.done = restored ? restored.done : new Set();
    S.cursor = -1;
    S.floaters = []; S.sparks = []; S.coinFlights = []; S.landings = []; S.combo = { count: 0, until: 0 };
    document.body.dataset.theme = currentTheme().id;
    S.levelCoins = restored ? restored.levelCoins : 0;
    S.barrierLift = null; S.busy = 0;
    hintPending = false; bossLastTick = null; loseShown = false;
    lastTimerPersistSec = S.boss?.type === 'time' ? Math.floor(S.boss.leftMs / 5000) : -1;
    const pairs = [];
    st.tubes.forEach((tb, i) => tb.forEach((c, j) => pairs.push([S.models[i][j], c])));
    if (S.relay) {
      S.relay.stages.forEach((stage) => stage.st.tubes.forEach((tb, i) => tb.forEach((c, j) => pairs.push([stage.models[i][j], c]))));
    }
    await preload(pairs);
    stageLoading = false;
    layout();
    ui.hideWin(); ui.hideLose(); ui.closeRopeModal(false); ui.refresh(); ui.refreshBoss(S.boss); ui.refreshRelay(S.relay); ui.refreshRope(ropeInfo());
    if (save.level === 12 && st.hidden.some((h) => h > 0)) ui.toast(t('introHidden'), 4000, 'intro');
    if (save.level === 26 && st.frozen >= 0) ui.toast(t('introFrozen'), 4000, 'intro');
    if (!restored && save.level === 10 && S.boss?.type === 'time') ui.toast(t('introBossTime'), 4200, 'intro');
    if (!restored && save.level === 20 && S.boss?.type === 'moves') ui.toast(t('introBossMoves'), 4200, 'intro');
    if (!restored && save.level === 18 && S.relay) ui.toast(t('introRelay'), 4200, 'intro');
    if (!restored && save.level === 22 && hasBroken(st)) ui.toast(t('introBroken'), 4200, 'intro');
    if (S.boss?.failed) {
      lose(S.boss.type);
    } else {
      platform.gameplayStart();
      if (restored) {
        const pending = st.tubes.map((tb, i) => isComplete(tb) && !S.done.has(i) ? i : -1).filter((i) => i >= 0);
        pending.forEach((lane) => depart(lane, { comboAllowed: false }));
        if (!pending.length && isSolved(st) && st.tubes.every((tb, i) => !tb.length || S.done.has(i))) {
          if (S.relay && S.relay.stageIndex < S.relay.totalStages - 1) advanceRelayStage();
          else win();
        }
      } else persistLevel();
    }
    prepareLevel(save.level + 1);
    S.dirty = true;
  } finally {
    stageLoading = false;
  }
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

const hintMaxMoves = () => (S.boss?.type === 'moves' ? bossMovesLeft(S.boss) : Infinity);

function hasValidCachedMove(maxMoves = Infinity) {
  if (!S.plan || S.planIdx >= S.plan.length || S.planKey !== exactPlanKey(S.st)) return false;
  if (S.plan.length - S.planIdx > maxMoves) return false;
  const mv = S.plan[S.planIdx];
  return Array.isArray(mv) && mv.length === 2 && canPour(S.st, mv[0], mv[1]);
}

// Следующий ход по сохранённому плану решения (иначе DFS может водить по кругу)
function nextMove() {
  const maxMoves = hintMaxMoves();
  if (!hasValidCachedMove(maxMoves)) {
    const keyBefore = exactPlanKey(S.st);
    const plan = solveHint(S.st, { limit: 200000, maxMoves });
    if (plan && plan.length && canPour(S.st, plan[0][0], plan[0][1])) {
      S.plan = plan; S.planIdx = 0; S.planKey = keyBefore;
    } else {
      S.plan = null; S.planIdx = 0; S.planKey = '';
      return null;
    }
  }
  return S.plan[S.planIdx];
}

async function nextMoveAsync() {
  const maxMoves = hintMaxMoves();
  if (!hasValidCachedMove(maxMoves)) {
    const keyBefore = exactPlanKey(S.st);
    const plan = await solveAsync(S.st, 200000, { mode: 'hint', maxMoves });
    if (exactPlanKey(S.st) !== keyBefore) return null;
    if (plan && plan.length && canPour(S.st, plan[0][0], plan[0][1])) {
      S.plan = plan; S.planIdx = 0; S.planKey = keyBefore;
    } else {
      S.plan = null; S.planIdx = 0; S.planKey = '';
      return null;
    }
  }
  return S.plan[S.planIdx];
}

const snapshot = (ropeSpent = false) => ({
  st: cloneState(S.st),
  models: S.models.map((m) => m.slice()),
  done: new Set(S.done),
  coins: S.levelCoins,
  combo: { ...S.combo },
  movesUsed: S.boss?.type === 'moves' ? S.boss.used : 0,
  ropeSpent: !!ropeSpent,
});

// ---------- ввод ----------
function onPointer(e) {
  if (S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning() || !L || ui.isOpen()) return;
  const b = cv.getBoundingClientRect();
  tapLane(laneAt(L, e.clientX - b.left, e.clientY - b.top));
}

// ---------- ввод с клавиатуры ----------
// Как и pointer, допускает следующий ход во время анимации (BUG-11).
const KEY_DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function keyboardActive() {
  return !!L && !!S.st && !S.won && !S.boss?.failed && !rewardedPending && !hintPending && !isTransitioning() && !ui.isOpen()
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
  if (S.won || S.boss?.failed || hintPending || isTransitioning()) return;
  S.dirty = true;
  const st = S.st, sel = S.selected;
  if (S.ropeMode) {
    S.hint = null;
    if (i < 0) { S.ropeMode = false; S.selected = -1; ui.refresh(); return; }
    if (isLocked(st, i)) {
      shake(i); sfx.horn();
      ui.toast(t('barrier', { n: st.freezeNeed - completedCount(st) }));
      S.selected = -1; return;
    }
    if (sel < 0) {
      if (isTopBroken(st, i) && !isComplete(st.tubes[i])) {
        S.selected = i; sfx.tap(); ui.toast(t('ropePickTractor'));
      } else {
        shake(i); sfx.horn(); ui.toast(t('ropePickBroken'));
      }
      return;
    }
    if (i === sel) { S.selected = -1; return; }
    if (canTowWithRope(st, sel, i)) { moveWithRope(sel, i); return; }
    if (canPour(st, sel, i)) {
      S.ropeMode = false; ui.refresh();
      ui.toast(t('ropeNotNeeded'));
      move(sel, i); return;
    }
    if (isTopBroken(st, i) && !isComplete(st.tubes[i])) {
      S.selected = i; sfx.tap(); ui.toast(t('ropePickTractor')); return;
    }
    shake(i); sfx.horn(); ui.toast(t('ropePickTractor'));
    return;
  }
  const keepHint = (lane) => {
    if (!S.hint) return;
    if (lane === S.hint.a || (sel === S.hint.a && lane === S.hint.b)) {
      S.hint.until = Math.max(S.hint.until, performance.now() + 4500);
    } else {
      S.hint = null;
    }
  };
  if (i < 0) { S.selected = -1; S.hint = null; return; }
  if (isLocked(st, i)) {
    shake(i); sfx.horn();
    ui.toast(t('barrier', { n: st.freezeNeed - completedCount(st) }));
    S.selected = -1; S.hint = null; return;
  }
  const selectable = st.tubes[i].length && !isComplete(st.tubes[i]);
  if (sel < 0) {
    if (selectable) {
      keepHint(i);
      S.selected = i; sfx.tap();
      if (isTopBroken(st, i) && save.level === 22) ui.toast(t('brokenCarHint'));
    } else {
      S.hint = null;
    }
    return;
  }
  if (i === sel) { S.selected = -1; keepHint(i); return; }
  if (canPour(st, sel, i)) { move(sel, i); return; }
  if (selectable) { keepHint(i); S.selected = i; sfx.tap(); return; }
  shake(i); sfx.horn(); S.selected = -1; S.hint = null;
}

function shake(i) { S.shake = { i, t0: performance.now() }; }

const STAGGER = 130;
function move(a, b) {
  S.history.push(snapshot());
  S.selected = -1;
  S.hint = null;
  const prevKey = exactPlanKey(S.st);
  const followsPlan = Boolean(S.plan && S.planKey === prevKey && S.plan[S.planIdx]?.[0] === a && S.plan[S.planIdx]?.[1] === b);
  const st = S.st, n = pourAmount(st, a, b);
  const isTow = isTopBroken(st, a);
  const lenA = st.tubes[a].length, lenB = st.tubes[b].length;
  const now = performance.now(), speed = L.cw * 0.028 * FAST; // пикселей в мс
  let readyAt = now;
  for (const x of S.moving) {
    if ((x.lane === a && x.slot >= lenA - n) || (x.rope && x.rope.tractorLane === a && x.rope.tractorSlot >= lenA - n)) {
      readyAt = Math.max(readyAt, x.t0 + x.dur);
    }
  }
  for (let k = 0; k < n; k++) {
    const srcSlot = lenA - 1 - k;
    const path = movePath(L, a, srcSlot, b, lenB + k);
    const baseDur = Math.max(380 / FAST, Math.min(800, path.total / speed));
    const dur = isTow ? Math.max(520 / FAST, Math.min(960, baseDur * 1.35)) : baseDur;
    S.moving.push({
      path, t0: readyAt + (k * STAGGER) / FAST, dur,
      color: st.tubes[a][srcSlot], model: S.models[a][srcSlot],
      fromLane: a, fromSlot: srcSlot,
      lane: b, slot: lenB + k, tow: isTow, broken: isTow,
    });
    S.reserved.add(`${b}:${lenB + k}`);
  }
  pour(st, a, b);
  if (followsPlan) { S.planIdx++; S.planKey = exactPlanKey(st); }
  else { S.plan = null; S.planIdx = 0; S.planKey = ''; }
  for (let k = 0; k < n; k++) S.models[b].push(S.models[a].pop());
  onBossMove(S.boss, isSolved(st));
  if (S.boss?.failed) platform.gameplayStop();
  ui.refreshBoss(S.boss);
  syncBusy();
  if (isTow) sfx.tow(); else sfx.engine();
  persistLevel(); // логическое состояние уже изменилось; движение машин при загрузке не восстанавливается
}

// Буксировка сломанной машины тросом (G-07): тягач из b выезжает к a и возвращается с a на своё место.
function moveWithRope(a, b) {
  if (S.busy || S.won || S.boss?.failed || isTransitioning()) return;
  if ((save.ropes || 0) <= 0 || !canTowWithRope(S.st, a, b)) return;
  S.history.push(snapshot(true));
  save.ropes = Math.max(0, save.ropes - 1);
  S.selected = -1; S.ropeMode = false; S.hint = null; S.plan = null; S.planIdx = 0; S.planKey = '';
  const st = S.st, lenA = st.tubes[a].length, lenB = st.tubes[b].length;
  const { cargoPath, outPath, backPath } = ropePaths(L, a, lenA - 1, b, lenB);
  const now = performance.now(), speed = L.cw * 0.026 * FAST;
  const dur = Math.max(760 / FAST, Math.min(1300 / FAST, (outPath.total + backPath.total) / speed));
  S.moving.push({
    path: cargoPath, t0: now, dur,
    color: st.tubes[a][lenA - 1], model: S.models[a][lenA - 1],
    lane: b, slot: lenB, broken: true,
    rope: {
      tractorLane: b, tractorSlot: lenB - 1,
      tractorModel: S.models[b][lenB - 1], tractorColor: st.tubes[b][lenB - 1],
      outPath, backPath,
    },
  });
  S.reserved.add(`${b}:${lenB}`);
  S.reserved.add(`${b}:${lenB - 1}`);
  pourWithRope(st, a, b);
  S.models[b].push(S.models[a].pop());
  onBossMove(S.boss, isSolved(st));
  if (S.boss?.failed) platform.gameplayStop();
  ui.refreshBoss(S.boss);
  syncBusy();
  sfx.rope();
  persistLevel();
}

function onMoveFinished(lane) {
  const st = S.st;
  if (isComplete(st.tubes[lane]) && !S.done.has(lane)) depart(lane);
}

function spawnCoinFlights(x0, y0, count, t0) {
  if (!L) return;
  const coinsEl = $('coins');
  let tx = L.W - 60, ty = 12;
  if (coinsEl && cv) {
    const cr = coinsEl.getBoundingClientRect();
    const cvr = cv.getBoundingClientRect();
    if (cr.width > 0) {
      tx = cr.left + cr.width * 0.35 - cvr.left;
      ty = cr.top + cr.height * 0.5 - cvr.top;
    }
  }
  const n = Math.max(3, Math.min(7, count));
  for (let k = 0; k < n; k++) {
    const spreadX = (k - (n - 1) / 2) * L.cw * 0.28;
    const cx = (x0 + tx) / 2 + spreadX - L.cw * 0.35;
    const cy = Math.min(y0, ty) - L.cw * (0.9 + (k % 3) * 0.35);
    S.coinFlights.push({
      x0: x0 + spreadX * 0.35,
      y0,
      cx,
      cy,
      tx,
      ty,
      t0: t0 + (k * 55) / FAST,
      dur: (500 + k * 30) / FAST,
    });
  }
}

function depart(lane, { comboAllowed = true } = {}) {
  const before = completedCount(S.st) - 1; // до этого ряда
  const prevDone = S.done.size;
  S.done.add(lane);
  const coins = S.models[lane].reduce((a, id) => a + carCoin(id, save.garage[id] || 1), 0);
  S.levelCoins += coins;
  const ln = L.lanes[lane], dir = ln.cx < L.W / 2 ? 1 : -1;
  const tStart = performance.now();
  const stopX = carrierStopX(L, lane, dir);
  const { len } = carrierMetrics(L);
  let delay = 0;
  for (const c of S.carriers) {
    if (c.dir === dir && Math.abs(c.stopX - stopX) < len * 0.9 && tStart < c.tLeave) {
      delay = Math.max(delay, Math.min(320 / FAST, c.tLeave - tStart));
    }
  }
  const t0 = tStart + delay;
  const tStop = t0 + 240 / FAST;
  const carStart = t0 + 140 / FAST;
  const speed = L.cw * 0.036 * FAST;
  const items = [];
  let maxBoardEnd = carStart;
  for (let k = 0; k < CAP; k++) {
    const j = CAP - 1 - k;
    const { path, slot } = boardPath(L, lane, j, dir, stopX, k);
    const dur = Math.max(260 / FAST, Math.min(460 / FAST, path.total / speed));
    const carT0 = carStart + (k * 95) / FAST;
    if (carT0 + dur > maxBoardEnd) maxBoardEnd = carT0 + dur;
    items.push({ deckSlot: k, slot, path, t0: carT0, dur, color: S.st.tubes[lane][j], model: S.models[lane][j], boarded: false });
  }
  const tLeave = maxBoardEnd + 70 / FAST;
  const tEnd = tLeave + 480 / FAST;
  const carrier = { lane, dir, t0, tStop, tLeave, tEnd, stopX, cargo: [], flashUntil: 0, greeted: new Set() };
  S.carriers.push(carrier);
  for (const item of items) S.departing.push({ ...item, carrier });
  syncBusy();
  S.floaters.push({ coins, x: ln.cx, y: (ln.y0 + ln.y1) / 2, t0: performance.now() });
  spawnCoinFlights(ln.cx, (ln.y0 + ln.y1) / 2, Math.min(6, Math.max(4, Math.round(coins / 2))), performance.now() + 140 / FAST);
  let bonus = 0;
  if (comboAllowed && prevDone >= 1 && tStart <= S.combo.until) {
    S.combo.count = Math.min(5, S.combo.count + 1);
    S.combo.until = tStart + COMBO_WINDOW_MS / FAST;
    bonus = COMBO_BONUS(S.combo.count);
    S.levelCoins += bonus;
    for (const c of S.carriers) c.flashUntil = Math.max(c.flashUntil || 0, tStart + 950 / FAST);
    setTimeout(() => sfx.combo(S.combo.count), 220 / FAST);
    S.floaters.push({
      text: t('combo', { n: S.combo.count, coins: bonus }),
      coins: bonus, combo: true, x: L.W / 2, y: L.aisleY - L.cw * 0.75, t0: tStart + 180 / FAST,
    });
    spawnCoinFlights(L.W / 2, L.aisleY - L.cw * 0.75, 3, tStart + 220 / FAST);
  } else if (comboAllowed) {
    S.combo.count = 1;
    S.combo.until = tStart + COMBO_WINDOW_MS / FAST;
  }
  const earnedDelta = coins + bonus;
  for (const h of S.history) {
    if (isComplete(h.st.tubes[lane]) && !h.done.has(lane)) {
      h.done.add(lane);
      h.coins += earnedDelta;
      if (comboAllowed) h.combo = { ...S.combo };
    }
  }
  setTimeout(sfx.complete, 120);
  setTimeout(sfx.coin, 450);
  const st = S.st;
  if (st.frozen >= 0 && before < st.freezeNeed && completedCount(st) >= st.freezeNeed) {
    S.barrierLift = performance.now() + 300;
    setTimeout(sfx.barrier, 300);
  }
  persistLevel();
}

function advanceRelayStage() {
  if (!S.relay || S.relay.stageIndex >= S.relay.totalStages - 1) return;
  const fromStage = S.relay.stageIndex;
  if (!S.relay.completedStages.includes(fromStage)) S.relay.completedStages.push(fromStage);
  const toStage = fromStage + 1;
  S.relay.stageIndex = toStage;
  S.relay.checkpointCoins = S.levelCoins;
  const nextStage = S.relay.stages[toStage];
  S.st = cloneState(nextStage.st);
  S.models = nextStage.models.map((m) => m.slice());
  S.history = []; S.done = new Set(); S.extraUsed = Boolean(S.relay.stageExtraUsed[toStage]);
  S.selected = -1; S.hint = null; S.plan = null; S.planIdx = 0; S.planKey = ''; S.ropeMode = false;
  S.barrierLift = null; S.floaters = []; S.sparks = []; S.coinFlights = []; S.landings = []; S.combo = { count: 0, until: 0 };
  S.relayTransition = { fromStage, toStage, totalStages: S.relay.totalStages, t0: performance.now(), dur: 760 / FAST };
  document.body.dataset.theme = currentTheme().id;
  layout();
  persistLevel();
  sfx.relay();
  ui.refresh(); ui.refreshRelay(S.relay); ui.refreshRope(ropeInfo());
}

function afterAnimations() {
  if (S.busy) return;
  if (isSolved(S.st) && S.st.tubes.every((tb, i) => !tb.length || S.done.has(i))) {
    if (S.relay && S.relay.stageIndex < S.relay.totalStages - 1) advanceRelayStage();
    else win();
  }
  else if (S.boss?.failed) lose(S.boss.type);
  else if (!listMoves(S.st).length) ui.toast(t('noMoves'));
}

function win() {
  if (S.won || loseShown) return;
  S.won = true; S.ropeMode = false;
  ui.refresh();
  bossLastTick = null;
  platform.gameplayStop();
  persistLevel();
  sfx.win();
  const bossBonus = S.boss ? BOSS_BONUS(save.level) : 0;
  const relayBonus = S.relay ? RELAY_BONUS(save.level, S.relay.totalStages) : 0;
  const total = S.levelCoins + LEVEL_BONUS(save.level) + bossBonus + relayBonus;
  clearTimeout(winTimer);
  winTimer = setTimeout(() => {
    winTimer = null;
    if (S.won) ui.showWin(total, bossBonus || relayBonus, bossBonus ? 'bossBonus' : 'relayBonus');
  }, 500);
}

function lose(reason) {
  if (S.won || loseShown) return;
  loseShown = true; S.ropeMode = false;
  ui.refresh();
  bossLastTick = null;
  S.selected = -1; S.hint = null; S.dirty = true;
  platform.gameplayStop();
  sfx.lose();
  persistLevel();
  ui.refreshBoss(S.boss);
  clearTimeout(loseTimer);
  loseTimer = setTimeout(() => {
    loseTimer = null;
    if (!S.won && loseShown) ui.showLose(reason);
  }, 350);
}

// вызывается из ui: начислить награду и перейти дальше
export async function finishLevel(total) {
  const finishedLevel = save.level;
  save.coins += total;
  save.level++; save.stats.levels++;
  save.current = null;
  let ropeGift = false;
  if (levelParams(finishedLevel).rest && finishedLevel >= 25 && (save.ropes || 0) < 3) {
    ropeGift = grantTowRope(save, 1, 3) > 0;
  }
  const firstWin = !save.tutorial;
  save.tutorial = true;
  persist();
  if (firstWin) { await ui.openGift(); }
  else if (save.level > 3 && save.level % INTERSTITIAL_EVERY === 0) await platform.showInterstitial();
  await startLevel();
  if (ropeGift) ui.toast(t('ropeFreeGift'), 3200);
}

// ---------- кнопки уровня ----------
function activateRopeMode() {
  const st = S.st;
  const brokenLanes = [];
  let hasPair = false;
  for (let a = 0; a < st.tubes.length; a++) {
    if (isLocked(st, a) || isComplete(st.tubes[a]) || !isTopBroken(st, a)) continue;
    brokenLanes.push(a);
    for (let b = 0; b < st.tubes.length; b++) {
      if (canTowWithRope(st, a, b)) { hasPair = true; break; }
    }
  }
  if (!hasPair) {
    S.ropeMode = false;
    ui.toast(t('ropeNoTarget'));
    ui.refresh();
    return false;
  }
  S.ropeMode = true; S.hint = null; S.dirty = true;
  if (S.selected >= 0 && brokenLanes.includes(S.selected)) {
    ui.toast(t('ropePickTractor'));
  } else if (brokenLanes.length === 1) {
    S.selected = brokenLanes[0];
    ui.toast(t('ropePickTractor'));
  } else {
    S.selected = -1;
    ui.toast(t('ropePickBroken'));
  }
  sfx.tap();
  ui.refresh();
  return true;
}

export const actions = {
  undo() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning() || !S.history.length) return;
    const h = S.history.pop();
    S.st = h.st; S.models = h.models; S.done = h.done; S.levelCoins = h.coins;
    S.combo = h.combo ? { ...h.combo } : { count: 0, until: 0 };
    S.sparks = []; S.coinFlights = []; S.landings = []; S.ropeMode = false;
    if (h.ropeSpent) save.ropes = Math.min(MAX_ROPES, (save.ropes || 0) + 1);
    onBossUndo(S.boss, h.movesUsed ?? 0);
    S.selected = -1; S.hint = null; S.barrierLift = null; S.plan = null; S.planIdx = 0; S.planKey = '';
    layout();
    const pending = S.st.tubes.map((tb, i) => (isComplete(tb) && !S.done.has(i) ? i : -1)).filter((i) => i >= 0);
    if (pending.length) pending.forEach((lane) => depart(lane, { comboAllowed: false }));
    else persistLevel();
  },
  restart() { if (!S.busy && !rewardedPending && !hintPending && !isTransitioning() && !platform.isAdActive()) startLevel(true); },
  restartStage() {
    if (S.busy || rewardedPending || hintPending || isTransitioning() || !S.relay) return;
    const idx = S.relay.stageIndex;
    const base = S.relay.stages[idx];
    S.st = cloneState(base.st);
    S.models = base.models.map((m) => m.slice());
    S.history = []; S.done = new Set(); S.extraUsed = false; S.relay.stageExtraUsed[idx] = false;
    S.levelCoins = S.relay.checkpointCoins;
    S.selected = -1; S.hint = null; S.plan = null; S.planIdx = 0; S.planKey = ''; S.ropeMode = false;
    S.barrierLift = null; S.floaters = []; S.sparks = []; S.coinFlights = []; S.landings = []; S.combo = { count: 0, until: 0 };
    sfx.tap();
    layout(); persistLevel(); ui.refreshRelay(S.relay);
  },
  async hint() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning() || ui.isOpen()) return;
    hintPending = true; S.ropeMode = false; ui.refresh();
    let solvedMove = null;
    try {
      solvedMove = await nextMoveAsync();
    } finally {
      hintPending = false; ui.refresh();
    }
    if (S.busy || S.won || S.boss?.failed || rewardedPending || isTransitioning() || ui.isOpen()) return;
    if (!solvedMove || !canPour(S.st, solvedMove[0], solvedMove[1])) return ui.toast(t('noHint'));
    await runRewarded(async () => {
      if (S.busy || S.won || S.boss?.failed || isTransitioning() || ui.isOpen()) return;
      const mv = await nextMoveAsync();
      if (!mv || !canPour(S.st, mv[0], mv[1])) return ui.toast(t('noHint'));
      S.hint = { a: mv[0], b: mv[1], until: performance.now() + 6500 };
      S.selected = -1; S.dirty = true;
    });
  },
  async extraLane() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning() || ui.isOpen()) return;
    if (S.extraUsed) return ui.toast(t('laneUsed'));
    await runRewarded(() => {
      if (S.busy || S.won || S.boss?.failed || isTransitioning() || ui.isOpen()) return;
      if (S.extraUsed) return ui.toast(t('laneUsed'));
      S.extraUsed = true;
      if (S.relay) S.relay.stageExtraUsed[S.relay.stageIndex] = true;
      S.st.tubes.push([]); S.st.hidden.push(0); S.models.push([]);
      if (S.st.broken) S.st.broken.push([]);
      S.plan = null; S.planIdx = 0; S.planKey = '';
      S.history = []; // структура изменилась — старые снимки не подходят
      layout(); persistLevel();
    });
  },
  toggleRope() {
    if (S.busy || S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning() || !S.st || !hasBroken(S.st)) return;
    if (S.ropeMode) {
      S.ropeMode = false;
      S.selected = -1;
      S.dirty = true;
      sfx.tap();
      ui.refresh();
      if ((save.ropes || 0) > 0) return;
    }
    if ((save.ropes || 0) <= 0) {
      sfx.tap();
      ui.openRopeModal();
      return;
    }
    activateRopeMode();
  },
  buyRopeCoins() {
    if (S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning()) return;
    if (!buyTowRope(save)) {
      ui.toast(t('notEnough'));
      ui.refreshRopeModal();
      return;
    }
    sfx.coin();
    persistLevel();
    ui.closeRopeModal(false);
    ui.refresh();
    if (hasBroken(S.st) && !S.busy) activateRopeMode();
  },
  async buyRopeAd() {
    if (S.won || S.boss?.failed || rewardedPending || hintPending || isTransitioning()) return;
    if ((save.ropes || 0) >= MAX_ROPES) return;
    await runRewarded(() => {
      if (S.won || S.boss?.failed || !S.st) return;
      grantTowRope(save, 1, MAX_ROPES);
      sfx.coin();
      persistLevel();
      ui.closeRopeModal(false);
      ui.refresh();
      if (hasBroken(S.st) && !S.busy) activateRopeMode();
    });
  },
  canUndo: () => S.history.length > 0 && !S.won && !S.boss?.failed && !rewardedPending && !hintPending && !isTransitioning(),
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
  if (!L || stageLoading) return;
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
  const brokenOnBoard = Array.isArray(S.st?.broken) && S.st.broken.some(
    (row, i) => !S.done.has(i) && Array.isArray(row) && row.some((brk, j) => brk && j >= (S.st.hidden?.[i] || 0)),
  );
  const animating = S.moving.length || S.departing.length || S.carriers.length || S.floaters.length || S.sparks.length || S.coinFlights.length || S.landings.length || S.shake || S.hint || S.barrierLift || S.relayTransition || brokenOnBoard || (!save.tutorial && save.level === 1);
  if (!animating && !S.dirty) return;
  S.dirty = false;
  const st = S.st;
  const theme = currentTheme();
  const cursorOn = document.activeElement === cv;
  g.clearRect(0, 0, L.W, L.H);
  drawLot(g, L, theme);

  S.landings = S.landings.filter((l) => now - l.t0 < 380);

  let hintOn = Boolean(S.hint && now < S.hint.until);
  if (hintOn && !canPour(S.st, S.hint.a, S.hint.b)) { S.hint = null; hintOn = false; }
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
    const ropeTarget = Boolean(S.ropeMode && S.selected >= 0 && canTowWithRope(st, S.selected, i));
    const hintRole = hintOn && Math.sin(now / 140) > -0.35
      ? (i === S.hint.a && S.selected !== S.hint.a ? 'from' : i === S.hint.b ? 'to' : false)
      : false;
    drawLane(g, L, i, { done: S.done.has(i), selected: S.selected === i, hint: hintRole, shake: sh, cursor: cursorOn && S.cursor === i, ropeTarget, theme });
    if (S.done.has(i)) continue;
    const tb = st.tubes[i], run = S.selected === i ? Math.min(tb.length, movableRun(st, i)) : 0;
    for (let j = 0; j < tb.length; j++) {
      if (S.reserved.has(`${i}:${j}`)) continue;
      const p = slotPos(L, i, j);
      const isLifted = !!(run && j >= tb.length - run);
      const lifted = isLifted ? L.cw * 0.18 * (L.lanes[i].exitUp ? -1 : 1) : 0;
      const hidden = j < st.hidden[i];
      const landing = S.landings.find((l) => l.lane === i && l.slot === j);
      let bounce = 0, brake = false;
      if (landing && !hidden) {
        const dt = now - landing.t0;
        if (dt >= 0 && dt < 240) bounce = Math.sin((dt / 240) * Math.PI * 2) * 0.045 * (1 - dt / 240);
        brake = dt >= 0 && dt < 340;
      }
      drawCar(
        g, L, dpr, S.models[i][j], hidden ? -1 : tb[j], p.x + sh, p.y + lifted,
        hidden ? 0 : p.h, 1, isLifted ? 0.55 : 0, isBrokenAt(st, i, j) && !hidden, now,
        { headlights: isLifted, night: theme.isNight, brake, bounce },
      );
    }
  }
  for (let i = 0; i < st.tubes.length; i++) {
    if (i !== st.frozen) continue;
    const locked = isLocked(st, i);
    if (locked || (S.barrierLift && lift < 1)) drawBarrier(g, L, i, { need: Math.max(0, st.freezeNeed - completedCount(st)), lift: locked ? 0 : lift }, S.shake && S.shake.i === i ? shakeX : 0);
  }
  if (S.barrierLift && lift >= 1) S.barrierLift = null;

  // 1. обновление состояния погрузки/отъезда и встречного разъезда автовозов
  let departedAny = false;
  for (let k = S.departing.length - 1; k >= 0; k--) {
    const m = S.departing[k];
    if (!m.boarded && now >= m.t0 + m.dur) {
      m.boarded = true;
      if (m.carrier) m.carrier.cargo.push({ deckSlot: m.deckSlot, model: m.model, color: m.color });
    }
    if (m.carrier && now >= m.carrier.tEnd) {
      S.departing.splice(k, 1);
      departedAny = true;
    }
  }
  if (departedAny) {
    syncBusy();
    S.dirty = true;
    afterAnimations();
  }
  S.carriers = S.carriers.filter((c) => now <= c.tEnd || S.departing.some((m) => m.carrier === c));

  // встречный разъезд на 2-полосной дороге: вспышка фар и золотые искры без столкновения
  for (let a = 0; a < S.carriers.length; a++) {
    const c1 = S.carriers[a], p1 = carrierPos(L, c1, now);
    if (!p1) continue;
    for (let b = a + 1; b < S.carriers.length; b++) {
      const c2 = S.carriers[b];
      if (c1.dir === c2.dir || c1.greeted.has(c2)) continue;
      const p2 = carrierPos(L, c2, now);
      if (!p2 || Math.abs(p1.cx - p2.cx) >= L.cl * 1.1) continue;
      c1.greeted.add(c2); c2.greeted.add(c1);
      c1.flashUntil = Math.max(c1.flashUntil || 0, now + 650 / FAST);
      c2.flashUntil = Math.max(c2.flashUntil || 0, now + 650 / FAST);
      const mx = (p1.cx + p2.cx) / 2, my = L.aisleY;
      for (let s = 0; s < 10; s++) {
        const ang = (s / 10) * Math.PI * 2 + (s % 2) * 0.2;
        const spd = L.cw * (0.45 + (s % 3) * 0.2);
        S.sparks.push({ x: mx, y: my, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, r: Math.max(2, L.cw * 0.06), t0: now, dur: 460 / FAST });
      }
    }
  }

  // 2. машины, ждущие очереди выезда на погрузку (под автовозом ещё на парковке)
  const r = L.cw * 0.9;
  for (const m of S.departing) {
    if (now >= m.t0 || m.boarded) continue;
    const p = samplePath(m.path, 0, r);
    drawCar(g, L, dpr, m.model, m.color, p.x, p.y, p.h, 1, 0, false, now, { headlights: true, night: theme.isNight });
  }

  // 3. перестраивающиеся машины между полосами (S.moving), включая эвакуатор (G-06) и буксирный трос (G-07)
  for (let k = S.moving.length - 1; k >= 0; k--) {
    const m = S.moving[k], e = (now - m.t0) / m.dur;
    if (e < 0) {
      const incomingToSource = m.fromLane !== undefined && S.moving.some(
        (x) => x !== m && now < x.t0 + x.dur && (
          (x.lane === m.fromLane && x.slot === m.fromSlot)
          || (x.rope && x.rope.tractorLane === m.fromLane && x.rope.tractorSlot === m.fromSlot)
        ),
      );
      if (!incomingToSource) {
        const p = samplePath(m.path, 0, r);
        drawCar(g, L, dpr, m.model, m.color, p.x, p.y, p.h, 1, 0, Boolean(m.broken), now, { headlights: !m.broken, night: theme.isNight });
      }
      if (m.rope) {
        const tp = samplePath(m.rope.outPath, 0, r);
        drawCar(g, L, dpr, m.rope.tractorModel, m.rope.tractorColor, tp.x, tp.y, tp.h, 1, 0, false, now, { headlights: true, night: theme.isNight });
      }
      continue;
    }
    if (e >= 1) {
      S.moving.splice(k, 1);
      const stillReserved = (ln, sl) => S.moving.some(
        (x) => (x.lane === ln && x.slot === sl) || (x.rope && x.rope.tractorLane === ln && x.rope.tractorSlot === sl),
      );
      if (!stillReserved(m.lane, m.slot)) S.reserved.delete(`${m.lane}:${m.slot}`);
      S.landings.push({ lane: m.lane, slot: m.slot, t0: now });
      if (m.rope) {
        if (!stillReserved(m.rope.tractorLane, m.rope.tractorSlot)) {
          S.reserved.delete(`${m.rope.tractorLane}:${m.rope.tractorSlot}`);
        }
        S.landings.push({ lane: m.rope.tractorLane, slot: m.rope.tractorSlot, t0: now });
      }
      if (!S.moving.some((x) => x.lane === m.lane)) onMoveFinished(m.lane);
      syncBusy();
      S.dirty = true;
      afterAnimations();
      continue;
    }
    if (m.rope) {
      const SPLIT = 0.38;
      if (e < SPLIT) {
        const u = ease(e / SPLIT);
        const sOut = u * m.rope.outPath.total;
        const tp = samplePath(m.rope.outPath, sOut, r);
        const cp = samplePath(m.path, 0, r);
        drawCar(g, L, dpr, m.model, m.color, cp.x, cp.y, cp.h, 1, 0, true, now, { headlights: false, night: theme.isNight });
        if (u > 0.72) drawTowRope(g, tp.x, tp.y, cp.x, cp.y, L, now);
        drawCar(g, L, dpr, m.rope.tractorModel, m.rope.tractorColor, tp.x, tp.y, tp.h, 1, 0.7, false, now, {
          headlights: true, turn: turnDir(m.rope.outPath, sOut, r), brake: false, night: theme.isNight,
        });
      } else {
        const u = ease((e - SPLIT) / (1 - SPLIT));
        const sBack = u * m.rope.backPath.total;
        const tp = samplePath(m.rope.backPath, sBack, r);
        const cp = samplePath(m.path, u * m.path.total, r);
        drawCar(g, L, dpr, m.model, m.color, cp.x, cp.y, cp.h, 1, 0.55, true, now, {
          headlights: false, brake: e > 0.84, night: theme.isNight,
        });
        drawTowRope(g, tp.x, tp.y, cp.x, cp.y, L, now);
        drawCar(g, L, dpr, m.rope.tractorModel, m.rope.tractorColor, tp.x, tp.y, tp.h, 1, 0.75, false, now, {
          headlights: true, turn: turnDir(m.rope.backPath, sBack, r), brake: e > 0.84, night: theme.isNight,
        });
      }
    } else if (m.tow) {
      const s = ease(e) * m.path.total;
      const cp = samplePath(m.path, s, r);
      const tp = samplePath(m.path, Math.min(m.path.total, s + L.cl * 0.92), r);
      drawCar(g, L, dpr, m.model, m.color, cp.x, cp.y, cp.h, 1, 0.55, true, now, {
        headlights: false, turn: 0, brake: e > 0.84, night: theme.isNight,
      });
      drawTowRope(g, tp.x, tp.y, cp.x, cp.y, L, now);
      drawTowTruck(g, L, tp.x, tp.y, tp.h, now);
    } else {
      const s = ease(e) * m.path.total;
      const p = samplePath(m.path, s, r);
      drawCar(g, L, dpr, m.model, m.color, p.x, p.y, p.h, 1, 0.75, false, now, {
        headlights: !m.broken, turn: m.broken ? 0 : turnDir(m.path, s, r), brake: e > 0.84, night: theme.isNight,
      });
    }
  }

  // 4. многослойные автовозы с погруженными машинами (верхняя полоса сначала, нижняя поверх)
  const orderedCarriers = S.carriers.slice().sort((a, b) => roadY(L, a.dir) - roadY(L, b.dir));
  for (const c of orderedCarriers) drawCarrier(g, L, c, now, dpr);

  // 5. машины в процессе заезда на платформу автовоза (поверх рампы, со сжатием к масштабу слота)
  for (const m of S.departing) {
    if (now < m.t0 || m.boarded) continue;
    const e = Math.max(0, Math.min(1, (now - m.t0) / m.dur));
    const p = samplePath(m.path, ease(e) * m.path.total, r);
    const blend = e > 0.55 ? (e - 0.55) / 0.45 : 0;
    const scale = 1 + (m.slot.scale - 1) * blend;
    const lift = 0.55 + (m.slot.lift - 0.55) * blend;
    drawCar(g, L, dpr, m.model, m.color, p.x, p.y, p.h, scale, lift, false, now, { headlights: true, night: theme.isNight });
  }

  // 6. золотые искры встречного разъезда
  S.sparks = S.sparks.filter((sp) => {
    const e = (now - sp.t0) / sp.dur;
    if (e >= 1) return false;
    const px = sp.x + sp.vx * e, py = sp.y + sp.vy * e;
    g.save();
    g.globalAlpha = 1 - e;
    g.fillStyle = e < 0.4 ? '#fff6b8' : '#ffd166';
    g.beginPath(); g.arc(px, py, sp.r * (1 - e * 0.5), 0, Math.PI * 2); g.fill();
    g.restore();
    return true;
  });

  // всплывающие монеты и комбо: аккуратно центрированы рядом с нарисованной монетой (без emoji)
  g.textAlign = 'left'; g.textBaseline = 'middle';
  S.floaters = S.floaters.filter((f) => {
    const e = (now - f.t0) / (f.combo ? 1450 : 1200);
    if (e < 0) return true;
    if (e >= 1) return false;
    g.font = `800 ${Math.max(f.combo ? 18 : 16, L.cw * (f.combo ? 0.5 : 0.45))}px system-ui, sans-serif`;
    const y = f.y - e * L.cw * 1.5;
    const text = f.text !== undefined ? f.text : `+${f.coins ?? 0}`;
    const icon = f.text === undefined || f.combo;
    const rCoin = icon ? Math.max(7, L.cw * 0.3) : 0, gap = icon ? L.cw * 0.1 : 0;
    const w = g.measureText(text).width;
    const x = f.x - (w + gap + rCoin * 2) / 2; // вся группа по центру точки появления
    g.save();
    g.globalAlpha = 1 - e * e;
    if (f.combo) {
      g.shadowColor = 'rgba(255, 209, 102, 0.85)';
      g.shadowBlur = 10;
    }
    g.fillStyle = f.combo ? '#fff1a8' : '#ffd166'; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 4;
    g.strokeText(text, x, y);
    g.fillText(text, x, y);
    g.shadowBlur = 0;
    if (icon) drawCoin(g, x + w + gap + rCoin, y, rCoin);
    g.restore();
    return true;
  });
  g.textAlign = 'center';

  // монеты, летящие в счётчик #coins HUD
  S.coinFlights = S.coinFlights.filter((cf) => {
    const e = (now - cf.t0) / cf.dur;
    if (e < 0) return true;
    if (e >= 1) {
      ui.pulseCoins?.();
      return false;
    }
    const t = ease(e);
    const u = 1 - t;
    const px = u * u * cf.x0 + 2 * u * t * cf.cx + t * t * cf.tx;
    const py = u * u * cf.y0 + 2 * u * t * cf.cy + t * t * cf.ty;
    const rCoin = Math.max(5.5, L.cw * (0.26 - 0.08 * t));
    g.save();
    g.globalAlpha = e > 0.85 ? Math.max(0, (1 - e) / 0.15) : 1;
    drawCoin(g, px, py, rCoin);
    g.restore();
    return true;
  });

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

  // направленная стрелка подсказки (от золотого источника a к изумрудной цели b)
  if (hintOn && S.hint && canPour(st, S.hint.a, S.hint.b)) {
    drawHintArrow(g, L, st, S.hint.a, S.hint.b, now);
  }

  // кольцевой переход между площадками эстафеты (G-04)
  if (S.relayTransition) {
    const rt = S.relayTransition;
    const p = (now - rt.t0) / rt.dur;
    if (p >= 1) {
      S.relayTransition = null;
      S.dirty = true;
      ui.refresh();
    } else {
      drawRelayTransition(
        g, L, Math.max(0, p), rt.fromStage, rt.toStage, rt.totalStages,
        t('relayTransition', { n: rt.toStage + 1, total: rt.totalStages }),
      );
    }
  }
}

// ---------- автоигра для видео и e2e-тестов (только локально: ?autoplay=N) ----------
async function autoplay(levels) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let l = 0; l < levels; l++) {
    while (!S.won) {
      await wait(250 / FAST);
      if (S.busy || isTransitioning()) continue;
      const m = nextMove();
      if (!m) { console.error('autoplay: no solution'); return; }
      tapLane(m[0]); await wait(200 / FAST); tapLane(m[1]);
      while (S.busy || isTransitioning()) await wait(60);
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
  if (DEV) window.__dbg = { S, get L() { return L; }, get save() { return save; }, worker: workerSnapshot, prepareLevel, solveAsync, isTransitioning };
  if (DEV && params.get('autoplay')) autoplay(Number(params.get('autoplay')));
})();
