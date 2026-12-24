# PatchScreen Marketing Site (`site/`)

Minimal **single-page** scroll-choreographed marketing site scaffold built on the story/stage engine lifted from `MagneticAnomaly/Applivation` (`web/marketing`), themed in **World B (Machined Aluminum & Braun Industrial)** with a placeholder **dotless `B6`** SVG logo.

All copy and links match the actual `v0.1 Alpha` repo state ([`../docs/CUSTOMER-ENTRY-AND-SETUP.md`](../docs/CUSTOMER-ENTRY-AND-SETUP.md), [`../SYNTHS.md`](../SYNTHS.md), [`../TODO.md`](../TODO.md)). `/download` and `/demo` routes are intentionally omitted until post-`R1`/`R2` packaging and Universal Binary installers land.

## Route

- `/` (`index.html`) — 5-stop pinned scroll story (`hero`, `screen`, `edit`, `recall`, `close`) linking directly to GitHub (`EricBintner/PatchScreen`), `SYNTHS.md`, Synth Requests, and `SPEC.md`.

## Commands

```zsh
cd site
npm install
npm run dev      # Local dev server on http://127.0.0.1:48173
npm test         # Vitest unit tests + storyboardLint
npm run lint     # ESLint check
npm run build    # Vite build + SSR prerender into dist/
```

## Where to Swap Assets Later

- **Final logo SVG:** `src/components/BrandMark.jsx` and `public/favicon.svg` (currently dotless `B6` placeholder).
- **Screen animations / mockups:** `src/story/landing/mockups.jsx` and `src/story/landing/actions.js`.
- **Copy:** `src/story/landing/copy.jsx` and `src/story/landing/ClosingBlock.jsx`.
- **Theme tokens:** `src/tokens.css` (1:1 match with `ui/shell/tokens.css` `[data-theme="metal"]`).
