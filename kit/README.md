# Glasses Studio 8-bit kit

The look every studio app shares (owner: *"Focus on 8 bit design for everything I build"*). First built for `drink-counter`. To reuse it, copy this `kit/` folder into the new app. It is plain static files with no build step. The app loads `.woff2`, `.css` and `.js` only.

| File | What it is |
|---|---|
| `px.css` | `@font-face` for **StudioPx**, palette tokens (`--px-*`), type steps, pixel button `.px-btn` (notched 8-bit border, focus ring), toggles (`aria-pressed`), present-but-empty controls (`aria-disabled`), composer field `.px-field`, sprite sizing `.px-sprite`, badge `.px-badge`, stepped `px-stamp` / `px-blink` animations |
| `px-font.woff2`, `px-font-bold.woff2` | StudioPx Regular and Bold. Original 5×7 bitmap design. ASCII plus `× · • … ° ✓ ← → ↑ ↓ ▶ ◀ ▲ ▼ █` |
| `sprite.js` | `createSprite(def)` renders a character-grid sprite to crisp SVG, with a fill level that rises one pixel row per step: `pour(ms)`, `drain(ms)`, `full()`, `empty()`, `stop()`. Also `replayClass(el, cls)` and `fitBox(rows, w, h)` |
| `glasses.js` | `GLASSES.beer / shot / cocktail / wine`, 14×18 sprites |
| `tools/build_font.py` | Builds the two font files from the bitmaps in the script (`python3 kit/tools/build_font.py`, needs fontTools and brotli). Dev-only. Apps never run it |

## Use

```html
<link rel="stylesheet" href="kit/px.css">
<main class="px-font"> … <button class="px-btn">STATS</button> … </main>
```

```js
import { createSprite } from './kit/sprite.js';
import { GLASSES } from './kit/glasses.js';
const beer = createSprite(GLASSES.beer, { large: true });
el.append(beer.el);
beer.pour(1000);           // empty to full in visible pixel rows
```

## Rules it already follows

- **Additive display.** Every palette color has relative luminance ≥ 0.18, so it emits enough light. There are no dark colors except `#000`, which is transparent. Chosen toggles are inverted (solid face with cut-out text) and also show a ✓, so state never relies on color alone.
- **Crisp pixels.** The font em is 10 font-pixels. Type steps are multiples of 10px (`--px-fs-s/m/l/xl`), and sprite units (`--px-u`, `--px-u-l`) are whole pixels. Both come from the viewport via `round()` (600×600 gives 20/30/40/60px type and 6/10px sprite pixels), with static fallbacks.
- **Spatial navigation safe.** Borders are box-shadows (outside the box, so they're never hit-tested), focus uses `outline`, and nothing sits over a control. `.px-field` puts a transparent `<input>` on top of its own label text.
- **Prefixes.** CSS uses `px-`. The JS has no globals and no key listeners.

## Sprite format

```js
{ w: 14, h: 18,
  rows: ['..oo..', …],                 // one char per pixel, '.' = empty
  legend: { o: { color: 'var(--px-glass)', kind: 'solid' },   // always drawn
            l: { color: 'var(--px-amber)', kind: 'fill' },    // drawn up to the fill level
            f: { color: 'var(--px-white)', kind: 'top' } } }  // drawn only when full
```

The fill level counts rows that contain `fill` pixels, from the bottom.

## Known gaps

- Bold is made by a horizontal "smear" of the regular bitmap. Glyphs where that fills a 1-pixel gap get a hand-drawn bold (`~ M W m w #`, and a heavy 7-pixel `—` that can't be mistaken for a minus sign). `@ & *` still look heavy in bold, and no app uses them yet.
