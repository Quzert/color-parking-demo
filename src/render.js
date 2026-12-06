// Геометрия парковки, пути движения машин, спрайты и рисование. Без игрового состояния.
import { svgFor, TARP_SVG } from './cars.js';
import { COLORS } from './config.js';
import { CAP } from './logic.js';

export const svgURL = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

// ---------- спрайты: SVG → растр нужного размера (быстрее, чем SVG каждый кадр) ----------
const images = new Map();
let sprites = new Map(), spriteSize = '';

const loading = new Map(); // одно ожидание на картинку, даже если она встречается много раз

function image(model, color) {
  const key = color < 0 ? 'tarp' : `${model}|${color}`;
  if (!images.has(key)) {
    const img = new Image();
    loading.set(key, new Promise((r) => { img.onload = img.onerror = () => r(); }));
    img.src = svgURL(color < 0 ? TARP_SVG : svgFor(model, COLORS[color]));
    images.set(key, img);
  }
  return images.get(key);
}

export function preload(pairs) {
  pairs.push(['', -1]);
  return Promise.all(pairs.map(([m, c]) => {
    image(m, c);
    return loading.get(c < 0 ? 'tarp' : `${m}|${c}`);
  }));
}

export function sprite(model, color, w, h, dpr) {
  const sz = `${w.toFixed(1)}x${h.toFixed(1)}@${dpr}`;
  if (sz !== spriteSize) { sprites = new Map(); spriteSize = sz; }
  const key = color < 0 ? 'tarp' : `${model}|${color}`;
  let c = sprites.get(key);
  if (!c) {
    const img = image(model, color);
    if (!img.complete || !img.naturalWidth) return null;
    c = document.createElement('canvas');
    c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    sprites.set(key, c);
  }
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
    const byH = (H * 0.96) / (rows === 1 ? 10.9 : 19.5);
    const cw = Math.min(58, byW, byH);
    if (!best || cw > best.cw + 0.5) best = { rows, perRow, cw };
  }
  const { rows, perRow, cw } = best;
  const cl = cw * 2, lw = cw * 1.3, gap = cw * 0.22, slot = cl * 1.04, pad = cw * 0.15;
  const ll = CAP * slot + pad * 2, ah = cl * 1.15;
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
  return { rows, cw, cl, lw, gap, slot, pad, ll, ah, aisleY, lanes, W, H, top, totalH,
    left: Math.min(...xs) - lw / 2 - gap, right: Math.max(...xs) + lw / 2 + gap };
}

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

// из полосы a (место ja) в полосу b (место jb): выезд передом, по проезду, въезд задом
export function movePath(L, a, ja, b, jb) {
  const P0 = slotPos(L, a, ja), P3 = slotPos(L, b, jb);
  const h1 = L.lanes[a].exitUp ? 0 : Math.PI;
  const h2 = P3.x > P0.x ? Math.PI / 2 : -Math.PI / 2;
  return polyPath([P0, { x: P0.x, y: L.aisleY }, { x: P3.x, y: L.aisleY }, P3], [h1, h2, P3.h]);
}

// уезжает за край экрана (автовоз)
export function exitPath(L, lane, j, dir) {
  const P0 = slotPos(L, lane, j);
  const h1 = L.lanes[lane].exitUp ? 0 : Math.PI;
  const end = dir > 0 ? L.W + L.cl : -L.cl;
  return polyPath([P0, { x: P0.x, y: L.aisleY }, { x: end, y: L.aisleY }], [h1, dir > 0 ? Math.PI / 2 : -Math.PI / 2]);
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

// ---------- рисование ----------
export function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function drawLot(g, L) {
  const m = L.cw * 0.35;
  const x = L.left - m, y = L.top - m, w = L.right - L.left + 2 * m, h = L.totalH + 2 * m, r = L.cw * 0.5;
  const depth = Math.max(4, L.cw * 0.14);
  g.save();
  // падающая тень от приподнятой плиты парковки
  rrect(g, x + depth * 0.65, y + depth * 1.15, w, h, r);
  g.fillStyle = 'rgba(0, 0, 0, 0.36)'; g.fill();
  rrect(g, x + depth * 0.3, y + depth * 0.55, w + depth * 0.4, h + depth * 0.6, r + 2);
  g.fillStyle = 'rgba(0, 0, 0, 0.16)'; g.fill();
  // объёмная нижняя кромка бордюра плиты
  rrect(g, x, y + depth * 0.5, w, h, r);
  g.fillStyle = '#1f232a'; g.fill();
  // асфальт с градиентом сверху-слева вниз-вправо
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#444b55'); grad.addColorStop(0.5, '#383d46'); grad.addColorStop(1, '#2a2f37');
  rrect(g, x, y, w, h, r);
  g.fillStyle = grad; g.fill();
  // внутренняя контрастная проезжая полоса вдоль aisleY
  g.save();
  rrect(g, x, y, w, h, r); g.clip();
  const aw = L.ah * 0.78;
  const ag = g.createLinearGradient(0, L.aisleY - aw / 2, 0, L.aisleY + aw / 2);
  ag.addColorStop(0, 'rgba(18, 21, 26, 0.42)');
  ag.addColorStop(0.5, 'rgba(24, 28, 35, 0.24)');
  ag.addColorStop(1, 'rgba(18, 21, 26, 0.42)');
  g.fillStyle = ag;
  g.fillRect(x, L.aisleY - aw / 2, w, aw);
  g.strokeStyle = 'rgba(255, 255, 255, 0.16)'; g.lineWidth = Math.max(1, L.cw * 0.03);
  g.beginPath();
  g.moveTo(x, L.aisleY - aw / 2); g.lineTo(x + w, L.aisleY - aw / 2);
  g.moveTo(x, L.aisleY + aw / 2); g.lineTo(x + w, L.aisleY + aw / 2);
  g.stroke();
  // проезд: пунктир посередине
  g.strokeStyle = 'rgba(255, 214, 10, 0.65)'; g.lineWidth = Math.max(2, L.cw * 0.06);
  g.setLineDash([L.cw * 0.5, L.cw * 0.4]);
  g.beginPath(); g.moveTo(L.left, L.aisleY); g.lineTo(L.right, L.aisleY); g.stroke();
  g.setLineDash([]);
  g.restore();
  // объёмная фаска бордюра: верх-лево светлее, низ-право тень
  const rim = g.createLinearGradient(x, y, x + w, y + h);
  rim.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
  rim.addColorStop(0.45, 'rgba(255, 255, 255, 0.08)');
  rim.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  rrect(g, x, y, w, h, r);
  g.strokeStyle = rim; g.lineWidth = Math.max(2, L.cw * 0.06); g.stroke();
  g.restore();
}

export function drawLane(g, L, i, { done, selected, hint, shake, cursor = false }) {
  const ln = L.lanes[i], x = ln.cx - L.lw / 2 + shake;
  const far = ln.exitUp ? ln.y1 : ln.y0;
  // углублённая ниша парковочного места с вертикальным градиентом
  const bg = g.createLinearGradient(x, ln.y0, x, ln.y1);
  if (done) {
    bg.addColorStop(0, '#31493d'); bg.addColorStop(0.18, '#3f5a4c'); bg.addColorStop(1, '#486858');
  } else {
    bg.addColorStop(0, '#353a42'); bg.addColorStop(0.18, '#454b54'); bg.addColorStop(1, '#4e5560');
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
    g.save();
    g.shadowColor = hint ? 'rgba(255, 230, 102, 0.8)' : 'rgba(255, 224, 102, 0.72)';
    g.shadowBlur = Math.max(8, L.cw * 0.24);
    g.strokeStyle = hint ? 'rgba(255, 230, 102, 0.95)' : '#ffe066';
    g.lineWidth = Math.max(3, L.cw * 0.1);
    rrect(g, x - 2, ln.y0 - 2, L.lw + 4, L.ll + 4, L.cw * 0.15);
    g.stroke();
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

// ---------- обучающая рука: векторная указывающая рука (BUG-10) ----------
// (x,y) — точка кончика пальца; angle поворачивает руку (0 = палец вверх, корпус ниже).
// Кремовая заливка + тёмная контрастная обводка — читается на машине любого цвета.
export function drawTutorialHand(g, x, y, size, angle = 0) {
  const s = size / 48;
  g.save();
  g.translate(x, y); g.rotate(angle); g.scale(s, s);
  const fill = '#ffe9c9', stroke = '#3a2a1a';
  g.fillStyle = fill; g.strokeStyle = stroke; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
  g.shadowColor = 'rgba(0, 0, 0, 0.35)'; g.shadowBlur = 4; g.shadowOffsetX = 2; g.shadowOffsetY = 3;
  // силуэт: указательный палец вверх (кончик ровно в (0,0)), кулак, большой палец слева
  g.beginPath();
  g.arc(0, 3.2, 3.2, Math.PI, 0);            // округлый кончик пальца
  g.lineTo(3.2, 13);                          // правый край пальца
  g.quadraticCurveTo(10.5, 13.5, 10.5, 20);   // правая сторона кулака
  g.lineTo(10.5, 25);
  g.quadraticCurveTo(10.5, 29, 6.5, 29);      // низ ладони
  g.lineTo(-7.5, 29);
  g.quadraticCurveTo(-11, 29, -11, 25);
  g.lineTo(-11, 20.5);
  g.quadraticCurveTo(-11, 16, -8, 15);        // основание большого пальца
  g.quadraticCurveTo(-9.5, 10.5, -6.5, 10);   // подушка большого пальца
  g.quadraticCurveTo(-3.6, 9.6, -3.2, 13);    // к левому краю указательного пальца
  g.closePath();
  g.fill();
  g.shadowColor = 'transparent';
  g.stroke();
  // манжета на запястье
  g.beginPath(); rrect(g, -8.5, 29, 17, 6.5, 3); g.fillStyle = '#f5d9a8'; g.fill(); g.stroke();
  // детали: складка пальца и суставы сжатых пальцев
  g.strokeStyle = stroke; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(-3, 11.5); g.lineTo(3, 11.5); g.stroke();
  g.beginPath(); g.moveTo(4.3, 15); g.lineTo(4.3, 23.5); g.stroke();
  g.beginPath(); g.moveTo(0.3, 16); g.lineTo(0.3, 24.5); g.stroke();
  g.beginPath(); g.moveTo(-3.3, 16); g.quadraticCurveTo(-5.6, 15.4, -6.3, 12.2); g.stroke();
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

export function drawCar(g, L, dpr, model, color, x, y, h, scale = 1, lift = 0) {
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
  if (sp) g.drawImage(sp, -L.cw / 2, -L.cl / 2, L.cw, L.cl);
  else { g.fillStyle = color < 0 ? '#999' : COLORS[color]; rrect(g, -L.cw / 2, -L.cl / 2, L.cw, L.cl, L.cw * 0.2); g.fill(); }
  // контрастный геометрический маркер цвета (работает и при спрайте, и при fallback; скрытые не маркируются)
  if (color >= 0) markerDraw(g, MARKERS[color % MARKERS.length], 0, L.cl * 0.38, Math.max(6, L.cw * 0.16));
  g.restore();
}

// ---------- многослойный 2.5D-автовоз вдоль проезда ----------
export function drawCarrier(g, L, carrier, now) {
  if (!carrier || !L) return;
  const { dir = 1, t0 = 0, tEnd = 1 } = carrier;
  if (tEnd <= t0) return;
  const u = (now - t0) / (tEnd - t0);
  if (u < 0 || u > 1) return;

  const w = L.cw * 1.24;
  const len = L.cl * 2.8;
  const d = dir >= 0 ? 1 : -1;
  const xStart = d > 0 ? -len * 0.72 : L.W + len * 0.72;
  const xEnd = d > 0 ? L.W + len * 0.72 : -len * 0.72;
  const cx = xStart + (xEnd - xStart) * u;
  const cy = L.aisleY;

  g.save();
  g.translate(cx, cy);
  if (d < 0) g.scale(-1, 1);

  const deckX = -len * 0.5, deckW = len * 0.72, halfW = w / 2;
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
  g.fillStyle = '#ffd166';
  g.fillRect(rampX + 1.5, -halfW * 0.8, 2.5, w * 0.16);
  g.fillRect(rampX + 1.5, halfW * 0.8 - w * 0.16, 2.5, w * 0.16);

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

  // 5. кабина тягача, зеркала, лобовое стекло и фары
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
  // лобовое стекло с бликом
  const wg = g.createLinearGradient(cabX + cabW * 0.6, -cabH * 0.38, cabX + cabW * 0.85, cabH * 0.38);
  wg.addColorStop(0, '#7c93ac'); wg.addColorStop(0.5, '#3b4b5f'); wg.addColorStop(1, '#202a36');
  rrect(g, cabX + cabW * 0.62, -cabH * 0.38, cabW * 0.22, cabH * 0.76, L.cw * 0.06);
  g.fillStyle = wg; g.fill();
  g.strokeStyle = '#16202b'; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = 'rgba(255, 255, 255, 0.32)';
  g.fillRect(cabX + cabW * 0.65, -cabH * 0.32, cabW * 0.06, cabH * 0.34);
  // передняя решётка и фары
  g.fillStyle = '#1f232b';
  g.fillRect(cabX + cabW - 4, -cabH * 0.24, 3.5, cabH * 0.48);
  g.fillStyle = '#fff4cf';
  rrect(g, cabX + cabW - 5, -cabH * 0.41, 4.5, cabH * 0.13, 1.5); g.fill();
  rrect(g, cabX + cabW - 5, cabH * 0.28, 4.5, cabH * 0.13, 1.5); g.fill();
  g.fillStyle = 'rgba(255, 244, 207, 0.15)';
  g.beginPath();
  g.moveTo(cabX + cabW, -cabH * 0.35); g.lineTo(cabX + cabW + L.cw * 0.55, -cabH * 0.52);
  g.lineTo(cabX + cabW + L.cw * 0.55, cabH * 0.52); g.lineTo(cabX + cabW, cabH * 0.35);
  g.closePath(); g.fill();
  // задние фонари на аппарели
  g.fillStyle = '#e3243b';
  g.fillRect(rampX, -halfW * 0.86, 2.5, w * 0.1);
  g.fillRect(rampX, halfW * 0.86 - w * 0.1, 2.5, w * 0.1);

  g.restore();
}
