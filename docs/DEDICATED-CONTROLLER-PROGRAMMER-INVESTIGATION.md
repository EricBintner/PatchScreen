# Dedicated Hardware MIDI Controller + PatchScreen — Post-MVP Programmer Investigation

> **Status:** Post-MVP Architectural Investigation (Scoped Strictly After Gates `R1` & `R2`)  
> **Date:** December 2026  
> **Product Concept:** Turn any affordable knob/fader box (`$100–$220`) + **PatchScreen** + an old laptop/iPad into a **portable, DAW-independent synth programmer** — *"BYO Electra One / Stereoping"* that also hands off seamlessly to DAW Total Recall.  
> **Companion Docs:** [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [TODO.md](../TODO.md) · [HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) · [ux-review/05-implementation-progress-and-open-questions.md](ux-review/05-implementation-progress-and-open-questions.md)

---

## §1. Executive Thesis & Validated Market Opportunity

### 1.1 Why Musicians Hate DAW-Centered MIDI Mapping
Controlling vintage 5-pin DIN synths (Oberheim Matrix-1000, E-MU Proteus 2000, Roland JV-1080, Yamaha TX81Z) through a generic USB knob controller inside a DAW breaks down in four predictable ways:

1. **Per-Project Amnesia:** Mappings live inside individual Logic/Ableton/Reason projects instead of traveling with the synth or the controller. Start a new jam and your knobs are dead again.
2. **The CC → SysEx / 14-Bit NRPN Gap:** Most affordable knob boxes send only **7-bit MIDI CCs (`0..127`)** — they cannot speak `F0 10 06 06` (Matrix-1000), 4-byte `DT1` (JV-1080), `VCED` (TX81Z), or context-prefixed E-MU `param_edit` SysEx (`0..255` 8-bit filter cutoff!).
3. **Blind Knobs & Blank Memory:** Without crisp scribble-strips, nobody remembers whether Knob 11 is `LFO 2 Delay` or `Aux Env Hold` — especially across 16-part multitimbral rigs or bank pages.
4. **Parameter Jump / Pickup Pain:** Changing patches leaves physical absolute pots out of sync with stored patch values; touching a knob violently snaps the filter cutoff across the room.

### 1.2 Validated Dedicated-Programmer Pricing Proof
Musicians already pay **hundreds to over a thousand dollars per synthesizer** to solve exactly those four problems:

| Commercial Product / Line | Typical Street Price | Scope / Key Limitation |
| :--- | :---: | :--- |
| **Stereoping Synth Controllers** | **`$300–$480`** *per synth* | Dedicated single-synth hardware box (e.g., Matrix-1000, MKS-50, JX-8P, TX81Z). Great feel; buys one synth at a time. |
| **Dtronics** (`DT-81Z`, `DT-200`, `DT-7`) | **`$300–$600`** *per synth* | Dedicated single-synth programmer clones. Excellent tactile layout; zero multi-synth flexibility. |
| **Alpes Machines Matrix Ctrlr** | Boutique single-synth | Dedicated Oberheim Matrix-1000 / 6 / 6R programmer; still single-instrument hardware. |
| **Retroaktiv** programmers | **`$339–$1,399`** *per synth* | Premium hardware programmers targeting iconic vintage synths; steep per-synth investment. |
| **Electra One** (`Mini` / `Mk III`) | **`€359–€599`** *(excl. VAT)* | Multi-synth touchscreen + encoder controller; powerful, but locked to custom Lua presets and proprietary hardware. |
| **Melbourne Roto-Control** | **`$379–$499`** | Motorized encoders + scribble displays, **CC/NRPN-only** — cannot emit vintage SysEx natively. |

### 1.3 The PatchScreen Thesis ("BYO Electra One / Stereoping")
Pair **any `$100–$220` class-compliant MIDI knob/fader box** (*DJ TechTools Midi Fighter Twister*, *Novation Launch Control XL*, *Arturia BeatStep*, *Faderfox*, or a used *Behringer BCR2000*) with **PatchScreen** running on an existing laptop, mini-PC, Raspberry Pi, or repurposed iPad:

- **One box programs every synth in your rig** (Matrix-1000, Proteus 2000, XL-7, JV-1080, TX81Z, Blofeld, Rev2, MS2000) — switching synths automatically re-maps the knobs, LED rings, and scribble-strip screen.
- **Works 100% DAWless** on a synth stand, live stage, or kitchen table (no DAW project required to remember a mapping).
- **Hands off seamlessly to DAW Total Recall** when you plug into Logic Pro, Reason, or Ableton — **one** authoritative `ShadowState` and `Q0–Q3` wire scheduler prevents port fights, note duplication, and SysEx buffer overruns.

---

## §2. Code-Verified Inventory — Why ~75–80% Already Exists on Disk

Almost all of the hardest protocol, pacing, state-tracking, and visual scribble-strip infrastructure is **already built** inside PatchScreen:

| Existing Capability | Verified File & Symbol | How Dedicated Controller Mode Reuses It |
| :--- | :--- | :--- |
| **MIDI Byte Framing & Live Port Discovery / Hot-Rebind** | [`crates/synthmod-hub/src/midi_io.rs`](../crates/synthmod-hub/src/midi_io.rs) — `MidiStreamParser` (`L23`), `list_hardware_ports` (`L149`), `rebind_hardware_ports` (`L418–420`), `process_din_in_for_mux` (`L491`), `parse_daw_in` (`L540`) | Reuses exact byte parser, OS hot-plug enumeration, and runtime port rebinding without restarting the Hub. |
| **Priority MUX & Vintage SysEx Rate Limiting** | [`crates/synthmod-engine/src/mux.rs`](../crates/synthmod-engine/src/mux.rs) — `PriorityMux` (`L241`), `DEFAULT_PLAYING_BPS = 625` (`L29`), `Q1_IDLE_FOR_Q2_BOOST_MS = 100` (`L31`), `Q1_IDLE_FOR_K8_BATCH_MS = 150` (`L32`), `effective_q2_bps` (`L455`) | Rapid knob-box sweeps feed straight into `Q2` coalescing (`K=1` playing / `K=8` idle) so controller turns never choke notes or vintage UART buffers. *(Gate `R1` adds `packet_delay_ms` pacing to `Q2`.)* |
| **Authoritative State & `0x03` Ghost Pickup Tracking** | [`crates/synthmod-engine/src/shadow_state.rs`](../crates/synthmod-engine/src/shadow_state.rs) — `ShadowState` (`L74`), `hw_ghost_values` (`L77`), pickup promotion (`L278–311`), snapshot serialization (`L480–520`) | Already separates authoritative target values from non-motorized physical knob positions (`0x03`) — zero jump on takeover! |
| **Compact 12-Byte `0x53` Binary WebSocket Protocol** | [`ui/shell/transport.js`](../ui/shell/transport.js) · [`docs/SPEC.md`](SPEC.md) §3.4 | Zero-GC binary updates drive an iPad scribble-strip screen at 60 fps alongside hardware feedback. |
| **Uncapped Dynamic Parameter Store** | [`ui/shell/store.js`](../ui/shell/store.js) — `uiSlotToWireIndex = new Array(count)` (`L135`), `paramKeyToSlot` (`L139–169`) | Already lifted past 16 slots — maps cleanly across 81 (`ms2000`), 736 (`xl7`), or 3,000+ expanded parameters. |
| **Declarative Panel Schema, Validator & Universal Renderer** | [`schemas/synthmod.panel.v1.schema.json`](../schemas/synthmod.panel.v1.schema.json) · [`crates/synthmod-core/src/panel.rs`](../crates/synthmod-core/src/panel.rs) (`PanelSpec` `L116`, `validate_panel` `L410`, `to_canonical_yaml` `L360`) · [`ui/stages/panel-renderer.js`](../ui/stages/panel-renderer.js) (`L1489`) | Renders bold scribble-strip companion grids (`4×4`, `8×2`, `8×3 + faders`) directly in Safari 12+ with zero custom JS/CSS. |
| **Inline Visual Layout Editor & YAML Exporter** | [`ui/stages/panel-editor.js`](../ui/stages/panel-editor.js) — `SM.Panels.serializePanelToYaml` (`L307, L317`), `SM.PanelEditor` (`L1694`) | Already supports drag/nudge editing, copy-on-edit persistence, and deterministic `.panel.yaml` export — trivially extended to bind physical controller knobs! |

---

## §3. The 4 Missing Building Blocks (Technical Blueprint)

Only **4 focused additions** turn PatchScreen into a complete, portable hardware programmer:

### Building Block 1 — Hub-Side `ControllerPort` & Translation Engine (`MidiPortPool` in Rust)
- **Runs headless inside `synthmod-hub`** (zero browser WebMIDI — keeps **Safari 12 / iPad** 100% supported and works even with the browser closed!).
- Translates incoming controller messages into canonical `Q2` edits obeying every synth's `packet_delay_ms`, signedness, and SysEx codec:
  - **7-bit CC** (`0..127`) and **14-bit CC pairs** (`MSB + LSB`)
  - **NRPN** (`CC 99/98` + `CC 6/38`)
  - **3 Relative Encoder Modes:** `2's complement` (`65..127` = neg, `1..63` = pos), `binary offset` (`64` = center), `sign-magnitude` (`bit 6` = sign)
  - **3 Takeover Modes** (for absolute pots/faders): **`pickup`** (cross stored value before engaging — reuses `ShadowState::hw_ghost_values`), **`scaled`** (smooth catch-up interpolation), and **`jump`** (immediate overwrite).
- **Dedicated Bank/Page Buttons:** Physical pad/button presses switch controller pages (`Page A–D`, e.g., `Filter/Env → Osc/Wave → LFO/Mod → FX/Mix`) without touching the screen.

### Building Block 2 — Bidirectional Hardware Feedback
- Whenever `ShadowState` updates (patch load, Undo, `A | B` swap, screen drag, DAW automation, or page switch), echo normalized values back out `ControllerPort` MIDI Out:
  - **LED rings** (e.g., *Midi Fighter Twister*, *BCR2000*): exact detent position + optional RGB ring color mapped to semantic role (`tone` / `mod` / `space`).
  - **Motorized faders/encoders** (e.g., *Melbourne Roto-Control*): physical snap to stored value + `0x03` drag guard to prevent motor fighting.
  - **Optional scribble-strip label sync:** OSC / MIDI-CI PE `AllCtrlList` label push for controllers or secondary tablets displaying live renamed control labels.

### Building Block 3 — Controller Companion Panels (`synthmod.panel/v1` + `panel-editor.js`)
- Ship clean starter grid templates rendered by the existing `panel-renderer.js` (`v1`):
  - **`4×4` Encoder Grid** (*Midi Fighter Twister*)
  - **`8×2` Compact Pot Grid** (*Arturia BeatStep*)
  - **`8×3 + 8 Faders` Mixer/Programmer Grid** (*Novation Launch Control XL*)
- Add **high-legibility scribble-strip mode** (large control name, bold live formatted unit value — `1.42 kHz`, `-6.2 dB`, `LPF 24dB`, enum names — plus subtle `pickup` indicator when physical pot ≠ stored patch).
- Add **physical-button bank paging (`Page A–D`)** mirrored on-screen so eyes and hands stay locked together.

### Building Block 4 — 1-Second Physical Learn (`controller_activity`) & Portable `synthmod.controller_map/v1`
- **1-Second Physical Learn Flow:** Arm Learn in `Setup` / `panel-editor.js` → click any parameter or cell → turn a physical knob on your desk box. The Hub emits a lightweight `controller_activity` WebSocket event (`{ port, ch, kind, number, raw_value, inferred_mode }`) to bind instantly — zero manual CC hunting.
- **Portable Declarative Map File (`synthmod.controller_map/v1`):** Clean YAML/JSON file saved under `~/.synthmod/controllers/` (and shareable via GitHub PRs just like `.synth.yaml` and `.panel.yaml`):
  - Travels **per-controller × per-synth** across standalone DAWless jams **and** every DAW project.
  - Separates **controller hardware truth** (`twister_4x4.controller.yaml`: CCs, LED ring feedback rules, bank buttons) from **synth parameter assignments** (`xl7_on_twister.map.yaml`: pages `A–D` mapped to canonical profile `param` IDs).

---

## §4. Three Supported Hardware Topologies

### Topology 1 — DAWless Portable Rack + Controller + Mini-Hub / Laptop
```text
[ MIDI Knob Box ] --USB--> [ Laptop / Mini-PC / Pi (synthmod-hub) ] --5-Pin DIN--> [ Matrix-1000 / P2K / XL-7 ]
       ^                           |  (Q0-Q3 + Pickup + SysEx)
       +--- LED Ring Feedback -----+
```
*No DAW required. Turn on power, pick a synth, jam with instant bank pages and saved mappings.*

### Topology 2 — Synth Stand Controller + Wireless iPad Scribble-Strip
```text
[ MIDI Knob Box ] --USB--> [ Hub (Mac / Pi on LAN) ] --5-Pin DIN--> [ Vintage Synth Rack ]
                                 |
                         Wi-Fi (HTTP/WS :48100, #token=)
                                 v
                  [ Old iPad: Bold Scribble-Strip View ]
                   (Live names, Hz/dB units, pickup arcs)
```
*Zero WebMIDI in Safari — works on 10-year-old iPads running Safari 12+ as a crystal-clear dedicated display.*

### Topology 3 — Full Hybrid DAW Studio Coexistence
```text
[ Logic / Reason / Ableton ] <--Virtual Port / AUv2·VST3·CLAP--> [ synthmod-hub ] --5-Pin DIN--> [ Synth ]
                                                                       ^
                                   [ Physical Knob Box ] --USB---------+  (Shared ShadowState · Zero Conflicts)
```
*One authoritative `ShadowState` arbitrates DAW automation, physical knob turns, and screen edits seamlessly — touch a knob while Logic plays and `0x03` ghost tracking + `Q2` coalescing keep timing rock-solid.*

---

## §5. MVP Boundary Protection & Phased Post-MVP Rollout (`C1 → C2 → C3`)

> **Strict Gate Discipline:** Dedicated Controller Mode is **explicitly post-MVP**. Zero controller-routing work blocks **`Gate R1`** (physical E-MU XL-7 DIN MIDI) or **`Gate R2`** (Logic Pro / Reason Total Recall).

| Phase | Target Gate | Scope | Exit Criterion |
| :---: | :---: | :--- | :--- |
| **`C1`** | Post-`R2` / `R4` foundation | Hub-side `ControllerPort` inside `MidiPortPool` (7-bit CC, 14-bit CC, NRPN, 3 relative modes, `pickup`/`scaled`/`jump`), `controller_activity` WS Learn event, and `synthmod.controller_map/v1` loader. | Physical *Twister* or *Launch Control XL* edits Matrix-1000 / XL-7 SysEx live via Hub with zero browser open and zero UART buffer drops. |
| **`C2`** | Post-`C1` | Bidirectional feedback (LED rings, RGB role color, motorized faders) + physical bank paging (`Page A–D`) + scribble-strip companion templates in `panel-renderer.js`. | Switching synth or patch immediately updates controller LED rings + wireless iPad scribble-strip names/units. |
| **`C3`** | Ecosystem | Visual binding in `panel-editor.js`, community shareable `.controller.yaml` / `.map.yaml` packs (Twister, BeatStep, LCXL, BCR2000), and optional multi-synth rig pages. | Zero-code community PR adds a new controller × synth map validated by CLI (`synthmod controller test`). |

### Kickoff Questions (Before Starting `C1`)
- [ ] **First reference controller(s):** Which physical box should we dogfood first — *Midi Fighter Twister* (`4×4` endless encoders + RGB rings), *Launch Control XL* (`8×3` pots + `8` faders), *Arturia BeatStep* (`8×2` relative encoders), or *BCR2000*?
- [ ] **Multi-synth bank mode:** Should one controller page strictly target **1 active synth**, or allow **mixed-synth "Performance Pages"** (e.g., XL-7 Filter + Matrix-1000 Cutoff + JV-1080 Delay on one 16-knob page)?
- [ ] **Auto-switch Follow vs. Lock:** When pressing a synth-select button on a controller, should all connected iPad scribble-strip screens auto-follow (`Auto-Follow`) or keep independent per-screen locks (`Lock View`)?
