// Drink Counter glasses (brief r11, "Every drink pours like itself").
//
// Each glass is an inline SVG outline (neon tube, crisp at any scale) over a
// small canvas that holds everything wet: the liquid, its stream, foam,
// bubbles, ribbons, legs, highlights and the cold beads on the outside.
//
// The liquid is a simulation in the glass's own 100 x 114 box:
//   - level 0..1 rises during a pour;
//   - the surface is an ellipse seen slightly from above. It carries a slosh
//     (tilt, a damped spring), a bob, and a 1-D wave field that the falling
//     stream really disturbs, so ripples run to the walls and back;
//   - each drink has its own numbers AND its own extras:
//       beer      turbulent stream, plunging bubbles, a head that climbs over
//                 the rim and settles back;
//       shot      fast slug, splash drops, a hard rock that stops first;
//       cocktail  the pour spins it: ribbons of light and dark magenta that
//                 wind down the cone and slowly blend; the olive drops in;
//       wine      thin stream, one slow roll that wets the bowl, and legs
//                 that slide back down the glass.
// Time is simulated in fixed 1/120 s steps with a seeded random source, so
// the same moment always looks the same (test hook `dcGlass`, below).
//
// One shared frame loop drives every live glass and light pool. It runs only
// while something moves, drops to about 30 fps while the last ripples die and
// to about 15 fps at rest, and stops completely while the page is hidden (AC-3, AC-32a).
//
// Hooks: the <svg> carries data-level (0..100), data-full ("true" at 100) and
// data-animating ("pour" | "drain") while an animation runs.
// window.dcGlass: freeze() · resume() · seek(ms) · state(). seek(ms) replays
// every visible glass to `ms` after its last pour (or fill) began and holds it.

const NS = 'http://www.w3.org/2000/svg';
const TAU = Math.PI * 2;

// Per type: the glowing hue (also used by CSS) and a pale tint of it for the
// bright core lines, so each glass keeps its color but its lines stay bright.
export const HUE = { beer: '#ffb23e', shot: '#5cf1ff', cocktail: '#ff5ad9', wine: '#c792ff' };
const CORE = { beer: '#ffe6b5', shot: '#dcfdff', cocktail: '#ffd6f5', wine: '#eedfff' };

// Body color as "r,g,b": at the surface, mid-glass, and at the bottom. The
// deep end is darker AND more saturated, so depth reads as depth.
const BODY = {
  beer: [['255,196,84', 0.78], ['240,142,28', 0.6], ['168,74,6', 0.5]],
  shot: [['140,246,255', 0.5], ['38,176,214', 0.36], ['14,104,168', 0.42]],
  cocktail: [['255,120,222', 0.74], ['226,48,176', 0.6], ['128,14,104', 0.6]],
  wine: [['196,132,255', 0.72], ['142,62,214', 0.62], ['78,20,132', 0.6]],
};
const RGB = { beer: '255,178,62', shot: '92,241,255', cocktail: '255,90,217', wine: '199,146,255' };
const PALE = { beer: '255,236,196', shot: '226,254,255', cocktail: '255,222,247', wine: '240,226,255' };

// Geometry in a 100 x 114 box. `outline` is the glass, `rim` its open mouth
// (half width, y, ellipse half height), `half(y)` the interior half width,
// `bottom`/`top` the surface height at level 0 and 1.
const lin = (y0, w0, y1, w1) => (y) => w0 + ((w1 - w0) * (y - y0)) / (y1 - y0);
const wineHalf = (() => {   // the bowl's Bezier, sampled into a table by height
  const tab = [];
  for (let i = 0; i <= 80; i++) {
    const t = i / 80, m = 1 - t;
    const x = m * m * m * 31.2 + 3 * m * m * t * 27.9 + 3 * m * t * t * 35 + t * t * t * 50;
    const y = m * m * m * 9 + 3 * m * m * t * 39 + 3 * m * t * t * 59.8 + t * t * t * 60.6;
    tab.push([y, 50 - x]);
  }
  return (y) => {
    if (y <= tab[0][0]) return tab[0][1];
    for (let i = 1; i < tab.length; i++) if (tab[i][0] >= y) {
      const [ya, wa] = tab[i - 1], [yb, wb] = tab[i];
      return wa + ((wb - wa) * (y - ya)) / (yb - ya || 1);
    }
    return 0;
  };
})();
const SHAPES = {
  beer: {   // pint: tall, tapered, heavy base
    outline: ['M20 8 L26.4 102 C27 108.4 38 111 50 111 C62 111 73 108.4 73.6 102 L80 8'],
    inner: ['M28.2 97 C32 100.6 41 101.6 50 101.6 C59 101.6 68 100.6 71.8 97'],
    mini: ['M20 8 L26.6 103 Q27.2 110 34 110 L66 110 Q72.8 110 73.4 103 L80 8', 'M28.6 98.5 L71.4 98.5'],
    rim: [30, 8, 4.3], half: lin(6, 27.7, 96.8, 22), bottom: 96.8, top: 26, streamX: 46, foot: [24, 107], tilt: 0.14,
  },
  shot: {   // shot: short with a thick glass bottom
    outline: ['M29 48 L34 104.5 C34.4 108.6 42 110.4 50 110.4 C58 110.4 65.6 108.6 66 104.5 L71 48'],
    inner: ['M34.4 94 C38 97 44 97.8 50 97.8 C56 97.8 62 97 65.6 94'],
    mini: ['M29 48 L34.4 109 L65.6 109 L71 48', 'M33.6 96 L66.4 96'],
    rim: [21, 48, 3.3], half: lin(46, 19.1, 94.4, 14.8), bottom: 94, top: 57.5, streamX: 48, foot: [16, 107], tilt: 0.15,
  },
  cocktail: {   // martini: V bowl, stem, foot, olive when full
    outline: ['M11 15 L50 61 L89 15', 'M50 61 L50 103'],
    inner: ['M50 101.6 C44 104.4 28 104 28 107.4 C28 112.4 72 112.4 72 107.4 C72 104 56 104.4 50 101.6'],
    mini: ['M11 15 L50 61 L89 15', 'M50 61 L50 104', 'M30 109.5 Q50 100.5 70 109.5'],
    rim: [39, 15, 5], half: (y) => Math.max(0, (36.4 * (57.5 - y)) / 44.5), bottom: 57.5, top: 22, streamX: 41, foot: [22, 108], tilt: 0.135, olive: true,
  },
  wine: {   // wine: round bowl, stem, foot
    outline: ['M29 11 C25.5 40 32.5 62 50 63 C67.5 62 74.5 40 71 11', 'M50 63 L50 103'],
    inner: ['M50 101.6 C44 104.4 29 104 29 107.4 C29 112.2 71 112.2 71 107.4 C71 104 56 104.4 50 101.6'],
    mini: ['M29 11 C25.5 40 32.5 62 50 63 C67.5 62 74.5 40 71 11', 'M50 63 L50 104', 'M30 109.5 Q50 100.5 70 109.5'],
    rim: [21, 11, 3.2], half: wineHalf, bottom: 60.4, top: 33, streamX: 44, foot: [21, 108], tilt: 0.15,
  },
};

// How each drink moves. tiltK/tiltD: slosh spring and damping (rad/s²-ish);
// wave/waveD: how fast ripples cross the glass and die; fall/fill/cut: when,
// as a share of the pour, the stream lands, the level moves, the stream ends;
// width: stream width.
const FEEL = {
  beer: { tiltK: 150, tiltD: 4.6, wave: 70, waveD: 3.4, fall: 0.1, fill: [0.08, 0.84], cut: 0.8, width: 6.4, hit: 150 },
  shot: { tiltK: 400, tiltD: 5.4, wave: 96, waveD: 7, fall: 0.08, fill: [0.07, 0.42], cut: 0.36, width: 6.8, hit: 200 },
  cocktail: { tiltK: 120, tiltD: 4.4, wave: 60, waveD: 3.6, fall: 0.1, fill: [0.08, 0.86], cut: 0.82, width: 4, hit: 80 },
  wine: { tiltK: 44, tiltD: 2.3, wave: 34, waveD: 3.2, fall: 0.15, fill: [0.13, 0.8], cut: 0.76, width: 1.9, hit: 42 },
};

// Stroke widths per size: the small night-card glasses get thicker lines so
// every contour stays about 3 px or more on screen (brief, platform fit).
const STROKE = {
  grid: { glow: 9, mid: 4.4, core: 2.5 },
  big: { glow: 7.4, mid: 3.4, core: 1.9 },
  mini: { glow: 15, mid: 9, core: 6.4 },
};

// The canvas is larger than the glass box, for the stream, foam and splashes.
const CV = { x: -14, y: -16, w: 128, h: 140 };
const COLS = 33;
const STEP = 1 / 120;
const REST_MS = 58;    // calm glasses: about 15 frames a second

const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeOut = (p) => 1 - (1 - p) * (1 - p);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const p = clamp01((v - a) / (b - a)); return p * p * (3 - 2 * p); };
const rgba = (c, a) => `rgba(${c},${a.toFixed(3)})`;
function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SEED = { beer: 11, shot: 23, cocktail: 37, wine: 53 };

function node(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.append(n);
  return n;
}

// ------------------------------------------------------------------ frame loop
const live = new Set();
const pools = new Set();
let raf = 0;
let idleTimer = 0;
let lastT = 0;
let frozen = false;

function kick() {
  if (raf || document.hidden || frozen) return;
  clearTimeout(idleTimer);
  idleTimer = 0;
  lastT = performance.now();
  raf = requestAnimationFrame(frame);
}

const isShown = (el) => el.isConnected && el.getClientRects().length > 0;

function frame(t) {
  raf = 0;
  const dt = Math.min(0.1, Math.max(0, (t - lastT) / 1000));
  lastT = t;
  if (document.hidden || frozen) return;
  // Read visibility for every glass first, then write, so a frame never
  // forces layout between writes.
  const shown = [];
  for (const g of live) if (isShown(g.el)) { g._measure(); shown.push(g); }
  const pads = [];
  for (const p of pools) if (isShown(p.el)) { p._measure(); pads.push(p); }
  let busy = false;
  let settling = false;
  let ambient = false;
  for (const s of [...shown, ...pads].map((g) => g._tick(dt))) {
    if (s === 'busy') busy = true;
    else if (s === 'settling') settling = true;
    else if (s === 'ambient') ambient = true;
  }
  if (busy) raf = requestAnimationFrame(frame);
  else if (settling || ambient) idleTimer = setTimeout(() => { idleTimer = 0; raf = requestAnimationFrame(frame); }, settling ? 24 : REST_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(idleTimer);
    raf = 0; idleTimer = 0;
  } else kick();
});
// A resize changes how many pixels a glass needs.
window.addEventListener('resize', () => { for (const g of [...live, ...pools]) g._stale(); kick(); });

// Call after screens change so glasses that just appeared resume their motion.
export function wake() { for (const g of [...live, ...pools]) g._stale(); kick(); }

window.dcGlass = {
  freeze() { frozen = true; if (raf) cancelAnimationFrame(raf); clearTimeout(idleTimer); raf = 0; idleTimer = 0; return true; },
  resume() { frozen = false; kick(); return true; },
  seek(ms) {
    this.freeze();
    for (const g of live) if (isShown(g.el)) { g._measure(); g._seek(Math.max(0, Number(ms) || 0) / 1000); }
    for (const p of pools) if (isShown(p.el)) { p._measure(); p._tick(0); }
    return ms;
  },
  state: () => ({ frozen, running: !!(raf || idleTimer), glasses: [...live].filter((g) => isShown(g.el)).map((g) => ({ type: g.type, level: +g.level.toFixed(3), tilt: +g.tilt.toFixed(3), animating: g.animating })) }),
};

// Canvas backing at the size it is shown at, never above 2.5x.
function sizer(canvas, unitsW) {
  let stale = true;
  let k = 0;
  return {
    stale() { stale = true; },
    // Returns pixels per unit; resizes the backing store when needed.
    measure() {
      if (!stale) return false;
      stale = false;
      const css = canvas.offsetWidth || 0;
      if (!css) { stale = true; return false; }
      const want = Math.round(css * Math.min(2.5, Math.max(1, window.devicePixelRatio || 1) * 1.12));
      if (want === canvas.width) return false;
      const ratio = canvas.offsetHeight / css;
      canvas.width = want;
      canvas.height = Math.round(want * ratio);
      k = want / unitsW;
      return true;
    },
    get k() { return k; },
  };
}

// ------------------------------------------------------------------ a glass
export function createGlass(type, { size = 'grid', level = 0 } = {}) {
  const sh = SHAPES[type];
  const feel = FEEL[type];
  const sw = STROKE[size];
  const mini = size === 'mini';
  const big = size === 'big';
  const id = `dcg-${type}-${size}`;
  const half = sh.half;

  // ---- DOM: canvas (wet things) under the SVG outline (glass)
  const el = document.createElement('span');
  el.className = `dc-glass-box dc-glass-box--${size}`;
  el.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  canvas.className = 'dc-glass-wet';
  let ctx = canvas.getContext('2d');   // swapped while a cached layer is painted
  const main = ctx;
  const svg = node('svg', { viewBox: '0 0 100 114', 'aria-hidden': 'true', focusable: 'false', class: `dc-glass-svg dc-glass-svg--${size}` });
  svg.dataset.type = type;
  el.append(canvas, svg);

  const glassG = node('g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  const lines = mini ? sh.mini : [...sh.outline, ...sh.inner];
  let core = CORE[type];
  if (!mini) {   // the tube is whitest at the mouth and takes its hue lower down
    const lg = node('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: '20', y1: String(sh.rim[1]), x2: '34', y2: '112' }, node('defs', {}, svg));
    node('stop', { offset: '0', 'stop-color': '#ffffff' }, lg);
    node('stop', { offset: '0.35', 'stop-color': core }, lg);
    node('stop', { offset: '1', 'stop-color': HUE[type] }, lg);
    core = `url(#${id})`;
    const [rw, ry, rh] = sh.rim;
    // the mouth: far edge fine and dim, near edge brighter
    node('path', { d: `M${50 - rw} ${ry} A${rw} ${rh} 0 0 1 ${50 + rw} ${ry}`, stroke: CORE[type], 'stroke-width': String(sw.core * 0.6), 'stroke-opacity': '0.5' }, glassG);
    node('path', { d: `M${50 - rw} ${ry} A${rw} ${rh} 0 0 0 ${50 + rw} ${ry}`, stroke: HUE[type], 'stroke-width': String(sw.mid), 'stroke-opacity': '0.22' }, glassG);
    node('path', { d: `M${50 - rw} ${ry} A${rw} ${rh} 0 0 0 ${50 + rw} ${ry}`, stroke: '#ffffff', 'stroke-width': String(sw.core * 0.72), 'stroke-opacity': '0.85' }, glassG);
  }
  for (const [w, color, op] of [[sw.glow, HUE[type], 0.14], [sw.mid, HUE[type], 0.4], [sw.core, core, 1]]) {
    for (const d of lines) {
      const thin = !mini && sh.inner.includes(d);
      node('path', { d, stroke: color, 'stroke-width': (thin ? w * 0.72 : w).toFixed(2), 'stroke-opacity': String(thin ? op * 0.8 : op) }, glassG);
    }
  }

  // ---- fixed details, the same every time (seeded)
  const fix = rng(SEED[type]);
  const beads = [];      // condensation: u across the glass, v down the liquid
  if (!mini) {
    const n = { beer: 58, shot: 30, cocktail: 34, wine: 32 }[type];
    for (let i = 0; i < n; i++) {
      const edge = fix() < 0.84;
      const u = (edge ? 0.74 + Math.pow(fix(), 0.6) * 0.25 : 0.2 + fix() * 0.5) * (fix() < 0.5 ? -1 : 1);
      beads.push({ u, v: Math.pow(fix(), 0.9), r: 0.42 + Math.pow(fix(), 2.6) * 0.95, run: 0, at: fix() });
    }
    // three heavier drops have run and left a clear track
    for (const [u, v, run] of { beer: [[-0.5, 0.62, 17], [0.62, 0.8, 24], [0.3, 0.44, 11]], shot: [[0.56, 0.7, 11], [-0.3, 0.52, 7]], cocktail: [[-0.52, 0.42, 7], [0.6, 0.5, 9]], wine: [[0.6, 0.62, 9], [-0.42, 0.8, 11]] }[type]) beads.push({ u, v, r: 1.25, run, at: 0.8 });
  }
  const cells = [];      // beer head: uneven bubbles, larger near the top
  if (type === 'beer') {
    for (let i = 0; i < (mini ? 0 : 64); i++) {
      const v = fix();
      cells.push({ u: fix() * 1.9 - 0.95, v, r: 0.7 + Math.pow(fix(), 2.6) * (3.4 - v * 1.7), a: 0.35 + fix() * 0.5, w: fix() * TAU });
    }
  }
  const lumps = Array.from({ length: 9 }, () => [fix() * TAU, 0.5 + fix() * 0.9]);

  // ---- state
  let rand = rng(SEED[type] * 7919);
  const st = {};
  const h = new Float32Array(COLS);
  const hv = new Float32Array(COLS);
  let parts = [];   // beer: bubbles; shot: splash drops
  let legs = [];
  function reset(lv) {
    rand = rng(SEED[type] * 7919);
    calm = false; layers = null;
    h.fill(0); hv.fill(0);
    parts = []; legs = [];
    Object.assign(st, {
      t: 0, foamT: 0, level: lv, tilt: 0, tiltV: 0, bob: 0, bobV: 0, foam: lv >= 1 ? 1 : 0, crown: 0,
      streamTop: 0, streamBot: 0, streamOn: false, streamW: 0,
      spin: 0.45, angle: 1.1, twist: 1.5, ribbon: lv >= 1 ? 0.55 : 0, film: 0, filmY: sh.top,
      cold: lv >= 1 ? 1 : 0, olive: lv >= 1 ? 1 : 0, oliveV: 0, fade: 1, slam: false, hit2: false, legAt: 0, spawn: 0, wet: 0,
    });
    if (lv >= 1 && type === 'beer') for (let i = 0; i < (big ? 26 : 18); i++) parts.push(bead(true));
  }
  let anim = null;
  let calm = false;   // liquid at rest: no slosh, no ripples, nothing settling
  let shownLevel = -1;
  let dirty = true;
  let fadeFrom = CV.y;   // top of the visible canvas, in glass units
  let lastCmd = { kind: 'rest', level };
  const size2 = sizer(canvas, CV.w);

  function bead(anywhere) {
    // rising from a few fixed spots on the glass floor, as real beads do
    const site = Math.floor(rand() * 6);
    return { x: 50 + (site - 2.5) * 6.9 + (rand() - 0.5) * 1.6, y: anywhere ? sh.top + 4 + rand() * (sh.bottom - sh.top - 4) : sh.bottom - 1, vx: 0, vy: -10 - rand() * 6, r: 0.4 + rand() * 0.55, w: rand() * TAU, up: 17 + rand() * 13 };
  }

  const baseY = () => sh.bottom - st.level * (sh.bottom - sh.top) + st.bob;
  const at = (u) => {   // wave height at u in -1..1
    const f = ((clamp01((u + 1) / 2)) * (COLS - 1));
    const i = Math.min(COLS - 2, Math.floor(f));
    return h[i] + (h[i + 1] - h[i]) * (f - i);
  };
  // The tilted surface: where it meets each wall, and points round its ellipse.
  function surface() {
    const y = baseY();
    let l = half(y), r = l;
    for (let i = 0; i < 4; i++) { l = half(y - st.tilt * l); r = half(y + st.tilt * r); }
    const cx = 50 + (r - l) / 2, a = Math.max(0.01, (l + r) / 2);
    const ry = a * sh.tilt * (1 - 0.25 * Math.min(1, Math.abs(st.tilt) * 2));
    const yAt = (x) => y + st.tilt * (x - 50);
    return {
      y, l: 50 - l, r: 50 + r, cx, a, ry, yAt,
      pt(th, k = 1) { const c = Math.cos(th), s = Math.sin(th); const x = cx + a * k * c; return [x, yAt(x) + ry * k * s + at(s >= 0 ? c * k : -c * k * 0.85) * (0.55 + 0.45 * Math.abs(s) + 0.2)]; },
    };
  }

  function disturb(u, v, spread = 2.2) {
    if (calm) return;   // a wine leg slipping into a calm glass is too small to see
    const i0 = ((u + 1) / 2) * (COLS - 1);
    for (let i = 0; i < COLS; i++) { const d = (i - i0) / spread; hv[i] += v * Math.exp(-d * d); }
  }

  // -------------------------------------------------------------- one fixed step
  function step(dt) {
    st.t += dt;
    if (calm) {
      if (type === 'beer') stepBeer(dt); else if (type === 'cocktail') stepCocktail(dt); else if (type === 'wine') stepWine(dt);
      return;
    }
    st.foamT += dt;
    if (anim) {
      anim.t += dt;
      const p = clamp01(anim.t / anim.dur);
      if (anim.kind === 'pour') stepPour(p, dt);
      else if (anim.kind === 'drain') {
        st.level = anim.from * (1 - ease(p));
        st.foam = Math.min(st.foam, st.level); st.cold = Math.min(st.cold, st.level); st.ribbon *= 1 - dt; st.olive = 0;
        st.film = 0; legs = [];
        if (rand() < dt * 30) disturb(rand() * 2 - 1, (rand() - 0.5) * 40);
        if (p >= 1) { st.level = 0; st.foam = 0; anim.done = true; }
      } else {   // reduced motion: a plain fade, no movement
        st.fade = anim.from + (1 - anim.from) * p;
        if (p >= 1) anim.done = true;
      }
    }
    // slosh and bob: damped springs; waves: neighbours pull on each other
    st.tiltV += (-feel.tiltK * st.tilt - feel.tiltD * st.tiltV) * dt;
    st.tilt = Math.max(-0.5, Math.min(0.5, st.tilt + st.tiltV * dt));
    st.bobV += (-110 * st.bob - 7 * st.bobV) * dt;
    st.bob += st.bobV * dt;
    const c2 = feel.wave * feel.wave;
    let mean = 0;
    for (let i = 0; i < COLS; i++) {
      const a = h[i ? i - 1 : 0], b = h[i < COLS - 1 ? i + 1 : COLS - 1];
      hv[i] += (c2 * (a + b - 2 * h[i]) - feel.waveD * 2 * hv[i] - 26 * h[i]) * dt;
    }
    for (let i = 0; i < COLS; i++) { h[i] = Math.max(-5, Math.min(5, h[i] + hv[i] * dt)); mean += h[i]; }
    mean /= COLS;
    for (let i = 0; i < COLS; i++) h[i] -= mean;

    if (st.level > 0.9 && !anim) st.cold = Math.min(1, st.cold + dt * 0.9);
    if (type === 'beer') stepBeer(dt);
    else if (type === 'shot') stepDrops(dt);
    else if (type === 'cocktail') stepCocktail(dt);
    else stepWine(dt);
  }

  function stepPour(p, dt) {
    const y = baseY();
    const land = feel.fall, cut = feel.cut;
    st.streamOn = p < cut + 0.12;
    const topY = CV.y;
    st.streamBot = p < land ? topY + (y - topY) * Math.pow(p / land, 1.6) : y;
    st.streamTop = p < cut ? topY : topY + (y - topY) * Math.pow(clamp01((p - cut) / 0.12), 1.7);
    st.streamW = feel.width * (p < cut ? 1 : 1 - 0.4 * clamp01((p - cut) / 0.12));
    const q = clamp01((p - feel.fill[0]) / (feel.fill[1] - feel.fill[0]));
    // a cone fills fast at first; a straight glass fills evenly
    const lv = type === 'cocktail' ? Math.pow(q, 0.62) : type === 'wine' ? Math.pow(q, 0.8) : type === 'shot' ? easeOut(q) : q * (1.12 - 0.12 * q);
    st.level = anim.from + (1 - anim.from) * clamp01(lv);
    st.cold = smooth(0.55, 1, p) * 0.35;
    const wet = p > land && p < cut + 0.08;
    if (wet) {
      const u = (sh.streamX - 50) / Math.max(4, half(y));
      disturb(u, (0.55 + rand() * 0.9) * feel.hit * dt * 9, type === 'wine' ? 3 : 2);
      if (type === 'beer') disturb(rand() * 2 - 1, (rand() - 0.5) * 420 * dt * 9, 1.6);
    }
    if (type === 'beer') {
      st.foam = Math.pow(clamp01((p - 0.14) / 0.76), 0.85);
      st.crown = smooth(0.72, 0.98, p);
      if (wet) st.tiltV += (rand() - 0.5) * 34 * dt;
    } else if (type === 'shot') {
      if (!st.slam && p >= land) {   // the slug lands: drops jump
        st.slam = true;
        for (let i = 0; i < 9; i++) parts.push({ x: 48 + (rand() - 0.5) * 10, y: y - 1, vx: (rand() - 0.5) * 62, vy: -150 - rand() * 80, r: 0.8 + rand() * 1 });
      }
      if (st.slam && !st.hit2 && p >= 0.34) {   // and the whole glass rocks
        st.hit2 = true; st.tilt = 0; st.tiltV = -13; st.bobV += 40;
        for (let i = 0; i < 5; i++) parts.push({ x: 40 + rand() * 6, y: y - 2, vx: -10 + rand() * 44, vy: -95 - rand() * 60, r: 0.8 + rand() * 0.9 });
      }
    } else if (type === 'cocktail') {
      if (wet) { st.spin += (7.5 - st.spin) * dt * 5; st.ribbon += (1 - st.ribbon) * dt * 7; }
      if (p > 0.9 && !st.olive) st.olive = 0.001;
    } else if (type === 'wine') {
      if (p > land) st.tiltV += Math.cos(anim.t * 5.6 - 0.6) * 5.6 * dt * (1 - 0.4 * p);
    }
    if (p >= 1) {
      st.level = 1; st.foam = 1; st.streamOn = false;
      anim.done = true;
    }
  }

  function stepBeer(dt) {
    if (!anim) st.crown *= Math.exp(-dt * 0.75);
    const y = baseY();
    const pouring = anim && anim.kind === 'pour' && st.streamOn && st.streamBot >= y - 0.5;
    if (pouring) {
      for (st.spawn += dt * 105; st.spawn >= 1; st.spawn--) {   // air dragged under
        const up = rand();
        if (parts.length < 110) parts.push({ x: sh.streamX + (rand() - 0.5) * 9, y: y + 2, vx: (rand() - 0.5) * 70, vy: 40 + rand() * 90, r: 0.45 + up * up * 1.15, w: rand() * TAU, up: 26 + up * 26 });
      }
    }
    if (st.level >= 0.6) {
      for (st.spawn += dt * (big ? 8.5 : 6); st.spawn >= 1; st.spawn--) if (parts.length < 130) parts.push(bead(false));
    }
    for (const b of parts) {
      b.vy += (-b.up - b.vy) * dt * 3.4;
      b.vx *= Math.exp(-dt * 3);
      b.w += dt * 6;
      b.y += b.vy * dt;
      b.x += (b.vx + Math.sin(b.w) * 2.4) * dt;
      b.r += dt * 0.1;
      const lim = half(b.y) - 1.4;
      if (Math.abs(b.x - 50) > lim) { b.x = 50 + Math.sign(b.x - 50) * lim; b.vx *= -0.3; }
      if (b.y > sh.bottom + 1) { b.y = sh.bottom + 1; b.vy = 0; }
    }
    parts = parts.filter((b) => b.y > y + 0.6);
  }

  function stepDrops(dt) {
    const y = baseY();
    for (const d of parts) {
      d.vy += 420 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      const lim = half(Math.max(46, d.y)) - 1.4;
      if (d.y > 46 && Math.abs(d.x - 50) > lim) { d.x = 50 + Math.sign(d.x - 50) * lim; d.vx *= -0.35; }
      if (d.vy > 0 && d.y >= y) { d.dead = true; disturb((d.x - 50) / half(y), 26, 1.3); }
    }
    parts = parts.filter((d) => !d.dead);
  }

  function stepCocktail(dt) {
    const rest = 0.45;
    if (!(anim && anim.kind === 'pour')) {
      st.spin += (rest - st.spin) * dt * 0.95;
      st.ribbon += (0.55 - st.ribbon) * dt * 0.5;
    }
    st.angle += st.spin * dt;
    st.twist += (1.5 + st.spin * 0.42 - st.twist) * dt * 1.8;
    if (st.olive > 0 && st.olive < 1) {   // the olive drops in and bobs
      const was = st.olive;
      st.oliveV += 24 * dt; st.olive = Math.min(1, st.olive + st.oliveV * dt);
      if (st.olive >= 1 && was < 1) { st.bobV += 26; disturb(0.25, 90, 2); st.oliveV = 0; }
    }
  }

  function stepWine(dt) {
    // the roll wets the bowl; the film thins and gathers into legs
    const s = Math.max(Math.abs(st.tilt), 0);
    const reach = baseY() - Math.min(15, 6 + 70 * s) * Math.min(1, st.level * 2.2);
    if (st.level > 0.3 && s > 0.045) {
      if (st.film < 0.05) st.filmY = reach;
      st.film = Math.min(1, st.film + dt * 3.4);
      st.filmY += (Math.min(st.filmY, Math.max(sh.rim[1] + 6, reach)) - st.filmY) * dt * 9;
      if (st.legAt <= 0 && st.level > 0.5 && legs.length < 12) { st.legAt = 0.055; leg(1); }
    } else {
      st.film *= Math.exp(-dt * 0.42);
      if (!anim && st.level >= 0.999 && st.legAt <= 0 && legs.length < 6) { st.legAt = 0.7; if (st.filmY > sh.top - 6) st.filmY = sh.top - 11; leg(0.7); }
    }
    if (st.film > 0.1) st.filmY += dt * 0.35;
    st.legAt -= dt;
    const y = baseY();
    for (const g of legs) {
      g.v += (g.speed - g.v) * dt * 2.2;
      g.y += g.v * dt;
      if (!g.landed && g.y - g.top < g.len) g.top = Math.min(g.top, st.filmY);   // still fed by the film
      g.top += Math.max(0, g.y - g.top - g.len) * dt * 1.6;
      const floor = y + st.tilt * half(y) * Math.sin(g.phi);
      if (g.y >= floor - 0.4) { g.y = floor - 0.4; if (!g.landed) { g.landed = true; disturb(Math.sin(g.phi), 9, 1.6); } g.a -= dt * 2.2; g.top += dt * 9; }
    }
    legs = legs.filter((g) => g.a > 0.02);
  }
  function leg(a) {
    // spread round the front of the bowl, never two on one spot
    const slot = (st.wet = (st.wet + 4) % 9);
    legs.push({ phi: (slot - 4) * 0.3 + (rand() - 0.5) * 0.14, y: st.filmY + 0.4, top: st.filmY, v: a > 0.8 ? 20 : 3, speed: a > 0.8 ? 16 + rand() * 16 : 4 + rand() * 3, len: 11 + rand() * 6, r: 0.75 + rand() * 0.5, a });
  }

  // -------------------------------------------------------------- drawing
  function wall(side, y0, y1, first) {   // the inside of the glass from y0 to y1
    const n = 12;
    for (let i = 0; i <= n; i++) {
      const y = y0 + ((y1 - y0) * i) / n;
      const x = 50 + side * half(y);
      if (first && !i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }
  const round = (s, k = 1, from = 0, to = TAU, n = 40) => { for (let i = 0; i <= n; i++) { const [x, y] = s.pt(from + ((to - from) * i) / n, k); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } };
  const dot = (x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); };

  function draw() {
    const lv = Math.round(st.level * 100);
    if (lv !== shownLevel) {
      shownLevel = lv;
      svg.dataset.level = String(lv);
      svg.dataset.full = String(lv === 100);
    }
    if (!size2.k) { dirty = true; return; }
    dirty = false;
    const k = size2.k;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, -CV.x * k, -CV.y * k);
    ctx.globalAlpha = st.fade;
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (big && st.level > 0.003) drawPool(ctx, type, 50, sh.foot[1], 60, 11.5, sh.foot[0], st.level * 0.85, st.t, agitation());
    if (st.level > 0.003) {
      const s = surface();
      if (calm) paintCached(s);
      else { layers = null; for (const l of LAYERS) l.paint(s); }
    } else if (st.streamOn) drawStream(null);
    if (type === 'shot') drawDrops();
  }

  // What a glass is made of, back to front. `still` layers don't change once
  // the liquid is calm, so at rest each is one cached picture and only the
  // moving layers between them are drawn (BUG-24).
  const still = (...f) => ({ still: true, paint: (s) => f.forEach((d) => d(s)) });
  const live1 = (...f) => ({ still: false, paint: (s) => f.forEach((d) => d(s)) });
  const pouring = (s) => { if (st.streamOn) { drawRings(s); drawStream(s); } };
  const LAYERS = {
    beer: [still(drawBody), live1(drawBubbles), still(drawDisc, drawSheen), live1(pouring), still(drawFoam, drawEdge, drawGloss, drawCold)],
    shot: [still(drawBody, drawDisc), live1(drawSheen, pouring), still(drawEdge, drawGloss, drawCold)],
    cocktail: [still(drawBody), live1((s) => drawRibbons(s, false)), still(drawDisc), live1(drawSheen, drawSwirl, pouring, (s) => drawRibbons(s, true)), still(drawOlive, drawEdge, drawGloss, drawCold)],
    wine: [still(drawBody, drawDisc), live1(drawSheen, pouring), still(drawEdge), live1(drawLegs), still(drawGloss, drawCold)],
  }[type];
  let layers = null;   // the cached pictures, or null while the liquid moves

  function paintCached(s) {
    const k = size2.k;
    // only the part of the canvas the glass covers, on whole pixels
    const bx = Math.floor((50 - sh.rim[0] - 5 - CV.x) * k), by = Math.floor((Math.min(0, sh.rim[1] - 12) - CV.y) * k);
    const bw = Math.ceil((sh.rim[0] * 2 + 10) * k), bh = Math.ceil((108 - CV.y) * k) - by;
    if (!layers) {
      layers = LAYERS.map((l) => {
        if (!l.still) return null;
        const c = document.createElement('canvas');
        c.width = bw; c.height = bh;
        ctx = c.getContext('2d');
        ctx.setTransform(k, 0, 0, k, -CV.x * k - bx, -CV.y * k - by);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        l.paint(s);
        ctx = main;
        return c;
      });
    }
    LAYERS.forEach((l, i) => {
      if (!l.still) { l.paint(s); return; }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layers[i], bx, by);
      ctx.restore();
    });
  }

  function drawBody(s) {
    const y0 = Math.min(s.yAt(s.l), s.yAt(s.r));
    const c = BODY[type];
    ctx.beginPath();
    wall(-1, s.yAt(s.l), sh.bottom, true);
    if (type === 'beer' || type === 'shot') ctx.bezierCurveTo(50 - half(sh.bottom) * 0.6, sh.bottom + 4, 50 + half(sh.bottom) * 0.6, sh.bottom + 4, 50 + half(sh.bottom), sh.bottom);
    wall(1, sh.bottom, s.yAt(s.r));
    for (let i = 0; i <= 24; i++) { const [x, y] = s.pt((Math.PI * i) / 24); ctx.lineTo(x, y); }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, y0, 0, sh.bottom + 3);
    const m = mini ? 0.85 : 1;
    g.addColorStop(0, rgba(c[0][0], c[0][1] * m));
    g.addColorStop(0.42, rgba(c[1][0], c[1][1] * m));
    g.addColorStop(1, rgba(c[2][0], c[2][1] * m));
    ctx.fillStyle = g;
    ctx.fill();
    if (mini) return;
    // light bends at the walls and gathers low in the glass
    ctx.save();
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const w = half(y0);
    const e = ctx.createLinearGradient(50 - w, 0, 50 + w, 0);
    e.addColorStop(0, rgba(RGB[type], 0.42)); e.addColorStop(0.16, rgba(RGB[type], 0.03));
    e.addColorStop(0.5, rgba(RGB[type], 0.1)); e.addColorStop(0.84, rgba(RGB[type], 0.02)); e.addColorStop(1, rgba(RGB[type], 0.34));
    ctx.fillStyle = e;
    ctx.fillRect(0, y0 - 6, 100, 114);
    if (type === 'beer' || type === 'shot') {
      const by = sh.bottom + 1, r = half(sh.bottom);
      ctx.translate(50 + st.tilt * 30, by); ctx.scale(1, 0.42);
      const b = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      b.addColorStop(0, rgba(PALE[type], type === 'shot' ? 0.75 : 0.42)); b.addColorStop(0.5, rgba(RGB[type], 0.24)); b.addColorStop(1, rgba(RGB[type], 0));
      ctx.fillStyle = b;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.restore();
    if (type === 'shot') drawShafts(s);
  }

  // Shot: clear spirit. Bent light hangs in it as slanted shafts that swing
  // with the slosh.
  function drawShafts(s) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const y0 = s.y + s.ry, y1 = sh.bottom;
    for (const [u, w, a] of [[-0.42, 0.2, 0.26], [0.08, 0.1, 0.18], [0.5, 0.26, 0.2]]) {
      const lean = st.tilt * 34;
      const X = (uu, y) => 50 + uu * half(y);
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, rgba(PALE.shot, a)); g.addColorStop(1, rgba(RGB.shot, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(X(u, y0), y0); ctx.lineTo(X(u + w, y0), y0);
      ctx.lineTo(X(clampU(u * 0.6 + w * 1.6), y1) + lean * 0.3, y1); ctx.lineTo(X(clampU(u * 0.6), y1) + lean * 0.3, y1);
      ctx.fill();
    }
    ctx.restore();
  }
  const clampU = (u) => Math.max(-0.9, Math.min(0.9, u));

  function drawDisc(s) {
    // the top of the liquid, seen from just above: dim far side, lit near side
    ctx.beginPath(); round(s); ctx.closePath();
    const top = s.y - s.ry - 1, bot = s.y + s.ry + 1;
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, rgba(BODY[type][1][0], 0.55));
    g.addColorStop(1, rgba(BODY[type][0][0], mini ? 0.7 : 0.95));
    ctx.fillStyle = g;
    ctx.fill();
  }

  // a soft sheen that slides with the slosh, and drifts a little at rest
  function drawSheen(s) {
    if (mini) return;
    ctx.save();
    ctx.beginPath(); round(s, 1, 0, TAU, 28); ctx.closePath(); ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const sx = s.cx + s.a * (0.3 + 0.16 * Math.sin(st.t * 0.8) - st.tilt * 2.2);
    ctx.translate(sx, s.yAt(sx) + s.ry * 0.15); ctx.scale(1, sh.tilt * 1.5);
    const r = ctx.createRadialGradient(0, 0, 0, 0, 0, s.a * 0.62);
    r.addColorStop(0, rgba(PALE[type], 0.55)); r.addColorStop(1, rgba(PALE[type], 0));
    ctx.fillStyle = r; ctx.fillRect(-60, -90, 120, 180);
    ctx.restore();
  }

  function drawSwirl(s) {   // cocktail: the pour's spin, drawn on the surface
    if (!mini) {
      ctx.strokeStyle = rgba(PALE.cocktail, 0.2 + 0.55 * st.ribbon * clamp01(st.spin / 4));
      ctx.lineWidth = big ? 0.8 : 1;
      for (let arm = 0; arm < 3; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) { const q = i / 18; const [x, y] = s.pt(st.angle * 1.1 + arm * (TAU / 3) + q * (2.2 + st.spin * 0.12), 0.94 - q * 0.8); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.stroke();
      }
    }
  }

  function drawRings(s) {   // spreading from where the stream lands
    if (!mini && st.streamBot >= s.y - 1) {
      for (let i = 0; i < 2; i++) {
        const q = (st.t * (type === 'wine' ? 1.6 : 3.4) + i * 0.5) % 1;
        ctx.strokeStyle = rgba(PALE[type], 0.7 * (1 - q)); ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.ellipse(sh.streamX, s.yAt(sh.streamX), 2 + q * s.a * 0.5, (2 + q * s.a * 0.5) * sh.tilt * 1.2, 0, 0, TAU); ctx.stroke();
      }
    }
  }

  function drawEdge(s) {
    // far edge fine, near edge thick and bright: the lit lip of the liquid
    if (!mini) {
      ctx.strokeStyle = rgba(PALE[type], type === 'beer' ? 0.25 : 0.5); ctx.lineWidth = 0.8;
      ctx.beginPath(); round(s, 1, Math.PI, TAU, 28); ctx.stroke();
      ctx.strokeStyle = rgba(RGB[type], 0.36); ctx.lineWidth = big ? 4 : 4.6;
      ctx.beginPath(); round(s, 0.985, 0.04, Math.PI - 0.04, 28); ctx.stroke();
    }
    ctx.strokeStyle = CORE[type]; ctx.lineWidth = mini ? 5 : big ? 1.35 : 1.7;
    ctx.beginPath(); round(s, 0.985, 0.04, Math.PI - 0.04, 28); ctx.stroke();
  }

  function drawStream(s) {
    const y0 = st.streamTop, y1 = Math.min(st.streamBot, s ? s.yAt(sh.streamX) + s.ry * 0.3 : sh.bottom);
    if (y1 <= y0 + 0.4) return;
    const n = 64, t = st.t, rough = { beer: 1, shot: 0.35, cocktail: 0.25, wine: 0.12 }[type];
    const L = [], R = [];
    for (let i = 0; i <= n; i++) {
      const q = i / n, y = y0 + (y1 - y0) * q;
      const fall = (y - CV.y) / (sh.bottom - CV.y);
      let w = (st.streamW / 2) * (1 - 0.34 * fall);   // it thins as it speeds up
      let x = sh.streamX + Math.sin(t * 7 + y * 0.05) * 0.5 * (1 + rough);
      if (type === 'beer') { w *= 1 + 0.2 * Math.sin(y * 0.3 - t * 52) + 0.13 * Math.sin(y * 0.67 - t * 83 + 1); x += Math.sin(y * 0.17 - t * 31) * 0.8 * fall; }
      else if (type === 'shot') w *= 1 + 0.14 * Math.sin(y * 0.3 - t * 60);
      else if (type === 'cocktail') w *= 0.62 + 0.5 * Math.abs(Math.sin(y * 0.11 - t * 15));   // a twisting rope
      else x += Math.sin(y * 0.16 - t * 9) * 0.5 * fall;
      if (s && y1 >= s.y - 1 && q > 0.9) w *= 1 + (q - 0.9) * (q - 0.9) * (type === 'wine' ? 170 : 95);   // flares into the surface
      L.push([x - w, y]); R.push([x + w, y]);
    }
    const shape = (grow) => {
      ctx.beginPath();
      L.forEach(([x, y], i) => (i ? ctx.lineTo(x - grow, y) : ctx.moveTo(x - grow, y)));
      for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0] + grow, R[i][1]);
      ctx.closePath();
    };
    shape(type === 'wine' ? 1.7 : 2.4); ctx.fillStyle = rgba(RGB[type], 0.2); ctx.fill();
    shape(0.3);
    const g = ctx.createLinearGradient(sh.streamX - st.streamW / 2, 0, sh.streamX + st.streamW / 2, 0);
    g.addColorStop(0, rgba(RGB[type], 0.95)); g.addColorStop(0.34, rgba(PALE[type], 1)); g.addColorStop(0.62, rgba(BODY[type][0][0], 0.95)); g.addColorStop(1, rgba(BODY[type][1][0], 0.95));
    ctx.fillStyle = g; ctx.fill();
    if (type === 'beer') {   // froth in the stream
      ctx.fillStyle = 'rgba(255,248,226,.85)'; ctx.beginPath();
      for (let i = 0; i < 9; i++) { const y = y0 + ((i * 13.7 + t * 190) % Math.max(1, y1 - y0)); dot(sh.streamX + Math.sin(i * 2.4 + t * 9) * 2.2, y, 0.5 + (i % 3) * 0.3); }
      ctx.fill();
    }
    // the stream fades in from the dark above rather than starting at a cut
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const top = Math.max(fadeFrom, y0 - 0.5), len = Math.min(13, (y1 - top) * 0.75);   // its tail tapers off the same way
    const f = ctx.createLinearGradient(0, top, 0, top + Math.max(0.1, len));
    f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(0.25, 'rgba(0,0,0,.88)'); f.addColorStop(0.7, 'rgba(0,0,0,.24)'); f.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = f; ctx.fillRect(sh.streamX - 14, CV.y, 28, Math.max(0, top + len - CV.y));
    ctx.restore();
  }

  function drawBubbles(s) {
    if (mini) return;
    ctx.save();
    const m = big ? 1 : 1.25;
    ctx.strokeStyle = 'rgba(255,240,200,.85)'; ctx.lineWidth = big ? 0.42 : 0.6;
    ctx.beginPath();
    for (const b of parts) if (b.y > s.y + s.ry) dot(b.x, b.y, b.r * m);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,244,.95)';
    ctx.beginPath();
    for (const b of parts) if (b.y > s.y + s.ry) dot(b.x - b.r * 0.3, b.y - b.r * 0.35, b.r * 0.42 * m);
    ctx.fill();
    ctx.restore();
  }

  // The head: a cream dome, lumpy on top, full of uneven bubbles.
  function drawFoam(s) {
    if (st.foam < 0.02) return;
    const th = st.foam * (sh.top - sh.rim[1] - 0.5) + st.crown * 4.2;
    const topAt = (x) => s.yAt(x) * 0.35 + s.y * 0.65 - th;
    const yT = s.y - th;
    const over = Math.max(0, sh.rim[1] - yT);   // how far the head stands over the rim
    const w = (y) => half(Math.max(y, sh.rim[1] - 1)) - (y < sh.rim[1] ? over * 0.22 : 0);
    const bump = (u) => { let b = 0; lumps.forEach(([ph, amp], i) => { b += amp * Math.sin((i + 1.6) * 1.9 * u + ph + st.foamT * 0.12 * (i % 2 ? 1 : -1)); }); return b * 0.28; };
    const ry = w(yT) * sh.tilt;
    const crest = [];
    for (let i = 0; i <= 30; i++) { const u = -1 + i / 15, x = 50 + u * w(yT); crest.push([x, topAt(x) + ry * 0.2 - (ry * 1.0 + 1.6 + st.crown * 1.6) * Math.sqrt(Math.max(0, 1 - u * u)) - bump(u) * st.foam * (1 - u * u * 0.6)]); }
    ctx.beginPath();
    ctx.moveTo(s.l, s.yAt(s.l));
    for (let i = 1; i <= 6; i++) { const y = s.yAt(s.l) + (crest[0][1] - s.yAt(s.l)) * (i / 6); ctx.lineTo(50 - w(y), y); }
    for (const [x, y] of crest) ctx.lineTo(x, y);
    for (let i = 5; i >= 0; i--) { const y = s.yAt(s.r) + (crest[30][1] - s.yAt(s.r)) * (i / 6); ctx.lineTo(50 + w(y), y); }
    for (let i = 0; i <= 24; i++) { const [x, y] = s.pt((Math.PI * i) / 24); ctx.lineTo(x, y); }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, yT - 4, 0, s.y + s.ry);
    g.addColorStop(0, 'rgba(255,240,204,.94)'); g.addColorStop(0.45, 'rgba(255,216,142,.86)'); g.addColorStop(1, 'rgba(240,164,60,.84)');
    ctx.fillStyle = g; ctx.fill();
    if (mini) return;
    ctx.save(); ctx.clip();
    for (const c of cells) {
      const y = s.y + s.ry * 0.6 - (1 - c.v) * (th + 4), x = 50 + c.u * w(y);
      const r = c.r * (0.94 + 0.06 * Math.sin(st.foamT * 0.7 + c.w)) * clamp01(st.foam * 1.4);
      ctx.fillStyle = `rgba(196,118,34,${(c.a * 0.42).toFixed(2)})`; ctx.beginPath(); dot(x, y, r); ctx.fill();
      ctx.strokeStyle = `rgba(255,252,240,${(c.a * 0.9).toFixed(2)})`; ctx.lineWidth = 0.55;
      ctx.beginPath(); ctx.arc(x, y, r, 2.6, 5.4); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,253,244,.95)'; ctx.lineWidth = big ? 1.2 : 1.5;
    ctx.beginPath(); crest.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  }

  // Ribbons of two tones winding down the cone. Each is a flat band on a
  // helix: wide where it faces us, thin where it turns away.
  function drawRibbons(s, front) {
    if (mini || st.ribbon < 0.03) return;
    ctx.save();
    ctx.beginPath(); wall(-1, s.yAt(s.l), sh.bottom, true); wall(1, sh.bottom, s.yAt(s.r));
    for (let i = 0; i <= 24; i++) { const [x, y] = s.pt((Math.PI * i) / 24); ctx.lineTo(x, y); }
    ctx.closePath(); ctx.clip();
    const N = 46, depth = sh.bottom - s.y;
    const TONES = [['255,224,248', 0.9], ['92,4,82', 0.85], ['255,150,232', 0.8], ['110,8,120', 0.8]];
    TONES.forEach(([c, a], k) => {
      const a0 = st.angle + (k * TAU) / 4;
      let run = null;
      const flush = () => {
        if (run && run.length > 2) {
          ctx.beginPath();
          run.forEach(([x, y, w], i) => (i ? ctx.lineTo(x, y - w) : ctx.moveTo(x, y - w)));
          for (let i = run.length - 1; i >= 0; i--) ctx.lineTo(run[i][0], run[i][1] + run[i][2]);
          ctx.closePath();
          ctx.fillStyle = rgba(c, a * st.ribbon * (front ? 0.92 : 0.38)); ctx.fill();
        }
        run = null;
      };
      for (let i = 0; i <= N; i++) {
        const q = i / N, ph = a0 + q * st.twist * 2.5;
        const c1 = Math.cos(ph), y = s.y + s.ry * 0.9 * c1 * (1 - q) + depth * (0.04 + q * 0.94);
        if ((c1 > 0) !== front) { flush(); continue; }
        const w = Math.sqrt(Math.abs(c1)) * (big ? 3.1 : 3.4) * (1 - q * 0.62) * Math.min(1, q * 9 + 0.1);
        (run = run || []).push([50 + Math.sin(ph) * half(y) * 0.95, y, w]);
      }
      flush();
    });
    ctx.restore();
  }

  function drawOlive(s) {
    if (st.olive <= 0) return;
    // resting: pick leans on the rim, olive half in the drink
    const lift = (1 - easeOut(clamp01(st.olive))) * -34 + st.bob * 0.8 + st.tilt * 8;
    const x = 61, y = 24.5 + lift;
    ctx.save();
    ctx.globalAlpha = st.fade * clamp01(st.olive * 4);
    ctx.strokeStyle = '#eaf7ff'; ctx.lineWidth = mini ? 5 : big ? 1.4 : 1.9;
    ctx.beginPath(); ctx.moveTo(x + 17, y - 21); ctx.lineTo(x - 6, y + 7.5); ctx.stroke();
    if (mini) { ctx.strokeStyle = '#9dff7a'; ctx.lineWidth = 5.5; ctx.beginPath(); dot(x, y, 5.6); ctx.stroke(); ctx.restore(); return; }
    const g = ctx.createRadialGradient(x - 2, y - 2.4, 0.4, x, y, 6.4);
    g.addColorStop(0, '#f2ffd8'); g.addColorStop(0.34, '#a8f06e'); g.addColorStop(1, '#3f8f2a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, 6.3, 5.4, 0.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff6a4a'; ctx.beginPath(); ctx.ellipse(x - 3.1, y + 3, 1.9, 1.5, 0.9, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawLegs() {
    if (mini) return;
    ctx.save();
    const X = (phi, y) => 50 + Math.sin(phi) * half(y) * 0.97;
    const sag = (phi, y) => y + Math.cos(phi) * half(y) * sh.tilt * 0.9;
    if (st.film > 0.03) {   // the wet film the roll left on the bowl
      const y1 = baseY();
      ctx.beginPath();
      wall(-1, st.filmY, y1, true);
      for (let i = 0; i <= 16; i++) { const [x, y] = [50 - half(y1) + (2 * half(y1) * i) / 16, y1]; ctx.lineTo(x, y); }
      wall(1, y1, st.filmY);
      for (let i = 0; i <= 18; i++) { const ph = Math.PI / 2 - (Math.PI * i) / 18; ctx.lineTo(X(ph, st.filmY), sag(ph, st.filmY) + Math.sin(i * 1.7) * 0.5); }
      ctx.closePath();
      ctx.fillStyle = rgba(RGB.wine, 0.17 * st.film); ctx.fill();
      ctx.strokeStyle = rgba(PALE.wine, 0.6 * st.film); ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) { const ph = Math.PI / 2 - (Math.PI * i) / 18; const p = [X(ph, st.filmY), sag(ph, st.filmY) + Math.sin(i * 1.7) * 0.5]; if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
      ctx.stroke();
    }
    const m = big ? 1 : 1.3;
    for (const g of legs) {
      const y0 = Math.min(g.top, g.y), y1 = g.y;
      const lg = ctx.createLinearGradient(0, sag(g.phi, y0) - 0.1, 0, sag(g.phi, y1) + 0.1);
      lg.addColorStop(0, rgba(RGB.wine, 0.55 * g.a)); lg.addColorStop(1, rgba(PALE.wine, 0.95 * g.a));
      ctx.strokeStyle = lg; ctx.lineWidth = 1.35 * m;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) { const y = y0 + ((y1 - y0) * i) / 8; if (i) ctx.lineTo(X(g.phi, y), sag(g.phi, y)); else ctx.moveTo(X(g.phi, y), sag(g.phi, y)); }
      ctx.stroke();
      ctx.fillStyle = rgba('255,248,255', g.a);
      ctx.beginPath(); ctx.ellipse(X(g.phi, y1), sag(g.phi, y1), g.r * m, g.r * 1.45 * m, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawDrops() {
    if (!parts.length) return;
    ctx.fillStyle = rgba(PALE.shot, 0.98);
    for (const d of parts) {   // stretched along the way they fly
      const v = Math.hypot(d.vx, d.vy), a = Math.atan2(d.vy, d.vx);
      ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r * (1 + v / 160), d.r, a, 0, TAU); ctx.fill();
    }
  }

  // Reflections that follow the glass: a long window streak on the left, a
  // broken one beside it, and a thin rim light on the right.
  function drawGloss(s) {
    if (mini) return;
    const a = smooth(0.12, 0.7, st.level);
    const y0 = sh.rim[1] + 4, y1 = sh.bottom - (sh.bottom - sh.rim[1]) * 0.1;
    const streak = (u, w, ya, yb, alpha) => {
      const g = ctx.createLinearGradient(0, ya, 0, yb);
      g.addColorStop(0, rgba('255,255,255', 0)); g.addColorStop(0.18, rgba('255,255,255', alpha * a)); g.addColorStop(0.7, rgba('255,255,255', alpha * 0.6 * a)); g.addColorStop(1, rgba('255,255,255', 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) { const y = ya + ((yb - ya) * i) / 14; const x = 50 + u * half(y); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      for (let i = 14; i >= 0; i--) { const y = ya + ((yb - ya) * i) / 14; ctx.lineTo(50 + (u + w * Math.sin((Math.PI * i) / 14)) * half(y), y); }
      ctx.fill();
    };
    const m = y0 + (y1 - y0) * 0.62;
    streak(-0.82, 0.15, y0, m, 0.78);
    streak(-0.78, 0.1, m + 2.5, y1, 0.5);
    streak(-0.58, 0.05, y0 + 3, m - 9, 0.4);
    streak(0.84, 0.06, y0 + 6, y1, 0.42);
    if (type === 'cocktail' || type === 'wine') {   // the stem catches the drink's light
      const g = ctx.createLinearGradient(0, sh.bottom, 0, 103);
      g.addColorStop(0, rgba(PALE[type], 0.6 * a)); g.addColorStop(1, rgba(RGB[type], 0));
      ctx.strokeStyle = g; ctx.lineWidth = 4.4;
      ctx.beginPath(); ctx.moveTo(50, sh.bottom + 4); ctx.lineTo(50, 103); ctx.stroke();
    }
  }

  // Condensation: fine beads on the outside of the cold part of the glass.
  function drawCold(s) {
    if (mini || st.cold <= 0) return;
    const y0 = Math.max(s.y + s.ry + 2.5, sh.top + 4), y1 = sh.bottom - 1;
    const on = beads.filter((b) => st.cold > b.at * 0.95).map((b) => { const y = y0 + (y1 - y0) * b.v; return { x: 50 + b.u * (half(y) + 0.6), y, r: b.r * (big ? 1 : 1.12) * Math.min(1, (st.cold - b.at * 0.95) * 6 + 0.2), b }; });
    ctx.lineWidth = big ? 0.75 : 0.9;
    for (const p of on) if (p.b.run) {   // the track of a drop that has run
      const g = ctx.createLinearGradient(0, p.y - p.b.run, 0, p.y);
      g.addColorStop(0, rgba(PALE[type], 0)); g.addColorStop(1, rgba(PALE[type], 0.6));
      ctx.strokeStyle = g;
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) { const y = Math.max(y0 - 2, p.y - p.b.run * (1 - i / 5)); const x = 50 + p.b.u * (half(y) + 0.6); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
    }
    ctx.fillStyle = rgba(PALE[type], 0.42);   // each bead: a lens with a bright lower lip
    ctx.beginPath(); for (const p of on) { ctx.moveTo(p.x + p.r, p.y); ctx.ellipse(p.x, p.y, p.r, p.r * 1.2, 0, 0, TAU); } ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath(); for (const p of on) { const q = p.r * 0.5; ctx.moveTo(p.x + q + p.r * 0.1, p.y + p.r * 0.5); ctx.ellipse(p.x + p.r * 0.1, p.y + p.r * 0.5, q, q * 0.8, 0, 0, TAU); } ctx.fill();
  }

  // How stirred up the liquid is, 0..1: the light pool ripples with it.
  function agitation() {
    let e = Math.abs(st.tilt) * 5 + Math.abs(st.tiltV) * 0.35;
    for (let i = 0; i < COLS; i += 4) e += Math.abs(h[i]) * 0.12;
    return clamp01(e);
  }

  // -------------------------------------------------------------- driving it
  function finishAnim(ok) {
    const a = anim;
    if (!a) return;
    anim = null;
    delete svg.dataset.animating;
    a.resolve(ok);
  }

  function moving() {
    if (anim || Math.abs(st.tilt) > 0.0025 || Math.abs(st.tiltV) > 0.02 || Math.abs(st.bob) > 0.04 || Math.abs(st.bobV) > 0.1) return true;
    if (st.olive > 0 && st.olive < 1) return true;
    if (type === 'shot' && parts.length) return true;
    if (type === 'cocktail' && st.level > 0 && st.spin > 1) return true;
    for (let i = 0; i < COLS; i++) if (Math.abs(h[i]) > 0.4 || Math.abs(hv[i]) > 8) return true;
    return false;
  }

  function isCalm() {
    if (anim || st.level < 0.999 || st.cold < 1 || st.streamOn || st.crown > 0.02 || (st.olive > 0 && st.olive < 1)) return false;
    if (type === 'shot' && parts.length) return false;
    if (Math.abs(st.tilt) > 0.002 || Math.abs(st.tiltV) > 0.02 || Math.abs(st.bob) > 0.03 || Math.abs(st.bobV) > 0.1) return false;
    for (let i = 0; i < COLS; i++) if (Math.abs(h[i]) > 0.05 || Math.abs(hv[i]) > 0.6) return false;
    st.tilt = st.tiltV = st.bob = st.bobV = st.crown = 0;
    h.fill(0); hv.fill(0);
    return true;
  }

  let carry = 0;
  // Advances the glass and draws it. Returns 'busy' (needs full-rate frames),
  // 'ambient' (gentle motion only) or 'idle'.
  function tick(dt) {
    const still = reducedMotion();
    if (still && !anim) { if (dirty) draw(); return 'idle'; }
    if (!anim && st.level <= 0.003 && !moving()) { if (dirty) draw(); return 'idle'; }
    if (calm) { step(dt); draw(); return 'ambient'; }
    for (carry += dt; carry >= STEP; carry -= STEP) {
      step(STEP);
      if (anim && anim.done) finishAnim(true);
    }
    calm = !still && isCalm();
    draw();
    if (moving()) return 'busy';
    return st.level >= 0.999 && !still ? (calm ? 'ambient' : 'settling') : 'idle';
  }

  function start(kind, ms, from) {
    finishAnim(false);
    calm = false;
    return new Promise((resolve) => {
      if (mini) { reset(kind === 'pour' ? 1 : 0); draw(); resolve(true); return; }
      if (reducedMotion()) {
        const to = kind === 'pour' ? 1 : 0;
        reset(to);
        if (!to) { draw(); resolve(true); return; }
        kind = 'fade'; ms = 180; from = 0; st.fade = 0;
      } else if (kind === 'pour') reset(from);
      anim = { kind, dur: ms / 1000, from, t: 0, resolve };
      carry = 0;
      lastCmd = { kind, ms, from };
      svg.dataset.animating = kind === 'fade' ? 'pour' : kind;
      draw();
      kick();
    });
  }

  const glass = {
    el,
    type,
    get level() { return st.level; },
    get animating() { return !!anim; },
    get energy() { return agitation(); },
    get time() { return st.t; },
    get tilt() { return st.tilt; },
    get calm() { return calm; },
    // Immediate states (no animation). A glass already full keeps moving as it is.
    full() {
      const settled = !anim && st.level >= 0.999;
      finishAnim(false);
      if (!settled) { reset(1); lastCmd = { kind: 'rest', level: 1 }; dirty = true; draw(); }
      if (!mini) kick();
    },
    empty() { finishAnim(false); reset(0); lastCmd = { kind: 'rest', level: 0 }; dirty = true; draw(); if (!mini) kick(); },
    stop() { finishAnim(false); st.streamOn = false; draw(); },
    // A pour from empty to full. Resolves true when done, false if cut short.
    pour(ms) { return start('pour', ms, 0); },
    drain(ms) { return start('drain', ms, st.level); },
    // Focus moved onto this glass from direction (dx, dy): the liquid lags,
    // so its surface tilts toward the swipe and settles (AC-20a). Each drink
    // answers in its own way.
    nudge(dx, dy) {
      if (mini || st.level <= 0.003 || reducedMotion()) return;
      calm = false;
      const push = { beer: 2.3, shot: 5.6, cocktail: 2, wine: 1.55 }[type];
      st.tiltV += -dx * push;
      st.bobV += dy * 22;
      disturb(-dx * 0.9, 34, 4);
      if (type === 'cocktail') { st.spin += 3.2; st.ribbon = Math.max(st.ribbon, 0.85); }
      if (type === 'wine' && Math.abs(dx) < 0.5) st.tiltV += 1.1;
      if (type === 'beer') for (let i = 0; i < 8; i++) parts.push(bead(false));
      kick();
    },
    // Leave the frame loop for good (the price step's big glass is rebuilt
    // for each drink).
    dispose() { finishAnim(false); live.delete(glass); },
    _tick: tick,
    _stale: () => size2.stale(),
    _measure() {
      if (!size2.measure()) return;
      layers = null;
      // the price step clips the canvas: the stream must fade in below that
      const hero = big && el.closest('.dc-step__hero');
      if (hero) { const r = canvas.getBoundingClientRect(); fadeFrom = CV.y + Math.max(0, ((hero.getBoundingClientRect().top - r.top) / r.width) * CV.w); }
      dirty = true; draw();
    },
    _seek(sec) {   // replay the last command to `sec`, deterministically
      const c = lastCmd, keep = anim;
      reset(c.kind === 'rest' ? c.level : c.kind === 'drain' ? 1 : c.kind === 'fade' ? 1 : c.from);
      anim = c.kind === 'rest' ? null : { kind: c.kind, dur: c.ms / 1000, from: c.from, t: 0, resolve: keep ? keep.resolve : () => {} };
      for (let n = Math.round(sec / STEP); n > 0; n--) { step(STEP); if (anim && anim.done) finishAnim(true); }
      draw();
    },
  };
  reset(level);
  if (mini) {   // a still picture at a fixed resolution: no loop, no measuring
    canvas.width = CV.w * 1.6; canvas.height = CV.h * 1.6;
    Object.defineProperty(size2, 'k', { value: 1.6 });
  } else live.add(glass);
  draw();
  if (!mini && level >= 1) kick();
  return glass;
}

// ------------------------------------------------------------------ light on the bar
// The liquid is the lamp: a small pool of its color under the glass, crossed
// by thin rippling lines, as light through a drink falls on a bar top.
// `foot` is the half width of the glass's own shadow, `on` 0..1 the strength,
// `stir` 0..1 how rough the liquid is.
function drawPool(ctx, type, cx, cy, rx, ry, foot, on, t, stir) {
  if (on <= 0.01) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, foot * 0.3, 0, 0, rx);
  g.addColorStop(0, rgba(RGB[type], 0.72 * on)); g.addColorStop(0.36, rgba(RGB[type], 0.42 * on)); g.addColorStop(0.7, rgba(RGB[type], 0.13 * on)); g.addColorStop(1, rgba(RGB[type], 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
  const pace = { beer: 1.1, shot: 1.5, cocktail: 0.9, wine: 0.55 }[type];
  // soft, drifting caustic lines that open and close like light on water
  const amp = 0.05 + stir * 0.07;
  for (let k = 0; k < 3; k++) {
    const r0 = rx * (0.4 + k * 0.17);
    const f = (th) => r0 * (1 + amp * Math.sin(2 * th + t * pace + k * 2.1) + amp * 0.9 * Math.sin(3 * th - t * pace * 1.4 + k) + amp * 0.5 * Math.sin(5 * th + t * pace * 1.9 + k * 1.3));
    {
      const a = 0.44;
      ctx.lineWidth = rx * 0.036 * (1 - k * 0.15);
      const n = 40;
      let px = f(0), py = 0;
      for (let i = 1; i <= n; i++) {   // each line brightens and fades along its length
        const th = (i / n) * TAU, r = f(th), x = Math.cos(th) * r, y = Math.sin(th) * r;
        const glow = 0.5 + 0.5 * Math.sin(th * 2 + k * 2.4 - t * pace * 0.8);
        ctx.strokeStyle = rgba(PALE[type], a * (1 - k * 0.27) * on * (0.18 + 0.82 * glow * glow));
        ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
        px = x; py = y;
      }
    }
  }
  ctx.restore();
}

// The pool for one Home glass. It lives in a layer behind the controls and
// is placed under its glass by the app.
export function createPool(type, glass) {
  const canvas = document.createElement('canvas');
  canvas.className = 'dc-pool';
  canvas.dataset.pool = type;
  const ctx = canvas.getContext('2d');
  const W = 160, H = 36;   // units; the CSS box keeps this ratio
  const s = sizer(canvas, W);
  let lit = false;
  let until = 0;       // keep drawing while the CSS slide runs
  let painted = '';
  let beat = false;
  const pool = {
    el: canvas,
    type,
    set(on) {
      if (on === lit) return;
      lit = on;
      canvas.classList.toggle('is-on', on);
      until = 0.3; painted = '';
      kick();
    },
    _stale: () => s.stale(),
    _measure() { if (s.measure()) painted = ''; },
    _tick(dt) {
      until = Math.max(0, until - dt);
      if (!s.k || (!lit && !until)) return 'idle';
      const full = glass.level > 0.003;
      // an empty glass, or a still one, needs only one picture
      if (painted === 'still' && (!full || reducedMotion())) return until ? 'busy' : 'idle';
      // over a calm glass the ripples move well under a pixel a frame: half the frames do
      if (full && glass.calm && !until && painted && (beat = !beat)) return 'ambient';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(s.k, 0, 0, s.k, 0, 0);
      if (full) drawPool(ctx, type, W / 2, H / 2, 78, 17, SHAPES[type].foot[0], glass.level, glass.time, glass.energy);
      else {   // empty: only the rim's reflection, faint, on the bar
        const r = SHAPES[type].foot[0] * 1.35;
        ctx.strokeStyle = rgba(RGB[type], 0.34); ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(W / 2, H / 2 + 3, r, r * 0.2, 0, 0.15, Math.PI - 0.15); ctx.stroke();
        ctx.strokeStyle = rgba(RGB[type], 0.14); ctx.lineWidth = 4.5; ctx.stroke();
      }
      painted = 'still';
      return until ? 'busy' : full && !reducedMotion() ? 'ambient' : 'idle';
    },
  };
  pools.add(pool);
  return pool;
}
