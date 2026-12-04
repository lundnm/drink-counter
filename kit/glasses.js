// Glasses Studio 8-bit kit: drink glass sprites (14 x 18 pixels each).
// Legend kinds are explained in sprite.js. Colors come from px.css tokens.
//
// Every glass shares one 14 x 18 box, aligned to the bottom, so they line up
// in a grid and a shot reads as small next to a pint.

import { fitBox } from './sprite.js';

export const GLASS_W = 14;
export const GLASS_H = 18;

const GLASS = { color: 'var(--px-glass)', kind: 'solid' };

const ART = {
  // A pint with a foam head that appears when it is full.
  beer: {
    rows: [
      '...ff.ffff....',
      '.ffffffffffff.',
      '.offffffffffo.',
      '.ohlllllllllo.',
      '.ohllllbllllo.',
      '.ohlllllllllo.',
      '.ohllllllbllo.',
      '.ohlllllllllo.',
      '..ohlllllllo..',
      '..ohllbllllo..',
      '..ohlllllllo..',
      '..ohlllllblo..',
      '..ohlllllllo..',
      '..ollllllllo..',
      '..ollllllllo..',
      '..oooooooooo..',
      '...oooooooo...',
    ],
    legend: {
      o: GLASS,
      l: { color: 'var(--px-amber)', kind: 'fill' },
      h: { color: 'var(--px-yellow)', kind: 'fill' },
      b: { color: 'var(--px-peach)', kind: 'fill' },
      f: { color: 'var(--px-white)', kind: 'top' },
    },
  },
  // A shot glass with a heavy base.
  shot: {
    rows: [
      '..o........o..',
      '..ohlllllllo..',
      '..ohlllllllo..',
      '..ohlllllllo..',
      '..ohlllllllo..',
      '...ohlllllo...',
      '...ohlllllo...',
      '...ohlllllo...',
      '...ollllllo...',
      '...oooooooo...',
      '...oooooooo...',
      '...oooooooo...',
    ],
    legend: {
      o: GLASS,
      l: { color: 'var(--px-yellow)', kind: 'fill' },
      h: { color: 'var(--px-white)', kind: 'fill' },
    },
  },
  // A cocktail glass; the olive and pick appear when it is full.
  cocktail: {
    rows: [
      '.............g',
      '............g.',
      'o..........g.o',
      'ohlllllllssllo',
      '.ohllllllsslo.',
      '..ohlllllllo..',
      '...ollllllo...',
      '....ollllo....',
      '.....ollo.....',
      '......oo......',
      '......oo......',
      '......oo......',
      '......oo......',
      '....oooooo....',
      '..oooooooooo..',
    ],
    legend: {
      o: GLASS,
      l: { color: 'var(--px-pink)', kind: 'fill' },
      h: { color: 'var(--px-peach)', kind: 'fill' },
      s: { color: 'var(--px-green)', kind: 'top' },
      g: { color: 'var(--px-gray)', kind: 'top' },
    },
  },
  // A wine glass, poured to the widest part of the bowl.
  wine: {
    rows: [
      '..o........o..',
      '.o..........o.',
      '.o..........o.',
      '.ohlllllllllo.',
      '.ohlllllllllo.',
      '.ohlllllllllo.',
      '..ohlllllllo..',
      '...ollllllo...',
      '....oooooo....',
      '......oo......',
      '......oo......',
      '......oo......',
      '......oo......',
      '....oooooo....',
      '..oooooooooo..',
    ],
    legend: {
      o: GLASS,
      l: { color: 'var(--px-red)', kind: 'fill' },
      h: { color: 'var(--px-pink)', kind: 'fill' },
    },
  },
};

/** Sprite definitions ready for createSprite(), keyed by drink type. */
export const GLASSES = Object.fromEntries(
  Object.entries(ART).map(([type, art]) => [type, { w: GLASS_W, h: GLASS_H, rows: fitBox(art.rows, GLASS_W, GLASS_H), legend: art.legend }]),
);
