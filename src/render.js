// Геометрия парковки, пути движения машин, спрайты и рисование. Без игрового состояния.
import { svgFor, TARP_SVG } from './cars.js';
import { COLORS } from './config.js';
import { CAP } from './logic.js';
import { topSpriteURL, recolorRedPaintCanvas } from './assets.js';

export const svgURL = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

// ---------- спрайты: AI-спрайты + перекраска, SVG -> растр нужного размера ----------
const images = new Map();
let sprites = new Map(), spriteSize = '';
const loading = new Map(); // одно ожидание на картинку, даже если она встречается много раз

const baseTopImages = new Map();
const baseTopLoading = new Map();
let spriteReadyCb = null;

export function setSpriteReadyCallback(fn) {
  spriteReadyCb = fn;
}

function loadBaseTop(model) {
  if (!baseTopImages.has(model)) {
    const img = new Image();
    baseTopLoading.set(model, new Promise((resolve) => {
      img.onload = () => {
        if (img.naturalWidth > 0) spriteReadyCb?.();
        resolve();
      };
      img.onerror = () => resolve();
    }));
    img.src = topSpriteURL(model);
    baseTopImages.set(model, img);
  }
  return baseTopImages.get(model);
}

function image(model, color) {
  const key = color < 0 ? 'tarp' : `${model}|${color}`;
  if (!images.has(key)) {
    const img = new Image();
    loading.set(key, new Promise((r) => {
      img.onload = () => {
        if (img.naturalWidth > 0) spriteReadyCb?.();
        r();
      };
      img.onerror = () => r();
    }));
    img.src = svgURL(color < 0 ? TARP_SVG : svgFor(model, COLORS[color]));
    images.set(key, img);
  }
  return images.get(key);
}

export function preload(pairs) {
  pairs.push(['', -1]);
  return Promise.all(pairs.map(([m, c]) => {
    if (c >= 0 && topSpriteURL(m)) {
      loadBaseTop(m);
      return baseTopLoading.get(m);
    }
    image(m, c);
    return loading.get(c < 0 ? 'tarp' : `${m}|${c}`);
  }));
}

export function sprite(model, color, w, h, dpr) {
  const sz = `${w.toFixed(1)}x${h.toFixed(1)}@${dpr}`;
  if (sz !== spriteSize) { sprites = new Map(); spriteSize = sz; }
  const key = color < 0 ? 'tarp' : `${model}|${color}`;
  let c = sprites.get(key);
  if (c) return c;
  if (color >= 0 && topSpriteURL(model)) {
    const baseImg = loadBaseTop(model);
    if (baseImg.complete && baseImg.naturalWidth > 0) {
      c = recolorRedPaintCanvas(baseImg, COLORS[color], Math.ceil(w * dpr), Math.ceil(h * dpr));
      sprites.set(key, c);
      return c;
    }
    const img = image(model, color);
    if (!img.complete || !img.naturalWidth) return null;
    const tmp = document.createElement('canvas');
    tmp.width = Math.ceil(w * dpr); tmp.height = Math.ceil(h * dpr);
    tmp.getContext('2d').drawImage(img, 0, 0, tmp.width, tmp.height);
    return tmp;
  }
  const img = image(model, color);
  if (!img.complete || !img.naturalWidth) return null;
  c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  sprites.set(key, c);
  return c;
}

// ---------- раскладка ----------
// 1 ряд: проезд сверху, полосы открываются вверх.
// 2 ряда: проезд посередине, верхний ряд открывается вниз, нижний — вверх.
export function computeLayout(n, W, H) {
  let best = null;
  for (const rows of [1, 2]) {
    if (rows === 2 && n < 4) continue;
    const perRow = Math.ceil(n / rows);
    const byW = (W * 0.96) / (perRow * 1.3 + (perRow - 1) * 0.22);
    const byH = (H * 0.96) / (rows === 1 ? 11.6 : 20.2);
    const cw = Math.min(58, byW, byH);
    if (!best || cw > best.cw + 0.5) best = { rows, perRow, cw };
  }
  const { rows, perRow, cw } = best;
  const cl = cw * 2, lw = cw * 1.3, gap = cw * 0.22, slot = cl * 1.04, pad = cw * 0.15;
  const ll = CAP * slot + pad * 2, ah = cl * 1.45, laneOff = cw * 0.62;
  const totalH = rows === 1 ? ah + ll : ll * 2 + ah;
  const top = (H - totalH) / 2;
  const aisleY = rows === 1 ? top + ah / 2 : top + ll + ah / 2;
  const lanes = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / perRow), c = i % perRow;
    const inRow = r < rows - 1 ? perRow : n - perRow * (rows - 1);
    const rowW = inRow * lw + (inRow - 1) * gap;
    const cx = (W - rowW) / 2 + c * (lw + gap) + lw / 2;
    const exitUp = rows === 1 || r === 1;
    const y0 = rows === 1 ? top + ah : r === 0 ? top : top + ll + ah;
    lanes.push({ cx, y0, y1: y0 + ll, exitUp });
  }
  const xs = lanes.map((l) => l.cx);
  return { rows, cw, cl, lw, gap, slot, pad, ll, ah, laneOff, aisleY, lanes, W, H, top, totalH,
    left: Math.min(...xs) - lw / 2 - gap, right: Math.max(...xs) + lw / 2 + gap };
}

export const roadY = (L, dir) => L.aisleY + (dir >= 0 ? 1 : -1) * (L.laneOff ?? L.cw * 0.62);

export function slotPos(L, lane, j) {
  const ln = L.lanes[lane];
  if (ln.exitUp) return { x: ln.cx, y: ln.y1 - L.pad - (j + 0.5) * L.slot, h: 0 };
  return { x: ln.cx, y: ln.y0 + L.pad + (j + 0.5) * L.slot, h: Math.PI };
}

// ---------- обучающая рука: целевая точка кончика пальца (BUG-10) ----------
// Чистая функция без canvas — для тестов. move = [источник, назначение], selected — выбранная полоса.
// Фаза 1 (источник ещё не выбран): верхняя доступная машина исходной полосы.
// Фаза 2 (источник выбран): первый свободный слот полосы назначения.
// Возвращает { x, y, angle, dx, dy, lane } или null:
// (x,y) — точка кончика пальца (центр целевого слота), angle — поворот руки (0 = палец вверх),
// (dx,dy) — единичный вектор направления пальца (для bob-анимации вдоль пальца).
export function tutorialTipPos(L, st, selected, move) {
  if (!move) return null;
  const [a, b] = move;
  const phase2 = selected === a;
  const lane = phase2 ? b : a;
  const j = phase2 ? st.tubes[lane].length : st.tubes[lane].length - 1;
  if (j < 0 || j >= CAP) return null;
  const p = slotPos(L, lane, j);
  // корпус руки тянется к нижнему центру экрана, кончик остаётся на цели
  const bodyAngle = Math.atan2(L.H - p.y, L.W / 2 - p.x);
  return {
    x: p.x, y: p.y, lane,
    angle: bodyAngle - Math.PI / 2, // локально корпус руки направлен в +y
    dx: -Math.cos(bodyAngle), dy: -Math.sin(bodyAngle), // направление пальца: от корпуса к цели
  };
}

export function laneAt(L, px, py) {
  for (let i = 0; i < L.lanes.length; i++) {
    const ln = L.lanes[i];
    if (Math.abs(px - ln.cx) <= (L.lw + L.gap) / 2 && py >= ln.y0 - L.cw * 0.3 && py <= ln.y1 + L.cw * 0.3) return i;
  }
  return -1;
}

// ---------- пути ----------
function polyPath(pts, hs) {
  const segs = []; let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1) continue;
    segs.push({ a, b, len, s0: total, h: hs[i] });
    total += len;
  }
  return { segs, total };
}

// из полосы a (место ja) в полосу b (место jb): выезд передом, по правосторонней полосе, въезд задом
export function movePath(L, a, ja, b, jb) {
  const P0 = slotPos(L, a, ja), P3 = slotPos(L, b, jb);
  const h1 = L.lanes[a].exitUp ? 0 : Math.PI;
  const dir = P3.x >= P0.x ? 1 : -1;
  const ry = roadY(L, dir);
  const h2 = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
  return polyPath([P0, { x: P0.x, y: ry }, { x: P3.x, y: ry }, P3], [h1, h2, P3.h]);
}

// уезжает за край экрана (резервный путь без погрузки)
export function exitPath(L, lane, j, dir) {
  const P0 = slotPos(L, lane, j);
  const h1 = L.lanes[lane].exitUp ? 0 : Math.PI;
  const ry = roadY(L, dir);
  const end = dir > 0 ? L.W + L.cl : -L.cl;
  return polyPath([P0, { x: P0.x, y: ry }, { x: end, y: ry }], [h1, dir > 0 ? Math.PI / 2 : -Math.PI / 2]);
}

// пути буксировки тросом G-07: тягач выезжает со своего места к полосе a и возвращается, утягивая сломанную машину в b:jb
export function ropePaths(L, a, ja, b, jb) {
  const cargoPath = movePath(L, a, ja, b, jb);
  const Pbroken = slotPos(L, a, ja);
  const Ptractor = slotPos(L, b, jb - 1);
  const dirToA = Pbroken.x >= Ptractor.x ? 1 : -1;
  const dirBack = -dirToA;
  const ryOut = roadY(L, dirToA);
  const ryBack = roadY(L, dirBack);
  const hOutLane = L.lanes[b].exitUp ? 0 : Math.PI;
  const hRoadOut = dirToA > 0 ? Math.PI / 2 : -Math.PI / 2;
  const hRoadBack = dirBack > 0 ? Math.PI / 2 : -Math.PI / 2;
  const outPath = polyPath(
    [Ptractor, { x: Ptractor.x, y: ryOut }, { x: Pbroken.x, y: ryOut }],
    [hOutLane, hRoadOut],
  );
  const backPath = polyPath(
    [{ x: Pbroken.x, y: ryOut }, { x: Pbroken.x, y: ryBack }, { x: Ptractor.x, y: ryBack }, Ptractor],
    [ryBack >= ryOut ? Math.PI : 0, hRoadBack, Ptractor.h],
  );
  return { cargoPath, outPath, backPath };
}

// геометрия автовоза и его 4 посадочных слотов (единый источник для погрузки и отрисовки)
export function carrierMetrics(L) {
  const len = L.cl * 2.75, w = L.cw * 1.06;
  const deckX = -len * 0.5, deckW = len * 0.72;
  const slots = [
    { lx: deckX + deckW * 0.74, ly: L.cw * 0.03, scale: 0.78, lift: 0.12 },
    { lx: deckX + deckW * 0.26, ly: L.cw * 0.03, scale: 0.78, lift: 0.12 },
    { lx: deckX + deckW * 0.69, ly: -L.cw * 0.11, scale: 0.83, lift: 0.65 },
    { lx: deckX + deckW * 0.21, ly: -L.cw * 0.11, scale: 0.83, lift: 0.65 },
  ];
  return { len, w, deckX, deckW, slots };
}

export function carrierStopX(L, lane, dir) {
  const { len } = carrierMetrics(L);
  const d = dir >= 0 ? 1 : -1;
  return L.lanes[lane].cx + d * len * 0.38;
}

export function boardPath(L, lane, j, dir, stopX, slotIdx) {
  const P0 = slotPos(L, lane, j);
  const cy = roadY(L, dir);
  const d = dir >= 0 ? 1 : -1;
  const slot = carrierMetrics(L).slots[slotIdx];
  const P1 = { x: P0.x, y: cy };
  const P2 = { x: stopX + d * slot.lx, y: cy + slot.ly };
  const path = polyPath([P0, P1, P2], [L.lanes[lane].exitUp ? 0 : Math.PI, d > 0 ? Math.PI / 2 : -Math.PI / 2]);
  return { path, slot };
}

const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInQuad = (t) => t * t;

export function carrierPos(L, carrier, now) {
  const d = (carrier.dir ?? 1) >= 0 ? 1 : -1;
  const { len } = carrierMetrics(L);
  const xStart = d > 0 ? -len * 0.65 : L.W + len * 0.65;
  const xEnd = d > 0 ? L.W + len * 0.65 : -len * 0.65;
  const cy = roadY(L, d);
  const { t0 = 0, tEnd = 1 } = carrier;
  if (tEnd <= t0) return null;
  if (carrier.tStop !== undefined && carrier.tLeave !== undefined && carrier.stopX !== undefined) {
    if (now < t0 || now > tEnd) return null;
    if (now < carrier.tStop) {
      const u = Math.max(0, Math.min(1, (now - t0) / Math.max(1, carrier.tStop - t0)));
      return { cx: xStart + (carrier.stopX - xStart) * easeOutCubic(u), cy, d, phase: 'approach' };
    }
    if (now < carrier.tLeave) {
      return { cx: carrier.stopX, cy, d, phase: 'loading' };
    }
    const u = Math.max(0, Math.min(1, (now - carrier.tLeave) / Math.max(1, tEnd - carrier.tLeave)));
    return { cx: carrier.stopX + (xEnd - carrier.stopX) * easeInQuad(u), cy, d, phase: 'depart' };
  }
  const u = (now - t0) / (tEnd - t0);
  if (u < 0 || u > 1) return null;
  return { cx: xStart + (xEnd - xStart) * u, cy, d, phase: 'depart' };
}

const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; };
const smooth = (t) => t * t * (3 - 2 * t);

export function samplePath(path, s, r) {
  const { segs, total } = path;
  s = Math.max(0, Math.min(total, s));
  let k = segs.findIndex((g) => s <= g.s0 + g.len);
  if (k < 0) k = segs.length - 1;
  const g = segs[k], u = (s - g.s0) / g.len;
  const x = g.a.x + (g.b.x - g.a.x) * u, y = g.a.y + (g.b.y - g.a.y) * u;
  let h = g.h;
  for (let c = 1; c < segs.length; c++) {
    const sc = segs[c].s0, rr = Math.min(r, segs[c - 1].len / 2, segs[c].len / 2);
    if (Math.abs(s - sc) < rr) h = lerpAngle(segs[c - 1].h, segs[c].h, smooth((s - sc + rr) / (2 * rr)));
  }
  return { x, y, h };
}

export function turnDir(path, s, r) {
  const segs = path?.segs;
  if (!segs || segs.length < 2) return 0;
  const threshold = Math.max(r * 1.4, 24);
  for (let c = 1; c < segs.length; c++) {
    if (Math.abs(s - segs[c].s0) <= threshold) {
      const diff = ((segs[c].h - segs[c - 1].h + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      if (diff > 0.25) return 1;
      if (diff < -0.25) return -1;
    }
  }
  return 0;
}

// ---------- темы биомов и времени суток ----------
const THEMES = {
  day: {
    id: 'day',
    isNight: false,
    pitKerbs: false,
    headlightBoost: 0,
    lotTop: '#444b55',
    lotMid: '#383d46',
    lotBot: '#2a2f37',
    curbBottom: '#1f232a',
    rimTop: 'rgba(255, 255, 255, 0.34)',
    roadDark: '#232830',
    dashColor: 'rgba(255, 214, 10, 0.65)',
    laneTop: '#353a42',
    laneMid: '#454b54',
    laneBot: '#4e5560',
    laneDoneTop: '#31493d',
    laneDoneMid: '#3f5a4c',
    laneDoneBot: '#486858',
    apronColor: '#5c6672',
    bushColors: ['#2d6a4f', '#40916c', '#52b788'],
    lampGlow: null,
    treeAlpha: 0.92,
  },
  sunset: {
    id: 'sunset',
    isNight: true,
    pitKerbs: false,
    headlightBoost: 0.6,
    lotTop: '#493f4b',
    lotMid: '#3b323e',
    lotBot: '#2c2530',
    curbBottom: '#211a24',
    rimTop: 'rgba(255, 205, 148, 0.34)',
    roadDark: '#241e28',
    dashColor: 'rgba(255, 198, 74, 0.72)',
    laneTop: '#382f3b',
    laneMid: '#483d4b',
    laneBot: '#534756',
    laneDoneTop: '#34493f',
    laneDoneMid: '#415b4f',
    laneDoneBot: '#4b695b',
    apronColor: '#5b4e5a',
    bushColors: ['#345e3d', '#497a4b', '#699958'],
    lampGlow: 'rgba(255, 196, 110, 0.24)',
    treeAlpha: 0.9,
  },
  night: {
    id: 'night',
    isNight: true,
    pitKerbs: false,
    headlightBoost: 1,
    lotTop: '#333b48',
    lotMid: '#282f3a',
    lotBot: '#1d222b',
    curbBottom: '#13171e',
    rimTop: 'rgba(180, 210, 255, 0.28)',
    roadDark: '#171b22',
    dashColor: 'rgba(255, 214, 10, 0.65)',
    laneTop: '#2a313c',
    laneMid: '#37404e',
    laneBot: '#404a5a',
    laneDoneTop: '#244038',
    laneDoneMid: '#2f5247',
    laneDoneBot: '#386154',
    apronColor: '#3a4350',
    bushColors: ['#1e4d3b', '#2a664f', '#387d61'],
    lampGlow: 'rgba(255, 214, 130, 0.36)',
    treeAlpha: 0.85,
  },
  pitstop: {
    id: 'pitstop',
    isNight: true,
    pitKerbs: true,
    headlightBoost: 0.9,
    lotTop: '#373d48',
    lotMid: '#2b303a',
    lotBot: '#20242c',
    curbBottom: '#15181f',
    rimTop: 'rgba(235, 242, 255, 0.32)',
    roadDark: '#191d24',
    dashColor: 'rgba(255, 214, 10, 0.72)',
    laneTop: '#2c323c',
    laneMid: '#39404d',
    laneBot: '#434b5a',
    laneDoneTop: '#28453b',
    laneDoneMid: '#34574b',
    laneDoneBot: '#3d6658',
    apronColor: '#434a57',
    bushColors: ['#245542', '#316e56', '#418a6c'],
    lampGlow: 'rgba(255, 214, 130, 0.34)',
    treeAlpha: 0.88,
  },
};

export function getTheme(level, opts = {}) {
  if (opts?.boss || opts?.relay) return THEMES.pitstop;
  const slot = Math.floor((((level || 1) - 1) % 12) / 4);
  if (slot === 1) return THEMES.sunset;
  if (slot === 2) return THEMES.night;
  return THEMES.day;
}

// ---------- рисование ----------
export function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

let asphaltCanvas = null;
let asphaltPattern = null;
let asphaltPatternCtx = null;

function getAsphaltPattern(g) {
  if (typeof document === 'undefined' || !g?.createPattern) return null;
  if (!asphaltCanvas) {
    asphaltCanvas = document.createElement('canvas');
    asphaltCanvas.width = 128;
    asphaltCanvas.height = 128;
    const ac = asphaltCanvas.getContext('2d');
    let seed = 0x51a7f391;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 680; i++) {
      const sx = rand() * 128;
      const sy = rand() * 128;
      const sz = rand() < 0.72 ? 1 : 1.6;
      const light = rand() < 0.45;
      const a = (0.12 + rand() * 0.28).toFixed(2);
      ac.fillStyle = light ? `rgba(255, 255, 255, ${a})` : `rgba(0, 0, 0, ${a})`;
      ac.fillRect(sx, sy, sz, sz);
    }
    for (let i = 0; i < 24; i++) {
      const sx = rand() * 128;
      const sy = rand() * 128;
      const len = 8 + rand() * 20;
      ac.fillStyle = rand() < 0.5 ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.08)';
      ac.fillRect(sx, sy, len, 1);
    }
  }
  if (!asphaltPattern || asphaltPatternCtx !== g) {
    asphaltPattern = g.createPattern(asphaltCanvas, 'repeat');
    asphaltPatternCtx = g;
  }
  return asphaltPattern;
}

function drawMarginDecor(g, L, th, x, y, w, h, aw) {
  const sx0 = x - 6, sy0 = y - 6, sx1 = x + w + 6, sy1 = y + h + 6;
  const ry0 = L.aisleY - aw / 2 - 8, ry1 = L.aisleY + aw / 2 + 8;
  const hasClearance = (tx, ty, tr, placed) => {
    if (tx - tr < 4 || tx + tr > L.W - 4 || ty - tr < 4 || ty + tr > L.H - 4) return false;
    if (ty + tr > ry0 && ty - tr < ry1) return false;
    const cx = Math.max(sx0, Math.min(sx1, tx));
    const cy = Math.max(sy0, Math.min(sy1, ty));
    if (Math.hypot(tx - cx, ty - cy) <= tr + 3) return false;
    for (const o of placed) {
      if (Math.hypot(tx - o.x, ty - o.y) <= tr + o.r + 4) return false;
    }
    return true;
  };

  let seed = ((Math.round(L.W) * 73856093) ^ (Math.round(L.H) * 19349663) ^ 0x9e3779b9) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const candidates = [];
  const topSpan = Math.max(0, sy0 - 8);
  const botSpan = Math.max(0, L.H - sy1 - 8);
  const leftSpan = Math.max(0, sx0 - 8);
  const rightSpan = Math.max(0, L.W - sx1 - 8);
  const anchors = [
    [L.cw * 0.65, L.cw * 0.65],
    [L.W - L.cw * 0.65, L.cw * 0.65],
    [L.cw * 0.65, L.H - L.cw * 0.65],
    [L.W - L.cw * 0.65, L.H - L.cw * 0.65],
  ];
  for (const [ax, ay] of anchors) {
    candidates.push([ax + (rand() - 0.5) * L.cw * 0.25, ay + (rand() - 0.5) * L.cw * 0.25, L.cw * (0.34 + rand() * 0.16)]);
  }
  for (let i = 0; i < 18; i++) {
    const tr = L.cw * (0.28 + rand() * 0.24);
    const zone = i % 4;
    let tx = rand() * L.W, ty = rand() * L.H;
    if (zone === 0 && topSpan > tr * 2) ty = tr + 4 + rand() * Math.max(1, topSpan - tr * 2);
    else if (zone === 1 && botSpan > tr * 2) ty = sy1 + tr + 4 + rand() * Math.max(1, botSpan - tr * 2);
    else if (zone === 2 && leftSpan > tr * 2) tx = tr + 4 + rand() * Math.max(1, leftSpan - tr * 2);
    else if (zone === 3 && rightSpan > tr * 2) tx = sx1 + tr + 4 + rand() * Math.max(1, rightSpan - tr * 2);
    candidates.push([tx, ty, tr]);
  }

  const placed = [];
  for (const [tx, ty, tr] of candidates) {
    if (placed.length >= 12) break;
    if (hasClearance(tx, ty, tr, placed)) placed.push({ x: tx, y: ty, r: tr });
  }

  if (!placed.length) return;
  const cols = th.bushColors || ['#2d6a4f', '#40916c', '#52b788'];
  g.save();
  g.globalAlpha = th.treeAlpha ?? 0.9;
  for (let idx = 0; idx < placed.length; idx++) {
    const { x: tx, y: ty, r: tr } = placed[idx];
    g.fillStyle = 'rgba(0, 0, 0, 0.26)';
    g.beginPath(); g.arc(tx + tr * 0.2, ty + tr * 0.24, tr, 0, Math.PI * 2); g.fill();
    g.fillStyle = cols[0];
    g.beginPath(); g.arc(tx, ty, tr, 0, Math.PI * 2); g.fill();
    g.fillStyle = cols[1];
    g.beginPath();
    g.arc(tx - tr * 0.14, ty - tr * 0.14, tr * 0.72, 0, Math.PI * 2);
    g.arc(tx + tr * 0.22, ty + tr * 0.12, tr * 0.56, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = cols[2];
    g.beginPath();
    g.arc(tx - tr * 0.24, ty - tr * 0.24, tr * 0.42, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawEntryKerbs(g, L, th, x, w, aw) {
  const yTop = L.aisleY - aw / 2;
  const kerbW = Math.max(4, L.cw * 0.16);
  const segs = 6;
  const segH = aw / segs;
  for (const bx of [x - kerbW * 1.1, x + w + kerbW * 0.1]) {
    if (th.pitKerbs) {
      for (let s = 0; s < segs; s++) {
        g.fillStyle = s % 2 ? 'rgba(245, 247, 250, 0.78)' : 'rgba(230, 57, 70, 0.84)';
        g.fillRect(bx, yTop + s * segH, kerbW, segH);
      }
    } else {
      g.fillStyle = 'rgba(255, 255, 255, 0.14)';
      for (let s = 0; s < segs; s += 2) {
        g.fillRect(bx, yTop + s * segH + segH * 0.15, kerbW, segH * 0.75);
      }
    }
  }
  if (th.pitKerbs) {
    const stripW = L.cw * 0.75;
    const stripH = Math.max(3, L.cw * 0.085);
    const nBlk = 5;
    for (const sx of [x - stripW * 0.5, x + w - stripW * 0.5]) {
      for (let k = 0; k < nBlk; k++) {
        g.fillStyle = k % 2 ? '#f5f7fa' : '#e63946';
        g.fillRect(sx + (k * stripW) / nBlk, yTop - stripH * 0.5, stripW / nBlk + 0.5, stripH);
        g.fillRect(sx + (k * stripW) / nBlk, yTop + aw - stripH * 0.5, stripW / nBlk + 0.5, stripH);
      }
    }
  }
}

function drawStreetlamps(g, L, th, x, y, w, h, r) {
  const inset = Math.max(4, r * 0.28);
  const corners = [
    [x + inset, y + inset, 1, 1],
    [x + w - inset, y + inset, -1, 1],
    [x + inset, y + h - inset, 1, -1],
    [x + w - inset, y + h - inset, -1, -1],
  ];
  const postR = Math.max(2.5, L.cw * 0.09);
  const poolR = L.cw * 2.45;
  for (const [lx, ly, dx, dy] of corners) {
    if (th.lampGlow) {
      const px = lx + dx * L.cw * 0.35;
      const py = ly + dy * L.cw * 0.35;
      const lg = g.createRadialGradient(px, py, 0, px, py, poolR);
      lg.addColorStop(0, th.lampGlow);
      lg.addColorStop(0.5, 'rgba(255, 214, 130, 0.1)');
      lg.addColorStop(1, 'rgba(255, 214, 130, 0)');
      g.fillStyle = lg;
      g.beginPath(); g.arc(px, py, poolR, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = 'rgba(0, 0, 0, 0.35)';
    g.beginPath(); g.arc(lx + 1.5, ly + 2, postR * 1.15, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#7b8491';
    g.lineWidth = Math.max(1.8, L.cw * 0.055);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(lx, ly);
    g.lineTo(lx + dx * L.cw * 0.16, ly + dy * L.cw * 0.16);
    g.stroke();
    g.fillStyle = '#49505c';
    g.beginPath(); g.arc(lx, ly, postR, 0, Math.PI * 2); g.fill();
    const hx = lx + dx * L.cw * 0.16, hy = ly + dy * L.cw * 0.16;
    g.fillStyle = th.lampGlow ? '#ffe7a3' : '#aeb7c4';
    g.strokeStyle = '#1e222a';
    g.lineWidth = 1.2;
    g.beginPath(); g.arc(hx, hy, postR * 0.85, 0, Math.PI * 2); g.fill(); g.stroke();
  }
}

export function drawLot(g, L, theme = null) {
  const th = theme || getTheme(1);
  const m = L.cw * 0.35;
  const x = L.left - m, y = L.top - m, w = L.right - L.left + 2 * m, h = L.totalH + 2 * m, r = L.cw * 0.5;
  const depth = Math.max(4, L.cw * 0.14);
  const aw = L.ah * 0.88;
  g.save();

  // внешний тротуар вокруг плиты парковки
  rrect(g, x - 6, y - 6, w + 12, h + 12, r + 5);
  g.fillStyle = th.apronColor || '#5c6672';
  g.fill();
  g.strokeStyle = 'rgba(0, 0, 0, 0.24)';
  g.lineWidth = 1.5;
  g.stroke();

  // сквозная проезжая дорога от края до края экрана до рисования плиты
  const roadGrad = g.createLinearGradient(0, L.aisleY - aw / 2, 0, L.aisleY + aw / 2);
  roadGrad.addColorStop(0, th.roadDark);
  roadGrad.addColorStop(0.5, th.lotBot);
  roadGrad.addColorStop(1, th.roadDark);
  g.fillStyle = roadGrad;
  g.fillRect(0, L.aisleY - aw / 2, L.W, aw);
  g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  g.lineWidth = Math.max(1, L.cw * 0.03);
  g.beginPath();
  g.moveTo(0, L.aisleY - aw / 2); g.lineTo(L.W, L.aisleY - aw / 2);
  g.moveTo(0, L.aisleY + aw / 2); g.lineTo(L.W, L.aisleY + aw / 2);
  g.stroke();
  g.strokeStyle = th.dashColor;
  g.lineWidth = Math.max(2, L.cw * 0.06);
  g.setLineDash([L.cw * 0.5, L.cw * 0.4]);
  g.beginPath(); g.moveTo(0, L.aisleY); g.lineTo(L.W, L.aisleY); g.stroke();
  g.setLineDash([]);
  drawEntryKerbs(g, L, th, x, w, aw);

  // деревья и кусты на свободных внешних полях
  drawMarginDecor(g, L, th, x, y, w, h, aw);

  // падающая тень от приподнятой плиты парковки
  rrect(g, x + depth * 0.65, y + depth * 1.15, w, h, r);
  g.fillStyle = 'rgba(0, 0, 0, 0.36)'; g.fill();
  rrect(g, x + depth * 0.3, y + depth * 0.55, w + depth * 0.4, h + depth * 0.6, r + 2);
  g.fillStyle = 'rgba(0, 0, 0, 0.16)'; g.fill();
  // объёмная нижняя кромка бордюра плиты
  rrect(g, x, y + depth * 0.5, w, h, r);
  g.fillStyle = th.curbBottom; g.fill();
  // асфальт с градиентом сверху-слева вниз-вправо
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, th.lotTop); grad.addColorStop(0.5, th.lotMid); grad.addColorStop(1, th.lotBot);
  rrect(g, x, y, w, h, r);
  g.fillStyle = grad; g.fill();
  // внутренняя текстура асфальта и контрастная двухполосная проезжая часть вдоль aisleY
  g.save();
  rrect(g, x, y, w, h, r); g.clip();
  const pat = getAsphaltPattern(g);
  if (pat) {
    g.globalAlpha = 0.16;
    g.fillStyle = pat;
    g.fillRect(x, y, w, h);
    g.globalAlpha = 1;
  }
  const ag = g.createLinearGradient(0, L.aisleY - aw / 2, 0, L.aisleY + aw / 2);
  ag.addColorStop(0, 'rgba(18, 21, 26, 0.42)');
  ag.addColorStop(0.5, 'rgba(24, 28, 35, 0.24)');
  ag.addColorStop(1, 'rgba(18, 21, 26, 0.42)');
  g.fillStyle = ag;
  g.fillRect(x, L.aisleY - aw / 2, w, aw);

  // стрелки-шевроны направления движения (верхняя влево, нижняя вправо)
  const yUp = roadY(L, -1), yDn = roadY(L, 1);
  const chevR = Math.max(4, L.cw * 0.16);
  const stepX = Math.max(L.cw * 1.4, (L.right - L.left) / 4);
  g.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  g.lineWidth = Math.max(1.5, L.cw * 0.045);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  for (let cx = L.left + stepX * 0.5; cx < L.right - L.cw * 0.3; cx += stepX) {
    g.moveTo(cx + chevR * 0.5, yUp - chevR * 0.65);
    g.lineTo(cx - chevR * 0.5, yUp);
    g.lineTo(cx + chevR * 0.5, yUp + chevR * 0.65);
    g.moveTo(cx - chevR * 0.5, yDn - chevR * 0.65);
    g.lineTo(cx + chevR * 0.5, yDn);
    g.lineTo(cx - chevR * 0.5, yDn + chevR * 0.65);
  }
  g.stroke();

  g.strokeStyle = 'rgba(255, 255, 255, 0.16)'; g.lineWidth = Math.max(1, L.cw * 0.03);
  g.beginPath();
  g.moveTo(x, L.aisleY - aw / 2); g.lineTo(x + w, L.aisleY - aw / 2);
  g.moveTo(x, L.aisleY + aw / 2); g.lineTo(x + w, L.aisleY + aw / 2);
  g.stroke();
  // проезд: пунктир посередине
  g.strokeStyle = th.dashColor; g.lineWidth = Math.max(2, L.cw * 0.06);
  g.setLineDash([L.cw * 0.5, L.cw * 0.4]);
  g.beginPath(); g.moveTo(L.left, L.aisleY); g.lineTo(L.right, L.aisleY); g.stroke();
  g.setLineDash([]);
  g.restore();
  // объёмная фаска бордюра: верх-лево светлее, низ-право тень
  const rim = g.createLinearGradient(x, y, x + w, y + h);
  rim.addColorStop(0, th.rimTop);
  rim.addColorStop(0.45, 'rgba(255, 255, 255, 0.08)');
  rim.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  rrect(g, x, y, w, h, r);
  g.strokeStyle = rim; g.lineWidth = Math.max(2, L.cw * 0.06); g.stroke();

  // 4 угловых фонаря по периметру плиты
  drawStreetlamps(g, L, th, x, y, w, h, r);
  g.restore();
}

export function drawLane(g, L, i, { done, selected, hint, shake, cursor = false, ropeTarget = false, theme = null }) {
  const ln = L.lanes[i], x = ln.cx - L.lw / 2 + shake;
  const far = ln.exitUp ? ln.y1 : ln.y0;
  // углублённая ниша парковочного места с вертикальным градиентом
  const bg = g.createLinearGradient(x, ln.y0, x, ln.y1);
  if (done) {
    bg.addColorStop(0, theme?.laneDoneTop || '#31493d');
    bg.addColorStop(0.18, theme?.laneDoneMid || '#3f5a4c');
    bg.addColorStop(1, theme?.laneDoneBot || '#486858');
  } else {
    bg.addColorStop(0, theme?.laneTop || '#353a42');
    bg.addColorStop(0.18, theme?.laneMid || '#454b54');
    bg.addColorStop(1, theme?.laneBot || '#4e5560');
  }
  g.fillStyle = bg;
  g.fillRect(x, ln.y0, L.lw, L.ll);
  // внутренняя тень углубления по верхнему и левому краю
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  g.fillRect(x, ln.y0, L.lw, Math.max(2, L.cw * 0.06));
  g.fillRect(x, ln.y0, Math.max(2, L.cw * 0.05), L.ll);
  // тонкие разметки 4 слотов
  g.strokeStyle = 'rgba(255, 255, 255, 0.16)'; g.lineWidth = Math.max(1, L.cw * 0.025);
  g.beginPath();
  for (let k = 1; k < CAP; k++) {
    const sy = ln.exitUp ? ln.y1 - L.pad - k * L.slot : ln.y0 + L.pad + k * L.slot;
    g.moveTo(x + 2, sy); g.lineTo(x + L.lw * 0.22, sy);
    g.moveTo(x + L.lw * 0.78, sy); g.lineTo(x + L.lw - 2, sy);
  }
  g.stroke();
  // разметка: боковые линии и линия у дальнего края
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = Math.max(1.5, L.cw * 0.05);
  g.beginPath();
  g.moveTo(x, ln.y0); g.lineTo(x, ln.y1); g.moveTo(x + L.lw, ln.y0); g.lineTo(x + L.lw, ln.y1);
  g.moveTo(x, far); g.lineTo(x + L.lw, far);
  g.stroke();
  // 3D-колёсоотбойник (бампер-упор у дальнего края far с тенью и бликом)
  const bw = L.lw * 0.72, bh = Math.max(3.5, L.cw * 0.11);
  const bx = ln.cx + shake - bw / 2;
  const by = ln.exitUp ? far - bh - L.cw * 0.04 : far + L.cw * 0.04;
  rrect(g, bx + 1.5, by + 2, bw, bh, bh * 0.35);
  g.fillStyle = 'rgba(0, 0, 0, 0.38)'; g.fill();
  rrect(g, bx, by, bw, bh, bh * 0.35);
  g.fillStyle = '#8b929c'; g.fill();
  g.fillStyle = '#f4c430';
  g.fillRect(bx + bw * 0.12, by + 0.5, bw * 0.16, bh - 1);
  g.fillRect(bx + bw * 0.72, by + 0.5, bw * 0.16, bh - 1);
  g.fillStyle = 'rgba(255, 255, 255, 0.45)';
  g.fillRect(bx + 2, by + 0.5, bw - 4, Math.max(1, bh * 0.28));
  if (done) {
    // векторная галочка (без системных символов)
    const my = (ln.y0 + ln.y1) / 2;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0, 0, 0, 0.35)'; g.lineWidth = Math.max(2.5, L.cw * 0.15);
    g.beginPath();
    g.moveTo(ln.cx - L.cw * 0.3 + 1, my + L.cw * 0.25 + 1.5);
    g.lineTo(ln.cx + 1, my - L.cw * 0.06 + 1.5);
    g.lineTo(ln.cx + L.cw * 0.3 + 1, my + L.cw * 0.25 + 1.5);
    g.stroke();
    g.strokeStyle = 'rgba(128, 237, 153, 0.9)'; g.lineWidth = Math.max(2, L.cw * 0.12);
    g.beginPath();
    g.moveTo(ln.cx - L.cw * 0.3, my + L.cw * 0.25);
    g.lineTo(ln.cx, my - L.cw * 0.06);
    g.lineTo(ln.cx + L.cw * 0.3, my + L.cw * 0.25);
    g.stroke();
  }
  if (selected || hint) {
    const to = hint === 'to';
    g.save();
    g.shadowColor = to ? 'rgba(74, 222, 128, 0.85)' : 'rgba(255, 224, 102, 0.78)';
    g.shadowBlur = Math.max(8, L.cw * 0.24);
    g.strokeStyle = to ? '#4ade80' : '#ffe066';
    g.lineWidth = Math.max(3, L.cw * 0.1);
    if (to) g.setLineDash([L.cw * 0.34, L.cw * 0.14]);
    rrect(g, x - 2, ln.y0 - 2, L.lw + 4, L.ll + 4, L.cw * 0.15);
    g.stroke();
    g.setLineDash([]);
    g.restore();
  }
  // клавиатурный курсор: видимая контрастная рамка (не влияет на done/selected/hint/shake)
  if (cursor) {
    g.save();
    g.shadowColor = 'rgba(56, 225, 255, 0.65)';
    g.shadowBlur = Math.max(6, L.cw * 0.18);
    g.strokeStyle = '#38e1ff';
    g.lineWidth = Math.max(3, L.cw * 0.1);
    rrect(g, x - 2, ln.y0 - 2, L.lw + 4, L.ll + 4, L.cw * 0.15);
    g.stroke();
    g.restore();
  }
  if (ropeTarget) {
    g.save();
    g.shadowColor = 'rgba(0, 245, 212, 0.72)';
    g.shadowBlur = Math.max(7, L.cw * 0.22);
    g.strokeStyle = '#00f5d4';
    g.lineWidth = Math.max(2.5, L.cw * 0.085);
    g.setLineDash([L.cw * 0.28, L.cw * 0.16]);
    rrect(g, x - 3, ln.y0 - 3, L.lw + 6, L.ll + 6, L.cw * 0.16);
    g.stroke();
    g.setLineDash([]);
    g.restore();
  }
}

// ---------- монета: векторная 2.5D-графика ----------
export function drawCoin(g, x, y, radius) {
  g.save();
  // нижняя боковая кромка для 2.5D-толщины
  g.beginPath();
  g.arc(x + radius * 0.07, y + radius * 0.13, radius, 0, Math.PI * 2);
  g.fillStyle = '#8f6200'; g.fill();
  // лицевой диск с градиентом освещения сверху-слева
  const cg = g.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
  cg.addColorStop(0, '#fff2a8'); cg.addColorStop(0.45, '#ffd166'); cg.addColorStop(1, '#cf8f10');
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fillStyle = cg; g.fill();
  g.lineWidth = Math.max(1, radius * 0.1); g.strokeStyle = '#9e6d04'; g.stroke();
  // углублённая внутренняя фаска
  const ig = g.createLinearGradient(x - radius * 0.7, y - radius * 0.7, x + radius * 0.7, y + radius * 0.7);
  ig.addColorStop(0, '#d49514'); ig.addColorStop(0.5, '#ffd166'); ig.addColorStop(1, '#ffe98f');
  g.beginPath(); g.arc(x, y, radius * 0.72, 0, Math.PI * 2);
  g.fillStyle = ig; g.fill();
  g.lineWidth = Math.max(1, radius * 0.07); g.strokeStyle = '#a67508'; g.stroke();
  // рельефная звезда внутри монеты (тень + золотая грань)
  const starPath = (ox, oy) => {
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const ang = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 ? radius * 0.24 : radius * 0.5;
      const px = x + ox + Math.cos(ang) * rr, py = y + oy + Math.sin(ang) * rr;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
  };
  starPath(radius * 0.04, radius * 0.05);
  g.fillStyle = '#7d5400'; g.fill();
  starPath(0, 0);
  g.fillStyle = '#b87e08'; g.fill();
  // верхне-левый блик обода
  g.beginPath();
  g.arc(x, y, radius * 0.84, Math.PI * 1.05, Math.PI * 1.48);
  g.strokeStyle = 'rgba(255, 255, 255, 0.7)'; g.lineWidth = Math.max(1, radius * 0.09); g.lineCap = 'round';
  g.stroke();
  g.restore();
}

// ---------- обучающая рука: векторная 2.5D указывающая рука (BUG-10) ----------
// (x,y) — точка кончика указательного пальца; angle поворачивает руку (0 = палец вверх, корпус ниже).
// Градиентная 2.5D-прорисовка с тёмной обводкой — читается на машине любого цвета.
export function drawTutorialHand(g, x, y, size, angle = 0) {
  const s = size / 48;
  g.save();
  g.translate(x, y); g.rotate(angle); g.scale(s, s);
  const stroke = '#3a2618';

  const drawBodyPath = () => {
    g.beginPath();
    g.moveTo(-4.2, 4.2);
    g.arc(0, 4.2, 4.2, Math.PI, 0, false);        // округлый кончик указательного пальца (касается (0,0))
    g.lineTo(4.2, 14.5);                           // правый край указательного пальца
    // три аккуратно ступенчатых согнутых пальца справа
    g.bezierCurveTo(6.6, 13.8, 9.2, 14.8, 9.2, 17.5);
    g.bezierCurveTo(11.6, 15.6, 14.2, 16.6, 14.2, 19.8);
    g.bezierCurveTo(16.4, 18.4, 18.2, 19.8, 17.8, 24.4);
    g.bezierCurveTo(17.4, 28.6, 14.5, 31.8, 10.6, 33.2); // плавный переход к запястью справа
    g.lineTo(9.8, 35.2);
    g.lineTo(-9.2, 35.2);
    g.lineTo(-10.0, 32.8);                         // плавный переход к запястью слева
    g.bezierCurveTo(-13.8, 29.8, -16.6, 26.2, -16.2, 22.8);
    g.bezierCurveTo(-15.9, 19.8, -12.6, 19.2, -10.2, 21.6); // естественный большой палец слева
    g.bezierCurveTo(-8.0, 23.8, -5.6, 21.8, -4.4, 18.4);
    g.lineTo(-4.2, 4.2);
    g.closePath();
  };

  // мягкая тень под рукой
  g.save();
  g.translate(2.4, 3.4);
  drawBodyPath();
  g.fillStyle = 'rgba(0, 0, 0, 0.34)';
  g.fill();
  rrect(g, -10.2, 35, 20.6, 8.2, 3.6);
  g.fill();
  g.restore();

  // объёмная кожа (свет сверху-слева)
  const skin = g.createLinearGradient(-15, 2, 17, 36);
  skin.addColorStop(0, '#fff1de');
  skin.addColorStop(0.55, '#ffd7ab');
  skin.addColorStop(1, '#e8b07d');
  drawBodyPath();
  g.fillStyle = skin;
  g.fill();
  g.lineWidth = 2.1; g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = stroke;
  g.stroke();

  // светлый ноготь-блик и левая световая кромка на указательном пальце
  g.fillStyle = 'rgba(255, 255, 255, 0.72)';
  g.beginPath();
  g.ellipse(-0.3, 3.3, 2.3, 1.9, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.45)'; g.lineWidth = 1.1;
  g.beginPath();
  g.moveTo(-2.7, 6.2); g.lineTo(-2.7, 15.4);
  g.stroke();

  // суставная складка указательного пальца и разделение согнутых пальцев
  g.strokeStyle = stroke; g.lineWidth = 1.35;
  g.beginPath(); g.moveTo(-2.4, 11.4); g.lineTo(2.4, 11.4); g.stroke();
  g.beginPath();
  g.moveTo(4.2, 17.5); g.quadraticCurveTo(4.5, 22.8, 3.4, 26.2);
  g.moveTo(9.2, 17.5); g.quadraticCurveTo(9.3, 23.2, 8.2, 26.8);
  g.moveTo(14.2, 19.8); g.quadraticCurveTo(14.1, 24.4, 13.0, 27.4);
  g.stroke();

  // мягкая складка ладони у большого пальца
  g.strokeStyle = 'rgba(130, 74, 38, 0.45)'; g.lineWidth = 1.25;
  g.beginPath();
  g.moveTo(-4.6, 21.8); g.quadraticCurveTo(-2.2, 25.4, -3.4, 29.8);
  g.stroke();

  // манжета запястья с белой каймой
  const cuff = g.createLinearGradient(-10, 35, 10, 43);
  cuff.addColorStop(0, '#60a5fa');
  cuff.addColorStop(0.5, '#3b82f6');
  cuff.addColorStop(1, '#1d4ed8');
  rrect(g, -10.2, 35, 20.6, 8.2, 3.6);
  g.fillStyle = cuff; g.fill();
  g.strokeStyle = stroke; g.lineWidth = 2.0; g.stroke();
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  g.fillRect(-7.8, 36.2, 15.8, 1.7);

  g.restore();
}

// шлагбаум на выезде: locked = { need, lift (0..1) }
export function drawBarrier(g, L, i, { need, lift }, shake) {
  const ln = L.lanes[i];
  const y = ln.exitUp ? ln.y0 + L.cw * 0.12 : ln.y1 - L.cw * 0.12;
  const x0 = ln.cx - L.lw / 2 + shake, w = L.lw, hgt = Math.max(7, L.cw * 0.26);
  // затемнение заблокированной полосы
  g.fillStyle = `rgba(10, 10, 20, ${0.35 * (1 - lift)})`;
  g.fillRect(x0, ln.y0, w, L.ll);
  // динамическая падающая тень перекладины на асфальт (уменьшается при lift 0 -> 1)
  if (lift < 0.98) {
    const sw = w * Math.cos(lift * Math.PI * 0.45);
    const sy = y + 3.5 + lift * hgt * 0.9;
    g.fillStyle = `rgba(0, 0, 0, ${0.36 * (1 - lift)})`;
    g.fillRect(x0 + 2.5, sy - hgt * 0.4, Math.max(2, sw), hgt * (1 - lift * 0.3));
  }
  // ответный упор с противоположной стороны полосы
  rrect(g, x0 + w - hgt * 0.32 + 2, y - hgt * 0.5 + 3, hgt * 0.85, hgt, hgt * 0.25);
  g.fillStyle = 'rgba(0, 0, 0, 0.34)'; g.fill();
  rrect(g, x0 + w - hgt * 0.32, y - hgt * 0.5, hgt * 0.85, hgt, hgt * 0.25);
  g.fillStyle = '#4a515e'; g.fill();
  g.strokeStyle = '#1b1e24'; g.lineWidth = 1.3; g.stroke();
  g.fillStyle = '#ffd166';
  g.fillRect(x0 + w - hgt * 0.12, y - hgt * 0.24, hgt * 0.36, hgt * 0.48);
  // 2.5D-перекладина с красно-белыми полосами и верхним бликом
  g.save();
  g.translate(x0, y);
  g.rotate(-lift * Math.PI * 0.45);
  for (let k = 0; k < 5; k++) {
    g.fillStyle = k % 2 ? '#f5f7fa' : '#e63946';
    g.fillRect((k * w) / 5, -hgt / 2, w / 5 + 0.5, hgt);
  }
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  g.fillRect(0, hgt * 0.16, w, hgt * 0.34);
  g.fillStyle = 'rgba(255, 255, 255, 0.45)';
  g.fillRect(0, -hgt / 2 + 1, w, Math.max(1.5, hgt * 0.26));
  g.strokeStyle = '#222'; g.lineWidth = 1.5; g.strokeRect(0, -hgt / 2, w, hgt);
  g.restore();
  // объёмная тумба-стойка с тенью и маячком
  g.fillStyle = 'rgba(0, 0, 0, 0.38)';
  g.beginPath(); g.arc(x0 + 2.5, y + 3.5, hgt * 0.84, 0, Math.PI * 2); g.fill();
  const pg = g.createLinearGradient(x0 - hgt, y - hgt, x0 + hgt, y + hgt);
  pg.addColorStop(0, '#6a7280'); pg.addColorStop(0.5, '#3b404a'); pg.addColorStop(1, '#1d2026');
  g.fillStyle = pg;
  g.beginPath(); g.arc(x0, y, hgt * 0.82, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#15181d'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = lift > 0.3 ? '#52e088' : '#ff5a36';
  g.beginPath(); g.arc(x0, y, hgt * 0.36, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.72)';
  g.beginPath(); g.arc(x0 - hgt * 0.12, y - hgt * 0.12, hgt * 0.13, 0, Math.PI * 2); g.fill();
  if (lift === 0 && need > 0) {
    const cy = ln.exitUp ? y + L.cw * 0.75 : y - L.cw * 0.75;
    const discR = L.cw * 0.42;
    const lc = ln.cx + shake;
    // объёмный медальон замка с числом требуемых машин
    g.fillStyle = 'rgba(0, 0, 0, 0.38)';
    g.beginPath(); g.arc(lc + 2, cy + 3, discR, 0, Math.PI * 2); g.fill();
    const mg = g.createLinearGradient(lc - discR, cy - discR, lc + discR, cy + discR);
    mg.addColorStop(0, '#ff6370'); mg.addColorStop(0.5, '#e63946'); mg.addColorStop(1, '#a61b26');
    g.fillStyle = mg; g.strokeStyle = '#fff'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(lc, cy, discR, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.arc(lc, cy, discR * 0.82, Math.PI * 1.08, Math.PI * 1.48);
    g.strokeStyle = 'rgba(255, 255, 255, 0.45)'; g.lineWidth = Math.max(1.5, discR * 0.09); g.lineCap = 'round'; g.stroke();
    const lsz = discR, lw = lsz * 0.6, lh = lsz * 0.5, lx = lc - lw / 2, ly = cy - lh / 2;
    g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = Math.max(2, lsz * 0.14);
    g.beginPath(); g.arc(lc, ly + lh * 0.3, lw * 0.45, Math.PI, 0); g.stroke();
    g.beginPath(); rrect(g, lx + 1, ly + 1.5, lw, lh, lsz * 0.12); g.fillStyle = 'rgba(0,0,0,0.22)'; g.fill();
    g.beginPath(); rrect(g, lx, ly, lw, lh, lsz * 0.12); g.fillStyle = '#fff'; g.fill();
    g.fillStyle = '#33343a'; g.beginPath(); g.arc(lc, ly + lh - lh * 0.2, lsz * 0.055, 0, Math.PI * 2); g.fill();
    g.fillRect(lc - lsz * 0.028, ly + lh - lh * 0.14, lsz * 0.056, lsz * 0.12);
    g.font = `800 ${Math.max(8, L.cw * 0.26)}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(0, 0, 0, 0.45)'; g.lineWidth = 2.5;
    g.strokeText(String(need), lc, cy + discR * 0.72);
    g.fillStyle = '#fff';
    g.fillText(String(need), lc, cy + discR * 0.72);
  }
}

// ---------- маркеры машин: 12 контрастных геометрических символов по цветам ----------
// Сортировка не должна зависеть только от цвета: у каждого цвета — свой маркер.
const MARKERS = ['circle', 'triangle', 'square', 'diamond', 'line', 'cross', 'arrow', 'ring', 'pentagon', 'chevron', 'star', 'zigzag'];

function markerDraw(g, kind, x, y, s) {
  const lw = Math.max(1.2, s * 0.14);
  g.save();
  g.beginPath();
  let paint = 'fill';
  switch (kind) {
    case 'circle': g.arc(x, y, s * 0.34, 0, Math.PI * 2); break;
    case 'triangle': g.moveTo(x, y - s * 0.48); g.lineTo(x + s * 0.4, y + s * 0.42); g.lineTo(x - s * 0.4, y + s * 0.42); g.closePath(); break;
    case 'square': g.rect(x - s * 0.3, y - s * 0.3, s * 0.6, s * 0.6); break;
    case 'diamond': g.moveTo(x, y - s * 0.42); g.lineTo(x + s * 0.42, y); g.lineTo(x, y + s * 0.42); g.lineTo(x - s * 0.42, y); g.closePath(); break;
    case 'arrow': g.moveTo(x, y - s * 0.42); g.lineTo(x + s * 0.42, y - s * 0.05); g.lineTo(x + s * 0.42, y + s * 0.42); g.lineTo(x, y + s * 0.12); g.lineTo(x - s * 0.42, y); g.closePath(); break;
    case 'line': g.moveTo(x - s * 0.45, y); g.lineTo(x + s * 0.45, y); paint = 'stroke'; break;
    case 'cross': g.moveTo(x - s * 0.26, y - s * 0.26); g.lineTo(x + s * 0.26, y + s * 0.26); g.moveTo(x + s * 0.26, y - s * 0.26); g.lineTo(x - s * 0.26, y + s * 0.26); paint = 'stroke'; break;
    case 'ring': g.arc(x, y, s * 0.32, 0, Math.PI * 2); paint = 'stroke'; break;
    case 'pentagon': {
      const pts = [];
      for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k * Math.PI * 2) / 5; pts.push([x + Math.cos(a) * s * 0.4, y + Math.sin(a) * s * 0.4]); }
      g.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
      g.closePath(); break;
    }
    case 'chevron': g.moveTo(x - s * 0.4, y + s * 0.4); g.lineTo(x, y - s * 0.4); g.lineTo(x + s * 0.4, y + s * 0.4); g.closePath(); paint = 'stroke'; break;
    case 'star': {
      const pts = [];
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5; const r = k % 2 ? s * 0.18 : s * 0.4; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
      g.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
      g.closePath(); break;
    }
    case 'zigzag': g.moveTo(x - s * 0.45, y); g.lineTo(x - s * 0.15, y - s * 0.3); g.lineTo(x + s * 0.15, y + s * 0.3); g.lineTo(x + s * 0.45, y); paint = 'stroke'; break;
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (paint === 'fill') {
    g.strokeStyle = '#14141a'; g.lineWidth = lw * 2.2; g.stroke();
    g.fillStyle = '#ffffff'; g.fill();
  } else {
    g.strokeStyle = '#14141a'; g.lineWidth = lw * 2.4; g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = lw * 1.15; g.stroke();
  }
  g.restore();
}

export function drawCar(g, L, dpr, model, color, x, y, h, scale = 1, lift = 0, broken = false, now = 0, fx = null) {
  if (lift > 0) {
    const lf = Math.min(1.5, lift);
    const ox = (2 + lf * 4.5) * (L.cw / 40), oy = (3 + lf * 6.5) * (L.cw / 40);
    g.save();
    g.translate(x + ox, y + oy); g.rotate(h);
    if (scale !== 1) g.scale(scale, scale);
    g.fillStyle = `rgba(0, 0, 0, ${Math.min(0.3, 0.22 * lf)})`;
    rrect(g, -L.cw * 0.42, -L.cl * 0.44, L.cw * 0.84, L.cl * 0.88, L.cw * 0.22);
    g.fill();
    g.restore();
  }
  const sp = sprite(model, color, L.cw, L.cl, dpr);
  g.save();
  g.translate(x, y); g.rotate(h);
  if (scale !== 1) g.scale(scale, scale);
  const bounce = fx && Number.isFinite(fx.bounce) ? fx.bounce : 0;
  if (bounce) g.scale(1 - bounce * 0.65, 1 + bounce);
  if (color >= 0 && (fx?.headlights || fx?.night)) {
    const isNight = !!fx?.night;
    const coneLen = fx?.headlights ? (isNight ? 1.25 : 0.8) * L.cl : 0.5 * L.cl;
    const coneAlpha = fx?.headlights ? (isNight ? 0.38 : 0.18) : 0.13;
    const y0 = -L.cl * 0.43;
    const y1 = y0 - coneLen;
    const halfStart = L.cw * 0.08;
    const halfEnd = L.cw * (fx?.headlights ? 0.34 : 0.22);
    const hg = g.createLinearGradient(0, y0, 0, y1);
    hg.addColorStop(0, `rgba(255, 246, 205, ${coneAlpha})`);
    hg.addColorStop(1, 'rgba(255, 246, 205, 0)');
    g.fillStyle = hg;
    for (const sx of [-L.cw * 0.27, L.cw * 0.27]) {
      g.beginPath();
      g.moveTo(sx - halfStart, y0);
      g.lineTo(sx - halfEnd, y1);
      g.lineTo(sx + halfEnd, y1);
      g.lineTo(sx + halfStart, y0);
      g.closePath();
      g.fill();
    }
  }
  if (sp) g.drawImage(sp, -L.cw / 2, -L.cl / 2, L.cw, L.cl);
  else { g.fillStyle = color < 0 ? '#999' : COLORS[color]; rrect(g, -L.cw / 2, -L.cl / 2, L.cw, L.cl, L.cw * 0.2); g.fill(); }
  // контрастный геометрический маркер цвета (работает и при спрайте, и при fallback; скрытые не маркируются)
  if (color >= 0) markerDraw(g, MARKERS[color % MARKERS.length], 0, L.cl * 0.38, Math.max(6, L.cw * 0.16));
  if (color >= 0) {
    if (fx?.headlights || fx?.night) {
      g.fillStyle = fx?.headlights ? 'rgba(255, 248, 214, 0.92)' : 'rgba(255, 248, 214, 0.55)';
      for (const sx of [-L.cw * 0.27, L.cw * 0.27]) {
        g.beginPath();
        g.ellipse(sx, -L.cl * 0.44, L.cw * 0.085, L.cw * 0.05, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (fx?.brake) {
      for (const sx of [-L.cw * 0.27, L.cw * 0.27]) {
        const ty = L.cl * 0.45;
        const haloR = L.cw * 0.22;
        const rg = g.createRadialGradient(sx, ty, 0, sx, ty, haloR);
        rg.addColorStop(0, 'rgba(255, 45, 65, 0.72)');
        rg.addColorStop(1, 'rgba(255, 45, 65, 0)');
        g.fillStyle = rg;
        g.beginPath(); g.arc(sx, ty, haloR, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ff2a44';
        g.beginPath();
        g.ellipse(sx, ty, L.cw * 0.095, L.cw * 0.048, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    if ((fx?.turn === -1 || fx?.turn === 1) && Math.sin((now || 0) / 110) > 0) {
      const sx = fx.turn * L.cw * 0.34;
      for (const ty of [-L.cl * 0.42, L.cl * 0.42]) {
        const tg = g.createRadialGradient(sx, ty, 0, sx, ty, L.cw * 0.16);
        tg.addColorStop(0, 'rgba(255, 190, 11, 0.75)');
        tg.addColorStop(1, 'rgba(255, 190, 11, 0)');
        g.fillStyle = tg;
        g.beginPath(); g.arc(sx, ty, L.cw * 0.16, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffbe0b';
        g.beginPath(); g.arc(sx, ty, L.cw * 0.065, 0, Math.PI * 2); g.fill();
      }
    }
  }
  if (broken && color >= 0) {
    const blink = Math.sin((now || 0) / 140) > 0;
    // мигающие жёлтые аварийные огни на углах капота
    g.fillStyle = blink ? '#ffbe0b' : 'rgba(255, 190, 11, 0.35)';
    g.beginPath();
    g.arc(-L.cw * 0.31, -L.cl * 0.41, L.cw * 0.08, 0, Math.PI * 2);
    g.arc(L.cw * 0.31, -L.cl * 0.41, L.cw * 0.08, 0, Math.PI * 2);
    g.fill();
    // чёткий значок поломки (круг + гаечный ключ), заметный при любом цвете кузова
    const by = -L.cl * 0.14, br = Math.max(5.5, L.cw * 0.22);
    g.fillStyle = 'rgba(0, 0, 0, 0.35)';
    g.beginPath(); g.arc(1.2, by + 1.5, br, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffd166';
    g.strokeStyle = '#181a20';
    g.lineWidth = Math.max(1.6, br * 0.22);
    g.beginPath(); g.arc(0, by, br, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#1b1d24';
    g.lineWidth = Math.max(1.8, br * 0.28);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-br * 0.38, by + br * 0.38);
    g.lineTo(br * 0.3, by - br * 0.3);
    g.stroke();
    g.beginPath();
    g.arc(br * 0.36, by - br * 0.36, br * 0.25, Math.PI * 0.1, Math.PI * 1.45);
    g.stroke();
  }
  g.restore();
  // лёгкие клубы дыма от неисправного двигателя в мировой системе координат
  if (broken && color >= 0 && now > 0) {
    const hx = x + Math.sin(h) * L.cl * 0.34, hy = y - Math.cos(h) * L.cl * 0.34;
    g.save();
    for (let k = 0; k < 2; k++) {
      const ph = ((now / 950) + k * 0.5) % 1;
      const sx = hx + Math.sin(ph * 5 + k) * L.cw * 0.08;
      const sy = hy - ph * L.cw * 0.42;
      g.fillStyle = `rgba(218, 224, 232, ${(1 - ph) * 0.52})`;
      g.beginPath();
      g.arc(sx, sy, L.cw * (0.11 + ph * 0.14), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
}

// ---------- многослойный 2.5D-автовоз вдоль проезда + погруженные машины ----------
export function drawCarrier(g, L, carrier, now, dpr = 1) {
  if (!carrier || !L) return;
  const pos = carrierPos(L, carrier, now);
  if (!pos) return;
  const { cx, cy, d, phase } = pos;
  const { len, w, deckX, deckW, slots } = carrierMetrics(L);
  const flash = !!(carrier.flashUntil && now < carrier.flashUntil);
  const blink = Math.sin(now / 70) > 0;

  g.save();
  g.translate(cx, cy);
  if (d < 0) g.scale(-1, 1);

  const halfW = w / 2;
  const cabX = len * 0.24, cabW = len * 0.26, cabH = w * 0.92;
  const sx = d * Math.max(3, L.cw * 0.1), sy = Math.max(4, L.cw * 0.15);

  // 1. тень на асфальте (фиксированное направление света сверху-слева)
  g.fillStyle = 'rgba(0, 0, 0, 0.34)';
  rrect(g, deckX - len * 0.06 + sx, -halfW + sy, deckW + len * 0.06, w, L.cw * 0.12);
  g.fill();
  rrect(g, cabX + sx, -cabH / 2 + sy, cabW, cabH, L.cw * 0.16);
  g.fill();

  // 2. колёса платформы и тягача
  const wheelW = L.cw * 0.28, wheelH = L.cw * 0.12, peek = L.cw * 0.05;
  for (const wx of [-len * 0.38, -len * 0.26, len * 0.28, len * 0.43]) {
    const wyTop = wx > len * 0.2 ? -cabH / 2 - peek : -halfW - peek;
    const wyBot = wx > len * 0.2 ? cabH / 2 + peek - wheelH : halfW + peek - wheelH;
    for (const [wy, rim] of [[wyTop, '#8c95a3'], [wyBot, '#656d7a']]) {
      rrect(g, wx - wheelW / 2, wy, wheelW, wheelH, 2);
      g.fillStyle = '#1b1c21'; g.fill();
      g.fillStyle = rim; g.fillRect(wx - wheelW * 0.28, wy + wheelH * 0.25, wheelW * 0.56, wheelH * 0.25);
    }
  }

  // 3. сцепка, аппарель и платформа
  g.fillStyle = '#252930';
  g.fillRect(deckX + deckW - 2, -w * 0.2, cabX - (deckX + deckW) + 6, w * 0.4);
  const rampX = deckX - len * 0.07, rampW = len * 0.08;
  const rg = g.createLinearGradient(rampX, -halfW, rampX + rampW, halfW);
  rg.addColorStop(0, '#5a6270'); rg.addColorStop(1, '#39404b');
  rrect(g, rampX, -halfW * 0.92, rampW, w * 0.92, 2);
  g.fillStyle = rg; g.fill();
  g.strokeStyle = '#20242c'; g.lineWidth = 1.4; g.stroke();
  g.fillStyle = phase === 'loading' && blink ? '#fff3a1' : '#ffd166';
  g.fillRect(rampX + 1.5, -halfW * 0.8, 2.5, w * 0.16);
  g.fillRect(rampX + 1.5, halfW * 0.8 - w * 0.16, 2.5, w * 0.16);
  if (phase === 'loading' && blink) {
    g.fillStyle = 'rgba(255, 209, 102, 0.35)';
    g.beginPath();
    g.arc(rampX + 2, -halfW * 0.72, L.cw * 0.14, 0, Math.PI * 2);
    g.arc(rampX + 2, halfW * 0.72, L.cw * 0.14, 0, Math.PI * 2);
    g.fill();
  }

  const dg = g.createLinearGradient(deckX, -halfW, deckX, halfW);
  dg.addColorStop(0, '#6a7382'); dg.addColorStop(0.5, '#4b5360'); dg.addColorStop(1, '#323842');
  rrect(g, deckX, -halfW, deckW, w, L.cw * 0.08);
  g.fillStyle = dg; g.fill();
  g.strokeStyle = '#1f232a'; g.lineWidth = 1.6; g.stroke();
  // ребристые направляющие платформы
  const trackH = w * 0.24;
  g.fillStyle = 'rgba(20, 24, 30, 0.35)';
  g.fillRect(deckX + 4, -w * 0.34, deckW - 8, trackH);
  g.fillRect(deckX + 4, w * 0.34 - trackH, deckW - 8, trackH);
  g.strokeStyle = 'rgba(255, 255, 255, 0.12)'; g.lineWidth = 1;
  g.beginPath();
  for (let tx = deckX + 8; tx < deckX + deckW - 6; tx += Math.max(6, L.cw * 0.18)) {
    g.moveTo(tx, -w * 0.33); g.lineTo(tx, -w * 0.33 + trackH - 1);
    g.moveTo(tx, w * 0.33 - trackH + 1); g.lineTo(tx, w * 0.33);
  }
  g.stroke();

  // 4. боковые рельсы безопасности
  const railH = Math.max(2.5, L.cw * 0.08);
  g.fillStyle = '#b4bdcb'; g.fillRect(deckX + 2, -halfW + 1, deckW - 4, railH);
  g.fillStyle = '#6f7887'; g.fillRect(deckX + 2, halfW - railH - 1, deckW - 4, railH);
  g.fillStyle = '#ffd166';
  for (const px of [deckX + 4, deckX + deckW * 0.5, deckX + deckW - 8]) {
    g.fillRect(px, -halfW + 1, 4, railH);
    g.fillRect(px, halfW - railH - 1, 4, railH);
  }

  // 5. кабина тягача, зеркала, лобовое стекло, маячок и фары
  g.fillStyle = '#2c56b8'; g.strokeStyle = '#182b5c'; g.lineWidth = 1.4;
  g.fillRect(cabX + cabW * 0.55, -cabH / 2 - L.cw * 0.08, L.cw * 0.09, L.cw * 0.08);
  g.fillRect(cabX + cabW * 0.55, cabH / 2, L.cw * 0.09, L.cw * 0.08);

  const cg = g.createLinearGradient(cabX, -cabH / 2, cabX + cabW, cabH / 2);
  cg.addColorStop(0, '#5a8bf2'); cg.addColorStop(0.5, '#3362cc'); cg.addColorStop(1, '#1d3b82');
  rrect(g, cabX, -cabH / 2, cabW, cabH, L.cw * 0.16);
  g.fillStyle = cg; g.fill();
  g.strokeStyle = '#15254d'; g.lineWidth = 1.8; g.stroke();
  // купол крыши тягача
  rrect(g, cabX + cabW * 0.12, -cabH * 0.36, cabW * 0.45, cabH * 0.72, L.cw * 0.1);
  g.fillStyle = '#6e9bff'; g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.35)';
  g.fillRect(cabX + cabW * 0.16, -cabH * 0.3, cabW * 0.36, Math.max(2, cabH * 0.08));
  // проблесковый маячок на крыше кабины
  g.fillStyle = flash && blink ? '#fff6b8' : '#ffb703';
  g.beginPath(); g.arc(cabX + cabW * 0.34, 0, Math.max(2.5, L.cw * 0.08), 0, Math.PI * 2); g.fill();
  if (flash && blink) {
    g.fillStyle = 'rgba(255, 224, 102, 0.48)';
    g.beginPath(); g.arc(cabX + cabW * 0.34, 0, L.cw * 0.25, 0, Math.PI * 2); g.fill();
  }
  // лобовое стекло с бликом
  const wg = g.createLinearGradient(cabX + cabW * 0.6, -cabH * 0.38, cabX + cabW * 0.85, cabH * 0.38);
  wg.addColorStop(0, '#7c93ac'); wg.addColorStop(0.5, '#3b4b5f'); wg.addColorStop(1, '#202a36');
  rrect(g, cabX + cabW * 0.62, -cabH * 0.38, cabW * 0.22, cabH * 0.76, L.cw * 0.06);
  g.fillStyle = wg; g.fill();
  g.strokeStyle = '#16202b'; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = 'rgba(255, 255, 255, 0.32)';
  g.fillRect(cabX + cabW * 0.65, -cabH * 0.32, cabW * 0.06, cabH * 0.34);
  // передняя решётка и фары (+ дальний свет при комбо/встрече)
  g.fillStyle = '#1f232b';
  g.fillRect(cabX + cabW - 4, -cabH * 0.24, 3.5, cabH * 0.48);
  g.fillStyle = flash && blink ? '#ffffff' : '#fff4cf';
  rrect(g, cabX + cabW - 5, -cabH * 0.41, 4.5, cabH * 0.13, 1.5); g.fill();
  rrect(g, cabX + cabW - 5, cabH * 0.28, 4.5, cabH * 0.13, 1.5); g.fill();
  g.fillStyle = flash ? (blink ? 'rgba(255, 240, 150, 0.45)' : 'rgba(255, 232, 120, 0.28)') : 'rgba(255, 244, 207, 0.15)';
  const beamLen = flash ? L.cw * 1.1 : L.cw * 0.55;
  const beamSpread = flash ? cabH * 0.68 : cabH * 0.52;
  g.beginPath();
  g.moveTo(cabX + cabW, -cabH * 0.35); g.lineTo(cabX + cabW + beamLen, -beamSpread);
  g.lineTo(cabX + cabW + beamLen, beamSpread); g.lineTo(cabX + cabW, cabH * 0.35);
  g.closePath(); g.fill();
  // задние фонари на аппарели
  g.fillStyle = '#e3243b';
  g.fillRect(rampX, -halfW * 0.86, 2.5, w * 0.1);
  g.fillRect(rampX, halfW * 0.86 - w * 0.1, 2.5, w * 0.1);

  g.restore();

  // 6. погруженные машины рисуются в мировой системе (без зеркалирования света и маркеров)
  if (carrier.cargo && carrier.cargo.length) {
    const cargo = carrier.cargo.slice().sort((a, b) => a.deckSlot - b.deckSlot);
    const carH = d > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (const item of cargo) {
      const sl = slots[item.deckSlot];
      if (!sl) continue;
      drawCar(g, L, dpr, item.model, item.color, cx + d * sl.lx, cy + sl.ly, carH, sl.scale, sl.lift);
    }
  }
}

// ---------- 2.5D эвакуатор (G-06): кабина спереди (-y), стрела с крюком сзади (+y) ----------
export function drawTowTruck(g, L, x, y, h, now = 0) {
  if (!L) return;
  const w = L.cw * 0.96, len = L.cl * 0.98;
  const hw = w / 2, hl = len / 2;
  const blink = Math.sin((now || 0) / 85) > 0;
  g.save();
  // падающая тень в мировой системе
  g.save();
  g.translate(x + Math.max(2, L.cw * 0.08), y + Math.max(3, L.cw * 0.11));
  g.rotate(h);
  rrect(g, -hw, -hl, w, len, L.cw * 0.18);
  g.fillStyle = 'rgba(0, 0, 0, 0.36)';
  g.fill();
  g.restore();

  g.translate(x, y);
  g.rotate(h);

  // колёса
  const ww = L.cw * 0.12, wh = L.cw * 0.26, peek = L.cw * 0.05;
  for (const wy of [-hl * 0.56, hl * 0.42]) {
    for (const [wx, rim] of [[-hw - peek, '#8c95a3'], [hw + peek - ww, '#656d7a']]) {
      rrect(g, wx, wy - wh / 2, ww, wh, 2);
      g.fillStyle = '#1b1d24'; g.fill();
      g.fillStyle = rim; g.fillRect(wx + ww * 0.25, wy - wh * 0.26, ww * 0.45, wh * 0.52);
    }
  }

  // задняя грузовая платформа + диагональные предупредительные полосы
  const deckBg = g.createLinearGradient(-hw, 0, hw, hl);
  deckBg.addColorStop(0, '#5a6270'); deckBg.addColorStop(1, '#313742');
  rrect(g, -hw * 0.92, -hl * 0.06, w * 0.92, hl * 0.98, L.cw * 0.1);
  g.fillStyle = deckBg; g.fill();
  g.strokeStyle = '#1c2028'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#ffd166';
  for (let s = -1; s <= 1; s += 2) {
    g.fillRect(s * hw * 0.7 - (s > 0 ? w * 0.14 : 0), hl * 0.72, w * 0.14, hl * 0.14);
  }

  // кабина тягача-эвакуатора (ярко-оранжевый градиент)
  const cabG = g.createLinearGradient(-hw, -hl, hw, -hl * 0.02);
  cabG.addColorStop(0, '#ff9f1c'); cabG.addColorStop(0.55, '#f77f00'); cabG.addColorStop(1, '#c95b00');
  rrect(g, -hw, -hl, w, len * 0.5, L.cw * 0.18);
  g.fillStyle = cabG; g.fill();
  g.strokeStyle = '#5c2800'; g.lineWidth = 1.6; g.stroke();
  // лобовое стекло и боковой блик
  const wg = g.createLinearGradient(-hw * 0.7, -hl * 0.88, hw * 0.7, -hl * 0.5);
  wg.addColorStop(0, '#8ba3bd'); wg.addColorStop(0.5, '#3b4b5f'); wg.addColorStop(1, '#1e2834');
  rrect(g, -hw * 0.74, -hl * 0.84, w * 0.74, len * 0.15, L.cw * 0.06);
  g.fillStyle = wg; g.fill();
  g.strokeStyle = '#18222d'; g.lineWidth = 1.1; g.stroke();
  // оранжевая мигалка на крыше кабины
  rrect(g, -hw * 0.44, -hl * 0.36, w * 0.44, L.cw * 0.18, L.cw * 0.06);
  g.fillStyle = blink ? '#fff5b8' : '#ffb703'; g.fill();
  g.strokeStyle = '#6b3e00'; g.lineWidth = 1; g.stroke();
  if (blink) {
    g.fillStyle = 'rgba(255, 209, 102, 0.36)';
    g.beginPath(); g.arc(0, -hl * 0.28, L.cw * 0.36, 0, Math.PI * 2); g.fill();
  }
  // стрела крана/лебёдки сзади
  g.strokeStyle = '#ffd166'; g.lineWidth = Math.max(3, L.cw * 0.13); g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, hl * 0.18); g.lineTo(0, hl * 1.04); g.stroke();
  g.strokeStyle = '#1b1d24'; g.lineWidth = Math.max(1.5, L.cw * 0.05);
  g.beginPath(); g.arc(0, hl * 1.06, L.cw * 0.09, 0, Math.PI * 1.5); g.stroke();
  g.restore();
}

// ---------- буксирный трос с крюками между машинами (G-06 / G-07) ----------
export function drawTowRope(g, x1, y1, x2, y2, L, now = 0) {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  g.lineWidth = Math.max(4, L.cw * 0.14);
  g.beginPath(); g.moveTo(x1, y1 + 2); g.lineTo(x2, y2 + 2); g.stroke();
  g.strokeStyle = '#ffd166';
  g.lineWidth = Math.max(2.5, L.cw * 0.085);
  g.setLineDash([L.cw * 0.18, L.cw * 0.08]);
  g.lineDashOffset = -((now || 0) * 0.03);
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#e5e7eb'; g.strokeStyle = '#1b1d24'; g.lineWidth = 1.4;
  for (const [hx, hy] of [[x1, y1], [x2, y2]]) {
    g.beginPath(); g.arc(hx, hy, Math.max(3, L.cw * 0.09), 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.restore();
}

// ---------- переход между стоянками кольцевой эстафеты по дороге (G-04) ----------
export function drawRelayTransition(g, L, progress, fromStage, toStage, totalStages, label) {
  if (!L) return;
  const p = Math.max(0, Math.min(1, progress));
  const alpha = Math.sin(p * Math.PI);
  g.save();
  g.fillStyle = `rgba(10, 22, 22, ${(0.58 * alpha).toFixed(3)})`;
  g.fillRect(0, 0, L.W, L.H);

  // кольцевая лента дороги по центру
  const cy = L.H * 0.5, roadH = Math.max(38, L.cw * 1.15);
  g.fillStyle = `rgba(42, 47, 55, ${(0.92 * alpha).toFixed(3)})`;
  g.fillRect(0, cy - roadH / 2, L.W, roadH);
  g.strokeStyle = `rgba(255, 214, 10, ${(0.85 * alpha).toFixed(3)})`;
  g.lineWidth = Math.max(2, L.cw * 0.06);
  g.setLineDash([L.cw * 0.55, L.cw * 0.38]);
  g.lineDashOffset = -p * L.cw * 5;
  g.beginPath(); g.moveTo(0, cy); g.lineTo(L.W, cy); g.stroke();
  g.setLineDash([]);

  // центральная плашка маршрута 1 -> 2 (-> 3)
  const pw = Math.min(L.W * 0.82, Math.max(210, L.cw * 5.2)), ph = Math.max(76, L.cw * 1.9);
  const px = (L.W - pw) / 2, py = cy - ph / 2;
  g.globalAlpha = Math.min(1, alpha * 1.25);
  rrect(g, px, py + 4, pw, ph, 18);
  g.fillStyle = 'rgba(0, 0, 0, 0.42)'; g.fill();
  rrect(g, px, py, pw, ph, 18);
  g.fillStyle = '#1f3433'; g.fill();
  g.strokeStyle = '#ffd166'; g.lineWidth = 2; g.stroke();

  const stepR = Math.max(13, L.cw * 0.34), span = stepR * 3.4;
  const startX = L.W / 2 - ((totalStages - 1) * span) / 2;
  const nodeY = py + ph * 0.36;
  for (let s = 0; s < totalStages; s++) {
    const nx = startX + s * span;
    if (s < totalStages - 1) {
      g.strokeStyle = s < toStage ? '#2fb36d' : 'rgba(255,255,255,0.28)';
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(nx + stepR + 2, nodeY); g.lineTo(nx + span - stepR - 2, nodeY); g.stroke();
    }
    const active = s === toStage, done = s <= fromStage && s < toStage;
    g.fillStyle = done ? '#2fb36d' : active ? '#ffd166' : '#33504f';
    g.beginPath(); g.arc(nx, nodeY, stepR, 0, Math.PI * 2); g.fill();
    g.strokeStyle = active ? '#fff' : 'rgba(255,255,255,0.25)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = active ? '#1b1d24' : '#ffffff';
    g.font = `800 ${Math.round(stepR * 1.05)}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(s + 1), nx, nodeY + 0.5);
  }
  g.fillStyle = '#f4f7f5';
  g.font = `700 ${Math.max(13, Math.round(L.cw * 0.32))}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label || `${toStage + 1}/${totalStages}`, L.W / 2, py + ph * 0.76);
  g.restore();
}

// ---------- направленная стрелка подсказки от полосы a к полосе b ----------
export function drawHintArrow(g, L, st, a, b, now = 0) {
  if (!L || !st?.tubes?.[a]?.length || !st?.tubes?.[b] || st.tubes[b].length >= CAP) return;
  const P0 = slotPos(L, a, st.tubes[a].length - 1);
  const P1 = slotPos(L, b, st.tubes[b].length);
  const midY = (P0.y + P1.y) / 2;
  const sameRow = Math.abs(P0.y - P1.y) < L.ll * 0.5;
  const archPull = sameRow ? (L.aisleY - midY) * 0.65 : (L.aisleY - midY) * 0.35;
  const cx = (P0.x + P1.x) / 2, cy = midY + archPull;
  const tx = P1.x - cx, ty = P1.y - cy;
  const ang = Math.hypot(tx, ty) > 1 ? Math.atan2(ty, tx) : Math.atan2(P1.y - P0.y, P1.x - P0.x);
  const pulse = 0.86 + 0.14 * Math.sin((now || 0) / 140);
  const head = Math.max(10, L.cw * 0.32);

  g.save();
  g.globalAlpha = pulse;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // тёмная контрастная обводка дуги
  g.strokeStyle = 'rgba(12, 18, 22, 0.75)';
  g.lineWidth = Math.max(5.5, L.cw * 0.18);
  g.beginPath();
  g.moveTo(P0.x, P0.y);
  g.quadraticCurveTo(cx, cy, P1.x, P1.y);
  g.stroke();
  // градиент от золотого источника к изумрудной цели
  const grad = g.createLinearGradient(P0.x, P0.y, P1.x, P1.y);
  grad.addColorStop(0, '#ffe066');
  grad.addColorStop(1, '#4ade80');
  g.strokeStyle = grad;
  g.lineWidth = Math.max(3, L.cw * 0.1);
  g.setLineDash([L.cw * 0.32, L.cw * 0.14]);
  g.lineDashOffset = -((now || 0) * 0.045);
  g.beginPath();
  g.moveTo(P0.x, P0.y);
  g.quadraticCurveTo(cx, cy, P1.x, P1.y);
  g.stroke();
  g.setLineDash([]);

  // точка начала на верхней машине источника
  g.fillStyle = '#ffe066';
  g.strokeStyle = '#141a1e';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(P0.x, P0.y, Math.max(4.5, L.cw * 0.13), 0, Math.PI * 2);
  g.fill(); g.stroke();

  // наконечник стрелки на свободном месте полосы назначения
  g.translate(P1.x, P1.y);
  g.rotate(ang);
  g.beginPath();
  g.moveTo(head * 0.35, 0);
  g.lineTo(-head * 0.75, -head * 0.56);
  g.lineTo(-head * 0.48, 0);
  g.lineTo(-head * 0.75, head * 0.56);
  g.closePath();
  g.fillStyle = '#4ade80';
  g.strokeStyle = '#141a1e';
  g.lineWidth = 2;
  g.fill(); g.stroke();
  g.restore();
}
