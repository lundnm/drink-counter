// Neon Glassworks (brief r7): glowing line-art glasses with live liquid.
//
// Each glass is one inline SVG. The contour is three stacked strokes of the
// same path (wide and faint, medium, thin and bright), which reads as a neon
// tube without SVG filters, so a frame costs a few attribute writes and no
// blur. The liquid is a small spring simulation:
//   - level 0..1 rises during a pour, with a falling stream above it;
//   - the surface is a sampled line: tilt (a damped spring the app nudges on
//     focus moves), bob (the same for up/down swipes), two travelling waves
//     whose height grows with turbulence (pours, nudges) and settles;
//   - beer builds a foam head and has bubbles rising; the cocktail gets an
//     olive when full.
// The liquid body is dim and its surface line bright, so it reads as liquid
// without lighting a block of the lens (AC-10).
//
// One shared frame loop drives every live glass. It runs only while
// something moves, drops to about 30 fps when only the gentle ambient motion
// is left, and stops completely while the page is hidden (AC-3).
//
// Test hooks: the <svg> carries data-level (0..100), data-full ("true" at 100)
// and data-animating ("pour" | "drain") while an animation runs.

const NS = 'http://www.w3.org/2000/svg';

// Per type: the glowing hue (also used by CSS) and a pale tint of it for the
// bright core lines, so each glass keeps its color but its lines stay bright.
export const HUE = { beer: '#ffb23e', shot: '#5cf1ff', cocktail: '#ff5ad9', wine: '#c792ff' };
const CORE = { beer: '#ffe6b5', shot: '#dcfdff', cocktail: '#ffd6f5', wine: '#eedfff' };
const FOAM = '#fff3dc';

// Geometry in a 100 x 114 box. `outline` is the glass (open at the top),
// `interior` clips the liquid, `bottom` and `top` are the surface heights for
// level 0 and 1, `cx` the tilt pivot and `xl`/`xr` the widest interior span.
const SHAPES = {
  beer: {   // pint: tall, tapered, heavy base
    outline: ['M20 8 L26.6 103 Q27.2 110 34 110 L66 110 Q72.8 110 73.4 103 L80 8', 'M28.6 98.5 L71.4 98.5'],
    interior: 'M22.4 6 L27.7 96.8 L72.3 96.8 L77.6 6 Z',
    bottom: 96.8, top: 27, foamTop: 12.5, cx: 50, xl: 22, xr: 78, streamX: 45, bubbleL: 31, bubbleR: 69,
  },
  shot: {   // shot: short with a thick glass bottom
    outline: ['M29 48 L34.4 109 L65.6 109 L71 48', 'M33.6 96 L66.4 96'],
    interior: 'M31 46 L35.4 94.4 L64.6 94.4 L69 46 Z',
    bottom: 94.4, top: 56, cx: 50, xl: 31, xr: 69, streamX: 47,
  },
  cocktail: {   // martini: V bowl, stem, foot, olive when full
    outline: ['M11 15 L50 61 L89 15', 'M50 61 L50 104', 'M30 109.5 Q50 100.5 70 109.5'],
    interior: 'M14 13 L50 57 L86 13 Z',
    bottom: 57, top: 21, cx: 50, xl: 14, xr: 86, streamX: 44, olive: true,
  },
  wine: {   // wine: round bowl, stem, foot
    outline: ['M29 11 C25.5 40 32.5 62 50 63 C67.5 62 74.5 40 71 11', 'M50 63 L50 104', 'M30 109.5 Q50 100.5 70 109.5'],
    interior: 'M31.2 9 C27.9 39 35 59.8 50 60.6 C65 59.8 72.1 39 68.8 9 Z',
    bottom: 60.6, top: 31, cx: 50, xl: 29, xr: 71, streamX: 46,
  },
};

// Stroke widths per size: the small night-card glasses get thicker lines so
// every contour stays about 3 px or more on screen (brief, platform fit).
const STROKE = {
  grid: { glow: 9, mid: 4.6, core: 2.8, surf: 2.6 },
  big: { glow: 7, mid: 3.6, core: 2.2, surf: 2.1 },
  mini: { glow: 15, mid: 9, core: 6.4, surf: 5 },
};

const SAMPLES = 16;
const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
let uid = 0;

function node(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.append(n);
  return n;
}

// ------------------------------------------------------------------ frame loop
const live = new Set();
let raf = 0;
let idleTimer = 0;
let lastT = 0;

function kick() {
  if (raf || document.hidden) return;
  clearTimeout(idleTimer);
  idleTimer = 0;
  lastT = performance.now();
  raf = requestAnimationFrame(frame);
}

function frame(t) {
  raf = 0;
  const dt = Math.min(0.05, Math.max(0, (t - lastT) / 1000));
  lastT = t;
  if (document.hidden) return;
  // Read visibility for every glass first, then write, so a frame never
  // forces layout between writes.
  const shown = [];
  for (const g of live) if (g.el.isConnected && g.el.getClientRects().length) shown.push(g);
  let busy = false;
  let ambient = false;
  for (const g of shown) {
    const s = g._tick(dt, t);
    if (s === 'busy') busy = true;
    else if (s === 'ambient') ambient = true;
  }
  if (busy) raf = requestAnimationFrame(frame);
  else if (ambient) idleTimer = setTimeout(() => { idleTimer = 0; lastT = performance.now() - 33; raf = requestAnimationFrame(frame); }, 28);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (raf) cancelAnimationFrame(raf);
    clearTimeout(idleTimer);
    raf = 0; idleTimer = 0;
  } else kick();
});

// Call after screens change so glasses that just appeared resume their motion.
export function wake() { kick(); }

// ------------------------------------------------------------------ a glass
export function createGlass(type, { size = 'grid', level = 0 } = {}) {
  const sh = SHAPES[type];
  const sw = STROKE[size];
  const hue = HUE[type];
  const core = CORE[type];
  const id = `dcg${++uid}`;
  const animated = size !== 'mini';

  const svg = node('svg', { viewBox: '0 0 100 114', 'aria-hidden': 'true', focusable: 'false', class: `dc-glass-svg dc-glass-svg--${size}` });
  svg.dataset.type = type;
  const defs = node('defs', {}, svg);
  const clip = node('clipPath', { id: `${id}-c` }, defs);
  node('path', { d: sh.interior }, clip);

  const liquidG = node('g', { 'clip-path': `url(#${id}-c)` }, svg);
  const body = node('path', { fill: hue, 'fill-opacity': size === 'mini' ? '0.34' : '0.26', d: '' }, liquidG);
  const bubbles = node('g', { fill: 'none', stroke: core, 'stroke-width': '1.1', opacity: '0.85' }, liquidG);
  const foam = type === 'beer' ? node('path', { fill: FOAM, 'fill-opacity': '0.42', stroke: FOAM, 'stroke-width': String(sw.surf * 0.8), 'stroke-linejoin': 'round', d: '' }, liquidG) : null;
  const surfGlow = node('path', { fill: 'none', stroke: hue, 'stroke-width': String(sw.surf * 2.6), 'stroke-opacity': '0.32', 'stroke-linecap': 'round', d: '' }, liquidG);
  const surf = node('path', { fill: 'none', stroke: core, 'stroke-width': String(sw.surf), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: '' }, liquidG);

  const streamG = node('g', { fill: 'none', 'stroke-linecap': 'round', visibility: 'hidden' }, svg);
  const streamGlow = node('path', { stroke: hue, 'stroke-width': '8', 'stroke-opacity': '0.3', d: '' }, streamG);
  const stream = node('path', { stroke: core, 'stroke-width': '3.2', d: '' }, streamG);

  const glassG = node('g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  for (const [w, color, op] of [[sw.glow, hue, 0.16], [sw.mid, hue, 0.42], [sw.core, core, 1]]) {
    for (const d of sh.outline) node('path', { d, stroke: color, 'stroke-width': String(w), 'stroke-opacity': String(op) }, glassG);
  }

  let olive = null;
  if (sh.olive) {
    olive = node('g', { fill: 'none', 'stroke-linecap': 'round', visibility: 'hidden' }, svg);
    node('path', { d: 'M44 7 L64 34', stroke: '#e8f6ff', 'stroke-width': String(size === 'mini' ? 5 : 2.2) }, olive);
    node('circle', { cx: '59.5', cy: '28', r: '5.6', stroke: '#9dff7a', 'stroke-width': String(size === 'mini' ? 5.5 : 2.6) }, olive);
  }

  const bubbleNodes = [];
  if (type === 'beer' && animated) {
    for (let i = 0; i < 6; i++) {
      const c = node('circle', { r: String(1.3 + (i % 3) * 0.45), cx: '50', cy: '90' }, bubbles);
      bubbleNodes.push({ c, x: sh.bubbleL + Math.random() * (sh.bubbleR - sh.bubbleL), y: sh.bottom - Math.random() * (sh.bottom - sh.top), v: 9 + Math.random() * 9, w: Math.random() * 6 });
    }
  }

  // ---- state
  const st = {
    level, tilt: 0, tiltV: 0, bob: 0, bobV: 0, phase: Math.random() * 6, turb: 0,
    foam: level >= 1 ? 1 : 0, anim: null, streamTop: 0, streamBot: 0, streamOn: false, ambientAt: 0,
  };
  let shownLevel = -1;

  function surfaceY(x) {
    const amp = (st.level >= 0.999 && animated && !reducedMotion() ? 0.55 : 0) + st.turb * 2.4;
    const base = sh.bottom - st.level * (sh.bottom - sh.top) + st.bob;
    return base + st.tilt * (x - sh.cx) + amp * Math.sin(0.19 * x + st.phase) + amp * 0.55 * Math.sin(0.43 * x - 1.7 * st.phase);
  }

  function draw() {
    const x0 = sh.xl - 3;
    const x1 = sh.xr + 3;
    if (st.level <= 0.003) {
      body.setAttribute('d', ''); surf.setAttribute('d', ''); surfGlow.setAttribute('d', '');
      if (foam) foam.setAttribute('d', '');
    } else {
      const pts = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const x = x0 + ((x1 - x0) * i) / SAMPLES;
        pts.push([x, surfaceY(x)]);
      }
      const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
      body.setAttribute('d', `${line}L${x1} ${sh.bottom + 4}L${x0} ${sh.bottom + 4}Z`);
      surf.setAttribute('d', line);
      surfGlow.setAttribute('d', line);
      if (foam) {
        if (st.foam > 0.01) {
          const th = st.foam * (sh.top - sh.foamTop);
          const topPts = pts.map(([x, y]) => [x, y - th - st.foam * 1.3 * Math.abs(Math.sin(0.55 * x + st.phase * 0.35))]);
          const d = topPts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
            + pts.slice().reverse().map(([x, y]) => `L${x.toFixed(1)} ${(y + 0.6).toFixed(1)}`).join('') + 'Z';
          foam.setAttribute('d', d);
        } else foam.setAttribute('d', '');
      }
    }
    // stream
    if (st.streamOn && st.streamBot > st.streamTop + 0.5) {
      const sx = sh.streamX + Math.sin(st.phase * 3.1) * 0.6;
      const d = `M${sx.toFixed(1)} ${st.streamTop.toFixed(1)}Q${(sx + 1.2).toFixed(1)} ${((st.streamTop + st.streamBot) / 2).toFixed(1)} ${sx.toFixed(1)} ${st.streamBot.toFixed(1)}`;
      stream.setAttribute('d', d); streamGlow.setAttribute('d', d);
      streamG.setAttribute('visibility', 'visible');
    } else streamG.setAttribute('visibility', 'hidden');
    // bubbles (beer, only in a well-filled glass)
    const showBubbles = bubbleNodes.length && st.level > 0.35;
    bubbles.setAttribute('visibility', showBubbles ? 'visible' : 'hidden');
    if (showBubbles) {
      for (const b of bubbleNodes) {
        const sy = surfaceY(b.x);
        b.c.setAttribute('cx', (b.x + Math.sin(b.w + b.y * 0.2) * 0.8).toFixed(1));
        b.c.setAttribute('cy', b.y.toFixed(1));
        b.c.setAttribute('visibility', b.y > sy + 2.5 ? 'visible' : 'hidden');
      }
    }
    if (olive) olive.setAttribute('visibility', st.level >= 0.999 && !st.anim ? 'visible' : 'hidden');
    const lv = Math.round(st.level * 100);
    if (lv !== shownLevel) {
      shownLevel = lv;
      svg.dataset.level = String(lv);
      svg.dataset.full = String(lv === 100);
    }
  }

  function finishAnim(ok) {
    const a = st.anim;
    if (!a) return;
    st.anim = null;
    delete svg.dataset.animating;
    a.resolve(ok);
  }

  // One simulation step. Returns 'busy' (needs full-rate frames), 'ambient'
  // (gentle motion only) or 'idle'.
  function tick(dt, t) {
    const a = st.anim;
    if (a) {
      const p = clamp01((t - a.start) / a.dur);
      if (a.kind === 'pour') {
        const fall = 0.14;
        const surfaceNow = sh.bottom - st.level * (sh.bottom - sh.top);
        st.streamOn = true;
        st.streamTop = p < 0.86 ? -2 : -2 + (surfaceNow + 2) * ((p - 0.86) / 0.14);
        st.streamBot = p < fall ? -2 + (surfaceNow + 2) * (p / fall) : surfaceNow;
        st.level = p < 0.1 ? a.from : a.from + (1 - a.from) * ease(clamp01((p - 0.1) / 0.78));
        st.turb = Math.max(st.turb, 0.55 + 0.5 * Math.sin(p * Math.PI));
        if (type === 'beer') st.foam = clamp01((p - 0.5) / 0.45);
        if (p >= 1) {
          st.level = 1; st.foam = 1; st.streamOn = false;
          st.turb = 0.7;
          st.tiltV += (Math.random() - 0.5) * 0.06;
          finishAnim(true);
        }
      } else if (a.kind === 'drain') {
        st.level = a.from * (1 - ease(p));
        st.foam = Math.min(st.foam, st.level);
        st.turb = Math.max(st.turb, 0.4);
        if (p >= 1) { st.level = 0; st.foam = 0; finishAnim(true); }
      }
    }
    // springs: tilt and bob settle within about a second
    st.tiltV += (-70 * st.tilt - 5.2 * st.tiltV) * dt;
    st.tilt += st.tiltV * dt;
    st.bobV += (-80 * st.bob - 6 * st.bobV) * dt;
    st.bob += st.bobV * dt;
    st.turb *= Math.exp(-dt * 2.6);
    if (st.turb < 0.004) st.turb = 0;
    st.phase += dt * (2 + st.turb * 6);
    for (const b of bubbleNodes) {
      b.y -= b.v * dt;
      if (b.y < surfaceY(b.x) + 2) { b.y = sh.bottom - 1.5; b.x = sh.bubbleL + Math.random() * (sh.bubbleR - sh.bubbleL); b.v = 9 + Math.random() * 9; }
    }
    const moving = st.anim || st.turb > 0 || Math.abs(st.tilt) > 0.002 || Math.abs(st.tiltV) > 0.01 || Math.abs(st.bob) > 0.03 || Math.abs(st.bobV) > 0.05;
    if (!moving) { st.tilt = 0; st.tiltV = 0; st.bob = 0; st.bobV = 0; }
    draw();
    if (moving) return 'busy';
    return st.level >= 0.999 && !reducedMotion() ? 'ambient' : 'idle';
  }

  function start(kind, dur, from) {
    finishAnim(false);
    return new Promise((resolve) => {
      if (!animated) { st.level = kind === 'pour' ? 1 : 0; draw(); resolve(true); return; }
      st.anim = { kind, dur, from, start: performance.now(), resolve };
      svg.dataset.animating = kind;
      if (kind === 'pour') { st.level = from; st.foam = 0; }
      draw();
      kick();
    });
  }

  const glass = {
    el: svg,
    type,
    get level() { return st.level; },
    get animating() { return !!st.anim; },
    // Immediate states (no animation).
    full() { finishAnim(false); st.level = 1; st.foam = 1; st.streamOn = false; draw(); if (animated) kick(); },
    empty() { finishAnim(false); st.level = 0; st.foam = 0; st.streamOn = false; draw(); },
    stop() { finishAnim(false); st.streamOn = false; draw(); },
    // A pour from empty to full. Resolves true when done, false if cut short.
    pour(ms) { return start('pour', ms, 0); },
    drain(ms) { return start('drain', ms, st.level); },
    // Focus moved onto this glass from direction (dx, dy): the liquid lags,
    // so its surface tilts toward the swipe and settles (AC-20a).
    nudge(dx, dy) {
      if (!animated || st.level <= 0.003 || reducedMotion()) return;
      st.tiltV += -dx * 1.25;
      st.bobV += dy * 22;
      st.turb = Math.max(st.turb, 0.35);
      kick();
    },
    // Leave the frame loop for good (the price step's big glass is rebuilt
    // for each drink).
    dispose() { finishAnim(false); live.delete(glass); },
    _tick: tick,
  };
  if (animated) live.add(glass);
  draw();
  if (animated && level >= 1) kick();
  return glass;
}
