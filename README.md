# Drink Counter

A neon drink tracker for **Meta Ray-Ban Display** glasses. One pinch logs a drink and pours its glowing glass. Your count, pace, tab and a rough BAC estimate are a glance away. BAC is a rough estimate. Never use it to decide whether to drive.

**Launch URL:** https://lundnm.github.io/drink-counter/

## How to use it

| Input | What it does |
|---|---|
| Swipe | Move between glasses and buttons |
| Pinch / select | Log a drink, or press the focused button |
| Back | Go back one screen, skip the price step, or leave the app from Home |

- **Opening:** every launch plays a short, silent, hand-painted-style bar scene (about 6 s): a football game glowing on the TV, bold colour strips, then four stained-glass lamps catching one by one. Any pinch skips it, and it never logs a drink.

- **Home:** four neon line-art glasses (Beer, Shot, Cocktail, Wine) with counts and tonight's total. Select a glass to log one, and it pours with live, sloshing liquid.
- **Price step:** pick SINGLE, DOUBLE or TRIPLE, then the last price you paid for it, TYPE PRICE, or SKIP. Typed prices over $50 get a "did you mean?" check.
- **Undo** removes the most recent drink whole.
- **Stats:** time since your last drink, drinks per hour, a timeline of tonight's drinks, the bar tab, and an approximate BAC.
- **Settings:** weight and sex, used only for the BAC estimate.
- **Last 3 nights:** the three most recent nights, for reference. Each shows its date, length, tab and drinks by type.
- **End night:** ends tonight. A night also ends on its own 3 hours after your last drink. Ended nights are saved, and only the newest 3 are kept.

> **BAC is a rough estimate. Never use it to decide whether to drive.** In the app it reads "Only a rough guess, never good enough to decide whether you can drive." The app never shows a legal-limit marker, "safe", or "OK to drive".

## Data

Everything stays on the glasses (`localStorage`, key prefix `drink-counter:`). The only thing sent anywhere is your rounded location, to Open-Meteo, for the status line's outside temperature. Saved nights are capped at 3, and older ones are deleted.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js` | The app |
| `sw.js` | Service worker, so the app works offline after one online launch |
| `glass.js` | Neon glass art and liquid animation |
| `intro.js`, `intro/` | The opening scene and its original painted artwork (no sound) |
| `fonts/` | Bundled fonts (Orbitron and Archivo subsets, OFL) |
| `icon.svg`, `icon.png`, `favicon.png` | Icons |
| `.well-known/meta-wearables-manifest.json` | Web App manifest for the glasses |
| `.nojekyll` | Keeps GitHub Pages from dropping `.well-known/` |

Plain HTML, CSS and JS with no build step, rendered on a 600×600 additive display, where black is see-through.
