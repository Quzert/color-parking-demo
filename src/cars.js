// Vector car art for "Цветная парковка". Top-down view, nose pointing UP.
// Every car is a standalone SVG (viewBox 0 0 100 200) painted in a body color.

export const MODEL_IDS = [
  'sedan', 'hatch', 'van',
  'pickup', 'crossover', 'taxi', 'wagon',
  'business', 'suv', 'muscle', 'police',
  'sport', 'limo', 'cabrio', 'rally',
  'super', 'hyper', 'gold',
  'icecream', 'ambulance', 'towtruck', 'buggy', 'firetruck', 'monster',
];

// Спецмашины без собственного векторного арта: пока грузится AI-спрайт, рисуется близкий по силуэту силуэт
const SVG_FALLBACK = { icecream: 'van', ambulance: 'van', towtruck: 'pickup', buggy: 'rally', firetruck: 'limo', monster: 'suv' };

// ---------- color helpers ----------
function parseHex(hex) {
  let h = String(hex || '#888888').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex(rgb) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function mix(hex, target, t) {
  const a = parseHex(hex), b = parseHex(target);
  return toHex(a.map((v, i) => v + (b[i] - v) * t));
}
const darken = (hex, t) => mix(hex, '#000000', t);
const lighten = (hex, t) => mix(hex, '#ffffff', t);
function luminance(hex) {
  const [r, g, b] = parseHex(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function palette(hex) {
  const m = toHex(parseHex(hex));
  return {
    m,
    d: darken(m, 0.3),   // panel lines, shadow side
    dd: darken(m, 0.55), // outline
    l: lighten(m, 0.3),  // highlight
    ll: lighten(m, 0.55),
    roof: lighten(m, 0.1),
    light: luminance(m) > 0.62,
  };
}

// ---------- fixed colors ----------
const TIRE = '#1c1c21';
const GLASS_EDGE = '#1e2733';
const HEAD = '#fff4cf';
const HEAD_EDGE = '#b8a77a';
const TAIL = '#e3243b';
const TAIL_EDGE = '#7a0f1c';
const CHROME = '#e4e8ee';
const PLASTIC = '#33343a';
const GOLD = '#d4af37';
const GOLD_L = '#f5dc7a';
const GOLD_D = '#8a6d14';

// ---------- svg primitives ----------
const f = (n) => Math.round(n * 100) / 100;
const rect = (x, y, w, h, r, fill, extra = '') =>
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(r)}" fill="${fill}" ${extra}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const circle = (cx, cy, r, fill, extra = '') => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}" ${extra}/>`;
const line = (x1, y1, x2, y2, stroke, w, extra = '') =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
const stroke = (c, w = 2.5) => `stroke="${c}" stroke-width="${w}" stroke-linejoin="round"`;

// Rounded "shell" path; tT/tB taper the front/back edge inward.
function shellD(x, y, w, h, rT, rB = rT, tT = 0, tB = 0) {
  const R = x + w, B = y + h;
  return [
    `M${f(x + tT + rT)},${f(y)}`,
    `H${f(R - tT - rT)}`,
    `C${f(R - tT + rT * 0.15)},${f(y)} ${f(R)},${f(y + rT * 0.45)} ${f(R)},${f(y + rT + tT * 0.6)}`,
    `V${f(B - rB - tB * 0.6)}`,
    `C${f(R)},${f(B - rB * 0.45)} ${f(R - tB + rB * 0.15)},${f(B)} ${f(R - tB - rB)},${f(B)}`,
    `H${f(x + tB + rB)}`,
    `C${f(x + tB - rB * 0.15)},${f(B)} ${f(x)},${f(B - rB * 0.45)} ${f(x)},${f(B - rB - tB * 0.6)}`,
    `V${f(y + rT + tT * 0.6)}`,
    `C${f(x)},${f(y + rT * 0.45)} ${f(x + tT - rT * 0.15)},${f(y)} ${f(x + tT + rT)},${f(y)}`,
    'Z',
  ].join(' ');
}

function wrap(inner, w = 100, h = 200, P = null) {
  const pDefs = P
    ? `<linearGradient id="bd" x1="0.08" y1="0.04" x2="0.92" y2="0.96"><stop offset="0" stop-color="${P.l}"/><stop offset="0.44" stop-color="${P.m}"/><stop offset="1" stop-color="${P.d}"/></linearGradient>` +
      `<radialGradient id="rf" cx="0.35" cy="0.3" r="0.75"><stop offset="0" stop-color="${P.ll}"/><stop offset="0.52" stop-color="${P.roof}"/><stop offset="1" stop-color="${P.d}"/></radialGradient>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs>` +
    pDefs +
    `<linearGradient id="gl" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#7c93ac"/><stop offset="0.52" stop-color="#3b4b5f"/><stop offset="1" stop-color="#212b38"/></linearGradient>` +
    `<linearGradient id="glr" x1="0" y1="1" x2="0.35" y2="0"><stop offset="0" stop-color="#6b8199"/><stop offset="1" stop-color="#222d38"/></linearGradient>` +
    `</defs>${inner}</svg>`;
}

// ---------- building blocks ----------
// контактная AO-тень и смещённая мягкая падающая тень (+4, +6)
function shadow(x, y, w, h, r) {
  return rect(x + 2, y + 4, w + 5, h + 5, r + 2.5, '#000', 'opacity="0.11"') +
    rect(x + 4, y + 6, w, h, r + 1, '#000', 'opacity="0.22"') +
    rect(x - 0.5, y + 1, w + 1, h + 1, r, '#000', 'opacity="0.2"');
}

// объёмные покрышки с протектором и светлым ободом с края
function tires(x, w, ys, len, peek = 5, tw = 13) {
  let s = '';
  for (const y of ys) {
    const lx = x - peek, rx = x + w + peek - tw;
    const t1 = y + len * 0.28, t2 = y + len * 0.5, t3 = y + len * 0.72;
    s += rect(lx, y, tw, len, 3, TIRE, stroke('#0e0e12', 0.9)) +
      rect(lx + 1.2, y + 3, 2, len - 6, 1, '#9ca4af', 'opacity="0.72"') +
      path(`M${f(lx + 3.5)},${f(t1)} H${f(lx + tw - 2)} M${f(lx + 3.5)},${f(t2)} H${f(lx + tw - 2)} M${f(lx + 3.5)},${f(t3)} H${f(lx + tw - 2)}`, 'none', 'stroke="#383b45" stroke-width="1.2"') +
      rect(rx, y, tw, len, 3, TIRE, stroke('#0e0e12', 0.9)) +
      rect(rx + tw - 3.2, y + 3, 2, len - 6, 1, '#757d88', 'opacity="0.65"') +
      path(`M${f(rx + 2)},${f(t1)} H${f(rx + tw - 3.5)} M${f(rx + 2)},${f(t2)} H${f(rx + tw - 3.5)} M${f(rx + 2)},${f(t3)} H${f(rx + tw - 3.5)}`, 'none', 'stroke="#383b45" stroke-width="1.2"');
  }
  return s;
}

function body(P, d) {
  return path(d, 'url(#bd)', stroke(P.dd, 2.6));
}

// мягкое 2.5D-светотенение: светлая кромка слева, тень справа и снизу
function sideShade(P, x, y, w, h) {
  return rect(x + 3.5, y + 9, 4.5, h - 18, 2.25, P.ll, 'opacity="0.42"') +
    rect(x + w - 7.5, y + 10, 4, h - 20, 2, P.d, 'opacity="0.45"') +
    rect(x + 12, y + h - 6, w - 24, 3, 1.5, P.dd, 'opacity="0.22"');
}

// остекление: тень от кабины на кузов, объёмные стойки, купольная крыша и двойной блик
function cabin(P, o) {
  const { cx = 50, base, roof, ws, rt, rb, rw, r = 9, roofR = 6, taper = 4, roofFill } = o;
  const gx = cx - base / 2;
  let s = path(shellD(gx + 2, ws + 3, base, rw - ws, r, r, taper, taper), '#000', 'opacity="0.2"');
  s += path(shellD(gx, ws, base, rw - ws, r, r, taper, taper), 'url(#gl)', stroke(GLASS_EDGE, 1.6));
  if (roof > 0 && rb > rt) {
    const rx = cx - roof / 2;
    if (rt - ws > 4) {
      s += line(rx + 2, rt + 2, gx + taper + 3, ws + 3, P.l, 2.2) +
        line(rx + roof - 2, rt + 2, gx + base - taper - 3, ws + 3, P.d, 2.2);
    }
    if (rw - rb > 4) {
      s += line(rx + 2, rb - 2, gx + taper + 3, rw - 3, P.m, 2.2) +
        line(rx + roof - 2, rb - 2, gx + base - taper - 3, rw - 3, P.d, 2.2);
    }
  }
  const h = rt - ws;
  if (h > 8) {
    s += path(`M${f(gx + 8)},${f(rt - 2.5)} L${f(gx + 16)},${f(ws + 2.5)} L${f(gx + 23)},${f(ws + 2.5)} L${f(gx + 15)},${f(rt - 2.5)} Z`, '#fff', 'opacity="0.32"') +
      path(`M${f(gx + 20)},${f(rt - 2.5)} L${f(gx + 27.5)},${f(ws + 2.5)} L${f(gx + 30.5)},${f(ws + 2.5)} L${f(gx + 23)},${f(rt - 2.5)} Z`, '#fff', 'opacity="0.18"');
  }
  if (roof > 0 && rb > rt) {
    s += rect(cx - roof / 2 + 1.5, rt + 2, roof, rb - rt, roofR, '#000', 'opacity="0.16"');
    s += path(shellD(cx - roof / 2, rt, roof, rb - rt, roofR, roofR), roofFill || 'url(#rf)', stroke(P.d, 1.8));
    s += rect(cx - roof / 2 + 3.5, rt + 3.5, 3.5, Math.max(2, rb - rt - 7), 1.75, P.ll, 'opacity="0.5"');
  }
  return s;
}

function mirrors(P, x, w, y) {
  return path(`M${f(x + 2)},${f(y + 2.5)} l-6,2 l0,5 l6,0 Z`, '#000', 'opacity="0.24"') +
    path(`M${f(x + w)},${f(y + 2.5)} l6,2 l0,5 l-6,0 Z`, '#000', 'opacity="0.24"') +
    path(`M${f(x + 1)},${f(y)} l-6,2 l0,5 l6,0 Z`, P.l, stroke(P.dd, 1.6)) +
    path(`M${f(x + w - 1)},${f(y)} l6,2 l0,5 l-6,0 Z`, P.d, stroke(P.dd, 1.6));
}

function headlights(x, w, y, lw, lh, r = 2) {
  const rx = x + w - lw;
  const gw = Math.max(1.5, lw * 0.45), gh = Math.max(1.2, lh * 0.35), gr = Math.max(0.5, r * 0.45);
  return rect(x, y, lw, lh, r, HEAD, stroke(HEAD_EDGE, 1.2)) +
    rect(rx, y, lw, lh, r, HEAD, stroke(HEAD_EDGE, 1.2)) +
    rect(x + lw * 0.18, y + lh * 0.2, gw, gh, gr, '#fff', 'opacity="0.85"') +
    rect(rx + lw * 0.18, y + lh * 0.2, gw, gh, gr, '#fff', 'opacity="0.85"');
}
function taillights(x, w, y, lw, lh, r = 2) {
  const rx = x + w - lw;
  const gw = Math.max(1.5, lw * 0.48), gh = Math.max(1, lh * 0.35), gr = Math.max(0.5, r * 0.4);
  return rect(x, y, lw, lh, r, TAIL, stroke(TAIL_EDGE, 1.2)) +
    rect(rx, y, lw, lh, r, TAIL, stroke(TAIL_EDGE, 1.2)) +
    rect(x + lw * 0.18, y + lh * 0.22, gw, gh, gr, '#ff9aa4', 'opacity="0.75"') +
    rect(rx + lw * 0.18, y + lh * 0.22, gw, gh, gr, '#ff9aa4', 'opacity="0.75"');
}
const hline = (P, x1, x2, y, w = 1.6) => line(x1, y, x2, y, P.d, w, 'opacity="0.8"');

// standard 3-box sedan base reused by sedan / taxi / police
function sedanBase(P) {
  const x = 12, y = 12, w = 76, h = 176;
  return shadow(x, y, w, h, 9) +
    tires(x, w, [36, 138], 28) +
    mirrors(P, x, w, 68) +
    body(P, shellD(x, y, w, h, 9, 9)) +
    sideShade(P, x, y, w, h) +
    hline(P, 20, 80, 58) + hline(P, 20, 80, 152) +
    cabin(P, { base: 66, roof: 56, ws: 64, rt: 84, rb: 128, rw: 146, r: 8 }) +
    // square headlights + grille
    rect(31, 13.5, 38, 5, 1.5, PLASTIC) +
    headlights(16, 68, 14, 15, 8, 1) +
    taillights(16, 68, 179, 18, 6, 1) +
    rect(40, 182, 20, 4, 1, P.d);
}

// ---------- models ----------
const MODELS = {
  sedan(P) {
    return sedanBase(P);
  },

  hatch(P) {
    const x = 17, y = 38, w = 66, h = 126;
    return shadow(x, y, w, h, 16) +
      tires(x, w, [52, 128], 24) +
      mirrors(P, x, w, 72) +
      body(P, shellD(x, y, w, h, 16, 12, 2, 0)) +
      sideShade(P, x, y, w, h) +
      hline(P, 25, 75, 64) +
      cabin(P, { base: 58, roof: 48, ws: 68, rt: 86, rb: 140, rw: 156, r: 10 }) +
      headlights(22, 56, 42, 13, 9, 4.5) +
      taillights(19, 62, 155, 9, 7, 2);
  },

  van(P) {
    const x = 12, y = 10, w = 76, h = 180;
    let s = shadow(x, y, w, h, 12) +
      tires(x, w, [26, 152], 26) +
      mirrors(P, x, w, 30) +
      body(P, shellD(x, y, w, h, 14, 8)) +
      sideShade(P, x, y, w, h) +
      cabin(P, { base: 70, roof: 62, ws: 22, rt: 44, rb: 178, rw: 184, r: 8, taper: 2 });
    // roof vents & ribs
    for (const vy of [70, 140]) s += rect(39, vy, 22, 14, 3, P.d, stroke(P.dd, 1.4)) + line(43, vy + 5, 57, vy + 5, P.dd, 1.4) + line(43, vy + 9, 57, vy + 9, P.dd, 1.4);
    s += hline(P, 24, 76, 106) + hline(P, 24, 76, 110);
    s += headlights(16, 68, 12, 12, 6, 2) + taillights(14, 72, 183, 7, 6, 1.5);
    return s;
  },

  pickup(P) {
    const x = 12, y = 10, w = 76, h = 180;
    let s = shadow(x, y, w, h, 8) +
      tires(x, w, [32, 142], 28) +
      mirrors(P, x, w, 62) +
      body(P, shellD(x, y, w, h, 10, 5)) +
      sideShade(P, x, y, w, 100) +
      hline(P, 20, 80, 54) +
      cabin(P, { base: 66, roof: 58, ws: 58, rt: 76, rb: 102, rw: 108, r: 8 });
    // cargo bed
    s += rect(19, 114, 62, 66, 3, P.dd) + rect(21, 116, 58, 62, 2, darken(P.m, 0.42));
    for (let i = 0; i < 5; i++) s += line(28 + i * 11, 119, 28 + i * 11, 175, P.d, 3);
    s += rect(14, 181, 72, 5, 1.5, P.d);
    s += headlights(16, 68, 12, 15, 7, 1.5) + rect(33, 12, 34, 5, 1.5, PLASTIC) + taillights(13, 74, 176, 5, 10, 1.5);
    return s;
  },

  crossover(P) {
    const x = 10, y = 14, w = 80, h = 172;
    let s = shadow(x, y, w, h, 16) +
      tires(x, w, [36, 140], 30, 5, 14) +
      mirrors(P, x, w, 64) +
      body(P, shellD(x, y, w, h, 18, 14, 3, 0)) +
      sideShade(P, x, y, w, h) +
      // plastic cladding at the arches
      rect(8, 36, 5, 30, 2.5, PLASTIC) + rect(87, 36, 5, 30, 2.5, PLASTIC) +
      rect(8, 140, 5, 30, 2.5, PLASTIC) + rect(87, 140, 5, 30, 2.5, PLASTIC) +
      hline(P, 22, 78, 56) +
      cabin(P, { base: 70, roof: 60, ws: 62, rt: 80, rb: 154, rw: 168, r: 10 });
    // roof rails
    s += rect(22, 84, 5, 66, 2.5, PLASTIC) + rect(73, 84, 5, 66, 2.5, PLASTIC) +
      line(24.5, 88, 24.5, 146, '#777b85', 1.2) + line(75.5, 88, 75.5, 146, '#777b85', 1.2);
    s += headlights(15, 70, 19, 18, 7, 3.5) + taillights(14, 72, 177, 16, 5, 2);
    return s;
  },

  taxi(P) {
    let s = sedanBase(P);
    // плафон такси с тенью
    s += rect(31.5, 100, 40, 16, 3, '#000', 'opacity="0.22"');
    s += rect(30, 98, 40, 16, 3, '#ffd60a', stroke('#1d1d22', 2));
    for (let i = 0; i < 8; i++) {
      s += rect(32 + i * 4.5, i % 2 ? 103 : 107, 4.5, 4, 0, '#1d1d22');
    }
    s += rect(30, 98, 40, 16, 3, 'none', stroke('#1d1d22', 2));
    return s;
  },

  wagon(P) {
    const x = 12, y = 12, w = 76, h = 176;
    let s = shadow(x, y, w, h, 10) +
      tires(x, w, [36, 140], 28) +
      mirrors(P, x, w, 66) +
      body(P, shellD(x, y, w, h, 11, 7)) +
      sideShade(P, x, y, w, h) +
      hline(P, 20, 80, 56) +
      cabin(P, { base: 68, roof: 60, ws: 62, rt: 82, rb: 170, rw: 180, r: 8, taper: 2 });
    // roof crease lines (long roof)
    s += hline(P, 30, 70, 110, 1.4) + hline(P, 30, 70, 140, 1.4);
    s += headlights(16, 68, 14, 17, 7, 2) + rect(35, 14, 30, 5, 1.5, PLASTIC) + taillights(13, 74, 160, 5, 18, 2);
    return s;
  },

  business(P) {
    const x = 13, y = 6, w = 74, h = 188;
    let s = shadow(x, y, w, h, 14) +
      tires(x, w, [30, 146], 28) +
      mirrors(P, x, w, 78) +
      body(P, shellD(x, y, w, h, 14, 12, 3, 1)) +
      sideShade(P, x, y, w, h) +
      // chrome side strips
      line(16.5, 30, 16.5, 170, CHROME, 1.8) + line(83.5, 30, 83.5, 170, CHROME, 1.8) +
      // hood crease
      line(36, 20, 38, 70, P.d, 1.4, 'opacity="0.7"') + line(64, 20, 62, 70, P.d, 1.4, 'opacity="0.7"') +
      cabin(P, { base: 64, roof: 54, ws: 76, rt: 96, rb: 132, rw: 150, r: 10 }) +
      hline(P, 22, 78, 162);
    // chrome grille + slim lights
    s += rect(38, 7.5, 24, 6, 2, CHROME, stroke('#8d939c', 1.2)) + line(44, 8.5, 44, 12.5, '#8d939c', 1) + line(50, 8.5, 50, 12.5, '#8d939c', 1) + line(56, 8.5, 56, 12.5, '#8d939c', 1);
    s += headlights(17, 66, 10, 18, 5, 2.5) + taillights(16, 68, 186, 20, 4, 2) + line(36, 188, 64, 188, CHROME, 1.6);
    return s;
  },

  suv(P) {
    const x = 8, y = 14, w = 84, h = 168;
    let s = shadow(x, y, w, h + 10, 6) +
      tires(x, w, [32, 138], 32, 5, 14) +
      mirrors(P, x, w, 58) +
      body(P, shellD(x, y, w, h, 7, 6)) +
      sideShade(P, x, y, w, h) +
      rect(10, 12, 80, 6, 2, PLASTIC) + // bumper
      hline(P, 16, 84, 50) +
      cabin(P, { base: 76, roof: 68, ws: 54, rt: 70, rb: 170, rw: 176, r: 6, taper: 1, roofR: 4 });
    // roof rack
    s += rect(22, 80, 56, 84, 3, 'none', stroke(PLASTIC, 3));
    for (const ry of [100, 122, 144]) s += line(22, ry, 78, ry, PLASTIC, 2.5);
    // spare wheel on rear door
    s += rect(31, 178, 38, 16, 6, TIRE) + rect(38, 181, 24, 9, 3, '#5a5d66') + rect(46, 183, 8, 5, 2, '#9aa0a8');
    s += headlights(14, 72, 19, 12, 10, 5) + taillights(10, 80, 168, 5, 12, 1.5);
    return s;
  },

  muscle(P) {
    const x = 10, y = 8, w = 80, h = 184;
    const sc = P.light ? '#1d1d22' : '#ffffff';
    const stripes = (y1, y2) => rect(38, y1, 8, y2 - y1, 0, sc) + rect(54, y1, 8, y2 - y1, 0, sc);
    let s = shadow(x, y, w, h, 10) +
      tires(x, w, [32, 144], 30, 5, 14) +
      mirrors(P, x, w, 80) +
      body(P, shellD(x, y, w, h, 10, 10)) +
      sideShade(P, x, y, w, h) +
      stripes(10, 190) +
      cabin(P, { base: 68, roof: 56, ws: 78, rt: 96, rb: 128, rw: 146, r: 8 }) +
      stripes(97, 127);
    // hood scoop
    s += rect(40, 36, 20, 22, 4, P.m, stroke(P.dd, 2)) + rect(43, 38, 14, 6, 2, '#1a1a1e');
    s += rect(14, 10, 72, 7, 2, PLASTIC) + headlights(15, 70, 10.5, 10, 6, 3);
    s += taillights(14, 72, 184, 30, 5, 1.5);
    return s;
  },

  police(P) {
    let s = '';
    const base = sedanBase(P);
    s += base;
    // white door panels on both sides
    s += rect(13.5, 68, 7, 76, 2, '#ffffff', stroke(P.dd, 1.2)) + rect(79.5, 68, 7, 76, 2, '#ffffff', stroke(P.dd, 1.2));
    // проблесковая балка с тенью
    s += rect(23.5, 100, 56, 12, 4, '#000', 'opacity="0.24"');
    s += rect(22, 98, 56, 12, 4, '#2a2b31');
    s += rect(24, 100, 24, 8, 3, '#ff2a3d') + rect(52, 100, 24, 8, 3, '#2f7bff') + rect(46, 100, 8, 8, 1, '#f2f2f2');
    s += rect(26, 101, 8, 2, 1, '#fff', 'opacity="0.6"') + rect(54, 101, 8, 2, 1, '#fff', 'opacity="0.6"');
    return s;
  },

  sport(P) {
    const x = 14, y = 18, w = 72, h = 166;
    let s = shadow(8, y, 84, h, 18) +
      tires(8, 84, [40, 138], 30, 3, 14);
    // wide arches
    for (const ay of [36, 134]) {
      s += path(`M14,${ay} C6,${ay + 4} 6,${ay + 34} 14,${ay + 38} Z`, P.l, stroke(P.dd, 2.4)) +
        path(`M86,${ay} C94,${ay + 4} 94,${ay + 34} 86,${ay + 38} Z`, P.d, stroke(P.dd, 2.4));
    }
    s += mirrors(P, x, w, 88) +
      body(P, shellD(x, y, w, h, 22, 10, 10, 0));
    for (const ay of [36, 134]) {
      s += path(`M15.5,${ay + 2} C9,${ay + 6} 9,${ay + 32} 15.5,${ay + 36} Z`, P.l) +
        path(`M84.5,${ay + 2} C91,${ay + 6} 91,${ay + 32} 84.5,${ay + 36} Z`, P.d) +
        path(`M12,${ay + 8} C10,${ay + 14} 10,${ay + 24} 12,${ay + 30}`, 'none', stroke(P.ll, 2) + ' opacity="0.7"');
    }
    s += sideShade(P, x, y + 10, w, h - 20) +
      line(40, 26, 36, 78, P.d, 1.5, 'opacity="0.7"') + line(60, 26, 64, 78, P.d, 1.5, 'opacity="0.7"') +
      cabin(P, { base: 54, roof: 42, ws: 84, rt: 100, rb: 124, rw: 140, r: 12, taper: 3 }) +
      hline(P, 30, 70, 150);
    // спойлер с тенью
    s += rect(12, 168.5, 80, 9, 3, '#000', 'opacity="0.25"') +
      rect(10, 166, 80, 9, 3, 'url(#bd)', stroke(P.dd, 2.2)) + rect(14, 168, 72, 2.5, 1, P.ll, 'opacity="0.65"') +
      rect(24, 160, 4, 8, 1, P.dd) + rect(72, 160, 4, 8, 1, P.dd);
    s += path('M27,24 L40,21 L39,28 L28,30 Z', HEAD, stroke(HEAD_EDGE, 1.1)) +
      path('M73,24 L60,21 L61,28 L72,30 Z', HEAD, stroke(HEAD_EDGE, 1.1));
    s += taillights(18, 64, 178, 18, 4, 2);
    return s;
  },

  limo(P) {
    const x = 18, y = 2, w = 64, h = 196;
    let s = shadow(x, y, w, h - 2, 12) +
      tires(x, w, [20, 160], 24, 4, 12) +
      mirrors(P, x, w, 48) +
      body(P, shellD(x, y, w, h, 12, 10, 2, 0)) +
      sideShade(P, x, y, w, h) +
      line(21, 20, 21, 180, CHROME, 1.4) + line(79, 20, 79, 180, CHROME, 1.4) +
      hline(P, 24, 76, 38) +
      cabin(P, { base: 56, roof: 46, ws: 44, rt: 60, rb: 166, rw: 178, r: 8, taper: 2 });
    // pillars dividing side windows
    for (const py of [80, 102, 124, 146]) s += rect(22, py, 56, 4, 1, P.roof, stroke(P.d, 1));
    s += path(shellD(27, 60, 46, 106, 6, 6), 'url(#rf)', stroke(P.d, 1.6));
    // sunroofs
    s += rect(36, 70, 28, 14, 3, 'url(#gl)', stroke(GLASS_EDGE, 1.2)) + rect(36, 116, 28, 14, 3, 'url(#gl)', stroke(GLASS_EDGE, 1.2));
    s += rect(39, 72, 8, 3, 1, '#fff', 'opacity="0.3"') + rect(39, 118, 8, 3, 1, '#fff', 'opacity="0.3"');
    s += rect(36, 3.5, 28, 5, 1.5, CHROME, stroke('#8d939c', 1)) + headlights(21, 58, 5, 13, 5, 2) + taillights(20, 60, 191, 14, 4, 1.5);
    return s;
  },

  cabrio(P) {
    const x = 12, y = 10, w = 76, h = 180;
    let s = shadow(x, y, w, h, 18) +
      tires(x, w, [32, 144], 28) +
      mirrors(P, x, w, 70) +
      body(P, shellD(x, y, w, h, 20, 18, 4, 2)) +
      sideShade(P, x, y, w, h) +
      // chrome side spears
      line(15.5, 40, 15.5, 160, CHROME, 1.8) + line(84.5, 40, 84.5, 160, CHROME, 1.8) +
      hline(P, 24, 76, 60);
    // windscreen (thin glass with chrome frame)
    s += path('M20,66 Q50,58 80,66 L78,76 Q50,70 22,76 Z', 'url(#gl)', stroke(CHROME, 2));
    // open cockpit
    s += path(shellD(21, 78, 58, 66, 10, 14), '#2a2a30', stroke(CHROME, 2.2));
    const seat = '#f1e2c4', seatE = '#a8916a';
    s += rect(26, 90, 20, 22, 6, seat, stroke(seatE, 1.4)) + rect(54, 90, 20, 22, 6, seat, stroke(seatE, 1.4));
    s += rect(28, 106, 16, 5, 2, '#d8c49d') + rect(56, 106, 16, 5, 2, '#d8c49d');
    s += rect(26, 120, 48, 18, 7, seat, stroke(seatE, 1.4)) + line(50, 122, 50, 136, seatE, 1.2);
    // steering wheel
    s += circle(36, 84, 6, 'none', stroke('#111', 2.4)) + line(36, 84, 36, 90, '#111', 1.6);
    // folded top
    s += rect(22, 146, 56, 9, 4, '#3a3a40', stroke('#1f1f24', 1.4));
    s += headlights(18, 64, 14, 12, 9, 4.5) + rect(38, 12, 24, 5, 2.5, CHROME, stroke('#8d939c', 1)) + taillights(18, 64, 181, 10, 6, 3) + line(34, 186, 66, 186, CHROME, 2);
    return s;
  },

  rally(P) {
    const x = 10, y = 12, w = 80, h = 176;
    let s = shadow(x, y, w, h, 12) +
      tires(x, w, [34, 142], 30, 5, 14) +
      mirrors(P, x, w, 66) +
      body(P, shellD(x, y, w, h, 13, 10)) +
      sideShade(P, x, y, w, h) +
      cabin(P, { base: 68, roof: 58, ws: 64, rt: 82, rb: 136, rw: 154, r: 8 });
    // number decal on hood
    s += circle(50, 40, 14, '#ffffff', stroke('#1d1d22', 2)) +
      `<text x="50" y="47.5" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="21" text-anchor="middle" fill="#1d1d22">7</text>`;
    // roof scoop
    s += rect(42, 86, 16, 12, 3, P.d, stroke(P.dd, 1.4)) + rect(44.5, 87.5, 11, 4, 1.5, '#1a1a1e');
    // light bar with 4 round lamps
    s += rect(20, 14, 60, 10, 4, '#1d1d22');
    for (const lx of [27, 41, 59, 73]) s += circle(lx, 19, 4, HEAD, stroke('#9a8f6a', 1));
    s += rect(14, 13, 8, 6, 2, HEAD, stroke(HEAD_EDGE, 1)) + rect(78, 13, 8, 6, 2, HEAD, stroke(HEAD_EDGE, 1));
    // mud flaps
    s += rect(12, 174, 10, 8, 1.5, '#1d1d22') + rect(78, 174, 10, 8, 1.5, '#1d1d22');
    s += taillights(24, 52, 182, 12, 4, 1.5);
    return s;
  },

  super(P) {
    let s = shadow(6, 16, 88, 170, 12) + tires(6, 88, [44, 140], 32, 2, 12);
    const bd = 'M30,16 L70,16 L86,40 L94,62 L94,170 L88,184 L12,184 L6,170 L6,62 L14,40 Z';
    s += mirrors(P, 8, 84, 84) + body(P, bd);
    // facets
    s += path('M30,16 L14,40 L10,62 L24,62 L36,22 Z', P.l, 'opacity="0.55"');
    s += path('M70,16 L86,40 L90,62 L76,62 L64,22 Z', P.d, 'opacity="0.45"');
    s += rect(10, 70, 5, 96, 2, P.l, 'opacity="0.5"') + rect(85, 70, 5, 96, 2, P.d, 'opacity="0.45"');
    // side intakes
    s += path('M12,104 L26,112 L26,146 L12,150 Z', '#17171b', stroke(P.dd, 1.4)) +
      path('M88,104 L74,112 L74,146 L88,150 Z', '#17171b', stroke(P.dd, 1.4));
    // тень кабины и остекление
    s += path('M28,69 L76,69 L78,111 L26,111 Z', '#000', 'opacity="0.2"');
    s += path('M26,66 L74,66 L76,108 L24,108 Z', 'url(#gl)', stroke(GLASS_EDGE, 1.6));
    s += path('M32,69 L40,69 L32,84 L28,84 Z', '#fff', 'opacity="0.32"') +
      path('M44,69 L48,69 L40,84 L36,84 Z', '#fff', 'opacity="0.18"');
    s += path('M32,86 L68,86 L70,106 L30,106 Z', 'url(#rf)', stroke(P.d, 1.8));
    // engine cover glass with louvres
    s += path('M30,112 L70,112 L68,158 L32,158 Z', 'url(#glr)', stroke(GLASS_EDGE, 1.6));
    for (let i = 0; i < 6; i++) s += line(34, 119 + i * 6.5, 66, 119 + i * 6.5, '#11161d', 2);
    s += hline(P, 20, 80, 168);
    s += path('M20,40 L34,22 L38,24 L26,42 Z', HEAD, stroke(HEAD_EDGE, 1.1)) +
      path('M80,40 L66,22 L62,24 L74,42 Z', HEAD, stroke(HEAD_EDGE, 1.1));
    s += rect(14, 177, 72, 4, 2, TAIL, stroke(TAIL_EDGE, 1));
    return s;
  },

  hyper(P) {
    let s = shadow(6, 12, 88, 172, 22) + tires(6, 88, [38, 136], 34, 2, 12);
    const bd = 'M50,10 C68,10 80,20 86,36 C94,44 95,76 88,92 C86,110 86,120 90,136 C96,152 94,176 86,184 L14,184 C6,176 4,152 10,136 C14,120 14,110 12,92 C5,76 6,44 14,36 C20,20 32,10 50,10 Z';
    s += body(P, bd);
    // fender highlights
    s += path('M16,44 C12,56 12,74 16,86', 'none', stroke(P.ll, 3) + ' opacity="0.6"') +
      path('M16,140 C12,152 12,168 16,176', 'none', stroke(P.ll, 3) + ' opacity="0.6"');
    s += path('M84,44 C88,56 88,74 84,86', 'none', stroke(P.d, 3) + ' opacity="0.6"');
    // hood vents
    s += path('M36,30 L44,28 L44,44 L38,46 Z', '#17171b') + path('M64,30 L56,28 L56,44 L62,46 Z', '#17171b');
    // side air intakes
    s += path('M14,100 C22,98 28,104 28,116 L28,138 C22,134 18,130 16,126 Z', '#17171b', stroke(P.dd, 1.4)) +
      path('M86,100 C78,98 72,104 72,116 L72,138 C78,134 82,130 84,126 Z', '#17171b', stroke(P.dd, 1.4));
    // капля кабины с тенью и двойным бликом
    s += path('M52,61 C68,61 74,77 73,95 C72,119 62,143 52,155 C42,143 32,119 31,95 C30,77 36,61 52,61 Z', '#000', 'opacity="0.2"');
    s += path('M50,58 C66,58 72,74 71,92 C70,116 60,140 50,152 C40,140 30,116 29,92 C28,74 34,58 50,58 Z', 'url(#gl)', stroke(GLASS_EDGE, 1.8));
    s += path('M37,72 C40,64 46,62 50,62 C44,66 41,72 40,82 Z', '#fff', 'opacity="0.35"') +
      path('M47,66 C51,63 55,63 58,66 C53,66 49,70 47,76 Z', '#fff', 'opacity="0.2"');
    s += path('M50,96 C58,96 61,104 60,114 C58,126 54,134 50,140 C46,134 42,126 40,114 C39,104 42,96 50,96 Z', 'url(#rf)', stroke(P.d, 1.4) + ' opacity="0.92"');
    // антикрыло с тенью
    s += rect(6, 169, 92, 11, 3, '#000', 'opacity="0.26"');
    s += rect(30, 158, 4, 12, 1, P.dd) + rect(66, 158, 4, 12, 1, P.dd);
    s += rect(4, 166, 92, 11, 3, 'url(#bd)', stroke(P.dd, 2.4)) + rect(8, 168, 84, 3, 1.5, P.ll, 'opacity="0.65"') +
      rect(2, 162, 6, 18, 2, '#1d1d22') + rect(92, 162, 6, 18, 2, '#1d1d22');
    s += path('M24,30 L36,20 L38,24 L28,34 Z', HEAD, stroke(HEAD_EDGE, 1.1)) +
      path('M76,30 L64,20 L62,24 L72,34 Z', HEAD, stroke(HEAD_EDGE, 1.1));
    s += rect(20, 180, 60, 3, 1.5, TAIL);
    return s;
  },

  gold(P) {
    let s = shadow(8, 8, 84, 184, 26);
    s += tires(8, 84, [30, 140], 34, 3, 14);
    // pontoon fenders
    const fender = (x, y) => path(shellD(x, y, 26, 50, 13, 13), 'url(#bd)', stroke(P.dd, 2.4)) +
      path(`M${x + 5},${y + 12} C${x + 3},${y + 22} ${x + 3},${y + 30} ${x + 5},${y + 38}`, 'none', stroke(P.ll, 2.4) + ' opacity="0.6"');
    s += fender(8, 22) + fender(66, 22) + fender(8, 132) + fender(66, 132);
    // cigar body
    s += path('M50,6 C66,6 74,24 74,50 L74,160 C74,182 64,194 50,194 C36,194 26,182 26,160 L26,50 C26,24 34,6 50,6 Z', 'url(#bd)', stroke(P.dd, 2.6));
    s += rect(31, 34, 5, 130, 2.5, P.l, 'opacity="0.55"') + rect(65, 34, 4, 130, 2, P.d, 'opacity="0.4"');
    // gold trim: fender stripes, grille, exhausts
    s += line(21, 26, 21, 68, GOLD, 2) + line(79, 26, 79, 68, GOLD, 2) + line(21, 136, 21, 178, GOLD, 2) + line(79, 136, 79, 178, GOLD, 2);
    s += path('M40,10 C44,7 56,7 60,10 L58,14 C54,12 46,12 42,14 Z', GOLD, stroke(GOLD_D, 1));
    s += rect(22, 84, 6, 40, 3, GOLD, stroke(GOLD_D, 1)) + rect(72, 84, 6, 40, 3, GOLD, stroke(GOLD_D, 1));
    // number roundel
    s += circle(50, 46, 13, '#fffaf0', stroke(GOLD, 3)) +
      `<text x="50" y="53" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="19" text-anchor="middle" fill="#1d1d22">1</text>`;
    // windscreen
    s += path('M38,92 Q50,86 62,92 L60,97 Q50,93 40,97 Z', 'url(#gl)', stroke(GOLD, 1.6));
    // open cockpit
    s += path('M50,98 C60,98 63,104 63,114 C63,124 58,128 50,128 C42,128 37,124 37,114 C37,104 40,98 50,98 Z', '#211d1b', stroke(GOLD, 2));
    s += circle(50, 106, 5, 'none', stroke('#c9c2b0', 1.8));
    s += rect(43, 114, 14, 10, 4, '#8b4a2b');
    // headrest fairing
    s += path('M43,128 C43,126 57,126 57,128 L54,170 C53,176 47,176 46,170 Z', 'url(#bd)', stroke(P.dd, 1.8));
    s += path('M46,132 L48,168', 'none', stroke(P.ll, 2) + ' opacity="0.7"');
    s += line(50, 176, 50, 190, GOLD, 2);
    s += circle(30, 16, 5, HEAD, stroke(GOLD, 1.6)) + circle(70, 16, 5, HEAD, stroke(GOLD, 1.6));
    s += circle(36, 186, 3.5, TAIL, stroke(GOLD, 1.2)) + circle(64, 186, 3.5, TAIL, stroke(GOLD, 1.2));
    return s;
  },
};

export function svgFor(id, hex) {
  const P = palette(hex);
  const draw = MODELS[id] || MODELS[SVG_FALLBACK[id]] || MODELS.sedan;
  return wrap(draw(P), 100, 200, P);
}

// ---------- чехол скрытой машины ----------
export const TARP_SVG = (() => {
  const c = '#9aa1a9', d = '#6c737c', dd = '#434952', l = '#cbd1d8', ll = '#e5e9ee';
  const tarpP = { m: c, d, dd, l, ll, roof: '#b1b8c0' };
  const bodyD = 'M28,10 C40,6 60,6 72,10 C84,14 90,26 90,44 L91,150 C92,166 90,180 84,186 C70,192 30,192 16,186 C10,180 8,166 9,150 L10,44 C10,26 16,14 28,10 Z';
  let s = shadow(10, 10, 80, 180, 22) +
    tires(12, 76, [146], 26, 3, 10) +
    path(bodyD, 'url(#bd)', stroke(dd, 2.6)) +
    // объёмная драпировка над кабиной с тенью на капот и багажник
    path('M22,64 C36,58 68,58 82,64 L86,154 C72,160 32,160 18,154 Z', '#000', 'opacity="0.16"') +
    path('M20,60 C34,54 66,54 80,60 L84,150 C70,156 30,156 16,150 Z', 'url(#rf)', stroke(d, 1.4)) +
    // глубокие складки со светлой и тёмной гранью
    path('M22,20 C30,40 26,70 32,96', 'none', stroke(d, 2.6)) +
    path('M24.2,21 C32.2,41 28.2,71 34.2,95', 'none', stroke(ll, 1.6) + ' opacity="0.85"') +
    path('M78,22 C70,44 76,70 70,98', 'none', stroke(d, 2.6)) +
    path('M75.8,24 C67.8,45 73.8,70 67.8,97', 'none', stroke(l, 1.5) + ' opacity="0.75"') +
    path('M14,120 C24,128 22,150 30,170', 'none', stroke(d, 2.4)) +
    path('M16,121 C26,129 24,151 32,171', 'none', stroke(ll, 1.4) + ' opacity="0.7"') +
    path('M86,116 C76,130 80,150 72,174', 'none', stroke(d, 2.4)) +
    path('M83.5,117 C73.5,131 77.5,151 69.5,173', 'none', stroke(l, 1.4) + ' opacity="0.7"') +
    path('M38,168 C46,175 54,175 62,168', 'none', stroke(d, 2.2)) +
    path('M39,170 C46,177 54,177 61,170', 'none', stroke(ll, 1.2) + ' opacity="0.7"') +
    // строчка по краю
    path('M16,182 C30,188 70,188 84,182', 'none', `stroke="${dd}" stroke-width="1.4" stroke-dasharray="3 3"`) +
    // знак вопроса с падающей тенью
    circle(50, 104, 26, '#000', 'opacity="0.14"') +
    circle(50, 102, 24, '#ffffff', 'opacity="0.18"') +
    `<text x="52" y="127" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="58" text-anchor="middle" fill="#000" opacity="0.28">?</text>` +
    `<text x="50" y="124" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="58" text-anchor="middle" fill="#ffffff" stroke="${dd}" stroke-width="3" paint-order="stroke">?</text>`;
  return wrap(s, 100, 200, tarpP);
})();

// ---------- лут-кейсы ----------
function caseSvg(o) {
  const { body, bodyD, bodyL, lid, band, bandD, outline, glow, rays, lock = '#f2f2f2', lockD = '#555', planks } = o;
  let s = '<defs>';
  if (glow) s += `<radialGradient id="glow" cx="0.5" cy="0.55" r="0.5"><stop offset="0" stop-color="${glow}" stop-opacity="0.85"/><stop offset="0.6" stop-color="${glow}" stop-opacity="0.3"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>`;
  s += `<linearGradient id="bx" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bodyL}"/><stop offset="0.55" stop-color="${body}"/><stop offset="1" stop-color="${bodyD}"/></linearGradient>`;
  s += '</defs>';
  if (glow) s += circle(50, 56, 48, 'url(#glow)');
  if (rays) {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const x1 = 50 + Math.cos(a - 0.1) * 48, y1 = 55 + Math.sin(a - 0.1) * 48;
      const x2 = 50 + Math.cos(a + 0.1) * 48, y2 = 55 + Math.sin(a + 0.1) * 48;
      s += path(`M50,55 L${f(x1)},${f(y1)} L${f(x2)},${f(y2)} Z`, rays, 'opacity="0.35"');
    }
  }
  s += rect(13, 86, 78, 9, 4.5, '#000', 'opacity="0.24"');
  // корпус кейса с фасками
  s += rect(14, 44, 72, 46, 5, 'url(#bx)', stroke(outline, 3));
  if (planks) for (const py of [59, 74]) s += line(17, py, 83, py, bodyD, 2);
  s += rect(17, 48, 4.5, 38, 2, '#fff', 'opacity="0.28"') +
    rect(78.5, 48, 4.5, 38, 2, '#000', 'opacity="0.2"') +
    rect(17, 83, 66, 4, 1.5, '#000', 'opacity="0.2"');
  // падающая тень крышки на корпус
  s += rect(15, 47, 70, 5.5, 1, '#000', 'opacity="0.28"');
  // крышка с фаской и бликом
  s += rect(10, 32, 80, 16, 5, lid, stroke(outline, 3));
  s += rect(13, 34.5, 74, 3.8, 1.8, '#fff', 'opacity="0.42"') +
    rect(13, 43.5, 74, 2.8, 1.2, '#000', 'opacity="0.2"');
  // вертикальная стяжка с бликом
  s += rect(43, 32, 14, 58, 2, band, stroke(bandD, 2)) +
    rect(45, 34, 3.5, 54, 1.2, '#fff', 'opacity="0.42"');
  // угловые заклёпки с бликом
  for (const [cx, cy] of [[14, 44], [86, 44], [14, 90], [86, 90]]) s += circle(cx, cy, 3.4, band, stroke(bandD, 1.4)) + circle(cx - 1, cy - 1, 1.1, '#fff', 'opacity="0.65"');
  // объёмный замок с тенью и бликом
  s += rect(43.5, 44, 16, 15, 3, '#000', 'opacity="0.25"') +
    rect(42, 42, 16, 15, 3, lock, stroke(lockD, 2)) +
    rect(44, 43.5, 12, 2.5, 1, '#fff', 'opacity="0.7"') +
    circle(50, 48.5, 2.6, lockD) + rect(49, 49.5, 2, 5, 1, lockD);
  return s;
}

function sparkle(x, y, r, c) {
  return path(`M${x},${y - r} Q${x + r * 0.2},${y - r * 0.2} ${x + r},${y} Q${x + r * 0.2},${y + r * 0.2} ${x},${y + r} Q${x - r * 0.2},${y + r * 0.2} ${x - r},${y} Q${x - r * 0.2},${y - r * 0.2} ${x},${y - r} Z`, c);
}

export const CASE_SVG = {
  common: wrap(caseSvg({
    body: '#5d7189', bodyL: '#7f93ab', bodyD: '#4a5b70', lid: '#6f849c',
    band: '#b9c2cc', bandD: '#6d7783', outline: '#33404f', lock: '#d9dee4', lockD: '#4a5563', planks: true,
  }), 100, 100),
  rare: wrap(caseSvg({
    body: '#6a2fb8', bodyL: '#9a5ee8', bodyD: '#4c1f88', lid: '#8a4ee0',
    band: '#e3c8ff', bandD: '#7b45c4', outline: '#35145f', glow: '#c77dff', lock: '#f4eaff', lockD: '#5b2a99',
  }) + sparkle(16, 18, 5, '#f0dcff') + sparkle(86, 24, 4, '#f0dcff'), 100, 100),
  legendary: wrap(caseSvg({
    body: '#c8901a', bodyL: '#f3c843', bodyD: '#9a6c0e', lid: '#f0be32',
    band: '#fff2b8', bandD: '#b07d12', outline: '#6e4a06', glow: '#ffd75e', rays: '#ffe58a', lock: '#fff8dc', lockD: '#8a5f08',
  }) + sparkle(14, 20, 7, '#fff7cf') + sparkle(88, 18, 5, '#fff7cf') + sparkle(84, 80, 4, '#fff') + sparkle(30, 30, 3, '#fff'), 100, 100),
};
