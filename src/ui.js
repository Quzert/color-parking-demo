// DOM-интерфейс: HUD, гараж, кейсы с рулеткой, настройки, экран победы.
import { MODELS, MODEL, CLASSES, CLASS_ORDER, CASES, COLORS, MAX_CAR_LEVEL, PASSIVE_CAP_HOURS, TOW_ROPE_PRICE, MAX_ROPES } from './config.js';
import { carCoin, carIncome, carValue, garageValue, incomePerHour, pendingIncome, collectIncome, passiveFull,
  buyCase, rollCase, grantCar, freeCaseReady, useFreeCase } from './meta.js';
import { svgFor, CASE_SVG } from './cars.js';
import { svgURL } from './render.js';
import { showroomURL, caseArtURL } from './assets.js';
import { platform } from './platform.js';
import { t, setLang, getLang, LANGS } from './i18n.js';
import { sfx, setMuted } from './audio.js';
import { bossMovesLeft, formatBossTime } from './boss.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString(getLang() === 'en' ? 'en-US' : getLang());
let ctx; // { save(), persist, actions, finishLevel, game }
const S = () => ctx.save();
const now = () => platform.now();

// цвет машины в гараже: фиксированный «родной» цвет модели
const homeColor = (id) => COLORS[MODELS.findIndex((m) => m.id === id) % COLORS.length];
const urlCache = new Map();
const carURL = (id, color = homeColor(id)) => {
  const sr = showroomURL(id);
  if (sr) return sr;
  const k = id + color;
  if (!urlCache.has(k)) urlCache.set(k, svgURL(svgFor(id, color)));
  return urlCache.get(k);
};
const carImgClass = (id) => (showroomURL(id) ? 'car-art is-wide' : 'car-art is-top');

function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
const icon = (name) => `<svg class="ico" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let activeOverlay = null, returnFocus = null;

function restoreFocus() {
  const target = returnFocus;
  returnFocus = null;
  if (target?.isConnected && target.getClientRects().length) { target.focus({ preventScroll: true }); return true; }
  return false;
}

function focusOverlay(next) {
  if (activeOverlay !== next) return;
  const target = next.querySelector('[data-autofocus]:not([disabled])') || next.querySelector(FOCUSABLE);
  if (target) target.focus({ preventScroll: true });
  else { next.tabIndex = -1; next.focus({ preventScroll: true }); }
}

function overlay(id) {
  if (id !== 'spin' && spinning) cancelSpin?.();
  const next = $(id);
  if (activeOverlay === next && !next.classList.contains('hidden')) return;
  if (!activeOverlay) {
    const current = document.activeElement;
    if (current instanceof HTMLElement && current.getClientRects().length) returnFocus = current;
  }
  document.querySelectorAll('.overlay').forEach((o) => {
    const hide = o !== next;
    o.classList.toggle('hidden', hide);
    o.toggleAttribute('aria-hidden', hide);
  });
  activeOverlay = next;
  focusOverlay(next);
  requestAnimationFrame(() => {
    if (activeOverlay === next && !next.contains(document.activeElement)) focusOverlay(next);
  });
}

function closeAll(restore = true) {
  if (spinning) cancelSpin?.();
  document.querySelectorAll('.overlay').forEach((o) => { o.classList.add('hidden'); o.setAttribute('aria-hidden', 'true'); });
  activeOverlay = null;
  ui.refresh();
  if (restore && !restoreFocus()) {
    const current = document.activeElement;
    if (current instanceof HTMLElement && current.closest('.overlay')) current.blur();
  }
}

function hideOverlay(id, restore = false) {
  if (id === 'spin' && spinning) cancelSpin?.();
  const node = $(id);
  if (!node) return;
  const wasActive = activeOverlay === node;
  node.classList.add('hidden');
  node.setAttribute('aria-hidden', 'true');
  if (!wasActive) return;
  activeOverlay = null;
  if (restore) restoreFocus(); else returnFocus = null;
}

document.addEventListener('keydown', (e) => {
  if (!activeOverlay || activeOverlay.classList.contains('hidden')) return;
  if (e.key === 'Escape' && ['garage', 'cases', 'settings', 'restartConfirm', 'ropeModal'].includes(activeOverlay.id)) {
    e.preventDefault(); sfx.tap(); closeAll(); return;
  }
  if (e.key !== 'Tab') return;
  const items = [...activeOverlay.querySelectorAll(FOCUSABLE)].filter((x) => x.getClientRects().length);
  if (!items.length) { e.preventDefault(); return; }
  const first = items[0], last = items[items.length - 1], current = document.activeElement;
  if (!items.includes(current)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (e.shiftKey && current === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && current === last) { e.preventDefault(); first.focus(); }
});

let toastTimer;
let winResolve = null, winTotal = 0;
let casePending = false, spinning = false;
let cancelSpin = null;
let lastBossKey = '', lastRelayKey = '';

function refreshPanels() {
  if (!ctx) return;
  if (!$('garage').classList.contains('hidden')) renderIncome();
  if (!$('cases').classList.contains('hidden')) renderCases();
  if (!$('ropeModal').classList.contains('hidden')) ui.refreshRopeModal();
}

async function rewarded(apply) {
  const job = ctx.game.runRewarded(apply);
  refreshPanels(); // runRewarded выставляет блокировку до первого await
  try { return await job; } finally { refreshPanels(); }
}

export const ui = {
  init(c) {
    ctx = c;
    $('undo').onclick = () => ctx.actions.undo();
    $('hint').onclick = () => ctx.actions.hint();
    $('extra').onclick = () => ctx.actions.extraLane();
    $('rope').onclick = () => ctx.actions.toggleRope();
    $('ropeBuyCoins').onclick = () => ctx.actions.buyRopeCoins();
    $('ropeWatchAd').onclick = () => ctx.actions.buyRopeAd();
    $('restart').onclick = () => {
      if (ctx.game.busy() || ctx.game.rewardedPending() || ctx.game.hintPending?.() || ctx.game.transitioning?.() || ctx.game.finishing?.()) return;
      const relay = ctx.game.relay?.();
      const multiStage = Boolean(relay && relay.stageIndex > 0);
      $('restartStage').classList.toggle('hidden', !multiStage);
      $('restartText').textContent = t(multiStage ? 'restartRelayText' : 'restartText');
      $('restartAccept').textContent = t(multiStage ? 'restartFull' : 'restartAction');
      overlay('restartConfirm');
    };
    $('restartCancel').onclick = () => { sfx.tap(); closeAll(); };
    $('restartStage').onclick = () => {
      if (ctx.game.busy() || ctx.game.finishing?.()) { closeAll(); return; }
      sfx.tap(); closeAll(); ctx.actions.restartStage();
    };
    $('restartAccept').onclick = () => {
      if (ctx.game.busy() || ctx.game.finishing?.()) { closeAll(); return; }
      sfx.tap(); closeAll(); ctx.actions.restart();
    };
    $('retryBoss').onclick = () => {
      if (ctx.game.busy() || ctx.game.rewardedPending()) return;
      sfx.tap(); ui.hideLose(); ctx.actions.restart();
    };
    $('garageBtn').onclick = () => {
      if (ctx.game.rewardedPending() || ctx.game.hintPending?.() || ctx.game.transitioning?.() || ctx.game.finishing?.()) return;
      sfx.tap(); openGarage();
    };
    $('casesBtn').onclick = () => {
      if (ctx.game.rewardedPending() || ctx.game.hintPending?.() || ctx.game.transitioning?.() || ctx.game.finishing?.()) return;
      sfx.tap(); openCases();
    };
    $('settingsBtn').onclick = () => {
      if (ctx.game.rewardedPending() || ctx.game.hintPending?.() || ctx.game.transitioning?.() || ctx.game.finishing?.()) return;
      sfx.tap(); openSettings();
    };
    document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => { sfx.tap(); closeAll(); }));
    $('next').onclick = () => { if (!ctx.game.rewardedPending()) finishWin(1); };
    $('x2').onclick = () => {
      if (ctx.game.rewardedPending() || $('win').classList.contains('hidden')) return;
      rewarded(() => $('win').classList.contains('hidden') ? null : finishWin(2));
    };
    setInterval(() => { ui.refresh(); if (!$('garage').classList.contains('hidden')) renderIncome(); if (!$('cases').classList.contains('hidden')) renderCases(); }, 1000);
    applyTexts();
    ui.refresh();
  },

  refresh() {
    if (!ctx) return;
    const s = S();
    $('lvl').textContent = `${t('level')} ${s.level}`;
    $('gvText').textContent = `${t('value')}: ${fmt(garageValue(s))}`;
    const pending = ctx.game.boss?.()?.failed ? 0 : ctx.game.pendingCoins();
    const coinEl = $('coinCount');
    if (pending > 0) {
      coinEl.innerHTML = `${fmt(s.coins)}<small class="coin-pending">+${fmt(pending)}</small>`;
    } else {
      coinEl.textContent = fmt(s.coins);
    }
    const finishing = Boolean(ctx.game.finishing?.());
    const busyUI = ctx.game.rewardedPending() || Boolean(ctx.game.hintPending?.()) || Boolean(ctx.game.transitioning?.());
    const lockPlayUI = busyUI || ctx.game.busy() || finishing;
    $('undo').disabled = !ctx.actions.canUndo() || ctx.game.busy();
    $('restart').disabled = lockPlayUI;
    $('hint').disabled = lockPlayUI;
    $('extra').disabled = lockPlayUI || ctx.actions.extraUsed();
    $('garageBtn').disabled = busyUI || finishing;
    $('casesBtn').disabled = busyUI || finishing;
    $('settingsBtn').disabled = busyUI || finishing;
    $('next').disabled = ctx.game.rewardedPending();
    $('x2').disabled = ctx.game.rewardedPending();
    $('garageBadge').classList.toggle('hidden', pendingIncome(s, now()) < 20 && !passiveFull(s, now()));
    $('casesBadge').classList.toggle('hidden', !(freeCaseReady(s, now()) || s.coins >= CASES.common.price));
    ui.refreshBoss(ctx.game.boss?.());
    ui.refreshRelay(ctx.game.relay?.());
    ui.refreshRope(ctx.game.ropeInfo?.());
  },

  pulseCoins() {
    const c = $('coins');
    if (!c) return;
    c.classList.remove('coin-pop');
    void c.offsetWidth;
    c.classList.add('coin-pop');
  },

  refreshRelay(relay) {
    if (!relay || relay.totalStages < 2) {
      if (lastRelayKey === 'none') return;
      lastRelayKey = 'none';
      $('relayTag').classList.add('hidden');
      $('relayHud').classList.add('hidden');
      $('relayHud').innerHTML = '';
      return;
    }
    const doneSet = new Set(relay.completedStages || []);
    const key = `${relay.stageIndex}|${relay.totalStages}|${[...doneSet].join(',')}|${getLang()}`;
    if (key === lastRelayKey) return;
    lastRelayKey = key;
    $('relayTag').classList.remove('hidden');
    const hud = $('relayHud');
    hud.classList.remove('hidden');
    const parts = [];
    for (let i = 0; i < relay.totalStages; i++) {
      if (i > 0) parts.push('<span class="relay-arrow" aria-hidden="true">→</span>');
      const cls = doneSet.has(i) ? 'done' : i === relay.stageIndex ? 'active' : '';
      parts.push(`<span class="relay-step ${cls}">${i + 1}</span>`);
    }
    hud.innerHTML = parts.join('');
    hud.setAttribute('aria-label', t('relayStageAria', { n: relay.stageIndex + 1, total: relay.totalStages }));
  },

  refreshRope(info) {
    const btn = $('rope'), bar = $('bar');
    if (!info || !info.visible) {
      btn.classList.add('hidden');
      btn.classList.remove('active', 'empty');
      btn.setAttribute('aria-pressed', 'false');
      bar.classList.remove('has-rope');
      return;
    }
    btn.classList.remove('hidden');
    bar.classList.add('has-rope');
    $('ropeCount').textContent = String(info.count);
    btn.classList.toggle('active', Boolean(info.active));
    btn.classList.toggle('empty', info.count <= 0);
    btn.setAttribute('aria-pressed', info.active ? 'true' : 'false');
    btn.setAttribute('aria-label', info.active ? t('ropeActiveAria') : `${t('towRope')}: ${info.count}`);
    btn.disabled = Boolean(info.disabled);
  },

  refreshRopeModal() {
    const s = S();
    const pending = ctx.game.rewardedPending();
    const ropes = typeof s.ropes === 'number' ? s.ropes : 0;
    $('ropeBalance').innerHTML = `${icon('coin')}<span>${t('ropeBalance', { n: fmt(s.coins) })}</span>`;
    $('ropeBuyCoins').innerHTML = `${t('ropeBuy')} · ${icon('coin')}<span>${fmt(TOW_ROPE_PRICE)}</span>`;
    $('ropeBuyCoins').disabled = pending || s.coins < TOW_ROPE_PRICE || ropes >= MAX_ROPES;
    $('ropeWatchAd').innerHTML = `${t('ropeWatchAd')} <i>AD</i>`;
    $('ropeWatchAd').disabled = pending || ropes >= MAX_ROPES;
  },

  openRopeModal() {
    ui.refreshRopeModal();
    overlay('ropeModal');
  },

  closeRopeModal(restore = true) {
    hideOverlay('ropeModal', restore);
  },

  refreshBoss(boss) {
    if (!boss) {
      if (lastBossKey === 'none') return;
      lastBossKey = 'none';
      $('bossTag').classList.add('hidden');
      const hud = $('bossHud');
      hud.classList.add('hidden');
      hud.classList.remove('waiting', 'warn-low');
      return;
    }
    let iconHref = '#i-clock', text = '', waiting = false, warn = false, aria = '';
    if (boss.type === 'time') {
      text = formatBossTime(boss.leftMs);
      waiting = !boss.started;
      warn = boss.started && boss.leftMs <= 15000;
      aria = t('bossTimerAria', { v: text });
    } else if (boss.type === 'moves') {
      const left = bossMovesLeft(boss);
      iconHref = '#i-route';
      text = String(left);
      warn = left <= 5;
      aria = t('bossMovesAria', { v: text });
    } else {
      return;
    }
    const key = `${boss.type}|${text}|${waiting ? 1 : 0}|${warn ? 1 : 0}|${getLang()}`;
    if (key === lastBossKey) return;
    lastBossKey = key;
    $('bossTag').classList.remove('hidden');
    const hud = $('bossHud');
    hud.classList.remove('hidden');
    hud.classList.toggle('waiting', waiting);
    hud.classList.toggle('warn-low', warn);
    const iconEl = $('bossHudIcon');
    if (iconEl.getAttribute('href') !== iconHref) iconEl.setAttribute('href', iconHref);
    $('bossHudText').textContent = text;
    hud.setAttribute('aria-label', aria);
  },

  toast(msg, ms = 2400, variant = '') {
    const e = $('toast');
    e.textContent = msg;
    e.classList.toggle('intro', variant === 'intro');
    e.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => e.classList.remove('show', 'intro'), ms);
  },

  isOpen: () => [...document.querySelectorAll('.overlay')].some((o) => !o.classList.contains('hidden')),

  showWin(total, bonus = 0, bonusKey = 'bossBonus') {
    winTotal = total;
    $('winSum').innerHTML = `${icon('coin')}<span>+${fmt(total)}</span>`;
    const note = $('winBossNote');
    if (bonus > 0) {
      note.textContent = t(bonusKey, { n: fmt(bonus) });
      note.classList.remove('hidden');
    } else {
      note.textContent = '';
      note.classList.add('hidden');
    }
    $('x2').innerHTML = `${t('x2')} <small>+${fmt(total)}</small><i>AD</i>`;
    overlay('win');
  },
  hideWin() { hideOverlay('win'); },
  showLose(reason) {
    $('loseTitle').textContent = t(reason === 'moves' ? 'loseMovesTitle' : 'loseTimeTitle');
    $('loseText').textContent = t(reason === 'moves' ? 'loseMovesText' : 'loseTimeText');
    overlay('lose');
  },
  hideLose() { hideOverlay('lose'); },
  clickNext: () => finishWin(1),

  chooseSave(local, cloud) {
    return new Promise((resolve) => {
      $('saveConflictTitle').textContent = t('saveConflict');
      $('saveConflictText').textContent = t('saveConflictText');
      $('localSaveLabel').textContent = t('localSave');
      $('cloudSaveLabel').textContent = t('cloudSave');
      const info = (s) => {
        const stamp = Number(s.savedAt);
        const date = Number.isFinite(stamp) && stamp > 0 ? new Date(stamp).toLocaleString(getLang()) : t('unknownDate');
        return [`${t('level')} ${s.level}`, `${t('coins')}: ${fmt(s.coins)}`, `${t('value')}: ${fmt(garageValue(s))}`, `${t('saved')}: ${date}`].join('\n');
      };
      $('localSaveInfo').textContent = info(local);
      $('cloudSaveInfo').textContent = info(cloud);
      const choose = (s) => {
        $('useLocal').disabled = true; $('useCloud').disabled = true;
        closeAll(false);
        resolve(s);
      };
      $('useLocal').disabled = false; $('useCloud').disabled = false;
      $('useLocal').onclick = () => choose(local);
      $('useCloud').onclick = () => choose(cloud);
      overlay('saveConflict');
    });
  },

  // подарочный кейс после первого уровня: гарантированно необычная машина
  openGift() {
    return new Promise((resolve) => {
      const pool = MODELS.filter((m) => m.cls === 'uncommon');
      const id = pool[Math.floor(Math.random() * pool.length)].id;
      const res = grantCar(S(), id, now());
      ctx.persist();
      spin('common', res, t('gift'), resolve);
    });
  },
};

function finishWin(mult) {
  if ($('win').classList.contains('hidden')) return Promise.resolve();
  closeAll(false);
  sfx.coin();
  return ctx.finishLevel(winTotal * mult);
}

function applyTexts() {
  document.title = t('title');
  document.querySelectorAll('[data-t]').forEach((e) => (e.textContent = t(e.dataset.t)));
  document.querySelectorAll('[data-aria]').forEach((e) => e.setAttribute('aria-label', t(e.dataset.aria)));
  lastBossKey = '';
  lastRelayKey = '';
  if (ctx) {
    ui.refreshBoss(ctx.game.boss?.());
    ui.refreshRelay(ctx.game.relay?.());
    ui.refreshRope(ctx.game.ropeInfo?.());
    if (!$('ropeModal').classList.contains('hidden')) ui.refreshRopeModal();
  }
  if (ctx && !$('cases').classList.contains('hidden')) renderCases();
}

// ---------- гараж ----------
function openGarage() {
  const s = S();
  $('garageGrid').innerHTML = '';
  for (const cls of CLASS_ORDER) {
    for (const m of MODELS.filter((x) => x.cls === cls)) {
      const lvl = s.garage[m.id];
      const card = el('div', `car-card ${lvl ? '' : 'locked'}`);
      card.style.setProperty('--cls', CLASSES[cls].color);
      card.innerHTML = `
        <div class="cls">${t(cls)}</div>
        <div class="car-stage"><img class="${carImgClass(m.id)}" src="${carURL(m.id)}" alt=""></div>
        <div class="name">${lvl ? t('m_' + m.id) : '???'}</div>
        ${lvl ? `<div class="stats"><b>${t('lv')} ${lvl}${lvl >= MAX_CAR_LEVEL ? ' ' + icon('star') : ''}</b>
          <span>+${carIncome(m.id, lvl)}${t('perHour')}</span><span class="coin-line">${icon('coin')}${carCoin(m.id, lvl)} ${t('perCar')}</span></div>` : ''}`;
      $('garageGrid').append(card);
    }
  }
  renderIncome();
  overlay('garage');
}

function renderIncome() {
  const s = S(), p = pendingIncome(s, now());
  $('gValue').textContent = `${t('value')}: ${fmt(garageValue(s))}`;
  $('gIncome').textContent = `${t('income')}: ${fmt(incomePerHour(s))}${t('perHour')}`;
  const ms = Math.max(0, now() - s.lastCollect), cap = PASSIVE_CAP_HOURS * 3600000;
  $('gBar').style.width = `${Math.min(100, (ms / cap) * 100)}%`;
  $('gFull').classList.toggle('hidden', !passiveFull(s, now()));
  $('collect').innerHTML = `<span>${t('collect')} +${fmt(p)}</span>${icon('coin')}`;
  const pending = ctx.game.rewardedPending();
  $('collect').disabled = pending || p <= 0;
  $('collect2').disabled = pending || p <= 0;
  $('collect').onclick = () => {
    if (ctx.game.rewardedPending()) return;
    const a = collectIncome(S(), now(), 1); if (a) { sfx.coin(); ctx.persist(); renderIncome(); }
  };
  $('collect2').onclick = () => {
    if (ctx.game.rewardedPending() || pendingIncome(S(), now()) <= 0) return;
    rewarded(() => {
      if (pendingIncome(S(), now()) <= 0) return;
      collectIncome(S(), now(), 2); sfx.coin(); ctx.persist(); renderIncome();
    });
  };
}

// ---------- кейсы ----------
function openCases() { renderCases(); overlay('cases'); }

function renderCases() {
  const s = S(), box = $('caseList');
  const freeReady = freeCaseReady(s, now());
  const locked = casePending || spinning || ctx.game.rewardedPending();
  const items = [
    { key: 'free', art: CASE_SVG.common, title: t('case_free'), odds: CASES.common.odds,
      btn: freeReady ? `${t('open')} <i>AD</i>` : t('inMin', { n: Math.ceil((s.freeCaseAt - now()) / 60000) }), disabled: locked || !freeReady },
    { key: 'common', art: CASE_SVG.common, title: t('case_common'), odds: CASES.common.odds, btn: `${icon('coin')}<span>${fmt(CASES.common.price)}</span>`, disabled: locked || s.coins < CASES.common.price },
    { key: 'rare', art: CASE_SVG.rare, title: t('case_rare'), odds: CASES.rare.odds, btn: `${icon('coin')}<span>${fmt(CASES.rare.price)}</span>`, disabled: locked || s.coins < CASES.rare.price },
  ];
  items.forEach((it, index) => {
    let c = box.children[index];
    if (!c || c.dataset.key !== it.key) {
      const card = el('div', `case-card case-${it.key}`);
      card.dataset.key = it.key;
      card.innerHTML = `<img class="case-art" alt=""><div class="case-info"><h3></h3><div class="odds"></div></div><button class="buy"></button>`;
      if (c) box.replaceChild(card, c); else box.append(card);
      c = card;
    }
    const img = c.querySelector('.case-art');
    const artSrc = caseArtURL(it.key) || svgURL(it.art);
    if (img.getAttribute('src') !== artSrc) img.src = artSrc;
    c.querySelector('h3').textContent = it.title;
    c.querySelector('.odds').innerHTML = Object.entries(it.odds).filter(([, p]) => p > 0)
      .map(([cl, p]) => `<span style="color:${CLASSES[cl].color}">${t(cl)} ${p}%</span>`).join('');
    const b = c.querySelector('.buy');
    b.innerHTML = it.btn; // заменяется только содержимое, сама кнопка и её фокус сохраняются
    b.disabled = it.disabled;
    b.setAttribute('aria-label', `${it.title}: ${b.textContent.trim()}`);
    b.onclick = () => openCase(it.key);
  });
}

async function openCase(key) {
  if (casePending || spinning || ctx.game.rewardedPending()) return;
  casePending = true;
  renderCases();
  try {
    const s = S();
    let res;
    if (key === 'free') {
      if (!freeCaseReady(s, now())) return;
      await rewarded(() => {
        if (!freeCaseReady(S(), now())) return; // реклама могла завершиться после другого действия
        res = useFreeCase(S(), now());
        ctx.persist();
        spin('common', res, null, () => { openCases(); });
      });
    } else {
      res = buyCase(s, key, now());
      if (!res) return ui.toast(t('notEnough'));
      ctx.persist();
      spin(key === 'rare' ? 'rare' : 'common', res, null, () => { openCases(); });
    }
  } finally {
    casePending = false;
    if (!$('cases').classList.contains('hidden')) renderCases();
  }
}

// рулетка: лента из машин, плавное замедление на выпавшей
function spin(caseType, res, title, onDone) {
  if (spinning) return;
  spinning = true;
  let finished = false, timer = null, speedTimer = null;
  cancelSpin = () => {
    finished = true;
    clearTimeout(timer);
    clearTimeout(speedTimer);
    spinning = false;
    cancelSpin = null;
  };
  overlay('spin');
  $('spinTitle').textContent = title || t(caseType === 'rare' ? 'case_rare' : 'case_common');
  $('result').classList.add('hidden');
  const speed = $('speedSpin');
  speed.textContent = t('speedUp'); speed.disabled = true; speed.onclick = null;
  speed.classList.remove('hidden');
  const strip = $('strip');
  strip.innerHTML = '';
  strip.style.transition = 'none';
  strip.style.transform = 'translateX(0)';
  const N = 44, WIN = 38;
  for (let i = 0; i < N; i++) {
    const id = i === WIN ? res.id : rollCase(caseType === 'rare' ? 'rare' : 'common');
    const it = el('div', 'spin-item');
    it.style.setProperty('--cls', CLASSES[MODEL[id].cls].color);
    it.innerHTML = `<img class="${carImgClass(id)}" src="${carURL(id)}" alt="">`;
    strip.append(it);
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (finished || !spinning) return;
    // BUG-09: offsetWidth и gap из computed style не зависят от pop-анимации оверлея (transform: scale).
    const gap = parseFloat(getComputedStyle(strip).gap) || 0;
    const item = strip.children[0].offsetWidth + gap;
    const vw = $('spinWindow').clientWidth;
    const jitter = (Math.random() - 0.5) * item * 0.6;
    const target = WIN * item + item / 2 - vw / 2 + jitter;
    strip.style.transition = 'transform 4.2s cubic-bezier(0.08, 0.6, 0.12, 1)';
    strip.style.transform = `translateX(${-target}px)`;
    let lastIdx = -1;
    const tick = () => {
      if (finished || !spinning || !$('result').classList.contains('hidden') || $('spin').classList.contains('hidden')) return;
      const m = new DOMMatrixReadOnly(getComputedStyle(strip).transform);
      const idx = Math.floor((-m.m41 + vw / 2) / item);
      if (idx !== lastIdx) { lastIdx = idx; sfx.tick(); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const finish = () => {
      if (finished || !spinning) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(speedTimer);
      speed.disabled = true;
      showResult(res, onDone, caseType);
    };
    timer = setTimeout(finish, 4400);
    speed.disabled = false;
    speed.onclick = () => {
      if (finished || !spinning) return;
      speed.disabled = true;
      for (const a of strip.getAnimations()) a.playbackRate = 6;
      strip.style.transitionDuration = '0.7s';
      clearTimeout(timer);
      speedTimer = setTimeout(finish, 720);
    };
  }));
}

function showResult(res, onDone, caseType) {
  $('speedSpin').classList.add('hidden');
  const m = MODEL[res.id], rank = CLASS_ORDER.indexOf(m.cls);
  sfx.reveal(rank);
  const r = $('result');
  r.style.setProperty('--cls', CLASSES[m.cls].color);
  const lvl = S().garage[res.id];
  r.innerHTML = `
    <div class="res-head">${res.isNew ? t('newCar') : res.maxed ? t('maxed', { n: res.coins }) : t('dupe', { n: res.level })}${res.maxed ? icon('coin') : ''}</div>
    <div class="res-stage"><img class="${carImgClass(res.id)}" src="${carURL(res.id)}" alt=""></div>
    <div class="res-cls">${t(m.cls)}</div>
    <div class="res-name">${t('m_' + res.id)}</div>
    <div class="res-stats">+${carIncome(res.id, lvl)}${t('perHour')} · <span class="coin-line">${icon('coin')}${carCoin(res.id, lvl)} ${t('perCar')}</span> · ${t('value')} ${fmt(carValue(res.id, lvl))}</div>`;
  const row = el('div', 'res-btns');
  const ok = el('button', 'primary', t('great'));
  ok.onclick = () => {
    sfx.tap();
    cancelSpin?.();
    spinning = false;
    closeAll(false); // прячем spin, сохраняя точку возврата фокуса
    onDone?.();
    ui.refresh();
    if (!activeOverlay) restoreFocus();
  };
  row.append(ok);
  r.append(row);
  r.classList.remove('hidden');
  requestAnimationFrame(() => ok.focus({ preventScroll: true }));
}

// ---------- настройки ----------
function openSettings() {
  const s = S();
  $('soundBtn').textContent = s.sound ? t('on') : t('off');
  $('soundBtn').onclick = () => { s.sound = !s.sound; setMuted(!s.sound); ctx.persist(); openSettings(); };
  const langs = $('langs'); langs.innerHTML = '';
  for (const l of LANGS) {
    const b = el('button', getLang() === l ? 'active' : '', l.toUpperCase());
    b.onclick = () => { s.lang = l; setLang(l); ctx.persist(); applyTexts(); openSettings(); };
    langs.append(b);
  }
  overlay('settings');
}
