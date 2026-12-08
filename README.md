# Drink Counter

An 8-bit drink tracker for **Meta Ray-Ban Display** glasses. One pinch logs a drink and fills its pixel-art glass. Your count, pace, tab and a rough BAC estimate are a glance away.

**Launch URL:** https://lundnm.github.io/drink-counter/

## How to use it

| Input | What it does |
|---|---|
| Swipe | Move between glasses and buttons |
| Pinch / select | Log a drink, or press the focused button |
| Back | Go back one screen, skip the price step, or leave the app from Home |

- **Home:** four 8-bit glasses (Beer, Shot, Cocktail, Wine) with counts and tonight's total. Select a glass to log one, and it fills with a stepped pour animation.
- **Price step:** pick SINGLE, DOUBLE or TRIPLE, then the last price you paid for it, TYPE PRICE, or SKIP. Typed prices over $50 get a "did you mean?" check.
- **Undo** removes the most recent drink whole.
- **Stats:** time since your last drink, drinks per hour, the bar tab, and an approximate BAC.
- **Settings:** weight and sex, used only for the BAC estimate.
- **Last 3 nights:** the three most recent nights, for reference. Each shows its date, length, tab and drinks by type.
- **End night:** ends tonight. A night also ends on its own 3 hours after your last drink. Ended nights are saved, and only the newest 3 are kept.

> **BAC is only a rough guess, never good enough to decide whether you can drive.** The app never shows a legal-limit marker, "safe", or "OK to drive".

## Data

Everything stays on the glasses (`localStorage`, key prefix `drink-counter:`). Nothing is sent anywhere. Saved nights are capped at 3, and older ones are deleted.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js` | The app |
| `sw.js` | Service worker, so the app works offline after one online launch |
| `kit/` | Shared 8-bit kit: pixel font, sprite and glass art, palette |
| `icon.svg`, `icon.png`, `favicon.png` | Icons |
| `.well-known/meta-wearables-manifest.json` | Web App manifest for the glasses |
| `.nojekyll` | Keeps GitHub Pages from dropping `.well-known/` |

Plain HTML, CSS and JS with no build step, rendered on a 600×600 additive display, where black is see-through.
