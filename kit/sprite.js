// Glasses Studio 8-bit kit: pixel sprites with a stepped fill level.
//
// A sprite definition is a grid of characters plus a legend:
//
//   { w, h, rows: ['..oo..', ...], legend: { o: { color: 'var(--px-glass)', kind: 'solid' }, ... } }
//
// kind:
//   'solid' always drawn (outlines, stems)
//   'fill'  drawn when its row is at or below the fill level (liquid)
//   'top'   drawn only when the sprite is completely full (foam, garnish)
//
// The fill level counts rows that contain 'fill' pixels, from the bottom up,
// so a pour rises exactly one pixel row per step: the 8-bit look the owner
// asked for. Rendering is plain SVG rects with crisp edges, sized by CSS
// (.px-sprite in px.css) so it scales by whole pixels.
//
// No globals, no key handling, nothing that assumes it owns the page.

const SVG_NS = 'http://www.w3.org/2000/svg';

export const reducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

export function createSprite(def, { large = false, className = '' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${def.w} ${def.h}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', `px-sprite${large ? ' px-sprite--l' : ''}${className ? ' ' + className : ''}`);
  svg.style.setProperty('--w', def.w);
  svg.style.setProperty('--h', def.h);

  // Which grid rows hold fill pixels, ordered bottom-up: fillRow[gridRow] = 0..levels-1.
  const fillRows = [];
  def.rows.forEach((line, r) => {
    if ([...line].some((ch) => def.legend[ch]?.kind === 'fill')) fillRows.push(r);
  });
  fillRows.reverse();
  const levels = fillRows.length;
  const rowGroups = fillRows.map(() => group(svg));
  const solid = group(svg, true);
  const top = group(svg);

  // Paint in layers: fill rows, then top, then solid outline over everything.
  svg.append(...rowGroups, top, solid);

  def.rows.forEach((line, r) => {
    // Merge horizontal runs of the same legend character into one rect.
    let c = 0;
    while (c < line.length) {
      const ch = line[c];
      let end = c + 1;
      while (end < line.length && line[end] === ch) end++;
      const spec = def.legend[ch];
      if (spec) {
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', c);
        rect.setAttribute('y', r);
        rect.setAttribute('width', end - c);
        rect.setAttribute('height', 1);
        rect.style.fill = spec.color;
        if (spec.kind === 'fill') rowGroups[fillRows.indexOf(r)].append(rect);
        else if (spec.kind === 'top') top.append(rect);
        else solid.append(rect);
      }
      c = end;
    }
  });

  let level = 0;
  let token = 0;

  function setLevel(n) {
    level = Math.max(0, Math.min(levels, n));
    rowGroups.forEach((g, i) => g.setAttribute('visibility', i < level ? 'visible' : 'hidden'));
    top.setAttribute('visibility', level === levels ? 'visible' : 'hidden');
    svg.dataset.level = String(level);
    svg.dataset.full = String(level === levels);
  }

  // Step the level from `from` to `to`, one pixel row at a time, over `ms`.
  // Resolves true when it finishes, false if a newer animation replaced it.
  function animate(from, to, ms) {
    const my = ++token;
    if (reducedMotion() || from === to) { setLevel(to); return Promise.resolve(true); }
    const steps = Math.abs(to - from);
    const dir = to > from ? 1 : -1;
    const stepMs = ms / steps;
    setLevel(from);
    svg.dataset.animating = 'true';
    return new Promise((resolve) => {
      let i = 0;
      const tick = () => {
        if (my !== token) return resolve(false);
        i++;
        setLevel(from + dir * i);
        if (i >= steps) { delete svg.dataset.animating; resolve(true); }
        else setTimeout(tick, stepMs);
      };
      setTimeout(tick, stepMs);
    });
  }

  setLevel(0);

  return {
    el: svg,
    levels,
    get level() { return level; },
    setLevel,
    full: () => setLevel(levels),
    empty: () => setLevel(0),
    /** Pour from empty to full in visible pixel steps. */
    pour: (ms = 1000) => animate(0, levels, ms),
    /** Drain from the current level to empty. */
    drain: (ms = 600) => animate(level, 0, ms),
    /** Stop any running animation where it is. */
    stop: () => { token++; delete svg.dataset.animating; },
  };
}

function group(svg, solid = false) {
  const g = document.createElementNS(SVG_NS, 'g');
  if (solid) g.setAttribute('data-solid', '');
  return g;
}

/** Restart a one-shot CSS animation class (px-stamp, px-blink) on an element. */
export function replayClass(el, cls) {
  el.classList.remove(cls);
  void el.getBoundingClientRect();
  el.classList.add(cls);
}

/** Pad a sprite's rows to a common w x h box, aligned to the bottom centre. */
export function fitBox(rows, w, h) {
  const padded = rows.map((line) => {
    const extra = w - line.length;
    const left = Math.floor(extra / 2);
    return '.'.repeat(left) + line + '.'.repeat(extra - left);
  });
  while (padded.length < h) padded.unshift('.'.repeat(w));
  return padded;
}
