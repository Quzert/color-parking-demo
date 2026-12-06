// Звуки синтезируются WebAudio — без файлов и лицензий.
let ctx = null, muted = false, paused = false;

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended' && !paused) ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'sine', vol = 0.12, slide = 0, delay = 0, filter = 0 } = {}) {
  if (muted || paused) return;
  try {
    const c = ac(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; o.connect(f); node = f; }
    node.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch {}
}

export const sfx = {
  tap: () => tone(700, 0.05, { type: 'triangle', vol: 0.08 }),
  engine: () => { tone(70, 0.35, { type: 'sawtooth', vol: 0.09, slide: 1.9, filter: 600 }); tone(140, 0.3, { type: 'square', vol: 0.03, slide: 1.6, filter: 900 }); },
  horn: () => { tone(330, 0.16, { type: 'square', vol: 0.05, filter: 1500 }); tone(415, 0.16, { type: 'square', vol: 0.05, filter: 1500 }); },
  complete: () => [784, 988, 1175].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.1, delay: i * 0.07 })),
  coin: () => { tone(1320, 0.08, { type: 'square', vol: 0.04 }); tone(1760, 0.12, { type: 'square', vol: 0.04, delay: 0.06 }); },
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.12, delay: i * 0.1 })),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.1, delay: i * 0.12 })),
  tick: () => tone(1800, 0.025, { type: 'square', vol: 0.03 }),
  reveal: (rank) => [523, 659, 784, 1046, 1318, 1568].slice(0, 2 + rank).forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.11, delay: i * 0.08 })),
  barrier: () => tone(220, 0.25, { type: 'triangle', vol: 0.08, slide: 1.5 }),
};

export function setMuted(m) { muted = m; }
// площадки требуют глушить звук на время рекламы и при сворачивании
export function setAdPaused(p) {
  paused = p;
  try { if (ctx) p ? ctx.suspend() : ctx.resume(); } catch {}
}
