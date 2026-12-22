// Drink Counter opening (brief r12, AC-25 to AC-27 and AC-33 to AC-36;
// silent, no words): a neighbourhood bar painted like a cel. The TV glows
// alone, three graphic strips cut in and open out into the room, four
// stained-glass lamps catch one by one and each reveals a painted part of the
// bar, then the room falls dark and Home's own four glasses glide into Home.
//
//   0.0 - 1.45 s  STRIPS     TV alone (0.3 s); three strips slide in; they
//                            open out into the dark bar (1.1 - 1.45 s).
//   1.45 - 4.7 s  LAMPS      lamp k flickers for 0.8 s, then holds.
//   4.7 - 5.4 s   THE STILL  everything lit, the glasses stand on the bar.
//   5.4 - 6.3 s   INTO HOME  the lamps go out near to far, the TV collapses,
//                            the glasses glide to Home.
//   6.3 - 6.75 s  REVEAL     Home is live; its text fades in.
//
// The room is painted artwork (intro/*.webp, original, made for this app): a
// back, a middle and a front layer, each in five light states (TV only, then
// one more lamp each time). Crossfading state k into k+1 IS lamp k coming on,
// so every light and shadow shape was painted, not faked with glows. Plain 2D
// canvas only: no WebGL, no filters, no shadowBlur, no gradients.
// On top, drawn in code at 12 drawings a second: the football game, the hard
// light cones, the smoke, the patron's head and a little film grain. The
// camera push and the glasses' glide run at the display's full rate.
//
// Once the art is loaded a frame is a pure function of t (ms), drawn at once,
// so tests can seek anywhere. Coordinates are a 1000-unit square that covers
// the view. The glasses are NOT drawn here: they are Home's own SVG glasses
// (glass.js), moved with a CSS transform while the rest of Home is hidden, so
// the hand-off is the same pixels by construction (AC-26d).

export const INTRO_MS = 6750;
export const LIVE_AT = 6300;            // Home becomes live (focus, input)
export const REVEAL_MS = 450;           // Home text fade (AC-26c: <= 0.5 s)
export const SKIP_MS = 380;             // skip dissolve (AC-27b: <= 0.5 s)
export const ART_WAIT_MS = 2500;        // no art by then: go straight to Home
const LAMP_AT = [1450, 2260, 3070, 3880];   // far lamp first, near lamp last
const GLASS_IN = [4700, 5000];          // glasses fade in on the bar
const GLIDE = [5500, 6300];             // glasses glide to Home
const DIM = [5400, 6080];               // the room goes dark, lamp by lamp
const LAMP_OFF = (k) => 5400 + (3 - k) * 130;
const STRIP_IN = [300, 500, 700];
const OPEN = [1080, 1480];              // the strips open out into the room

const TAU = Math.PI * 2;
const DRAW = 1000 / 12;                 // one held drawing, ms
const HALF_DRAW = DRAW / 2;
const cl = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (t, a, b) => cl((t - a) / (b - a));
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - ((-2 * p + 2) ** 3) / 2);
const smooth = (p) => p * p * (3 - 2 * p);
const mix = (a, b, p) => a + (b - a) * p;
function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul((b | 0) + 1013, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ------------------------------------------------------------ the painting
// Pixel boxes of each layer inside the 800 x 800 painting (1 px = 1.25 units).
const PX = 1.25;
const BOX = { back: [0, 0, 800, 800], mid: [178, 0, 622, 800], fore: [573, 241, 227, 333] };
const HEAD = { x: 222, y: 392, w: 52, h: 42, px: 234, py: 432 };   // patron's head and its neck pivot
const VP = [242, 538];                  // where the bar's lines meet
const TVQ = [[39.3, 356], [210.9, 361], [212.9, 481.7], [44.1, 485.1]];
const SMOKE_AT = [412, 593];
// Where each glass stands (its foot) and how tall it is, in the painting's
// perspective. Ordered so that no two glide paths cross.
const ON_BAR = {
  wine: [738, 782, 156], shot: [640, 726, 104], cocktail: [556, 684, 92], beer: [478, 648, 74],
};
const NEON = { beer: '#ffb23e', shot: '#5cf1ff', cocktail: '#ff5ad9', wine: '#c792ff' };
const BODY = {                          // flat bodies in the glasses' own 100 x 114 box
  beer: [-30, 8, 30, 8, 22, 97, -22, 97], shot: [-21, 48, 21, 48, 15, 95, -15, 95], cocktail: [-39, 15, 39, 15, 0, 58],
  wine: [-21, 11, 21, 11, 23, 30, 20, 45, 11, 56, 0, 60, -11, 56, -20, 45, -23, 30],
};
// Light cones: lamp rim to counter, projected (flat x,y lists).
const CONES = [
  [301,580,326,469,341,467,366,466,386,467,418,574,408,576,378,579,338,581,304,581],
  [325,599,361,441,373,438,390,436,438,436,445,438,490,590,480,594,452,597,425,599,367,602,337,601,327,600],
  [362,628,413,399,432,392,458,389,498,388,521,390,533,394,602,617,586,624,558,628,518,632,473,634,410,635,371,632],
  [424,679,494,333,509,324,529,318,570,312,629,311,652,314,670,321,788,665,766,679,720,689,652,695,576,698,506,696,455,690,429,683],
];

// Loads the art. `first` resolves when the opening beat can be drawn; later
// light states may still be on their way, and drawing then uses the nearest
// one that is there. free() lets every bitmap go.
export function loadArt(onMore) {
  const A = { img: {}, mix: {}, count: 0, dead: false };
  const get = async (name) => {
    const r = await fetch(new URL(`./intro/${name}.webp?v=12`, import.meta.url));
    if (!r.ok) throw new Error(name);
    const b = await r.blob();
    let im;
    if (self.createImageBitmap) im = await createImageBitmap(b);
    else {
      im = new Image(); im.src = URL.createObjectURL(b);
      try { await im.decode(); } finally { URL.revokeObjectURL(im.src); }
    }
    if (A.dead) { if (im.close) im.close(); return; }
    A.img[name] = im;
    A.count++;
  };
  const state = (k) => Promise.all([`back${k}`, `mid${k}`, `fore${k}`].map(get));
  A.first = Promise.all([state(0), get('strips'), get('head')]);
  A.all = A.first.then(async () => {
    for (let k = 1; k < 5 && !A.dead; k++) { await state(k); if (!A.dead && onMore) onMore(); }
  });
  A.all.catch(() => {});
  A.free = () => { A.dead = true; for (const n in A.img) if (A.img[n].close) A.img[n].close(); for (const n in A.mix) A.mix[n].c.width = 1; A.img = {}; A.mix = {}; };
  return A;
}

// ------------------------------------------------------------ lamps
// Each lamp's ignition: two uneven flickers, a dip, then it catches and
// holds (3 onsets in 0.8 s, one lamp at a time). Values 0..1.
const FLICKER = LAMP_AT.map((_, k) => {
  const j = (n) => (hash(k, n) - 0.5) * 50;
  return [
    [0, 0], [25, 0.5 + hash(k, 1) * 0.15], [95 + j(2), 0.5], [125 + j(2), 0.03],
    [300 + j(3), 0.03], [330 + j(3), 0.78], [410 + j(4), 0.72], [440 + j(4), 0.2],
    [520, 0.22], [800, 1],
  ];
});
export function lampLevel(k, t) {
  const d = t - LAMP_AT[k];
  if (d <= 0) return 0;
  const f = FLICKER[k];
  if (d >= f[f.length - 1][0]) return 0.985 + 0.015 * Math.cos((d - f[f.length - 1][0]) * 0.0021);  // gentle shimmer
  for (let i = 1; i < f.length; i++) {
    if (d <= f[i][0]) {
      const [a, va] = f[i - 1];
      const [b, vb] = f[i];
      const p = (d - a) / (b - a);
      return mix(va, vb, i === f.length - 1 ? smooth(p) : p);
    }
  }
  return 1;
}

// Lamp k's level as drawn: held for a twelfth of a second, counted from its
// own first spark so every flicker lands on a drawing, and out again at the end.
function lampDrawn(k, t) {
  const d = t - LAMP_AT[k];
  if (d <= 0) return 0;
  const on = Math.min(1, lampLevel(k, LAMP_AT[k] + Math.floor(d / DRAW) * DRAW) / 0.97);
  return on * (1 - seg(Math.ceil(t / HALF_DRAW) * HALF_DRAW, LAMP_OFF(k), LAMP_OFF(k) + 130));
}

// ------------------------------------------------------------ camera
// One slow push toward the far end of the bar. Near layers move more.
const push = (t) => { const p = seg(t, 900, 5600); return p * (1.55 - 0.55 * p); };
const DEPTH = { back: 0.035, mid: 0.075, fore: 0.17 };
const zoomOf = (layer, t) => 1 + DEPTH[layer] * push(t);
function enter(ctx, layer, t) {
  const z = zoomOf(layer, t);
  ctx.save();
  ctx.translate(VP[0], VP[1]); ctx.scale(z, z); ctx.translate(-VP[0], -VP[1]);
}

function nearest(A, layer, k) {
  while (k >= 0) { const im = A.img[layer + k]; if (im) return im; k--; }
  return null;
}
// One layer at the current light: the last state that is fully on, then the
// next one(s) at the level of the lamp that makes the difference. A mix of
// states is painted once per held level and reused until the level changes,
// so a frame normally costs one image per layer.
function paint(c, A, name, L, j) {
  const [, , w, h] = BOX[name];
  for (let k = j; k <= 4; k++) {
    const a = k === j ? 1 : L[k - 1];
    if (a <= 0) break;
    const im = nearest(A, name, k);
    if (im) { c.globalAlpha = a; c.drawImage(im, 0, 0, w, h); }
  }
  c.globalAlpha = 1;
}
function layer(ctx, A, name, L, t) {
  const [x, y, w, h] = BOX[name];
  let j = 0;
  while (j < 4 && L[j] >= 1) j++;
  let src = nearest(A, name, j);
  const mixed = j < 4 && L.slice(j).some((v) => v > 0);
  if (mixed) {
    const m = A.mix[name] || (A.mix[name] = { key: '', c: Object.assign(document.createElement('canvas'), { width: w, height: h }) });
    const key = `${A.count}:${L.map((v) => v.toFixed(3)).join()}`;
    if (m.key !== key) {
      m.key = key;
      const c = m.c.getContext('2d');
      c.clearRect(0, 0, w, h);
      paint(c, A, name, L, j);
    }
    src = m.c;
  }
  if (!src) return;
  enter(ctx, name, t);
  ctx.drawImage(src, x * PX, y * PX, w * PX, h * PX);
  ctx.restore();
}

// ------------------------------------------------------------ the football game
// A generic night game: teal field in mown bands, cream yard lines, cream and
// brick players who run in held drawings. Laid onto the TV glass as one affine.
const TVW = 172, TVH = 124;
const MEN = Array.from({ length: 12 }, (_, i) => {
  const a = i < 6, r = i % 6, line = r < 4;
  return { a, x: 86 + (a ? -1 : 1) * (line ? 8 : 26 + r * 4), y: line ? 52 + r * 15 : 46 + hash(i, 5) * 56, vx: (a ? 11 : -5) + hash(i, 6) * 7, vy: (hash(i, 7) - 0.5) * 13, ph: hash(i, 8) * 4 };
}).sort((p, q) => p.y - q.y);
function man(ctx, m, n, pt) {
  const x = m.x + m.vx * pt, y = m.y + m.vy * pt, s = 0.72 + y / 260, dir = m.vx > 0 ? 1 : -1;
  const step = pt > 0 ? [-1, -0.2, 1, 0.2][(n + Math.floor(m.ph)) % 4] : 0.5;
  ctx.save(); ctx.translate(x, y); ctx.scale(s * dir, s);
  ctx.fillStyle = 'rgb(3,30,32)'; ctx.beginPath(); ctx.ellipse(1, 0.5, 6, 1.6, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = m.a ? 'rgb(214,186,138)' : 'rgb(62,16,10)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.4 * step, 0); ctx.moveTo(0, -6); ctx.lineTo(-3.4 * step, step > 0 ? -1.4 : 0); ctx.stroke();
  ctx.fillStyle = m.a ? 'rgb(250,228,182)' : 'rgb(176,54,34)';
  ctx.beginPath(); ctx.moveTo(-2.6, -5.4); ctx.lineTo(2.2, -5.4); ctx.lineTo(4.6, -12); ctx.lineTo(-2.2, -13); ctx.closePath(); ctx.fill();
  ctx.fillStyle = m.a ? 'rgb(176,54,34)' : 'rgb(214,150,58)';
  ctx.beginPath(); ctx.arc(2.6, -14.2, 2.7, 0, TAU); ctx.fill();
  ctx.restore();
}
function game(ctx, t, on) {
  const n = Math.floor(t / DRAW), tt = n * DRAW;
  const [p0, p1, , p3] = TVQ;
  ctx.save();
  ctx.beginPath(); TVQ.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.clip();
  ctx.transform((p1[0] - p0[0]) / TVW, (p1[1] - p0[1]) / TVW, (p3[0] - p0[0]) / TVH, (p3[1] - p0[1]) / TVH, p0[0], p0[1]);
  ctx.fillStyle = '#000'; ctx.fillRect(-2, -2, TVW + 4, TVH + 4);
  if (on < 1) {                         // an old tube: a line that opens, or closes to a line
    const h = Math.max(1.6, TVH * smooth(seg(on, 0.25, 1))), w = TVW * smooth(seg(on, 0, 0.3));
    ctx.beginPath(); ctx.rect((TVW - w) / 2, (TVH - h) / 2, w, h); ctx.clip();
  }
  const pan = tt * 0.006;
  // stands: two flat bands and a scatter of crowd
  ctx.fillStyle = 'rgb(5,34,38)'; ctx.fillRect(0, 0, TVW, 34);
  ctx.fillStyle = 'rgb(3,20,23)'; ctx.fillRect(0, 0, TVW, 12);
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = ['rgb(120,84,50)', 'rgb(96,30,20)', 'rgb(20,84,86)'][i % 3];
    ctx.fillRect((hash(i, 21) * 190 - pan * 0.5 + 190) % 190 - 8, 14 + hash(i, 22) * 15 + ((n >> 1) + i) % 2, 2, 2);
  }
  ctx.fillStyle = 'rgb(214,186,138)'; ctx.fillRect(0, 33, TVW, 1.6);
  // the field, seen from high on one side
  const X = (yard, y) => 86 + (yard - pan) * (0.62 + (y - 34) / 150);
  for (let i = -6; i < 9; i++) {
    const a = i * 24, b = a + 24;
    ctx.fillStyle = i & 1 ? 'rgb(14,92,90)' : 'rgb(19,112,104)';
    ctx.beginPath(); ctx.moveTo(X(a, 34), 34.6); ctx.lineTo(X(b, 34), 34.6); ctx.lineTo(X(b, TVH), TVH); ctx.lineTo(X(a, TVH), TVH); ctx.fill();
    ctx.fillStyle = 'rgb(214,196,150)';
    ctx.beginPath(); ctx.moveTo(X(a, 34) - 0.6, 34.6); ctx.lineTo(X(a, 34) + 0.6, 34.6); ctx.lineTo(X(a, TVH) + 1.1, TVH); ctx.lineTo(X(a, TVH) - 1.1, TVH); ctx.fill();
  }
  // the play: set, snap, run, and line up again
  const c = tt % 2900, pt = c < 420 ? 0 : (c - 420) / 1000;
  for (const m of MEN) man(ctx, m, n, pt);
  if (pt > 0.5 && pt < 1.6) {           // a pass, in a high arc
    const q = (pt - 0.5) / 1.1;
    ctx.save(); ctx.translate(mix(60, 128, q), 58 - 42 * Math.sin(q * Math.PI)); ctx.rotate(mix(-0.6, 0.6, q));
    ctx.fillStyle = 'rgb(255,214,140)'; ctx.beginPath(); ctx.ellipse(0, 0, 3.4, 1.9, 0, 0, TAU); ctx.fill(); ctx.restore();
  }
  // one hard slant of glare on the glass
  ctx.fillStyle = 'rgba(120,200,190,0.10)';
  ctx.beginPath(); ctx.moveTo(118, 0); ctx.lineTo(150, 0); ctx.lineTo(96, TVH); ctx.lineTo(64, TVH); ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------ smoke
// A ribbon that twists as it climbs: where it turns over, the tone changes.
// Redrawn from scratch for every held drawing, so its shape keeps changing.
function ribbon(ctx, x, y, rise, t, light, dark, spread = 1) {
  const n = Math.floor(t / DRAW), N = 40, P = [];
  for (let i = 0; i <= N; i++) {
    const h = i / N, up = h * rise;
    const amp = (3 + 40 * h ** 1.25) * spread;
    const cx = x + amp * Math.sin(5.2 * h - n * 0.26 + 0.8) + amp * 0.42 * Math.sin(11.5 * h - n * 0.41) - 18 * h * h * spread;
    const tw = Math.cos(6.6 * h - n * 0.17 + 0.5);
    P.push([cx, y - up, (1.6 + 21 * h ** 0.8 * spread) * tw * (h > 0.72 ? 1 - ((h - 0.72) / 0.28) ** 1.6 : 1)]);
  }
  for (const side of [-1, 1]) {
    ctx.fillStyle = side > 0 ? light : dark;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const a = P[i], b = P[i + 1];
      if ((a[2] + b[2]) * side <= 0) continue;
      const wa = Math.max(0.9, Math.abs(a[2])), wb = Math.max(0.9, Math.abs(b[2]));
      ctx.moveTo(a[0] - wa, a[1] + 0.3); ctx.lineTo(b[0] - wb * 1.0, b[1] - 0.3); ctx.lineTo(b[0] + wb * 0.72, b[1] - 0.3); ctx.lineTo(a[0] + wa * 0.72, a[1] + 0.3); ctx.closePath();
    }
    ctx.fill();
  }
}
function conePath(ctx, k) {
  const c = CONES[k];
  ctx.moveTo(c[0], c[1]);
  for (let i = 2; i < c.length; i += 2) ctx.lineTo(c[i], c[i + 1]);
  ctx.closePath();
}

// ------------------------------------------------------------ the room
function drawRoom(ctx, A, t, L, tvOn) {
  layer(ctx, A, 'back', L, t);
  enter(ctx, 'back', t); game(ctx, t, tvOn); ctx.restore();

  // the patron: a slow look down, up at the game, and back to the glass
  const n = Math.floor(t / DRAW) * DRAW;
  const nod = 0.05 * Math.sin(n * 0.0011) - 0.13 * smooth(seg(n, 2350, 2800)) + 0.2 * smooth(seg(n, 3900, 4350)) - 0.1 * smooth(seg(n, 4900, 5300));
  layer(ctx, A, 'mid', L, t);
  enter(ctx, 'mid', t);
  ctx.save();
  ctx.translate(HEAD.px * PX, HEAD.py * PX); ctx.rotate(nod); ctx.translate(-HEAD.px * PX, -HEAD.py * PX);
  for (let k = 0, a = 1; k <= 4 && a > 0; k++, a = L[k - 1]) {
    ctx.globalAlpha = a;
    ctx.drawImage(A.img.head, k * HEAD.w, 0, HEAD.w, HEAD.h, HEAD.x * PX, HEAD.y * PX, HEAD.w * PX, HEAD.h * PX);
  }
  ctx.restore();
  ctx.restore();

  enter(ctx, 'mid', t);
  const ga = ctx.globalAlpha;
  // lamplight in the smoky air: one flat, hard-edged tone per cone
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 4; k++) {
    if (L[k] <= 0) continue;
    ctx.globalAlpha = ga * L[k];
    ctx.fillStyle = ['rgb(34,17,5)', 'rgb(34,18,6)', 'rgb(27,14,5)', 'rgb(20,10,3)'][k];
    ctx.beginPath(); conePath(ctx, k); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  // the smoke: barely there in the dark, bright where it crosses a cone
  const lit = Math.max(L[0], L[1]);
  ctx.globalAlpha = ga * tvOn;
  ribbon(ctx, SMOKE_AT[0], SMOKE_AT[1], 330, t, lit > 0.5 ? 'rgba(150,96,52,0.34)' : 'rgba(40,112,112,0.5)', lit > 0.5 ? 'rgba(92,46,26,0.36)' : 'rgba(12,56,60,0.5)');
  if (L[0] > 0.05) {
    ctx.save();
    ctx.beginPath(); for (let k = 0; k < 3; k++) if (L[k] > 0.05) conePath(ctx, k); ctx.clip();
    ctx.globalAlpha = ga * lit;
    ribbon(ctx, SMOKE_AT[0], SMOKE_AT[1], 330, t, 'rgba(250,228,182,0.72)', 'rgba(196,122,54,0.62)');
    ctx.restore();
  }
  // the glasses' feet: a contact shadow and a short flat reflection
  const g = smooth(seg(t, GLASS_IN[0], GLASS_IN[1])) * (1 - seg(t, GLIDE[0], GLIDE[0] + 160));
  if (g > 0) {
    for (const type in ON_BAR) {
      const [x, y, h] = ON_BAR[type];
      ctx.globalAlpha = ga * g * 0.55; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(x + h * 0.03, y + h * 0.015, h * 0.36, h * 0.085, 0.06, 0, TAU); ctx.fill();
      // a dark glass body, so the neon line reads against the lit wood
      const u = h / 114, B = BODY[type];
      ctx.globalAlpha = ga * g * 0.5;
      ctx.beginPath(); for (let i = 0; i < B.length; i += 2) ctx.lineTo(x + B[i] * u, y - (114 - B[i + 1]) * u); ctx.fill();
      ctx.globalAlpha = ga * g * 0.5; ctx.strokeStyle = NEON[type]; ctx.lineWidth = Math.max(1.6, h * 0.022);
      ctx.beginPath(); ctx.ellipse(x, y + h * 0.02, h * 0.3, h * 0.066, 0.06, 0.15, Math.PI - 0.15); ctx.stroke();
    }
  }
  ctx.globalAlpha = ga;
  ctx.restore();
  layer(ctx, A, 'fore', L, t);
}

// ------------------------------------------------------------ the strips
// Three slanted bands of flat colour, each a close-up: bottles, tap handles,
// a cigarette burning by a glass. They leave the TV clear at the left.
const TILT = -12 * Math.PI / 180;
const BANDS = [{ y: -332, from: 1 }, { y: 12, from: -1 }, { y: 214, from: 1 }];
const HALF = 75, ART_W = 1130, ART_H = 184;
// Each strip parts along its middle, like a shutter, and the room is behind it.
// (Even at first, because that is where the light changes; then a rush.)
const parted = (t) => HALF * seg(t, OPEN[0], OPEN[0] + 290) + 385 * seg(t, OPEN[0] + 250, OPEN[1]) ** 2;
function drawStrips(ctx, A, t, F) {
  const im = A.img.strips;
  if (!im || t >= OPEN[1]) return;
  const ga = ctx.globalAlpha, part = parted(t);
  ctx.save();
  ctx.translate(F.cx, F.cy); ctx.rotate(TILT);
  BANDS.forEach((b, i) => {
    const p = seg(t, STRIP_IN[i], STRIP_IN[i] + 260);
    if (p <= 0) return;
    const off = b.from * 1160 * (1 - p) ** 3;
    ctx.save();
    ctx.beginPath();
    if (part <= 0) ctx.rect(-575 + off, b.y - HALF, 1150, HALF * 2);
    else if (part < HALF) { ctx.rect(-575, b.y - HALF, 1150, HALF - part); ctx.rect(-575, b.y + part, 1150, HALF - part); }
    ctx.clip();
    // the picture lags the band a little, then keeps drifting inside it
    const drift = b.from * (0.012 * (t - STRIP_IN[i]) - 10) + off * 0.8;
    ctx.drawImage(im, 0, i * 130 + 0.5, 800, 129, -ART_W / 2 + drift, b.y - ART_H / 2, ART_W, ART_H);
    ctx.restore();
  });
  ctx.restore();
  // smoke off the cigarette, climbing out of its strip into the dark
  const s = smooth(seg(t, STRIP_IN[2] + 200, STRIP_IN[2] + 420)) * (1 - seg(t, OPEN[0], OPEN[0] + 160));
  if (s > 0) {
    const bx = (528 / 800 - 0.5) * ART_W + 0.012 * (t - STRIP_IN[2]) - 10, by = BANDS[2].y + (84 / 130 - 0.5) * ART_H;
    const c = Math.cos(TILT), sn = Math.sin(TILT);
    ctx.globalAlpha = ga * s;
    ribbon(ctx, F.cx + bx * c - by * sn, F.cy + bx * sn + by * c, 300 * s, t + 700, 'rgba(250,228,182,0.85)', 'rgba(188,116,52,0.85)', 0.8);
    ctx.globalAlpha = ga;
  }
}

// Sparse film grain: a few dim specks per held drawing, gone before Home.
function grain(ctx, t) {
  const a = 1 - seg(t, 4900, 5350);
  if (a <= 0) return;
  const n = Math.floor(t / DRAW);
  ctx.fillStyle = `rgba(250,228,182,${(0.2 * a).toFixed(3)})`;
  for (let i = 0; i < 26; i++) {
    const s = 1.4 + hash(n, i + 200) * 1.4;
    ctx.fillRect(hash(n, i) * 1000, hash(n, i + 90) * 1000, s, s);
  }
}

// The painting covers the view. On the glasses (square) it is all in frame; on
// a phone the camera starts on the TV and pans along the bar to the glasses.
function framing(W, H, t) {
  const S = Math.max(W, H), p = smooth(seg(t, 1500, 4700));
  const at = (len, a, b) => { const half = (500 * len) / S; return Math.min(1000 - half, Math.max(half, mix(a, b, p))); };
  const cx = at(W, 230, 610), cy = at(H, 440, 610), k = S / 1000;
  return { k, cx, cy, ox: W / 2 - cx * k, oy: H / 2 - cy * k };
}

/** Draw the opening at time t (ms) on a context in CSS px (DPR applied). The
 *  painting is a square that covers the W x H view. `alpha` scales the whole
 *  frame (the skip dissolve); `A` is loadArt()'s result. */
export function drawScene(ctx, t, W, H, A, alpha = 1) {
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (alpha <= 0.003 || t >= DIM[1] || !A || !A.img.back0) return;
  const F = framing(W, H, t);
  const L = [0, 1, 2, 3].map((i) => lampDrawn(i, t));
  const tvOn = Math.min(seg(t, 0, 230), 1 - seg(t, 5860, 6060));
  ctx.save();
  ctx.translate(F.ox, F.oy);
  ctx.scale(F.k, F.k);
  const open = seg(t, OPEN[0], OPEN[1]);
  if (open < 1) {
    // before the room opens: the TV alone in the dark
    ctx.save();
    ctx.beginPath(); ctx.rect(20, 335, 220, 175); ctx.clip();
    layer(ctx, A, 'back', L, t);
    enter(ctx, 'back', t); game(ctx, t, tvOn); ctx.restore();
    ctx.restore();
  }
  if (open > 0) {
    ctx.save();
    if (open < 1) {
      ctx.translate(F.cx, F.cy); ctx.rotate(TILT);
      ctx.beginPath(); for (const b of BANDS) { const h = parted(t); ctx.rect(-900, b.y - h, 1800, h * 2); } ctx.clip();
      ctx.rotate(-TILT); ctx.translate(-F.cx, -F.cy);
    }
    drawRoom(ctx, A, t, L, tvOn);
    ctx.restore();
  }
  drawStrips(ctx, A, t, F);
  grain(ctx, t);
  ctx.restore();
  // the last of the TV's light on the room, and the skip dissolve
  const shade = 1 - alpha * smooth(seg(t, 0, 160)) * (1 - seg(t, 5920, DIM[1]));
  if (shade > 0) { ctx.globalAlpha = shade; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
}

/** Each glass's pose at time t relative to its untransformed Home box: an
 *  offset in px, a scale (about the foot centre) and an opacity. `home` maps
 *  type -> {cx, bottom, h} (px) and its resting pose {dy, s, o}. */
export function glassPoses(t, home, W, H) {
  const { k, ox, oy } = framing(W, H, t);
  const z = zoomOf('mid', t);           // they stand on the bar, so they move with it
  const g = ease(seg(t, GLIDE[0], GLIDE[1]));
  const fade = smooth(seg(t, GLASS_IN[0], GLASS_IN[1]));
  const out = {};
  for (const type in home) {
    const h = home[type], [bx, by, bh] = ON_BAR[type];
    out[type] = {
      dx: mix(ox + (VP[0] + (bx - VP[0]) * z) * k - h.cx, 0, g),
      dy: mix(oy + (VP[1] + (by - VP[1]) * z) * k - h.bottom, h.dy, g),
      s: mix((bh * z * k) / h.h, h.s, g),
      o: fade * mix(1, h.o, g),
    };
  }
  return out;
}

export const TIMES = { LAMP_AT, GLASS_IN, GLIDE, DIM };
