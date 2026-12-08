const ALL_MODELS = [
  'sedan', 'hatch', 'van', 'pickup', 'crossover', 'taxi', 'wagon', 'business',
  'suv', 'muscle', 'police', 'sport', 'limo', 'cabrio', 'rally', 'super', 'hyper', 'gold',
  'icecream', 'ambulance', 'towtruck', 'buggy', 'firetruck', 'monster',
];
export const AI_TOP_MODELS = new Set(ALL_MODELS);
export const AI_SHOWROOM_MODELS = new Set(ALL_MODELS);
export const AI_CASES = {
  free: 'assets/cases/free.webp',
  common: 'assets/cases/common.webp',
  rare: 'assets/cases/rare.webp',
};

export function topSpriteURL(id) {
  return AI_TOP_MODELS.has(id) ? 'assets/cars/top/' + id + '.webp' : null;
}

export function showroomURL(id) {
  return AI_SHOWROOM_MODELS.has(id) ? 'assets/cars/showroom/' + id + '.webp' : null;
}

export function caseArtURL(key) {
  return AI_CASES[key] || null;
}

function parseHex(hex) {
  let h = String(hex || '#e63946').trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isNaN(n) ? [230, 57, 70] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

/**
 * Recolor glossy red (#e63946) top-down sprite paint to targetHex and apply grounded 2.5D shadow.
 */
export function recolorRedPaintCanvas(img, targetHex, w, h) {
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = cw;
  srcCanvas.height = ch;
  const sctx = srcCanvas.getContext('2d');

  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.min((cw * 0.96) / iw, (ch * 0.96) / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (cw - dw) / 2;
  const dy = (ch - dh) / 2;
  sctx.drawImage(img, dx, dy, dw, dh);

  if (String(targetHex || '').toLowerCase() !== '#e63946') {
    const id = sctx.getImageData(0, 0, cw, ch);
    const d = id.data;
    const [tr, tg, tb] = parseHex(targetHex);
    const [th, ts, tl] = rgbToHsl(tr, tg, tb);
    const isPearlWhite = ts < 0.18 && tl > 0.75;

    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const redness = r - Math.max(g, b);
      if (redness <= 10) continue;

      const [ph, ps, pl] = rgbToHsl(r, g, b);
      const distRed = Math.min(ph, 1 - ph);
      if (distRed > 0.072) continue;

      const hueMask = 1 - Math.max(0, (distRed - 0.045) / 0.027);
      const redMask = Math.min(1, Math.max(0, (redness - 12) / 22));
      const satMask = Math.min(1, Math.max(0, (ps - 0.14) / 0.16));
      const mask = hueMask * redMask * satMask;
      if (mask <= 0.01) continue;

      let nh = th, ns = ps, nl = pl;
      if (isPearlWhite) {
        ns = Math.min(0.06, ps * 0.06);
        nl = Math.min(0.99, 0.48 + Math.pow(pl, 0.55) * 0.50);
      } else {
        ns = Math.min(1, ps * (0.65 + 0.50 * ts));
        const hl = pl > 0.84 ? Math.max(0, 1 - (pl - 0.84) / 0.16) : 1;
        ns *= (0.35 + 0.65 * hl);
        const lShift = tl - 0.56;
        const boost = th >= 0.10 && th <= 0.52 ? 0.08 * (1 - pl) : 0;
        nl = Math.max(0.06, Math.min(0.97, pl + lShift * (1 - Math.abs(pl - 0.5) * 1.15) + boost));
      }

      const [rr, gg, bb] = hslToRgb(nh, ns, nl);
      d[i] = Math.round(r + (rr - r) * mask);
      d[i + 1] = Math.round(g + (gg - g) * mask);
      d[i + 2] = Math.round(b + (bb - b) * mask);
    }
    sctx.putImageData(id, 0, 0);
  }

  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = out.getContext('2d');
  octx.save();
  octx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  octx.shadowBlur = cw * 0.06;
  octx.shadowOffsetX = cw * 0.03;
  octx.shadowOffsetY = cw * 0.025;
  octx.drawImage(srcCanvas, 0, 0);
  octx.restore();
  return out;
}
