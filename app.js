// Drink Counter for Meta Ray-Ban Display. v3 (brief r7, "Neon Glassworks"):
// new look and motion only. Every count, price, BAC, Undo, night-end and
// saved-night rule, and every storage key and format, is exactly v2's.
//
// Platform patterns (docs/PLATFORM.md):
// - Native buttons and inputs; Chromium spatial navigation owns focus movement.
//   No key listeners at all, so this app never fights the page it lives in.
// - Screens are history entries (Home -> Stats -> Settings, plus the price
//   step and the end-night confirm), at most 3 entries deep, under the cap of 5.
// - Every storage key is prefixed "drink-counter:" and every write can fail.
// - All time math reads Date.now() at the moment of use, from timestamps, so
//   the 3-hour night end holds whether the app was open or closed.
//
// mount(root) scopes every lookup to its root element so the future modular
// HUD can host this app as a module. Standalone, it mounts itself below.

import { createGlass, createPool, wake } from './glass.js?v=13';
import { ART_WAIT_MS, drawScene, glassPoses, lampLevel, LIVE_AT, loadArt, REVEAL_MS, SKIP_MS, TIMES } from './intro.js?v=12';

// Opening test switch (read only, never written): URL ?intro=off|<ms>
// or the storage key drink-counter:test-intro with the same values.
function readIntroOption(store) {
  let v = null;
  try { v = new URLSearchParams(location.search).get('intro'); } catch { /* no URL */ }
  if (v == null) { const raw = store.readRaw('test-intro'); if (typeof raw === 'string') v = raw.replace(/^"|"$/g, ''); }
  return v;
}

// Restart a one-shot CSS animation on a node.
function replayClass(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

// ------------------------------------------------------------------ viewport (AC-21)
// The glasses' WebView may report a tiny or late height (calculator BUG-1).
// Size from the largest height any API reports; if it is under 0.6 x the
// width (collapsed or unknown), use the width, because the display is square.
function fitViewport() {
  const de = document.documentElement;
  const vv = window.visualViewport;
  const w = Math.max(window.innerWidth || 0, de.clientWidth || 0, vv ? vv.width : 0) || 600;
  let h = Math.max(window.innerHeight || 0, de.clientHeight || 0, vv ? vv.height : 0);
  if (!(h >= w * 0.6)) h = w;
  de.style.setProperty('--dc-w', `${Math.round(w)}px`);
  de.style.setProperty('--dc-h', `${Math.round(h)}px`);
  de.style.setProperty('--dc-u', `${(Math.min(w, h) / 100).toFixed(3)}px`);
}

const APP = 'drink-counter';
const TYPES = ['beer', 'shot', 'cocktail', 'wine'];
const LABEL = { beer: 'BEER', shot: 'SHOT', cocktail: 'COCKTAIL', wine: 'WINE' };
const SIZES = [1, 2, 3];
const SCREENS = ['home', 'stats', 'settings', 'confirm', 'nights'];
// Stats opens on LAST 3 NIGHTS (one select away, AC-16); SETTINGS and END NIGHT
// are one swipe left or right. Last 3 nights is a glance screen with no controls.
const DEFAULT_FOCUS = { home: 'dc-log-beer', stats: 'dc-open-nights', settings: 'dc-weight-input', confirm: 'dc-keep-going', nights: null };

const HOUR_MS = 60 * 60 * 1000;
const NIGHT_GAP_MS = 3 * HOUR_MS;   // a night ends 3 h after the last drink logged
const PACE_WAIT_MS = 15 * 60 * 1000; // drinks per hour reads "—" until 15 min after the first drink
const CHECK_OVER_CENTS = 5000;      // typed prices over $50.00 are double-checked (AC-13)
const ARCHIVE_KEY = 'nights';       // drink-counter:nights: the most recent ended nights (see BUILD_NOTES)
const ARCHIVE_KEEP = 3;             // owner: keep the 3 most recent nights, delete the rest
const ARCHIVE_RETRY_MS = 15000;     // after a failed archive write, the 1 s tick retries this often
const POUR_MS = 1000;               // first pour of a log
const EXTRA_POUR_MS = 650;          // each extra pour for DOUBLE / TRIPLE
const STATUS_MS = 4000;

// Rough BAC (Widmark): grams of alcohol / (body weight in grams x r) x 100,
// minus 0.015 %/h. One SINGLE = one US standard drink = 14 g of alcohol.
const STD_DRINK_G = 14;
const LB_TO_G = 453.592;
const WIDMARK_R = { m: 0.68, f: 0.55 };
const BURN_PER_HOUR = 0.015;
const CAVEAT = 'Only a rough guess, never good enough to decide whether you can drive.';

const now = () => Date.now();

// ------------------------------------------------------------------ storage
function createStore(prefix) {
  const full = (k) => `${prefix}:${k}`;
  return {
    read(k) {
      let raw = null;
      try { raw = localStorage.getItem(full(k)); } catch { return undefined; }
      if (raw === null) return undefined;
      try { return JSON.parse(raw); } catch {
        try { localStorage.removeItem(full(k)); } catch { /* storage unavailable */ }
        return undefined;
      }
    },
    write(k, value) {
      try { localStorage.setItem(full(k), JSON.stringify(value)); return true; } catch { return false; }
    },
    // Raw string access that never deletes anything. undefined = storage unavailable.
    readRaw(k) {
      try { return localStorage.getItem(full(k)); } catch { return undefined; }
    },
    writeRaw(k, text) {
      try { localStorage.setItem(full(k), text); return true; } catch { return false; }
    },
  };
}

const isCents = (v) => Number.isInteger(v) && v >= 0 && v <= 9999999;

function cleanNight(raw) {
  const list = raw && Array.isArray(raw.drinks) ? raw.drinks : [];
  const drinks = list
    .filter((d) => d && TYPES.includes(d.type) && SIZES.includes(d.size) && Number.isFinite(d.t))
    .map((d, i) => ({ id: typeof d.id === 'string' ? d.id : `d${d.t}-${i}`, type: d.type, size: d.size, price: isCents(d.price) ? d.price : null, t: d.t }));
  drinks.sort((a, b) => a.t - b.t);
  return { v: 1, drinks };
}

function cleanPrices(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const t of TYPES) for (const s of SIZES) if (isCents(raw[`${t}:${s}`])) out[`${t}:${s}`] = raw[`${t}:${s}`];
  }
  return out;
}

function cleanProfile(raw) {
  const w = raw && Number(raw.weightLb);
  return {
    weightLb: Number.isFinite(w) && w >= 50 && w <= 800 ? Math.round(w) : null,
    sex: raw && (raw.sex === 'm' || raw.sex === 'f') ? raw.sex : null,
  };
}

// ------------------------------------------------------------------ night archive
// One compact record per ended night: what a "last 3 nights" view needs.
// Drinks keep the night schema minus the id; prices are cents or null.
export function nightRecord(drinks, reason, end) {
  const sorted = [...drinks].sort((a, b) => a.t - b.t);
  const counts = { beer: [0, 0, 0], shot: [0, 0, 0], cocktail: [0, 0, 0], wine: [0, 0, 0] };
  for (const d of sorted) counts[d.type][d.size - 1]++;
  const { total, tab } = totals(sorted);
  const first = sorted[0];
  return {
    v: 1,
    id: `${first.t}-${first.id}`,   // the same night always gets the same id
    start: first.t,                 // first drink, epoch ms
    end,                            // manual: when confirmed; 3h: last drink + 3 h
    reason,                         // "manual" | "3h"
    total,                          // standard drinks (double = 2, triple = 3)
    tab,                            // cents
    counts,                         // per type: [singles, doubles, triples]
    log: sorted.map((d) => ({ t: d.t, type: d.type, size: d.size, price: d.price })),
  };
}

// Adds a night and keeps only the most recent ARCHIVE_KEEP, by start time,
// so the oldest goes first. A night already present (same id) is not re-added.
export function withNight(nights, record, keep = ARCHIVE_KEEP) {
  const list = nights.filter((n) => n && typeof n.id === 'string' && Number.isFinite(n.start));
  if (list.some((n) => n.id === record.id)) return null;   // already archived
  return [...list, record].sort((a, b) => a.start - b.start).slice(-keep);
}

// The saved nights as stored (oldest first), read without writing anything.
// Accepts the hotfix format as-is ({v:1, nights:[…]}); unreadable content or
// invalid records are skipped for display (the archive itself is untouched).
export function parseNights(raw) {
  if (typeof raw !== 'string') return [];
  let a = null;
  try { a = JSON.parse(raw); } catch { return []; }
  if (!a || a.v !== 1 || !Array.isArray(a.nights)) return [];
  return a.nights.filter((n) => n && Number.isFinite(n.start) && (Array.isArray(n.log) || (n.counts && typeof n.counts === 'object')));
}

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// What a night card shows (AC-16): start date (day of the first drink, Q17),
// length from the first drink to the last, tab, standard drinks per type
// (double 2, triple 3) and the total.
export function nightView(n) {
  const log = Array.isArray(n.log) ? n.log.filter((d) => d && TYPES.includes(d.type) && SIZES.includes(d.size) && Number.isFinite(d.t)) : [];
  const byType = { beer: 0, shot: 0, cocktail: 0, wine: 0 };
  const okCounts = n.counts && TYPES.every((t) => Array.isArray(n.counts[t]) && n.counts[t].length === 3 && n.counts[t].every((c) => Number.isInteger(c) && c >= 0));
  if (okCounts) for (const t of TYPES) byType[t] = n.counts[t][0] + 2 * n.counts[t][1] + 3 * n.counts[t][2];
  else for (const d of log) byType[d.type] += d.size;
  const total = Number.isInteger(n.total) && n.total >= 0 ? n.total : TYPES.reduce((sum, t) => sum + byType[t], 0);
  const tab = isCents(n.tab) ? n.tab : log.reduce((sum, d) => sum + (isCents(d.price) ? d.price : 0), 0);
  const first = log.length ? Math.min(n.start, ...log.map((d) => d.t)) : n.start;
  const last = log.length ? Math.max(...log.map((d) => d.t)) : n.start;
  const min = Math.max(0, Math.round((last - first) / 60000));
  const day = new Date(n.start);
  return {
    date: `${DAYS[day.getDay()]} ${MONTHS[day.getMonth()]} ${day.getDate()}`,
    length: `${Math.floor(min / 60)}H ${min % 60}M`,
    tab,
    byType,
    total,
  };
}

// ------------------------------------------------------------------ parsing and formatting
// Reads a typed price: "$7.50", "7.5", ".5", "7,50" (decimal comma),
// "1,234" and "1,234.50" or "1.234,50" (thousands separators). With both
// separators, the last one is the decimal point. With only commas, a comma
// followed by exactly 3 digits (or several commas) groups thousands; any other
// comma is a decimal comma. A lone "." is always a decimal point.
// Returns { cents, hasDecimal } or null. hasDecimal: digits followed a decimal point.
export function readPrice(text) {
  const m = String(text).match(/(?:\d|[.,]\d)[\d.,]*/);
  if (!m) return null;
  const tok = m[0].replace(/[.,]+$/, '');
  const lastDot = tok.lastIndexOf('.');
  const lastComma = tok.lastIndexOf(',');
  let decimalAt = -1;
  if (lastDot >= 0 && lastComma >= 0) decimalAt = Math.max(lastDot, lastComma);
  else if (lastDot >= 0) decimalAt = tok.indexOf('.') === lastDot ? lastDot : -1;
  else if (lastComma >= 0) {
    const parts = tok.split(',');
    const thousands = parts.length > 2 || (parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3);
    decimalAt = thousands ? -1 : lastComma;
  }
  const whole = (decimalAt >= 0 ? tok.slice(0, decimalAt) : tok).replace(/[.,]/g, '');
  const frac = decimalAt >= 0 ? tok.slice(decimalAt + 1) : '';
  if (!/^\d*$/.test(frac) || (!whole && !frac)) return null;
  const cents = Math.round(Number(`${whole || '0'}.${frac || '0'}`) * 100);
  if (!Number.isFinite(cents) || !isCents(cents)) return null;
  return { cents, hasDecimal: frac.length > 0 };
}

export const parsePrice = (text) => { const r = readPrice(text); return r ? r.cents : null; };

// AC-13: the "DID YOU MEAN" fix for a big typed price: the typed number / 100,
// offered only when no decimal point was typed and the fix is at least $1.00.
export function priceFix({ cents, hasDecimal }) {
  if (cents <= CHECK_OVER_CENTS || hasDecimal) return null;
  const fix = Math.round(cents / 100);
  return fix >= 100 ? fix : null;
}

export function parseWeight(text) {
  const m = String(text).replace(/,/g, '.').match(/\d+(?:\.\d*)?/);
  if (!m) return null;
  const v = Math.round(parseFloat(m[0]));
  return v >= 50 && v <= 800 ? v : null;
}

const money = (cents) => {
  const dollars = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${dollars}.${String(cents % 100).padStart(2, '0')}`;
};

function agoText(ms) {
  const min = Math.max(0, Math.floor(ms / 60000));
  if (min < 60) return `LAST: ${min} MIN AGO`;
  return `LAST: ${Math.floor(min / 60)} H ${min % 60} MIN AGO`;
}

// ------------------------------------------------------------------ the night's numbers
export function totals(drinks) {
  const byType = { beer: 0, shot: 0, cocktail: 0, wine: 0 };
  let total = 0;
  let tab = 0;
  for (const d of drinks) {
    byType[d.type] += d.size;
    total += d.size;
    if (d.price !== null) tab += d.price;
  }
  return { byType, total, tab };
}

// Drinks per hour since the first drink tonight (a double counts 2, a triple
// 3). For the first 15 minutes perHour is null and shows as "—" (AC-4), since a
// rate over a few minutes is meaningless; after that it is the true rate.
export function pace(drinks, t) {
  if (!drinks.length) return null;
  const first = drinks.reduce((m, d) => Math.min(m, d.t), Infinity);
  const last = drinks.reduce((m, d) => Math.max(m, d.t), -Infinity);
  const { total } = totals(drinks);
  const since = t - first;
  return { sinceLastMs: t - last, perHour: since >= PACE_WAIT_MS ? total / (since / HOUR_MS) : null };
}

// Widmark, drink by drink: each drink adds its dose at once, and the level
// burns off at 0.015 %/h between drinks and until now. Never below 0.
export function bac(drinks, profile, t) {
  if (!profile.weightLb || !profile.sex) return null;
  const perStd = (STD_DRINK_G / (profile.weightLb * LB_TO_G * WIDMARK_R[profile.sex])) * 100;
  let level = 0;
  let prev = null;
  for (const d of [...drinks].sort((a, b) => a.t - b.t)) {
    if (prev !== null) level = Math.max(0, level - (BURN_PER_HOUR * (d.t - prev)) / HOUR_MS);
    level += perStd * d.size;
    prev = d.t;
  }
  if (prev !== null) level = Math.max(0, level - (BURN_PER_HOUR * Math.max(0, t - prev)) / HOUR_MS);
  return level;
}

// ------------------------------------------------------------------ the app
export function mount(root, { storagePrefix = APP } = {}) {
  const store = createStore(storagePrefix);
  const byId = (id) => root.querySelector(`#${id}`);
  const screens = [...root.querySelectorAll('[data-screen]')];
  const el = {
    total: byId('dc-total'), status: byId('dc-status'), grid: byId('dc-grid'), foot: byId('dc-foot'),
    step: byId('dc-step'), stepArt: byId('dc-step-art'), badge: byId('dc-badge'), stepLabel: byId('dc-step-label'),
    stepCount: byId('dc-step-count'), quick: byId('dc-quick-price'), priceInput: byId('dc-price-input'), stepMsg: byId('dc-step-msg'),
    undo: byId('dc-undo'), paceLast: byId('dc-pace-last'), paceRate: byId('dc-pace-rate'), tab: byId('dc-tab'), bac: byId('dc-bac'),
    caveat: byId('dc-caveat'), weightText: byId('dc-weight-text'), weightInput: byId('dc-weight-input'), settingsMsg: byId('dc-settings-msg'),
    confirmSum: byId('dc-confirm-sum'), saveWarn: byId('dc-save-warn'), check: byId('dc-check'),
    checkAmount: byId('dc-check-amount'), checkFor: byId('dc-check-for'), checkRow: byId('dc-check-row'),
    checkYes: byId('dc-check-yes'), checkFix: byId('dc-check-fix'), confirmNote: byId('dc-confirm-note'),
    nightsList: byId('dc-nights-list'), nightsEmpty: byId('dc-nights-empty'),
    ripple: byId('dc-ripple'), hero: root.querySelector('.dc-step__hero'),
    timeline: byId('dc-timeline'), tlMarks: byId('dc-tl-marks'),
  };
  const CONFIRM_NOTE = el.confirmNote.textContent;
  const SETTINGS_NOTE = el.settingsMsg.textContent;

  let night = cleanNight(store.read('night'));
  let prices = cleanPrices(store.read('prices'));
  let profile = cleanProfile(store.read('profile'));
  const failedKeys = new Set();  // storage keys whose last write failed
  let step = null;          // { id, type } while the price step is open
  let check = null;         // { cents, fix } while the over-$50 check is open
  let cur = { screen: 'home' };
  let bigArt = null;
  let pourToken = 0;
  let statusTimer = 0;
  let archiveFailAt = 0;    // when the last archive attempt failed (0 = none pending)

  // Neon glasses on the Home grid (glass.js).
  const gridArt = {};
  for (const type of TYPES) {
    const g = createGlass(type);
    root.querySelector(`[data-art="${type}"]`).append(g.el);
    gridArt[type] = g;
  }
  // Light pools (AC-31): the focused glass throws its color on the bar. They
  // sit in the grid but behind the buttons (z-index -1), and are never in the
  // way of a control or a label.
  const pools = {};
  for (const type of TYPES) {
    pools[type] = createPool(type, gridArt[type]);
    el.grid.append(pools[type].el);
  }
  // Stand each pool under its glass, from the untransformed layout.
  function placePools() {
    for (const type of TYPES) {
      const art = root.querySelector(`[data-art="${type}"]`);
      const btn = art.closest('.dc-glass');
      if (!art.offsetWidth) return;
      // offsetParent of the art is its button, and of the button, the grid
      const x = btn.offsetLeft + btn.clientLeft + art.offsetLeft + art.offsetWidth / 2;
      const y = btn.offsetTop + btn.clientTop + art.offsetTop + art.offsetHeight * (109 / 114);
      const w = art.offsetWidth * 1.62;
      const s = pools[type].el.style;
      s.width = `${w.toFixed(1)}px`; s.height = `${(w * 36 / 160).toFixed(1)}px`;
      s.left = `${(x - w / 2).toFixed(1)}px`; s.top = `${(y - (w * 18) / 160).toFixed(1)}px`;
    }
    wake();
  }
  // Light the focused glass's pool. (dx, dy) is the direction of travel: the
  // old pool slides off that way and the new one slides in behind it.
  function lightPool(type, dx = 0, dy = 0) {
    el.grid.style.setProperty('--pool-x', dx.toFixed(2));
    el.grid.style.setProperty('--pool-y', dy.toFixed(2));
    if (type && !pools[type].el.classList.contains('is-on')) {   // start from behind
      const n = pools[type].el;
      n.classList.add('is-from');
      void n.offsetWidth;
      n.classList.remove('is-from');
    }
    for (const t of TYPES) pools[t].set(t === type);
  }
  let shownTotal = null;   // what TONIGHT last showed, for the odometer roll

  // ---------------------------------------------------------------- persistence
  // A failed write leaves a lasting NOT SAVED sign on Home until a later
  // write of that key succeeds (BUG-3). It has its own element, so transient
  // notes like "NO PRICE" can never replace it.
  function persist(key, value) {
    const ok = store.write(key, value);
    if (ok) failedKeys.delete(key); else failedKeys.add(key);
    el.saveWarn.hidden = failedKeys.size === 0;
    return ok;
  }
  const saveNight = () => persist('night', night);
  const savePrices = () => persist('prices', prices);
  const saveProfile = () => persist('profile', profile);

  // ---------------------------------------------------------------- helpers
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const isShown = (node) => !!node && node.getClientRects().length > 0;
  const stepDrink = () => (step ? night.drinks.find((d) => d.id === step.id) || null : null);
  const lastDrink = () => night.drinks.reduce((m, d) => (!m || d.t >= m.t ? d : m), null);

  function setStatus(text, ms = STATUS_MS) {
    clearTimeout(statusTimer);
    setText(el.status, text);
    if (ms) statusTimer = setTimeout(() => setText(el.status, ''), ms);
  }

  function focusId(id) {
    const node = id && byId(id);
    if (isShown(node)) { node.focus(); return true; }
    return false;
  }

  // ---------------------------------------------------------------- history
  // Our part of each history entry lives under the "dc" key.
  function historyIndex() {
    try { if (window.navigation && window.navigation.currentEntry) return window.navigation.currentEntry.index; } catch { /* fall through */ }
    return cur.depth || 0;
  }
  function replaceEntry(dc) {
    cur = dc;
    history.replaceState({ ...(history.state || {}), dc }, '');
  }
  function pushEntry(dc) {
    const depth = (cur.depth || 0) + 1;
    cur = { ...dc, depth };
    history.pushState({ dc: cur }, '');
  }
  // Leave pushed entries the way system Back would (never past the first).
  function popEntries(n = 1) {
    const k = Math.min(n, historyIndex());
    if (k > 0) history.go(-k);
  }
  const transientDepth = () => (step ? 1 : 0) + (check ? 1 : 0);

  function go(screen) {
    const active = root.contains(document.activeElement) ? document.activeElement.id : '';
    replaceEntry({ ...cur, focus: active || undefined });
    pushEntry({ screen });
    show(cur);
  }

  function show(st, { moveFocus = true } = {}) {
    const screen = SCREENS.includes(st.screen) ? st.screen : 'home';
    for (const s of screens) s.hidden = s.dataset.screen !== screen;
    render(screen);
    if (screen === 'home' && !step) placePools();
    wake();
    if (moveFocus && !focusId(st.focus)) {
      if (screen === 'home' && step) focusPriceRow();
      else if (DEFAULT_FOCUS[screen]) focusId(DEFAULT_FOCUS[screen]);
      else if (root.contains(document.activeElement)) document.activeElement.blur();
    }
  }

  function render(screen = cur.screen) {
    if (screen === 'home') renderHome();
    else if (screen === 'stats') renderStats();
    else if (screen === 'settings') renderSettings();
    else if (screen === 'confirm') renderConfirm();
    else if (screen === 'nights') renderNights();
  }

  window.addEventListener('popstate', (e) => {
    const st = (e.state && e.state.dc) || { screen: 'home' };
    // Back during the price check: nothing added or remembered, back to the step.
    if (check && !st.check) check = null;
    // Back during the price step skips the price and keeps the size chosen.
    if (step && !st.step) closeStepUI('NO PRICE');
    cur = st;
    show(st);
  });

  // ---------------------------------------------------------------- night archive
  // Reads the archive without ever deleting it. Corrupt or unknown content is
  // copied to one side key first (drink-counter:nights-corrupt, a single slot
  // so it can't grow), then a fresh archive starts; if that copy can't be
  // written, archiving fails and the night stays where it is.
  function readArchive() {
    const raw = store.readRaw(ARCHIVE_KEY);
    if (raw === undefined) return null;
    if (raw === null) return [];
    try {
      const a = JSON.parse(raw);
      if (a && a.v === 1 && Array.isArray(a.nights)) return a.nights;
    } catch { /* fall through to backup */ }
    const backup = `${ARCHIVE_KEY}-corrupt`;
    if (store.readRaw(backup) === raw) return [];
    return store.writeRaw(backup, raw) ? [] : null;
  }

  // Archives the night, keeping the 3 most recent. True when it is safely
  // archived (now, or earlier: the same id is never added twice).
  function archiveNight(record) {
    const nights = readArchive();
    if (nights === null) { persistFailed(ARCHIVE_KEY); return false; }
    const next = withNight(nights, record);
    if (next === null) { failedKeys.delete(ARCHIVE_KEY); el.saveWarn.hidden = failedKeys.size === 0; return true; }
    return persist(ARCHIVE_KEY, { v: 1, nights: next });
  }

  function persistFailed(key) {
    failedKeys.add(key);
    el.saveWarn.hidden = false;
  }

  // ---------------------------------------------------------------- night end
  // The night is archived BEFORE it is cleared. If archiving fails, nothing is
  // cleared: the night stays (NOT SAVED shows) and the next check retries.
  function endNight(reason, end = now()) {
    if (night.drinks.length && !archiveNight(nightRecord(night.drinks, reason, end))) {
      archiveFailAt = now();
      render();
      return false;
    }
    archiveFailAt = 0;
    night = { v: 1, drinks: [] };
    saveNight();
    for (const t of TYPES) gridArt[t].stop();
    if (step) { const n = transientDepth(); closeStepUI(); popEntries(n); }
    render();
    return true;
  }

  // retry: false lets the 1 s tick back off after a failed archive write;
  // launch and user actions always try.
  function checkNightEnd({ retry = true } = {}) {
    const last = lastDrink();
    if (!last || now() - last.t < NIGHT_GAP_MS) return false;
    if (!retry && archiveFailAt && now() - archiveFailAt < ARCHIVE_RETRY_MS) return false;
    return endNight('3h', last.t + NIGHT_GAP_MS);
  }

  // ---------------------------------------------------------------- Home
  function renderHome() {
    const { byType, total } = totals(night.drinks);
    rollTotal(total);
    for (const t of TYPES) {
      setText(root.querySelector(`[data-count="${t}"]`), String(byType[t]));
      const art = gridArt[t];
      if (!art.animating) (byType[t] > 0 ? art.full() : art.empty());
    }
    const last = lastDrink();
    if (last) {
      setText(el.undo, `UNDO ${last.size}× ${LABEL[last.type]}`);
      el.undo.removeAttribute('aria-disabled');
    } else {
      setText(el.undo, 'NOTHING TO UNDO');
      el.undo.setAttribute('aria-disabled', 'true');
    }
    homeMode();
    if (step) renderStep();
    if (check) renderCheck();
  }

  // Home shows the grid, or the price step in its place, or the check in the
  // step's place. Whatever is not showing is display:none, never covered.
  function homeMode() {
    el.grid.hidden = !!step;
    el.foot.hidden = !!step;
    el.step.hidden = !step || !!check;
    el.check.hidden = !check;
  }

  // TONIGHT rolls to its new value like an odometer (AC-20c). The element
  // always holds the real number; the old one rides along in data-prev.
  function rollTotal(total) {
    const text = String(total);
    if (el.total.textContent === text) { shownTotal = total; return; }
    if (shownTotal !== null && !document.hidden) {
      el.total.dataset.prev = el.total.textContent;
      el.total.dataset.dir = total > shownTotal ? 'up' : 'down';
      el.total.textContent = text;
      replayClass(el.total, 'is-rolling');
    } else el.total.textContent = text;
    shownTotal = total;
  }

  function logDrink(type) {
    if (step) return;
    checkNightEnd();
    const t = now();
    const d = { id: `d${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`, type, size: 1, price: null, t };
    night.drinks.push(d);
    saveNight();
    openStep(d);   // count and TONIGHT update at once, before any price
  }

  function undo() {
    if (step) return;
    checkNightEnd();
    const d = lastDrink();
    if (!d) { replayClass(el.undo, 'is-shake'); return; }
    night.drinks = night.drinks.filter((x) => x !== d);
    saveNight();
    const art = gridArt[d.type];
    if (totals(night.drinks).byType[d.type] === 0) art.drain(600).then(() => renderHome());
    else art.nudge(0, 1);
    renderHome();
    setStatus(`REMOVED ${d.size}× ${LABEL[d.type]}`);
  }

  // ---------------------------------------------------------------- price step
  function openStep(d) {
    step = { id: d.id, type: d.type };
    // Back during the step must skip it, so the step is a history entry.
    replaceEntry({ ...cur, focus: `dc-log-${d.type}` });
    pushEntry({ screen: 'home', step: d.id });
    if (bigArt) bigArt.dispose();
    bigArt = createGlass(d.type, { size: 'big' });
    el.stepArt.replaceChildren(bigArt.el);
    el.hero.dataset.type = d.type;
    el.badge.hidden = true;
    setText(el.stepMsg, '');
    setStatus('', 0);   // the last drink's note must not sit over this one's step (BUG-2)
    show(cur, { moveFocus: false });
    focusPriceRow();
    pourSequence(d.size, true);
    replayClass(el.ripple, 'is-on');   // one ring of light per log (AC-20c)
  }

  function renderStep() {
    const d = stepDrink();
    if (!d) return;
    setText(el.stepLabel, LABEL[d.type]);
    setText(el.stepCount, String(totals(night.drinks).byType[d.type]));
    for (const n of SIZES) byId(`dc-size-${n}`).setAttribute('aria-pressed', String(d.size === n));
    const last = prices[`${d.type}:${d.size}`];
    el.quick.hidden = last === undefined;
    if (last !== undefined) setText(el.quick, money(last));
    el.priceInput.setAttribute('aria-label', `PRICE FOR ${d.size}× ${LABEL[d.type]}`);
  }

  function focusPriceRow() {
    if (!focusId('dc-quick-price')) focusId('dc-price-input');
  }

  async function pourSequence(size, first) {
    const art = bigArt;
    const my = ++pourToken;
    art.stop();
    el.badge.hidden = true;
    if (first && !(await art.pour(POUR_MS))) return;
    for (let i = 1; i < size; i++) {
      if (my !== pourToken || !(await art.pour(EXTRA_POUR_MS))) return;
    }
    if (my !== pourToken) return;
    art.full();
    if (size > 1) {
      el.badge.textContent = `${size}×`;
      el.badge.hidden = false;
      replayClass(el.badge, 'is-on');
    }
  }

  function chooseSize(n) {
    const d = stepDrink();
    if (!d) return;
    const changed = d.size !== n;
    d.size = n;
    saveNight();
    renderHome();
    if (changed) { pourSequence(n, false); if (n > 1) replayClass(el.ripple, 'is-on'); }
    focusPriceRow();
  }

  function payQuick() {
    const d = stepDrink();
    const last = d && prices[`${d.type}:${d.size}`];
    if (!d || last === undefined) return;
    d.price = last;
    saveNight();
    finishStep(`+${money(last)} ON TAB`);
  }

  function commitPrice() {
    const text = el.priceInput.value;
    el.priceInput.value = '';
    if (!text.trim()) return;
    const d = stepDrink();
    if (!d || check) return;
    const typed = readPrice(text);
    if (typed === null) { setText(el.stepMsg, 'TYPE A PRICE, LIKE 7.50'); return; }
    if (typed.cents > CHECK_OVER_CENTS) { openCheck(typed); return; }
    addTypedPrice(typed.cents);
  }

  // A typed price goes on the tab and becomes the remembered price for that
  // drink type and size. Remembered prices are never re-checked.
  function addTypedPrice(cents) {
    const d = stepDrink();
    if (!d) return;
    d.price = cents;
    prices[`${d.type}:${d.size}`] = cents;
    saveNight();
    savePrices();
    finishStep(`+${money(cents)} ON TAB`);
  }

  // ---------------------------------------------------------------- price check (AC-13)
  function openCheck(typed) {
    check = { cents: typed.cents, fix: priceFix(typed) };
    // Back from the check returns to the price step, so it is a history entry.
    replaceEntry({ ...cur, focus: 'dc-price-input' });
    pushEntry({ screen: 'home', step: step.id, check: true });
    setText(el.stepMsg, '');
    setStatus('', 0);
    show(cur, { moveFocus: false });
    focusId(check.fix !== null ? 'dc-check-fix' : 'dc-check-yes');
  }

  function renderCheck() {
    const d = stepDrink();
    if (!d) return;
    setText(el.checkAmount, `${money(check.cents)}?`);
    setText(el.checkFor, `FOR ${d.size}× ${LABEL[d.type]}`);
    el.checkFix.hidden = check.fix === null;
    if (check.fix !== null) setText(el.checkFix, `DID YOU MEAN ${money(check.fix)}?`);
    el.checkRow.toggleAttribute('data-single', check.fix === null);
  }

  function acceptCheck(useFix) {
    if (!check) return;
    const cents = useFix && check.fix !== null ? check.fix : check.cents;
    addTypedPrice(cents);
  }

  function closeStepUI(note) {
    const d = stepDrink();
    step = null;
    check = null;
    pourToken++;
    if (bigArt) bigArt.stop();
    renderHome();
    placePools();
    if (d) focusId(`dc-log-${d.type}`);
    if (d) gridArt[d.type].nudge(0, 1);   // set down on the bar: it settles
    if (note) setStatus(note);
  }

  // Closed by one of its own controls: close it, then drop its history
  // entries (the step, and the check if it was open).
  function finishStep(note) {
    if (!step) return;
    const n = transientDepth();
    closeStepUI(note);
    popEntries(n);
  }

  // ---------------------------------------------------------------- Stats
  function renderStats() {
    const t = now();
    const p = pace(night.drinks, t);
    setText(el.paceLast, p ? agoText(p.sinceLastMs) : 'NO DRINKS YET');
    el.paceRate.hidden = !p;
    if (p) setText(el.paceRate, p.perHour === null ? '—' : `${p.perHour.toFixed(1)} / HR`);
    setText(el.tab, money(totals(night.drinks).tab));
    const b = bac(night.drinks, profile, t);
    setText(el.bac, b !== null ? `~${b.toFixed(2)}%` : profile.weightLb ? 'SET SEX' : 'SET WEIGHT');
    setText(el.caveat, CAVEAT);
    renderTimeline(t);
  }

  // TONIGHT TIMELINE (AC-19): first drink on the left, now on the right, one
  // mark per drink at its logged time. Marks are rebuilt only when the drinks
  // change; the 1 s refresh just moves them as "now" advances.
  let tlKey = '';
  function renderTimeline(t) {
    const drinks = [...night.drinks].sort((a, b) => a.t - b.t);
    el.timeline.hidden = drinks.length === 0;
    if (!drinks.length) { tlKey = ''; el.tlMarks.replaceChildren(); return; }
    const key = drinks.map((d) => `${d.id}:${d.size}`).join(',');
    if (key !== tlKey) {
      tlKey = key;
      el.tlMarks.replaceChildren(...drinks.map((d) => {
        const m = span('dc-tl__mark');
        m.dataset.type = d.type;
        m.dataset.size = String(d.size);
        m.dataset.t = String(d.t);
        return m;
      }));
    }
    const first = drinks[0].t;
    const spanMs = Math.max(60000, t - first);
    for (const m of el.tlMarks.children) {
      const pct = Math.max(0, Math.min(100, ((Number(m.dataset.t) - first) / spanMs) * 100));
      const left = `${pct.toFixed(2)}%`;
      if (m.style.left !== left) m.style.left = left;
    }
  }

  function renderConfirm() {
    const { total, tab } = totals(night.drinks);
    setText(el.confirmNote, night.drinks.length ? CONFIRM_NOTE : 'No drinks tonight, so nothing is saved.');
    setText(el.confirmSum, `${total} ${total === 1 ? 'DRINK' : 'DRINKS'} · ${money(tab)}`);
  }

  // Close the confirm (KEEP GOING, or after END NIGHT): back to Stats.
  function leaveConfirm() {
    if (historyIndex() > 0) popEntries(1);
    else { replaceEntry({ screen: 'stats' }); show(cur); }
  }

  // ---------------------------------------------------------------- Last 3 nights
  function renderNights() {
    const nights = parseNights(store.readRaw(ARCHIVE_KEY)).sort((a, b) => b.start - a.start).slice(0, ARCHIVE_KEEP);
    el.nightsEmpty.hidden = nights.length > 0;
    el.nightsList.hidden = nights.length === 0;
    el.nightsList.replaceChildren(...nights.map(nightCard));
  }

  function nightCard(n) {
    const v = nightView(n);
    const card = document.createElement('article');
    card.className = 'dc-night';
    card.dataset.start = String(n.start);
    const top = document.createElement('p');
    top.className = 'dc-night__top';
    top.append(span('dc-night__date', v.date), span('dc-night__len', v.length), span('dc-night__tab', money(v.tab)));
    const row = document.createElement('div');
    row.className = 'dc-night__row';
    for (const t of TYPES) {
      const item = span('dc-night__glass');
      item.dataset.type = t;
      item.setAttribute('aria-label', `${LABEL[t]} ${v.byType[t]}`);
      const art = span('dc-night__art');
      art.append(createGlass(t, { size: 'mini', level: v.byType[t] > 0 ? 1 : 0 }).el);
      item.append(art, span('dc-night__n', String(v.byType[t])));
      row.append(item);
    }
    row.append(span('dc-night__total', `${v.total} ${v.total === 1 ? 'DRINK' : 'DRINKS'}`));
    card.append(top, row);
    return card;
  }

  function span(cls, text) {
    const node = document.createElement('span');
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---------------------------------------------------------------- Settings
  function renderSettings() {
    setText(el.weightText, profile.weightLb ? `${profile.weightLb} LB` : 'NOT SET');
    for (const s of ['m', 'f']) byId(`dc-sex-${s}`).setAttribute('aria-pressed', String(profile.sex === s));
  }

  function commitWeight() {
    const text = el.weightInput.value;
    el.weightInput.value = '';
    if (!text.trim()) return;
    const w = parseWeight(text);
    if (w === null) { setText(el.settingsMsg, 'TYPE YOUR WEIGHT IN POUNDS, LIKE 170'); return; }
    profile.weightLb = w;
    setText(el.settingsMsg, saveProfile() ? SETTINGS_NOTE : 'COULD NOT SAVE ON THESE GLASSES');
    renderSettings();
  }

  function chooseSex(s) {
    profile.sex = s;
    setText(el.settingsMsg, saveProfile() ? SETTINGS_NOTE : 'COULD NOT SAVE ON THESE GLASSES');
    renderSettings();
  }

  // ---------------------------------------------------------------- input wiring
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.type) return logDrink(b.dataset.type);
    if (b.dataset.size) return chooseSize(Number(b.dataset.size));
    if (b.dataset.sex) return chooseSex(b.dataset.sex);
    switch (b.id) {
      case 'dc-undo': return undo();
      case 'dc-open-stats': return go('stats');
      case 'dc-quick-price': return payQuick();
      case 'dc-skip': return finishStep('NO PRICE');
      case 'dc-check-yes': return acceptCheck(false);
      case 'dc-check-fix': return acceptCheck(true);
      case 'dc-open-settings': return go('settings');
      case 'dc-open-nights': return go('nights');
      case 'dc-end-night': return go('confirm');
      case 'dc-keep-going': return leaveConfirm();
      case 'dc-confirm-end':
        if (endNight('manual')) return leaveConfirm();
        setText(el.confirmNote, 'NOT SAVED. NOTHING WAS CLEARED.');
        return undefined;
      default: return undefined;
    }
  });

  // The system composer commits whole text through input and change (there
  // are no per-character keys). Act on change; if a runtime only sends input,
  // act on it after a short pause.
  for (const [input, commit] of [[el.priceInput, commitPrice], [el.weightInput, commitWeight]]) {
    let timer = 0;
    input.addEventListener('change', () => { clearTimeout(timer); commit(); });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(commit, 800); });
  }

  // ---------------------------------------------------------------- slosh on focus (AC-20a)
  // Focus moving onto a glass that holds liquid nudges it from the direction
  // it came: the surface tilts toward the swipe and settles. Pure visuals;
  // focus itself is the browser's.
  root.addEventListener('focusin', (e) => {
    const b = e.target.closest && e.target.closest('.dc-glass');
    const from = e.relatedTarget && root.contains(e.relatedTarget) ? e.relatedTarget : null;
    let dx = 0, dy = 0;
    if (from) {
      const a = from.getBoundingClientRect();
      const r = e.target.getBoundingClientRect();
      if (a.width && r.width) {
        dx = (r.left + r.width / 2) - (a.left + a.width / 2);
        dy = (r.top + r.height / 2) - (a.top + a.height / 2);
        const len = Math.hypot(dx, dy) || 1;
        dx /= len; dy /= len;
      }
    }
    lightPool(b ? b.dataset.type : null, dx, dy);
    if (b && from) gridArt[b.dataset.type].nudge(dx, dy);
  });
  window.addEventListener('resize', () => requestAnimationFrame(placePools));

  // ---------------------------------------------------------------- time
  function refresh(retry = true) {
    if (document.hidden) return;
    if (!checkNightEnd({ retry }) && cur.screen === 'stats') renderStats();
  }
  setInterval(() => refresh(false), 1000);
  document.addEventListener('visibilitychange', () => refresh());
  window.addEventListener('pageshow', () => refresh());

  // ---------------------------------------------------------------- boot
  checkNightEnd();
  const st0 = history.state && history.state.dc;
  if (st0 && SCREENS.includes(st0.screen) && !st0.step) {
    cur = st0;                        // reloaded on Stats, Settings or the confirm
    show(cur);
  } else {
    if (!st0) replaceEntry({ screen: 'home' });
    else cur = { screen: 'home', depth: st0.depth };
    show(cur);
    // Reloaded during a price step or check: the drink stays logged, unpriced;
    // drop the stale entries.
    if (st0 && st0.step) popEntries(st0.check ? 2 : 1);
  }

  // ---------------------------------------------------------------- opening (AC-25..AC-28)
  // Plays on every fresh launch onto Home (r10.2). It reads one optional test
  // switch and writes no storage at all. While it plays, Home is
  // visibility:hidden (nothing focusable) except the four glass drawings,
  // which the scene moves from the bar to their Home places. Any select or
  // swipe skips it and does nothing else; Back is never touched.
  const introOpt = readIntroOption(store);
  if (cur.screen === 'home' && !(st0 && st0.step) && introOpt !== 'off') startIntro(introOpt);
  else root.dataset.intro = 'off';

  function startIntro(opt) {
    const hold = opt != null && opt !== '' && Number.isFinite(Number(opt)) ? Math.max(0, Math.min(LIVE_AT - 1, Number(opt))) : null;
    const canvas = document.createElement('canvas');
    canvas.className = 'dc-intro';
    canvas.setAttribute('aria-hidden', 'true');
    root.prepend(canvas);
    const ctx = canvas.getContext('2d', { alpha: false });
    const arts = {};
    for (const t of TYPES) arts[t] = root.querySelector(`[data-art="${t}"]`);
    const it = { state: 'playing', t0: performance.now(), hold, raf: 0, skipAt: 0, skipFrom: 0, from: null, home: null, W: 0, H: 0, timer: 0, ready: false, wait: 0, swallow: new Set(), clickGuardUntil: 0 };
    root.classList.add('is-intro', 'is-veiled');
    if (root.contains(document.activeElement)) document.activeElement.blur();

    // Home's resting pose for each glass, measured untransformed, relative
    // to the app box. BEER rests focused (its button scale 1.03, its art
    // lifted 3% and scaled 1.07), so focusing it at the hand-off moves nothing.
    function layout() {
      const box = root.getBoundingClientRect();
      it.W = box.width; it.H = box.height;
      // The painting is 800 px across, so more than ~1000 px only costs time.
      const dpr = Math.min(3, window.devicePixelRatio || 1, Math.max(1, 1000 / Math.max(it.W, it.H, 1)));
      canvas.width = Math.max(1, Math.round(it.W * dpr));
      canvas.height = Math.max(1, Math.round(it.H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const saved = TYPES.map((t) => arts[t].style.transform);
      for (const t of TYPES) arts[t].style.transform = 'none';
      it.home = {};
      for (const t of TYPES) {
        const r = arts[t].getBoundingClientRect();
        const ps = t === 'beer' ? 1.03 : 1;
        it.home[t] = { cx: r.left - box.left + r.width / 2, bottom: r.bottom - box.top, h: r.height || 1, ps, dy: t === 'beer' ? -0.03 * r.height : 0, s: t === 'beer' ? 1.07 : 1, o: t === 'beer' ? 1 : 0.8 };
      }
      TYPES.forEach((t, i) => { arts[t].style.transform = saved[i]; });
    }
    function pose(p) {
      for (const t of TYPES) {
        const h = it.home[t];
        arts[t].style.transform = `translate(${(p[t].dx / h.ps).toFixed(2)}px, ${(p[t].dy / h.ps).toFixed(2)}px) scale(${p[t].s.toFixed(4)})`;
        arts[t].style.opacity = p[t].o.toFixed(3);
      }
    }
    const homePose = () => Object.fromEntries(TYPES.map((t) => [t, { dx: 0, dy: it.home[t].dy, s: it.home[t].s, o: it.home[t].o }]));
    // The clock starts when the first artwork is decoded.
    const nowT = () => (it.hold != null ? it.hold : it.ready ? performance.now() - it.t0 : 0);

    function drawAt(t) {
      drawScene(ctx, t, it.W, it.H, art);
      pose(glassPoses(t, it.home, it.W, it.H));
      root.dataset.introMs = String(Math.round(t));
    }

    function frame(now) {
      it.raf = 0;
      if (it.state === 'playing') {
        const t = it.hold != null ? it.hold : it.ready ? Math.max(0, now - it.t0) : 0;
        if (t >= LIVE_AT) { goLive(REVEAL_MS); finishScene(); return; }
        drawAt(t);
        if (it.hold == null && it.ready) it.raf = requestAnimationFrame(frame);
      } else if (it.state === 'skipping') {
        const q = Math.min(1, (now - it.skipAt) / SKIP_MS);
        const e = q * q * (3 - 2 * q);
        drawScene(ctx, it.skipFrom, it.W, it.H, art, 1 - e);
        const hp = homePose();
        const p = {};
        for (const t of TYPES) p[t] = { dx: it.from[t].dx * (1 - e), dy: it.from[t].dy + (hp[t].dy - it.from[t].dy) * e, s: it.from[t].s + (hp[t].s - it.from[t].s) * e, o: it.from[t].o + (hp[t].o - it.from[t].o) * e };
        pose(p);
        if (q >= 1) finishScene();
        else it.raf = requestAnimationFrame(frame);
      }
    }
    const kick = () => { if (!it.raf && !document.hidden) it.raf = requestAnimationFrame(frame); };

    // Home goes live: focus BEER, then its text, footer, status line and
    // button contours fade in over `ms` (CSS transitions from .is-veiled).
    function goLive(ms) {
      root.style.setProperty('--dc-reveal-ms', `${ms}ms`);
      root.classList.add('is-revealing');
      root.classList.remove('is-intro');
      focusId('dc-log-beer');
      void root.offsetWidth;
      root.classList.remove('is-veiled');
      clearTimeout(it.timer);
      it.timer = setTimeout(() => { root.classList.remove('is-revealing'); if (it.state === 'revealing') done(); }, ms + 40);
    }
    // The room is gone: drop the canvas and the inline poses (the computed
    // pose is already Home's own, so nothing moves).
    function finishScene() {
      if (it.raf) cancelAnimationFrame(it.raf);
      it.raf = 0;
      clearTimeout(it.wait);
      canvas.remove();
      canvas.width = canvas.height = 1;
      art.free();
      for (const t of TYPES) { arts[t].style.transform = ''; arts[t].style.opacity = ''; }
      it.state = root.classList.contains('is-revealing') ? 'revealing' : 'done';
      root.dataset.intro = it.state;
      root.dataset.introMs = String(LIVE_AT);
      if (it.state === 'done') done();
    }
    function done() {
      it.state = 'done';
      root.dataset.intro = 'done';
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      document.removeEventListener('visibilitychange', onHidden);
      wake();
    }

    function skip() {
      if (it.state !== 'playing') return;
      const t = nowT();
      it.from = glassPoses(t, it.home, it.W, it.H);
      it.skipFrom = t;
      clearTimeout(it.wait);
      it.skipAt = performance.now();
      it.hold = null;
      it.state = 'skipping';
      root.dataset.intro = 'skipping';
      it.clickGuardUntil = performance.now() + 450;
      goLive(SKIP_MS);
      kick();
    }
    // Hidden page: stop everything now; on return Home is simply there.
    function onHidden() {
      if (!document.hidden || it.state === 'done') return;
      if (it.state === 'playing' || it.state === 'skipping') {
        if (it.state === 'playing') goLive(0);
        finishScene();
      }
      clearTimeout(it.timer);
      root.classList.remove('is-revealing', 'is-veiled');
      done();
    }

    // Any select or swipe while the scene plays only skips it. The key is
    // consumed (no focus move, no click), and so is its keyup and any click
    // it produces right after, so the skipping input never logs a drink.
    const KEYS = new Set(['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    function onKey(e) {
      if (!KEYS.has(e.key)) return;
      if (e.type === 'keyup') {
        if (it.swallow.delete(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
        return;
      }
      if (it.state !== 'playing') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      it.swallow.add(e.key);
      skip();
    }
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    root.addEventListener('click', (e) => {
      if (it.state === 'playing' || performance.now() < it.clickGuardUntil) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('visibilitychange', onHidden);

    layout();
    for (const ev of ['resize', 'load']) window.addEventListener(ev, () => { if (it.state === 'playing') { layout(); if (it.hold != null) drawAt(it.hold); } });
    try { document.fonts.ready.then(() => { if (it.state === 'playing') { layout(); if (it.hold != null) drawAt(it.hold); } }); } catch { /* optional */ }
    root.dataset.intro = 'playing';
    const redraw = () => { if (it.state === 'playing' && it.hold != null) drawAt(it.hold); };
    const art = loadArt(redraw);
    art.first.then(() => {
      if (it.state !== 'playing') return;
      clearTimeout(it.wait);
      it.ready = true;
      it.t0 = performance.now();
      redraw();
      kick();
    }, () => skip());
    // No artwork (a dead signal before the first offline save): don't wait on
    // a black screen, dissolve straight into Home.
    if (it.hold == null) it.wait = setTimeout(skip, ART_WAIT_MS);
    drawAt(nowT());

    // Test hooks (BUILD_NOTES "Opening: test hooks"). Inert unless called.
    window.dcIntro = {
      state: () => ({ state: it.state, ms: it.state === 'playing' ? Math.round(nowT()) : LIVE_AT, held: it.hold != null, lamps: TIMES.LAMP_AT.map((_, k) => +lampLevel(k, nowT()).toFixed(2)) }),
      seek(ms) { if (it.state !== 'playing') return null; it.hold = Math.max(0, Math.min(LIVE_AT - 1, Number(ms) || 0)); drawAt(it.hold); return it.hold; },
      play() { if (it.state !== 'playing') return null; if (it.hold != null) { it.t0 = performance.now() - it.hold; it.hold = null; it.ready = true; } kick(); return true; },
      skip() { skip(); return it.state; },
    };
  }

  return { root };
}

// ------------------------------------------------------------------ standalone
const appRoot = document.querySelector(`[data-app="${APP}"]`);
if (appRoot && !appRoot.dataset.mounted) {
  appRoot.dataset.mounted = 'true';
  fitViewport();
  for (const ev of ['resize', 'load', 'pageshow']) window.addEventListener(ev, fitViewport);
  try { if (window.visualViewport) window.visualViewport.addEventListener('resize', fitViewport); } catch { /* optional */ }
  setTimeout(fitViewport, 120);
  setTimeout(fitViewport, 600);
  mount(appRoot);
  // Offline app shell, so the app still opens at a bar with no signal (after
  // one online load). Failure here never blocks the app.
  try {
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  } catch { /* unavailable */ }
}
