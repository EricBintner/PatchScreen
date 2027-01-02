# PatchScreen UI Scaffold (`U1` Demo + `U2` Live Hub `:48100`)

Zero-bundler, zero-Node, Safari 12-safe ES2017 hardware synthesizer control surface.

## Local Preview

From the repository root:

```bash
python3 -m http.server --directory ui 8080
```

- **Full App Shell (Demo Mode):** [http://localhost:8080/shell/](http://localhost:8080/shell/)
- **Component Workbench:** [http://localhost:8080/showcase/](http://localhost:8080/showcase/)

## Live Hub `:48100` Binding (`U2`)

Start the live Rust Hub:

```bash
cargo run -p patchscreen-hub -- hub
```

Then open the live control surface (pairing token passed via `#token=` URL fragment only, never `?token=`):

```text
http://127.0.0.1:48100/screen/xl7-main#token=$(cat ~/.patchscreen/hub.token)
http://127.0.0.1:48100/screen/follow#token=$(cat ~/.patchscreen/hub.token)
http://localhost:8080/shell/?ws=ws://127.0.0.1:48100/v1/ws#token=<secret>
http://localhost:8080/shell/?demo=1
```

When served by `patchscreen-hub` (`/screen/{inst_id}` or `/screen/follow`) or paired with a `#token=` fragment, `ui/shell/transport.js` speaks normative `patchscreen.wire/v0.1` and `ui/shell/store.js` maps UI slots (`0..15`) cleanly to real Hub wire indices (e.g., `18..33` / `quick_edit.knob_a..p` on XL-7).

- **Fragment-only token pairing (`#token=`):** Extracted from `window.location.hash`, persisted to `sessionStorage` and `localStorage` inside `try/catch`, and immediately stripped with `window.history.replaceState`. Query-string token parameters are strictly ignored.
- **Smart WS URL resolution:** Uses `?ws=`/`?hub=` if provided and it targets the page's own host (or loopback from a loopback page) — an override pointing anywhere else is ignored so a crafted link cannot carry the saved pairing token to another machine; else on `http:`/`https:` when `?demo=1` is unset and either served under `/screen/*` or a pairing token is present, connects to `ws(s)://<window.location.host>/v1/ws` with exponential reconnect backoff (`1000 ms` → `15 s`, stops on `4401`) and clean offline Demo Mode fallback.
- **12-byte `0x53` binary frames:** `0x01` outbound throttled at `50 Hz` (`30–60 Hz` spec window) paired with `gesture_begin`/`gesture_end`; inbound `0x02` (`param_delta` with `200 ms` post-gesture echo suppression), `0x03` (`hw_knob_ghost`), and `0x04` (`param_unconfirmed`). Signedness strictly checks `opts && opts.min < 0` (or `opts.signed`) → `i16_le`, else `u16_le`.
- **Follow Physical Touch:** Defaults `true` on `/screen/follow`, `false` (Pinned) on `/screen/{inst_id}`. Auto-switches strictly on `hw_activity` (never DAW origin) with `500 ms` debounce and active-drag lockout.
- **Utility (`Synths & MIDI` / `Diagnostics` / `Patches`):** Token pairing status & Clear Token control, Pin/Follow toggle, `soft_thru` and `daw_ownership` pills, live Tier 2B `recall_progress` bar with Cancel button, and live Hub FTS5 `preset_search` / `preset_results`.

## Verification (`jsc`)

Run the headless JavaScriptCore smoke + protocol + Safari 12 syntax audit:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js
```

## File Map (15-Script Load Order)

- `ui/shell/` — Permanent app shell, design tokens, backend transport seam, reactive store (`U1` + `U2`), and reference synth data:
  - `tokens.css` — 4 visual themes (`braun`, `swiss`, `console`, `fluid`) as CSS custom properties.
  - `shell.css` — 1-line `44px` identity header, Demo/Hub status pill, responsive layouts, Safari 12-safe CSS.
  - `synths.js` — `window.PatchScreen.THEMES` and `window.PatchScreen.SYNTHS` (`xl7`, `p2000`, `m1000`).
  - `transport.js` — `window.PatchScreen.Transport` (single source of truth for Hub WebSocket, Bearer HTTP, `0x53` codec, `#token=` pairing, reconnect backoff, echo suppression, and 30–60 Hz throttling).
  - `store.js` — `window.PatchScreen.Stages` registry and `window.PatchScreen.createStore()` delegating wire I/O to `SM.Transport` with schema-driven UI-slot (`0..15`) ↔ Hub wire-index (`18..33` on XL-7) translation, offline `U1` Demo Mode, 30-step Undo, A/B compare, ±15% mutate, save/copy with tags, inline rename + broadcast log, and MIDI-Learn CC bindings.
  - `index.html` — Entry page loading 4 stylesheets (`tokens.css`, `chrome.css`, `shell.css`, `components.css`) and all 15 scripts in strict order.
  - `app.js` — Permanent shell chrome, Demo/Hub connection pill, and stage lifecycle controller.
- `ui/components/` — Reusable UI primitives & shared stylesheet:
  - `dom.js` — `window.PatchScreen.Dom` (`escapeHtml`, `iconSvg`, `clamp`, `pad2`, `slugify`, `findParamIndex`, `formatHz`).
  - `chrome.css` — The chrome kit: the one set of shell controls (button, latching key, segmented, tabs, select, text field, check, icon button, display, status). Sized and typed by the scale tokens in `shell/tokens.css`. Build shell UI from these classes; a screen adds layout hooks only. Catalog: the first section of `/showcase/`. The smoke suite fails on a new button, tab or select family outside the kit.
  - `components.css` — Extracted styles for stages and shared primitives.
  - `curves.js`, `knob.js`, `part-strip.js`, `mod-matrix.js`, `midi-learn.js`, `broadcast-bar.js`, `patch-bar.js`, `utility-tabs.js`.
- `ui/stages/` — Pluggable main surfaces composing `ui/components/*`:
  - `custom-grid.js`, `xl7-hardware-map.js`.
- `ui/showcase/` — Zero-Node Component Workbench (`index.html`, `showcase.js`).
- `ui/tests/smoke-jsc.js` — Headless JavaScriptCore verification suite (Demo Mode, mocked `U2` WebSocket, `0x53` signed/unsigned round-trips, echo suppression, `#token=` stripping, `hw_activity` debounce, and Safari 12 syntax gate).

## Runtime Constraints

- Strict ES2017 classic IIFEs on `window.PatchScreen` (no ES module `import`/`export`, no optional chaining, no nullish coalescing, no private class fields, no `ResizeObserver`, no Flexbox `gap`, no `:where()`, no external CDNs).
- All `localStorage` and `sessionStorage` calls wrapped in `try/catch`; all user strings HTML-escaped.
- Minimum `44px` interactive touch targets where practical, `>= 12px` labels, `font-variant-numeric: tabular-nums` on numeric readouts.
