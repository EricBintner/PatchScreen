# SynthMod UI Scaffold

Zero-bundler, zero-Node, Safari 12-safe ES2017 hardware synthesizer control surface.

## Local Preview

From the repository root:

```bash
python3 -m http.server --directory ui 8080
```

Then open [http://localhost:8080/shell/](http://localhost:8080/shell/) in a browser.

By default, the UI runs in offline **Demo** mode with clean-room mock data for the 3-synth reference triad (`xl7`, `p2000`, `m1000`). To connect to a live SynthMod Hub WebSocket, append `?ws=ws://127.0.0.1:48100/v1/ws`.

## File Map

- `ui/shell/` — Permanent app shell, design tokens, reactive store, and reference synth data:
  - `tokens.css` — 4 visual themes (`braun`, `swiss`, `console`, `fluid`) as CSS custom properties.
  - `shell.css` — 1-line `44px` identity header, responsive layouts, Safari 12-safe CSS (no Flexbox `gap`, no `:where()`).
  - `synths.js` — `window.SynthMod.THEMES` and `window.SynthMod.SYNTHS` (`xl7`, `p2000`, `m1000`).
  - `store.js` — `window.SynthMod.Stages` registry and `window.SynthMod.createStore()` (StageHost typed arrays, 12-byte `0x53` little-endian binary codec matching `docs/SPEC.md` §3.4, 30-step Undo, A/B compare, bounded ±15% mutate, save/copy with tags, custom control rename + broadcast log, MIDI-Learn CC bindings, `localStorage` persistence).
  - `index.html` — Entry page loading scripts in strict deterministic order.
  - `app.js` — Permanent shell chrome and active stage lifecycle controller.
- `ui/components/` — Reusable UI primitives (`curves.js`, `knob.js`, `patch-bar.js`, `utility-tabs.js`).
- `ui/stages/` — Pluggable main surfaces (`custom-grid.js`, `xl7-hardware-map.js`).

## Runtime Constraints

- Strict ES2017 classic IIFEs on `window.SynthMod` (no ES module `import`/`export`, no `?.`, no `??`, no `#private` fields, no `ResizeObserver`).
- Zero external CDNs, zero web fonts, zero build step.
- Minimum `44px` interactive touch targets where practical, `>= 12px` labels, `font-variant-numeric: tabular-nums` on numeric readouts.
