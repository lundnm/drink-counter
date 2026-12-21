// Drink Counter opening (brief r10.2, AC-25 to AC-28): a dark dive bar,
// lit at first only by a football game on the TV; four stained-glass lamps
// flicker on one by one, left to right, and each warms the wood bar, the
// back-shelf bottles and the taps below it. When the room glows, Home's own
// neon glasses stand on the bar top in the lamplight; the bar fades back to
// black while they glide into the Home grid, and Home's text fades in.
//
//   0.0 – 1.0 s  LIGHTS OFF  TV glows (green field, yard lines, players);
//                            the room is barely-there outlines.
//   1.0 – 4.5 s  LAMPS CATCH lamp k flickers from 1.0 + 0.9k s for 0.8 s,
//                            then holds (one lamp mid-flicker at a time).
//   4.5 – 5.5 s  THE GLOW    everything lit; the glasses appear on the bar
//                            (4.7 – 5.1 s; the main clink is at 5.0 s).
//   5.5 – 6.3 s  INTO HOME   the room dims away, the glasses glide to Home.
//   6.3 – 6.75 s REVEAL      Home is live (focus on BEER); its text, footer
//                            and status line fade in.
//
// The scene is a pure function of t (ms) so tests can seek to any moment.
// Drawn on a canvas BEHIND the page in a 1000-unit square centred on the
// view; widths are in CSS px (U = units per px), so line art stays >= 2 px.
// Composited with 'lighter' (adds like light on glass); no shadowBlur, no
// images; the biggest lit areas are low-alpha radial gradients.
//
// The glasses are NOT drawn here: they are Home's own SVG glasses (glass.js),
// moved with a CSS transform while the rest of Home is visibility:hidden.
// So the hand-off is the same pixels by construction (AC-26d).

export const INTRO_MS = 6750;
export const LIVE_AT = 6300;            // Home becomes live (focus, input)
export const REVEAL_MS = 450;           // Home text fade (AC-26c: <= 0.5 s)
export const SKIP_MS = 380;             // skip dissolve (AC-27b: <= 0.5 s)
export const AUDIO_FADE_MS = 400;       // AC-28a: <= ~0.5 s
const LAMP_AT = [1000, 1900, 2800, 3700];
const LAMP_X = [330, 510, 690, 870];
const GLASS_IN = [4700, 5100];          // glasses fade in on the bar
const GLIDE = [5500, 6300];             // glasses glide to Home
const DIM = [5400, 6300];               // the room fades to black

// Where each glass stands on the bar (scene units): its foot centre, right
// under a lamp. Beer and cocktail go to Home's left column, shot and wine to
// the right, so the glide paths never cross.
const ON_BAR = { beer: 330, cocktail: 510, shot: 690, wine: 870 };
const BAR_FOOT_Y = 614;
const BAR_GLASS_H = 122;                // glass height on the bar, units

const TAU = Math.PI * 2;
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
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a < 0 ? 0 : a > 1 ? 1 : +a.toFixed(3)})`;

// Warm palette; the TV green and the stained-glass panes are the accents.
const HONEY = [255, 206, 128];
const AMBER = [255, 168, 72];
const WOOD = [222, 138, 64];
const WOOD_HI = [255, 196, 124];
const WARM_W = [255, 236, 204];
const BULB = [255, 246, 226];
const CHROME = [255, 226, 192];
const TV_FRAME = [176, 214, 255];
const FIELD = [70, 210, 100];
const PANES = [[255, 160, 50], [235, 60, 70], [70, 220, 120], [80, 130, 255], [255, 205, 90], [200, 90, 255]];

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

// How warm the light is at scene x (0..1): each lit lamp adds a broad
// falloff around it.
function warmAt(x, L) {
  let w = 0;
  for (let k = 0; k < 4; k++) if (L[k] > 0) w += L[k] * Math.exp(-((x - LAMP_X[k]) ** 2) / (2 * 190 * 190));
  return w > 1 ? 1 : w;
}

// ------------------------------------------------------------ fixed sets
function makeBottles(row) {
  const out = [];
  const base = row === 0 ? 300 : 430;
  let x = row === 0 ? 70 : 290;
  let i = 0;
  while (x < 935) {
    const kind = Math.floor(hash(i, 11 + row) * 5);
    const H = (row === 0 ? 78 : 74) + hash(i, 13 + row) * 34 - (kind === 2 ? 22 : 0);
    const w = [26, 38, 44, 24, 32][kind];
    if (x + w > 945) break;
    const tint = [AMBER, HONEY, [160, 225, 120], WARM_W, [235, 120, 80]][Math.floor(hash(i, 17 + row) * 5)];
    out.push({ x: x + w / 2, base, H, w, kind, tint, lvl: 0.3 + hash(i, 19 + row) * 0.4 });
    x += w + 10 + hash(i, 23 + row) * 14;
    i++;
  }
  return out;
}
const BOTTLES = [...makeBottles(0), ...makeBottles(1)];

// Two teams of small players on the TV, running a play that restarts.
// Each side: a line at the scrimmage plus a few players behind it.
const PLAYERS = Array.from({ length: 14 }, (_, i) => ({
  team: i < 7 ? 0 : 1,
  x: 0.42 + (i < 7 ? -1 : 1) * ((i % 7) < 4 ? 0.035 : 0.1 + hash(i, 35) * 0.12),
  y: (i % 7) < 4 ? 0.3 + (i % 7) * 0.13 : 0.2 + hash(i, 32) * 0.6,
  vx: 0.05 + hash(i, 33) * 0.05,
  vy: (hash(i, 34) - 0.5) * 0.05,
}));

// ------------------------------------------------------------ helpers
function glow(ctx, U, w, col, a, halo = 3) {
  if (a <= 0.004) return;
  ctx.lineWidth = w * U * halo; ctx.strokeStyle = rgba(col, a * 0.14); ctx.stroke();
  ctx.lineWidth = w * U * 1.7; ctx.strokeStyle = rgba(col, a * 0.38); ctx.stroke();
  ctx.lineWidth = w * U; ctx.strokeStyle = rgba(col, a); ctx.stroke();
}
// A horizontal line whose brightness follows the lamps along x.
function warmLine(ctx, U, L, x0, x1, y, col, base, gain, w = 2, wave = 0, phase = 0) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  for (let i = 0; i <= 10; i++) {
    const x = x0 + ((x1 - x0) * i) / 10;
    g.addColorStop(i / 10, rgba(col, base + gain * warmAt(x, L)));
  }
  ctx.beginPath();
  if (wave) {
    for (let x = x0; x <= x1 + 0.1; x += 25) {
      const yy = y + wave * Math.sin(x * 0.011 + phase) + wave * 0.5 * Math.sin(x * 0.031 + phase * 2.3);
      if (x === x0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
  } else { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.lineCap = 'round';
  ctx.strokeStyle = g;
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * 0.16; ctx.lineWidth = w * U * 3.2; ctx.stroke();
  ctx.globalAlpha = ga; ctx.lineWidth = w * U; ctx.stroke();
}
function radial(ctx, x, y, r, col, a, sx = 1, sy = 1) {
  if (a <= 0.003) return;
  ctx.save();
  ctx.translate(x, y); ctx.scale(sx, sy);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgba(col, a));
  g.addColorStop(0.4, rgba(col, a * 0.4));
  g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------ scene parts
function drawTV(ctx, U, t) {
  const on = smooth(seg(t, 0, 450));
  if (on <= 0) return;
  const x0 = 46, y0 = 64, w = 192, h = 108;
  const sx0 = x0 + 7, sy0 = y0 + 7, sw = w - 14, sh = h - 14;
  const live = on * (0.93 + 0.07 * Math.sin(t * 0.013) * Math.sin(t * 0.0047));
  // spill: the only cool light in the room
  radial(ctx, x0 + w / 2, y0 + h / 2, 230, [120, 200, 170], 0.07 * live);
  // mount and frame
  ctx.beginPath(); ctx.moveTo(x0 + w / 2, 0); ctx.lineTo(x0 + w / 2, y0);
  glow(ctx, U, 2, TV_FRAME, 0.16 * on, 2);
  ctx.beginPath(); ctx.roundRect(x0, y0, w, h, 6);
  glow(ctx, U, 2, TV_FRAME, 0.55 * on);
  // the field
  ctx.save();
  ctx.beginPath(); ctx.rect(sx0, sy0, sw, sh); ctx.clip();
  const g = ctx.createLinearGradient(0, sy0, 0, sy0 + sh);
  g.addColorStop(0, rgba(FIELD, 0.13 * live)); g.addColorStop(1, rgba(FIELD, 0.27 * live));
  ctx.fillStyle = g; ctx.fillRect(sx0, sy0, sw, sh);
  // yard lines, slanted like a broadcast angle; the camera pans slowly
  const pan = (t * 0.011) % 32;
  ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba([235, 255, 235], 0.5 * live);
  ctx.beginPath();
  for (let x = sx0 - 40 - pan; x < sx0 + sw + 40; x += 32) { ctx.moveTo(x + 20, sy0); ctx.lineTo(x - 6, sy0 + sh); }
  ctx.stroke();
  // players: a play that runs for 2.6 s, then lines up again
  const pt = (t % 2600) / 1000;
  for (const p of PLAYERS) {
    const px = sx0 + sw * (p.x + p.vx * pt * (p.team ? 0.9 : 1.1)) - pan * 0.4;
    const py = sy0 + sh * (p.y + p.vy * pt);
    ctx.beginPath(); ctx.arc(px, py, 2.4 * U, 0, TAU);
    ctx.fillStyle = p.team ? rgba([255, 255, 255], 0.9 * live) : rgba([255, 96, 80], 0.95 * live);
    ctx.fill();
  }
  ctx.restore();
}

// One pane of the bell-shaped shade between meridians f0..f1 (-1..1) and
// heights y0..y1, inset so dark "lead" lines show between the panes.
function shadePath(ctx, cx, f0, f1, y0, y1) {
  const hw = (y) => 22 + 58 * ((y - 72) / 80) ** 0.72;
  const ins = 3.2;
  ctx.beginPath();
  const n = 5;
  for (let i = 0; i <= n; i++) { const y = mix(y0 + ins, y1 - ins, i / n); const x = cx + f0 * hw(y) + ins; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  for (let i = n; i >= 0; i--) { const y = mix(y0 + ins, y1 - ins, i / n); ctx.lineTo(cx + f1 * hw(y) - ins, y); }
  ctx.closePath();
}

function drawLamp(ctx, U, k, L) {
  const cx = LAMP_X[k];
  const on = L[k];
  const filament = on < 0.6 ? [255, 186, 112] : BULB;
  // cord and crown
  ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, 66);
  glow(ctx, U, 2, WARM_W, 0.1 + 0.22 * on, 2);
  ctx.beginPath(); ctx.roundRect(cx - 12, 64, 24, 9, 3);
  glow(ctx, U, 2, HONEY, 0.12 + 0.4 * on, 2);
  // stained-glass panes: two bands of six, colours offset per lamp
  const rows = [[72, 110], [110, 152]];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 6; c++) {
      const col = PANES[(c * 2 + r * 3 + k) % PANES.length];
      shadePath(ctx, cx, -1 + c / 3, -1 + (c + 1) / 3, rows[r][0], rows[r][1]);
      ctx.fillStyle = rgba(col, 0.03 + 0.3 * on);
      ctx.fill();
      ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(col, 0.1 + 0.62 * on); ctx.stroke();
    }
  }
  // fringe of small jewels along the rim
  for (let i = 0; i < 9; i++) {
    ctx.beginPath(); ctx.arc(cx - 70 + i * 17.5, 161, 4.2, 0, TAU);
    ctx.fillStyle = rgba(PANES[(i + k) % PANES.length], 0.06 + 0.55 * on); ctx.fill();
  }
  // rim edge
  ctx.beginPath(); ctx.moveTo(cx - 80, 152); ctx.quadraticCurveTo(cx, 158, cx + 80, 152);
  glow(ctx, U, 2, HONEY, 0.08 + 0.6 * on, 2.4);
  if (on <= 0.01) return;
  // bulb: a small hot core with a tight halo
  radial(ctx, cx, 162, 80, HONEY, 0.34 * on);
  radial(ctx, cx, 158, 16, filament, 0.95 * on, 1.3, 0.75);
  // a soft cone of lamplight, a warm wash on the back wall and a pool of
  // light on the bar top
  ctx.save();
  ctx.beginPath(); ctx.moveTo(cx - 70, 160); ctx.lineTo(cx + 70, 160); ctx.lineTo(cx + 150, 610); ctx.lineTo(cx - 150, 610); ctx.closePath();
  const cone = ctx.createLinearGradient(0, 160, 0, 610);
  cone.addColorStop(0, rgba(HONEY, 0.075 * on)); cone.addColorStop(0.7, rgba(AMBER, 0.03 * on)); cone.addColorStop(1, rgba(AMBER, 0.05 * on));
  ctx.fillStyle = cone; ctx.fill();
  ctx.restore();
  radial(ctx, cx, 300, 240, AMBER, 0.05 * on, 1, 0.9);
  radial(ctx, cx, 608, 190, HONEY, 0.42 * on, 1, 0.15);
  radial(ctx, cx, 608, 60, WARM_W, 0.3 * on, 1, 0.2);
}

function bottlePath(ctx, b) {
  const { x, base, H, w, kind } = b;
  const hw = w / 2;
  const nw = [4.5, 6, 5, 5, 5.5][kind];
  const body = H * [0.55, 0.66, 0.5, 0.72, 0.6][kind];
  const shoulder = H * [0.2, 0.08, 0.22, 0.1, 0.14][kind];
  const top = base - H;
  const sy = base - body;
  ctx.beginPath();
  ctx.moveTo(x - hw, base);
  if (kind === 2) ctx.bezierCurveTo(x - hw - 4, base - body * 0.5, x - hw, sy, x - hw * 0.7, sy);
  else ctx.lineTo(x - hw, sy);
  ctx.quadraticCurveTo(x - hw, sy - shoulder, x - nw, sy - shoulder);
  ctx.lineTo(x - nw, top + 6);
  ctx.lineTo(x - nw - 1.5, top + 6); ctx.lineTo(x - nw - 1.5, top); ctx.lineTo(x + nw + 1.5, top); ctx.lineTo(x + nw + 1.5, top + 6);
  ctx.lineTo(x + nw, top + 6);
  ctx.lineTo(x + nw, sy - shoulder);
  ctx.quadraticCurveTo(x + hw, sy - shoulder, x + (kind === 2 ? hw * 0.7 : hw), sy);
  if (kind === 2) ctx.bezierCurveTo(x + hw, sy, x + hw + 4, base - body * 0.5, x + hw, base);
  else ctx.lineTo(x + hw, base);
  ctx.closePath();
  return { sy, body };
}

function drawShelf(ctx, U, L, tv) {
  for (const y of [300, 430]) {
    warmLine(ctx, U, L, 52, 948, y, WOOD_HI, 0.07, 0.6, 2);
    warmLine(ctx, U, L, 52, 948, y + 9, WOOD, 0.04, 0.32, 2);
  }
  for (const b of BOTTLES) {
    const w = warmAt(b.x, L);
    // the TV faintly edges the nearest bottles before any lamp is on
    const tvl = b.base === 300 && b.x < 380 ? tv * 0.24 * (1 - b.x / 380) : 0;
    const { sy, body } = bottlePath(ctx, b);
    glow(ctx, U, 2, tvl > w * 0.5 ? [190, 240, 210] : b.tint, 0.08 + 0.55 * w + tvl, 2.6);
    // a whisper of liquid inside, and a specular glint that catches the lamps
    if (w > 0.02) {
      ctx.beginPath(); ctx.moveTo(b.x - b.w / 2 + 4, b.base - body * b.lvl); ctx.lineTo(b.x + b.w / 2 - 4, b.base - body * b.lvl);
      ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(b.tint, 0.35 * w); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(b.x - b.w / 2 + 5.5, sy + 6); ctx.lineTo(b.x - b.w / 2 + 5.5, sy + body * 0.55);
    glow(ctx, U, 2, WARM_W, 0.05 + 0.85 * w + tvl * 0.8, 2.4);
  }
}

function drawTaps(ctx, U, L) {
  const w = 0.12 + 0.75 * warmAt(170, L);
  // drip tray, tower post and manifold
  ctx.beginPath(); ctx.roundRect(108, 576, 124, 10, 3); glow(ctx, U, 2, CHROME, w * 0.6, 2);
  ctx.beginPath(); ctx.moveTo(162, 586); ctx.lineTo(162, 530); ctx.moveTo(178, 586); ctx.lineTo(178, 530);
  glow(ctx, U, 2, CHROME, w * 0.7, 2);
  ctx.beginPath(); ctx.roundRect(106, 518, 128, 13, 6); glow(ctx, U, 2, CHROME, w, 2.4);
  // three generic handles (no labels) and their spouts
  const handles = [[130, [235, 80, 60], 0], [170, HONEY, 1], [210, [255, 235, 210], 2]];
  for (const [x, col, kind] of handles) {
    ctx.beginPath(); ctx.moveTo(x, 531); ctx.quadraticCurveTo(x + 7, 540, x + 4, 554);
    glow(ctx, U, 2, CHROME, w * 0.8, 2);
    ctx.beginPath();
    if (kind === 0) { ctx.moveTo(x - 4, 518); ctx.lineTo(x - 7, 462); ctx.lineTo(x + 7, 462); ctx.lineTo(x + 4, 518); ctx.closePath(); }
    else if (kind === 1) { ctx.moveTo(x - 3.5, 518); ctx.lineTo(x - 3.5, 486); ctx.moveTo(x + 3.5, 518); ctx.lineTo(x + 3.5, 486); ctx.moveTo(x + 10, 476); ctx.arc(x, 476, 10, 0, TAU); }
    else { ctx.roundRect(x - 6, 470, 12, 48, 5); }
    glow(ctx, U, 2, col, w * 0.95, 2.6);
    ctx.beginPath(); ctx.moveTo(x - 2, 474); ctx.lineTo(x - 2, 500);
    ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(WARM_W, w * 0.7); ctx.stroke();
  }
}

function drawBar(ctx, U, L) {
  // bar top: back edge, grain across the top, bullnose front edge
  warmLine(ctx, U, L, 0, 1000, 588, WOOD_HI, 0.08, 0.7, 2);
  for (const [y, ph] of [[598, 0.3], [607, 2.1], [617, 4.2]]) warmLine(ctx, U, L, 10, 990, y, WOOD, 0.03, 0.32, 2, 1.6, ph);
  warmLine(ctx, U, L, 0, 1000, 629, WOOD_HI, 0.1, 0.85, 2.4);
  warmLine(ctx, U, L, 0, 1000, 643, WOOD, 0.05, 0.4, 2);
  // front panel: stiles, raised panels with grain, a brass foot rail
  for (let i = 0; i <= 5; i++) {
    const x = i * 200;
    ctx.beginPath(); ctx.moveTo(x, 650); ctx.lineTo(x, 1000);
    glow(ctx, U, 2, WOOD, 0.05 + 0.3 * warmAt(x, L), 2);
    if (i < 5) {
      const pa = 0.04 + 0.3 * warmAt(x + 100, L);
      ctx.beginPath(); ctx.roundRect(x + 30, 690, 140, 170, 6);
      glow(ctx, U, 2, WOOD, pa, 2);
      for (const [gy, ph] of [[735, i], [790, i + 2.5]]) {
        ctx.beginPath();
        for (let gx = x + 44; gx <= x + 156; gx += 14) {
          const yy = gy + 2.2 * Math.sin(gx * 0.05 + ph) + 1.2 * Math.sin(gx * 0.13 + ph * 1.7);
          if (gx === x + 44) ctx.moveTo(gx, yy); else ctx.lineTo(gx, yy);
        }
        ctx.lineWidth = 2 * U; ctx.strokeStyle = rgba(WOOD, pa * 0.6); ctx.stroke();
      }
    }
  }
  warmLine(ctx, U, L, 0, 1000, 918, [255, 200, 120], 0.05, 0.55, 2.4);
  warmLine(ctx, U, L, 0, 1000, 930, [255, 200, 120], 0.03, 0.3, 2);
  for (const x of [100, 500, 900]) {
    ctx.beginPath(); ctx.moveTo(x, 918); ctx.lineTo(x - 18, 890);
    glow(ctx, U, 2, [255, 200, 120], 0.04 + 0.4 * warmAt(x, L), 2);
  }
}

/** Draw the room at time t (ms) on a context in CSS px (DPR applied). The
 *  view is W×H; the scene is a square of side S centred in it. `alpha`
 *  scales the whole frame (the skip dissolve). */
export function drawScene(ctx, t, W, H, S, alpha = 1) {
  const k = S / 1000, U = 1 / k;
  const a = alpha * (1 - smooth(seg(t, DIM[0], DIM[1])));
  ctx.clearRect(0, 0, W, H);
  if (a <= 0.003) return;
  ctx.save();
  ctx.translate((W - S) / 2, (H - S) / 2);
  ctx.scale(k, k);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = a * (0.25 + 0.75 * smooth(seg(t, 0, 600)));
  const L = LAMP_X.map((_, i) => lampLevel(i, t));
  const tv = smooth(seg(t, 0, 450));
  drawBar(ctx, U, L);
  drawShelf(ctx, U, L, tv);
  drawTaps(ctx, U, L);
  ctx.globalAlpha = a;
  drawTV(ctx, U, t);
  for (let i = 0; i < 4; i++) drawLamp(ctx, U, i, L);
  ctx.restore();
}

/** Each glass's pose at time t relative to its untransformed Home box: an
 *  offset in px, a scale (about the foot centre) and an opacity. `home` maps
 *  type -> {cx, bottom, h} (px) and its resting pose {dy, s, o}. */
export function glassPoses(t, home, W, H, S) {
  const k = S / 1000;
  const ox = (W - S) / 2, oy = (H - S) / 2;
  const g = ease(seg(t, GLIDE[0], GLIDE[1]));
  const fade = smooth(seg(t, GLASS_IN[0], GLASS_IN[1]));
  const out = {};
  for (const type in home) {
    const h = home[type];
    out[type] = {
      dx: mix(ox + ON_BAR[type] * k - h.cx, 0, g),
      dy: mix(oy + BAR_FOOT_Y * k - h.bottom, h.dy, g),
      s: mix((BAR_GLASS_H * k) / h.h, h.s, g),
      o: fade * mix(1, h.o, g),
    };
  }
  return out;
}

export const TIMES = { LAMP_AT, GLASS_IN, GLIDE, DIM };
