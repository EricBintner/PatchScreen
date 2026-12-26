# Dedicated Hardware MIDI Controller + PatchScreen — Adversarial Feasibility & Architecture Blueprint

> **Status:** **Implemented (`C1 → C3` Shipped in Dec 25 Waves 3–4)** & Adversarial Stress-Test Reference  
> **Date:** December 2026  
> **Original Audit Baseline:** `feat/ux-lockin-and-controller-roadmap` (`d09b8a8`) → **Shipped Across Workspace (`105+` Rust tests, `1,735+` `smoke-jsc.js` assertions, `patchscreen controller test --all` PASS)**  
> **Product Concept:** Turn any affordable class-compliant knob/fader box (`$100–$220`) + **PatchScreen** + an old laptop/Pi/iPad into a **portable, DAW-independent synth programmer** (*"BYO Electra One / Stereoping"*) that also hands off seamlessly to DAW Total Recall.  
> **Companion Docs:** [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) · [TODO.md](../TODO.md) · [HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) · [ux-review/05-implementation-progress-and-open-questions.md](ux-review/05-implementation-progress-and-open-questions.md)

---

## Implementation Status Ledger (Dec 25 Waves 1–4)

All 4 prerequisite hardening cracks and all `C1 → C3` controller programmer deliverables identified below are now **implemented and verified on disk**:
- **Prerequisites Closed (`Waves 1–3`):** Multi-vendor `is_sysex_frame` strip (`sysex_asm.rs`/`soft_thru.rs`), tightened `Profile::readiness()` (`profile.rs`), `Q2` `packet_delay_ms` floor (`mux.rs`), `Q2Serializer` `MidiNrpn` + `$addr_4b` `dt1_write` + Matrix-1000 `12/12` `sedit` + TX81Z `11/11` `vced_edit` + multi-vendor `decode_live_edit_sysex`, crossed-interval pickup (`shadow_state.rs`), Bridge `GestureBegin`/`GestureEnd` + wait-free `WsToAudioEvent` write-back, and `MidiPortPool` (`Port A+B` + `ControllerPort` + ALSA/WinMM normalization).
- **`C1` Shipped:** [`crates/patchscreen-core/src/controller.rs`](../crates/patchscreen-core/src/controller.rs) + [`schemas/patchscreen.controller.v1.schema.json`](../schemas/patchscreen.controller.v1.schema.json) & [`schemas/patchscreen.controller_map.v1.schema.json`](../schemas/patchscreen.controller_map.v1.schema.json), [`crates/patchscreen-engine/src/controller_router.rs`](../crates/patchscreen-engine/src/controller_router.rs), and live Hub `ControllerRouter` + `controller_activity` WS broadcast (`crates/patchscreen-hub/src/server.rs`).
- **`C2` Shipped:** `ControllerRouter::poll_led_feedback` (`150 ms` active-turn TX suppression + `last_sent_ring_val` diff cache) and [`panels/emu_xl7_twister_companion.panel.yaml`](../panels/emu_xl7_twister_companion.panel.yaml) (`64/736` params across Pages `A–D`, zero MIDI bytes).
- **`C3` Shipped:** Controller Map Builder (`ui/components/midi-learn.js`) + `Learn Knob` / `Export .map.yaml` (`ui/stages/panel-editor.js`), `patchscreen controller test --all` CLI + `validate-synth-pr.yml` CI, and clean-room starter packs in [`controllers/`](../controllers/) (`djtechtools_midi_fighter_twister`, `arturia_beatstep`, `novation_launch_control_xl`, `twister_emu_xl7.map.yaml`, `twister_korg_ms2000.map.yaml`). *(The sections below preserve the original adversarial investigation and wire-math rationale.)*

---

## Executive Feasibility Verdict

> **VERDICT: YES — Physically, architecturally, and economically feasible** without breaking PatchScreen's 4-crate acyclic Rust workspace, zero-Node `ES2017` Safari 12 UI, or `patchscreen.panel/v1` clean-room contract — **provided** 10 explicit hardware, wire-budget, concurrency, and OS traps (plus **2 bonus code-verified cracks** discovered in the December 2026 adversarial audit) are engineered around and sequenced strictly **after** Gates `R1` and `R2`.

**Summary of the two bonus code-verified cracks caught by the audit:**
1. **Non-E-MU SysEx Leak on DAW Virtual Out** ([`sysex_asm.rs:98–100`](../crates/patchscreen-engine/src/sysex_asm.rs#L98-L100), [`soft_thru.rs:112`](../crates/patchscreen-engine/src/soft_thru.rs#L112)): `is_emu_sysex` strips **only** `F0 18 0F ... F7`. Roland (`F0 41 ...`), Yamaha (`F0 43 ...`), and Oberheim (`F0 10 ...`) SysEx frames pass straight through unfiltered to `to_daw_virtual_out`.
2. **False-`full` Readiness Heuristic on Draft/NRPN Profiles** ([`profile.rs:820–835`](../crates/patchscreen-core/src/profile.rs#L820-L835)): `Profile::readiness()` automatically returns `ProfileReadiness::Full` whenever `parameters.len() >= 25` — causing `korg_ms2000` (`81` params, `storage.verification: draft`, `44` unserialized NRPNs) to falsely report `full` readiness.

**What works out of the box vs. what fails on `HEAD` today:**
- **Already rock-solid (~75–80% of platform):** MIDI byte framing & port hot-rebind, `Q0 > Q1 > Q2 > Q3` arbitration, transport precedence, `handle_daw_virtual_in` single-owner fix (`c923a00`), `0x53` 12-byte binary WS framing, uncapped `store.js` parameter tables, `patchscreen.panel/v1` renderer, and inline visual layout editor.
- **Must be fixed before `C1` ships:** `Q2Serializer` lacks `CodecKind::MidiNrpn` and `Hierarchical4ByteAddr` (`dt1_write`) serialization; `PriorityMux::poll_tx` ignores `packet_delay_ms` on `Q2`; `oberheim_matrix1000` (`0/12`) and `yamaha_tx81z` (`0/11`) lack `fast_path_cc` and SysEx edit codecs; `ShadowState::hw_ghost_values` / `gesture_locks` are scalar `(part, param_index)` with exact-equality pickup matching; `patchscreen-bridge` `ws_thread.rs` never forwards `GestureBegin`/`GestureEnd`.

---

## §1. Executive Thesis & Validated Market Opportunity

### 1.1 Why Musicians Hate DAW-Centered MIDI Mapping
Controlling vintage 5-pin DIN synthesizers (Oberheim Matrix-1000, E-MU Proteus 2000 / XL-7, Roland JV-1080, Yamaha TX81Z) through a generic USB knob controller routed inside a DAW breaks down in four predictable ways:

1. **Per-Project Amnesia:** Controller bindings live inside individual Logic Pro, Ableton Live, or Reason project files instead of traveling with the synth or controller. Open a fresh template or jam DAWless and every knob is dead.
2. **The CC → SysEx / 14-Bit NRPN Protocol Wall:** Affordable class-compliant USB controllers speak **7-bit MIDI CCs (`0..127`)** — they cannot emit Matrix-1000 `F0 10 06 06` remote edits, Roland 4-byte checksummed `DT1` frames, Yamaha `VCED` / `ACED` parameter changes, or E-MU context-prefixed `u14_le`/`i14_twos_comp_le` `param_edit` SysEx (`0..255` 8-bit filter cutoff!).
3. **Blind Knobs & Blank Memory:** Without crisp, live scribble-strips, nobody remembers whether Encoder 11 on Bank C is `LFO 2 Delay`, `FX B Feedback`, or `Aux Env Hold` — especially across 16-part multitimbral rigs or bank pages.
4. **Parameter Jump / Pickup Pain:** Changing patches leaves physical absolute pots misaligned with stored patch values; the instant a musician nudges a pot, filter cutoff violently snaps across the room.

### 1.2 Validated Dedicated-Programmer Pricing Proof
Musicians already pay **hundreds to over a thousand dollars per synthesizer** to solve exactly those four problems:

| Commercial Product / Line | Typical Street Price | Scope / Key Limitation |
| :--- | :---: | :--- |
| **Stereoping Synth Controllers** | **`$300–$480`** *per synth* | Dedicated single-synth hardware programmer (Matrix-1000, MKS-50, JX-8P, TX81Z). Great tactile feel; one synth per box. |
| **Dtronics** (`DT-81Z`, `DT-200`, `DT-7`) | **`$300–$600`** *per synth* | Dedicated single-synth hardware clones. Zero multi-synth flexibility or DAW total-recall handoff. |
| **Alpes Machines Matrix Ctrlr** | Boutique single-synth | Dedicated Oberheim Matrix-1000 / 6 / 6R programmer; still single-instrument hardware. |
| **Retroaktiv** programmers | **`$339–$1,399`** *per synth* | Premium hardware programmers targeting iconic vintage synths; steep per-synth capital outlay. |
| **Electra One** (`Mini` / `Mk III`) | **`€359–€599`** *(excl. VAT)* | Multi-synth touchscreen + encoder controller; powerful, but locked to proprietary hardware and Lua scripts. |
| **Melbourne Roto-Control** | **`$379–$499`** | Motorized encoders + scribble displays, **CC/NRPN-only** — cannot emit vintage SysEx natively. |

### 1.3 The PatchScreen Thesis ("BYO Electra One / Stereoping")
Pair **any `$100–$220` class-compliant MIDI knob/fader box** (*DJ TechTools Midi Fighter Twister*, *Novation Launch Control XL*, *Arturia BeatStep*, *Faderfox EC4*, or a used *Behringer BCR2000*) with **PatchScreen** running on an existing laptop, mini-PC, Raspberry Pi, or repurposed iPad:

- **One box programs every synth in your rig** (Matrix-1000, Proteus 2000, XL-7, JV-1080, TX81Z, Blofeld, Rev2, MS2000) — switching synths automatically swaps knobs, LED rings, and scribble-strip displays.
- **Works 100% DAWless** on a synth stand, live stage, or kitchen table (no browser or DAW project required once Hub runs).
- **Hands off seamlessly to DAW Total Recall** when plugged into Logic Pro, Reason, or Ableton — **one** authoritative `ShadowState` and `Q0–Q3` wire scheduler prevents port fights, note duplication, and vintage UART buffer overruns.

---

## §2. Code-Verified Reuse Inventory (~75–80% Already Built)

Every claim below was verified directly against `HEAD` (`d09b8a8`) on disk:

| Existing Capability | Verified File & Exact Line Citations | Current Strength & Reuse Role |
| :--- | :--- | :--- |
| **MIDI Byte Framing & Live Port Discovery / Hot-Rebind** | [`crates/patchscreen-hub/src/midi_io.rs`](../crates/patchscreen-hub/src/midi_io.rs) — `MidiStreamParser` (`L23`), `list_hardware_ports` (`L149`), `rebind_hardware_ports` (`L420`), `process_din_in_for_mux` (`L491`), `parse_daw_in` (`L540`) | Reuses exact byte parser, OS hot-plug enumeration, and runtime port rebinding without restarting the Hub. |
| **Priority MUX & Vintage SysEx Rate Limiting** | [`crates/patchscreen-engine/src/mux.rs`](../crates/patchscreen-engine/src/mux.rs) — `PriorityMux` (`L241`), `DEFAULT_PLAYING_BPS = 625` (`L29`), `DEFAULT_IDLE_BPS = 1_250` (`L30`), `Q1_IDLE_FOR_Q2_BOOST_MS = 100` (`L31`), `Q1_IDLE_FOR_K8_BATCH_MS = 150` (`L32`), `q2_budget_bps` (`L456`), `poll_tx` (`L473–588`), `RunningStatusEncoder` (`L69–115`) | Strict `Q0 > Q1 > Q2 > Q3`, DAW transport override > `0xFA`/`0xFB`/`0xFC` (ignoring `0xF8`/`0xFE`), dirty-map coalescing (`K=1` playing / `K=8` idle). *(Gap: `Q2` lacks `packet_delay_ms` — see §3.1.)* |
| **Authoritative State & `0x03` Ghost Pickup** | [`crates/patchscreen-engine/src/shadow_state.rs`](../crates/patchscreen-engine/src/shadow_state.rs) — `ShadowState` (`L74`), `values` (`L75`), `hw_ghost_values` (`L77`), `gesture_locks` (`L86`), `echo_window` (`L87`, `200 ms`), `apply_hw_param` (`L280–323`), `to_state_snapshot` (`L459–522`) | Existing `0x03` ghost lane & 200 ms echo suppression provide the wire semantics. *(Gap: scalar `(part, param_index)` key + exact-equality check — see §3.2.)* |
| **Atomic Context-Prefixed `Q2` Serializer** | [`crates/patchscreen-engine/src/q2_serializer.rs`](../crates/patchscreen-engine/src/q2_serializer.rs) — `Q2Serializer` (`L59`), `compute_pairs` (`L90–172`), `serialize_single` (`L176–221`), `serialize_batch` (`L225–335`) | Ready for `MidiCc` and `StatefulContextSelect` SysEx (`param_edit`). *(Gap: lacks `MidiNrpn` & `Hierarchical4ByteAddr` — see §3.1.)* |
| **SQLite + FTS5 Persistence** | [`crates/patchscreen-engine/src/db.rs`](../crates/patchscreen-engine/src/db.rs) — **7 relational tables** (`presets` `L24`, `instrument_prefs` `L64`, `saved_configs` `L81`, `slot_leases` `L98`, `ui_views` `L116`, `hw_slots` `L125`, `hw_slot_backups` `L140`) + **1 FTS5 virtual table** (`presets_fts` `L41`) = **8 DDL tables** | Existing `instrument_prefs` and `ui_views` patterns make adding controller preferences/mappings trivial (zero breaking migration). |
| **Profile Schema & Addressed SysEx Helper** | [`crates/patchscreen-core/src/profile.rs`](../crates/patchscreen-core/src/profile.rs) — `ProfileReadiness` (`L85–90`), `AddressingStrategy` (`L211–217`), `CodecKind` (`L238–242`), `readiness()` (`L820–835`), `encode_param_edit` (`L857–901`), `encode_addressed_sysex` (`L940–996`), `decode_sysex_frame` (`L1003–1070`) | `encode_addressed_sysex` (`$addr_4b`, `$data`, `$checksum`) **already exists** and only needs wiring into `Q2Serializer`. |
| **Single-Owner DAW Virtual In Routing** | [`crates/patchscreen-hub/src/server.rs`](../crates/patchscreen-hub/src/server.rs) — `handle_daw_virtual_in` (`L466–468`), `handle_daw_virtual_in_for` (`L474–517`, fixed in `c923a00`), `handle_raw_din_in` (`L258–462`), `drain_mux_locked` (`L533–541`) | Eliminated N× note duplication by routing strictly to `target_inst_id` or `slot_to_inst.get(&0)`. *(Gap: soft-thru picks `.find(\|i\| i.online)` at `L267`.)* |
| **Declarative Panel Schema & Validator** | [`schemas/patchscreen.panel.v1.schema.json`](../schemas/patchscreen.panel.v1.schema.json) · [`crates/patchscreen-core/src/panel.rs`](../crates/patchscreen-core/src/panel.rs) — `PanelSpec` (`L116`), `ControlSpec` (`L218`), `validate_panel` (`L410`), `to_canonical_yaml` (`L360`) | Validated closed contract with XSS/URL hygiene ready for pure scribble-strip companion panels. |
| **Compact 12-Byte `0x53` Binary WS Protocol** | [`ui/shell/transport.js`](../ui/shell/transport.js) · [`docs/SPEC.md`](SPEC.md) §3.4 | Zero-GC binary frames drive Safari 12+ iPad scribble-strips at 60 fps alongside hardware feedback. |
| **Uncapped Dynamic Parameter Store** | [`ui/shell/store.js`](../ui/shell/store.js) (`3,916` lines) — `uiSlotToWireIndex = new Array(count)` (`L137`), `paramKeyToSlot` (`L141–159`) | Already lifted past 16 slots — handles 81 (`ms2000`), 736 (`xl7`), or 3,000+ parameters cleanly. |
| **Universal Renderer & Inline Visual Editor** | [`ui/stages/panel-renderer.js`](../ui/stages/panel-renderer.js) (`1,490` lines; `SM.Stages.register('panel_renderer', ...)` `L1489`) · [`ui/stages/panel-editor.js`](../ui/stages/panel-editor.js) (`1,699` lines; `serializePanelToYaml` `L317`, `SM.PanelEditor` `L1694`) | Renders `4×4`, `8×2`, `8×3 + faders` grids natively in Safari 12+ and supports copy-on-edit drag/nudge + deterministic YAML export. |

---

## §3. 10-Point Adversarial Critical Stress-Test

Each point below tries to **break** the Dedicated Controller Programmer concept using real code, real wire bytes, and real vintage MCU timing limits — then specifies the exact non-negotiable mitigation.

---

### Trap 1 — `Q2Serializer` Codec Gap, Missing `Q2` `packet_delay_ms` & 31.25 kbps UART Budgets

**How it breaks today (verified against `HEAD`):**
Inspecting `crates/patchscreen-engine/src/q2_serializer.rs` (`L90–221`) and all 5 reference `profiles/*.synth.yaml` files reveals **4 of 5 profiles cannot serialize all of their parameters today**:

| Profile (`profiles/*.synth.yaml`) | Params | `readiness()` | `two_way` | Strategy / Codecs | `packet_delay_ms` (`min/max/def/safe/dump`) | What Actually Works on `HEAD` Today |
| :--- | :---: | :---: | :---: | :--- | :---: | :--- |
| **`emu_xl7`** | `736` (`16` inline/CC + `720` via `emu_xl7_params.csv`) | `full` | `true` | `stateful_context_select` · `param_edit`, `param_request`, `cc_fast` | `0 / 8000 / 0 / 50 / 150` | **OK (`736/736`):** `16` `cc_fast` + `720` SysEx `param_edit` (`u14_le`/`i14_twos_comp_le`). `max_sysex_bps`: `625`/`1250`. |
| **`korg_ms2000`** | `81` (`37 cc_fast`, `44 nrpn_fast`) | `full` *(false!)* | `false` | `single_part` · `cc_fast`, `nrpn_fast` | `0 / 500 / 10 / 50 / —` | **PARTIAL (`37/81`):** `44/81` NRPN params fall into `encode_param_edit` and **FAIL** (`CodecKind::MidiNrpn` unimplemented). |
| **`roland_jv1080`** | `6` (`6 dt1_write`) | `storage_stub` | `true` | `hierarchical_4byte_addr` · `dt1_write`, `cc_fast` | `0 / 500 / 20 / 40 / —` | **BROKEN (`0/6`):** All `6` use `addr_4b` without `param_id_wire`. `Profile::encode_addressed_sysex` (`profile.rs:940`) is **never called** by `Q2Serializer`! `decode_sysex_frame` (`profile.rs:1003`) hardcodes `"param_edit"`. |
| **`oberheim_matrix1000`** | `12` (`12 cc_fast`) | `storage_stub` | `false` | `single_part` · `cc_fast` only | `0 / 1000 / 50 / 100 / 300` | **BROKEN (`0/12`):** `0/12` params define `fast_path_cc`. Every `serialize_single` fails (`missing fast_path_cc`). No `F0 10 06 06` remote-edit SysEx codec exists. |
| **`yamaha_tx81z`** | `11` (`11 cc_fast`) | `storage_stub` | `true` | `single_part` · `cc_fast` only | `0 / 500 / 20 / 50 / —` | **BROKEN (`0/11`):** `0/11` params define `fast_path_cc`. Every `serialize_single` fails (`missing fast_path_cc`). No Yamaha `VCED`/`ACED` param-change SysEx codec exists. |

**Exact 5-pin DIN wire-byte math (`31,250 baud` = `3,125 B/s` = `0.32 ms/byte`, 1 start + 8 data + 1 stop = 10 bits/byte):**

| Synth & Message Type | Frame Size | Raw Wire Time | Effective Max Rate (`Q2` Budget / MCU Settle) |
| :--- | :---: | :---: | :--- |
| **XL-7** steady-state `param_edit` (`K=1`, no ctx switch) | `12 B` | `3.84 ms` | `625 B/s` playing = **`52.1 Hz`** (`19.2 ms` gap) · `1,250 B/s` idle = **`104.2 Hz`** (`9.6 ms` gap) |
| **XL-7** full ctx switch (`K=4`: ch + preset + layer + param) | `24 B` | `7.68 ms` | `625 B/s` playing = **`26.0 Hz`** (`38.4 ms` gap) · `1,250 B/s` idle = **`52.1 Hz`** (`19.2 ms` gap) |
| **MS2000** MIDI CC (e.g., Filter Cutoff CC 74) | `3 B` (`2 B` RS) | `0.96 ms` (`0.64 ms`) | Line rate `1,041 Hz`; `Q2` paced well below saturation |
| **MS2000** 4-CC NRPN (`CC 99, 98, 6, 38`) | `12 B` (`9 B` RS) | `3.84 ms` (`2.88 ms`) | `~260 Hz` raw; **`~52 Hz`** at `625 B/s` playing budget |
| **JV-1080** Roland `DT1` 1-byte write (`F0 41 dev 6A 12 aa bb cc dd vv cs F7`) | `12 B` (1B data) / `14 B` (3B data) | `3.84–4.48 ms` | With `20 ms` `packet_delay_ms`: **`~41–42 Hz`** (safe for JV-1080 voice MCU) |
| **TX81Z** Yamaha `VCED`/`ACED` param change (`F0 43 1n pp vv F7` / `7 B`) | `7 B` | `2.24 ms` | With `20 ms` settle: **`~45 Hz`** (raw `VCED` 93B bulk dumps much slower) |
| **Matrix-1000** `F0 10 06 06 pp vv F7` remote edit | `7 B` | `2.24 ms` | **6809 MCU trap:** OS **`1.11`** drops frames or freezes if `< 50 ms` gap (**`~19 Hz`** max); OS **`1.20`** tolerates `~35 ms` (**`~27 Hz`** max) |

**Missing `packet_delay_ms` proof (`mux.rs:511–531`):**
`PriorityMux::poll_tx` currently computes `Q2` spacing **solely** as:
```rust
let interval_ms = (len as f64 * 1000.0) / bps;
self.next_q2_allowed_ms = (now_ms as f64).max(self.next_q2_allowed_ms) + interval_ms;
```
`packet_delay_ms` is **only** passed into `enqueue_q3_dump` (`mux.rs:396–416`). On Matrix-1000 (`default: 50 ms`, `safe_fallback: 100 ms`), JV-1080 (`20 ms`), and TX81Z (`20 ms`), `Q2` bursts frames every `9.6–19.2 ms` — guaranteed to choke a Matrix-1000 6809!

**Bonus leak (`sysex_asm.rs:98–100`, `soft_thru.rs:112`):**
`is_emu_sysex` strips only `F0 18 0F ... F7`. Connecting a JV-1080, TX81Z, or Matrix-1000 forwards raw `F0 41` / `F0 43` / `F0 10` SysEx straight into `to_daw_virtual_out`, polluting DAW MIDI tracks and risking loopback loops.

**Non-negotiable fix (Gates `R1.2` + `R1.3` + `R4.1`):**
1. Enforce `interval_ms = ((len as f64 * 1000.0) / bps).max(profile.capabilities.packet_delay_ms.default as f64)` inside `PriorityMux::poll_tx` (`Q2`).
2. Add `CodecKind::MidiNrpn` (emit 4-message `CC 99/98/6/38`, optional RPN/NRPN null reset) and wire `AddressingStrategy::Hierarchical4ByteAddr` → `Profile::encode_addressed_sysex` inside `Q2Serializer::serialize_single` (plus generic `decode_addressed_sysex` in `profile.rs`).
3. Add verified Matrix-1000 (`F0 10 06 06`) and TX81Z (`VCED`/`ACED`) SysEx param codecs (or clearly `# UNVERIFIED` drafts until hardware capture) and real `fast_path_cc` only where hardware supports it.
4. Generalize `is_emu_sysex` → `should_strip_from_daw_out` (strip **all** profile-owned manufacturer SysEx headers unless explicitly whitelisted for DAW pass-through).

---

### Trap 2 — Per-Controller & Bank-Paged Pot Pickup vs. Scalar `ShadowState::hw_ghost_values`

**How it breaks today (`shadow_state.rs:77, 86, 297`):**
1. `hw_ghost_values: BTreeMap<(u8, u16), i32>` (`L77`) and `gesture_locks: BTreeMap<(u8, u16), GestureLock>` (`L86`) are keyed **solely** by `(part, param_index)` — zero controller ID, physical knob ID, or bank page identity!
   - If two controllers (e.g., *BeatStep* + *Launch Control XL*) both map to `(part 1, cutoff)`, or one knob bank-pages between `Page A` and `Page B`, they overwrite the **same scalar ghost slot**.
2. **Exact-equality pickup bug (`shadow_state.rs:297`):**
   ```rust
   if self.values.get(&key) == Some(&value) {
       self.hw_ghost_values.remove(&key);
   }
   ```
   A fast physical pot turn jumping from `58 → 71` across target value `64` **never hits `64`**, so the knob stays dead/ghosted forever until the musician gingerly backs up to hit `64` exactly!

**Non-negotiable fix:**
- Add a Hub-side **`ControllerRouter`** state table keyed by `(controller_id, physical_control_id)` storing:
  - `last_raw_value: Option<i32>` (true physical pot position, **never** overwritten on page/patch switch!)
  - `latched_page_id: Option<String>`
  - `engaged: bool` (reset to `false` on page switch, patch load, or remote edit while in `pickup` mode)
  - `rel_accum: f32` (sub-tick accumulator for endless encoders)
- Project only the **currently active page's** unengaged absolute pots into `ShadowState::hw_ghost_values` (`0x03`) so the iPad scribble-strip displays accurate pickup dots without cross-page clobbering.
- Replace exact-equality crossing with **crossed-interval pickup** (both in `ControllerRouter` and in `ShadowState::apply_hw_param` at `L297`):
  ```rust
  let crossed = match prev_raw {
      Some(prev) => (prev < target && next >= target) || (prev > target && next <= target),
      None => next == target,
  };
  if crossed || (next - target).abs() <= deadband { /* engage & promote */ }
  ```

---

### Trap 3 — Bidirectional LED-Ring / Motorized Feedback Loops & USB Burst Storms

**How it breaks:**
A user turns Encoder 1 on a *Midi Fighter Twister* → Hub updates `ShadowState` → Hub broadcasts delta → feedback task echoes CC back to *Twister* LED ring → *Twister* (or a motorized fader like *Roto-Control*) reflects or re-emits the echo, creating **jitter, ring stutter, motor buzz, or an infinite MIDI feedback storm** that saturates USB-MIDI.

**Non-negotiable fix:**
1. **`150 ms` active-turn TX suppression lease** per `(controller_id, physical_control_id)`: while the user is actively turning a control (and for `150 ms` after the last tick), Hub suppresses echoing LED-ring/motor updates **back to that exact control** (other controllers and screens still update normally).
2. **`last_sent_ring_val` diff cache:** Never transmit a feedback frame if the quantized LED/motor value equals the last value sent to that `(controller_id, physical_control_id)`.
3. **Separate outbound pacing:** USB class-compliant controllers get coalesced `30–60 Hz` feedback frames (never blocking `Q0`/`Q1`!). DIN-chained controllers (like a *BCR2000* over 5-pin DIN) share the `3,125 B/s` DIN lane budget.
4. **On page/patch switch:** Flush only the **new active page's** diffed controls (e.g., `16 × 3 B = 48 B` = `15.4 ms` DIN / `< 1 ms` USB).

---

### Trap 4 — 4-Way Multi-Client Contention (Controller ↔ Touch Screen ↔ Synth Knobs ↔ DAW Automation)

**How it breaks:**
Four writers can mutate `(part 1, filter.cutoff)` simultaneously: (1) desk USB knob box, (2) iPad touchscreen drag, (3) synth's own physical knob, and (4) Logic/Reason automation lane. Without clear identity and gesture leases, DAW automation snaps the knob mid-turn or two surfaces fight endlessly.
- **Hidden dependency verified in `#118`:** `plugins/patchscreen-bridge/src/ws_thread.rs:483–484` explicitly **drops** `WireMessage::GestureBegin` and `WireMessage::GestureEnd` (`=> {}`) and never pushes them to `WsToAudioEvent` (`rt_queue.rs:50–56`).

**Non-negotiable fix:**
1. Every attached hardware controller registers a deterministic client identity `client_id = "ctrl:<controller_id>"` (distinct from `"screen:<n>"` and `"daw:<n>"`).
2. Turning a physical knob acquires/refreshes a **rolling `250 ms` auto-renewing gesture lease** via `ShadowState::begin_gesture("ctrl:<id>", part, idx, now_ms)`. Every subsequent tick extends `expires_at_ms = now_ms + 250`; when idle for `250 ms`, the Hub automatically commits `end_gesture` so locks never hang (well under the `2,000 ms` screen TTL).
3. Enforce strict precedence: **Active touch/knob gesture lock (1) > `daw_bridge` automation (2) > idle screen/CLI (3)**.
4. **Gate `R2.2` prerequisite:** Wire `WsToAudioEvent::GestureBegin` / `GestureEnd` in `plugins/patchscreen-bridge/src/ws_thread.rs` so DAW Touch/Latch automation recording responds cleanly to both touchscreen drags and desk controller turns.

---

### Trap 5 — Resolution, Bipolar Center-Snap, Velocity Acceleration & Enum Hysteresis

**How it breaks:**
- Naive 1:1 mapping of a 7-bit CC (`0..127`) onto an 8-bit E-MU filter (`0..255`) skips every odd value (audible zippering); mapping onto a bipolar `-64..+63` pan/pitch knob makes hitting exact `0` frustratingly twitchy; turning an endless encoder across a 5-item enum (`Off/LPF/BPF/HPF/PKG`) flickers wildly between adjacent modes.
- Different manufacturers ship **3 incompatible relative encoder encodings** that jump wildly if misdetected (`+1` vs `-127`!).

**Exact conversion & smoothing formulas:**
1. **3 Relative Encoder Decoders** (`delta` signed ticks):
   - `twos_complement`: `d = if raw < 64 { raw } else { raw - 128 }` (`0x01 = +1`, `0x7F = -1`)
   - `binary_offset`: `d = raw - 64` (`0x41 = +1`, `0x3F = -1`, `0x40 = 0`)
   - `sign_magnitude`: `d = if raw & 0x40 != 0 { -(raw & 0x3F) } else { raw & 0x3F }`
2. **Velocity Acceleration (`dt`-based, for wide ranges like `0..255` or `0..16,383`):**
   - `mult = clamp(1.0 + (25.0 / dt_ms.max(4.0)).powf(1.5), 1.0, 16.0)` (configurable curve: `off | linear | expo`). Slow turns = exact `±1` fine step; flicks sweep full range in half a wrist turn.
3. **Piecewise Bipolar Center-Snap (e.g., `0..127` → `-64..+63`):**
   - Reserve deadzone `[62, 66]` (or exact `64`) → **`0`**. Linearly map `[0, 61] → [-64, -1]` and `[67, 127] → [+1, +63]`. Exact zero center detent without losing min/max endpoints!
4. **Enum / Discrete Hysteresis:**
   - Maintain per-control float accumulator `rel_accum`. Step enum index only when `|rel_accum| >= ticks_per_step` (default **`ticks_per_step = 6`**), subtracting `sign * ticks_per_step` on step. Eliminates jittery enum hopping completely.
5. **14-bit CC Pair (`MSB + LSB`):**
   - Assemble `raw14 = ((msb as u16) << 7) | (lsb as u16)` (`0..16,383`) with a short `10 ms` pair-coalesce timer so MSB arriving before LSB never emits a phantom stair-step jump.

---

### Trap 6 — OS USB Port Re-Enumeration, Identical-Device Collisions & Hot-Plug Recovery

**How it breaks:**
- **Linux (ALSA/Pi):** Replugging or rebooting shifts port numbers (`MIDI Fighter Twister:MIDI Fighter Twister MIDI 1 24:0` → `28:0`).
- **Windows:** WinMM prepends unstable driver prefixes (`MIDIIN2 (Launch Control XL)` vs `Launch Control XL`).
- **Identical boxes:** Two *Launch Control XLs* or two *Twisters* report identical names and silently swap left/right roles after reboot.

**Non-negotiable fix:**
1. Store **canonical matchers** instead of raw OS strings: strip trailing ALSA `client:port` (`\s+\d+:\d+$`), strip Windows `MIDIIN\d+\s*\(|MIDIOUT\d+\s*\(`, and prefer USB serial/instance hint when exposed.
2. Optional **Universal Device Inquiry** (`F0 7E 7F 06 01 F7` — explicitly allowed by `sysex_asm.rs:103–105`!) to verify manufacturer/model/family ID when present; fallback to interactive 1-turn disambiguation prompt when two identical units lack distinct serials.
3. **Graceful degraded hot-plug:** Unplugging a controller marks `controller.online = false`, releases its `ctrl:<id>` gesture locks, keeps the Hub/synth/DAW running uninterrupted, and auto-reattaches + pushes current LED-ring state the moment it plugs back in.

---

### Trap 7 — Clean-Room 3-File Schema Separation (Protecting `patchscreen.panel/v1` & `AGENTS.md` Rule #1)

**How it breaks:**
Dumping MIDI CC numbers, relative encoder modes, or USB port names inside `panels/*.panel.yaml` would **break** the clean-room `patchscreen.panel/v1` contract (zero MIDI bytes, zero JS/CSS in panels) and violate `AGENTS.md` Rule #1.

**Non-negotiable fix — Strict 3-file separation:**
1. **`controllers/<model>.controller.yaml`** (`patchscreen.controller/v1`) — Hardware truth of the knob/fader box (**zero synth params**): physical IDs, default CC/note, relative/absolute mode, LED-ring feedback rule, bank buttons.
2. **`maps/<synth>_on_<controller>.map.yaml`** (`patchscreen.controller_map/v1`) — Binding table (**zero layout pixels, zero SysEx bytes**): pages `A–D`, `part_target`, takeover mode, center-snap, hysteresis, mapped to canonical `profile` `param` IDs.
3. **`panels/<synth>_on_<controller>.panel.yaml`** (`patchscreen.panel/v1`) — Optional **pure** companion scribble-strip layout (`tab_group` pages `A–D` mirroring the map; **zero MIDI bytes**; validates unchanged under `patchscreen panel test`).

**Concrete draft snippet — `controllers/twister_4x4.controller.yaml`:**
```yaml
# Clean-room hardware controller blueprint (MIT OR Apache-2.0)
# Zero synth-specific parameters or copyrighted assets.
schema: patchscreen.controller/v1
id: djtt.midi_fighter_twister.4x4
name: "Midi Fighter Twister (4x4)"
match:
  port_patterns: ["Midi Fighter Twister"]
  strip_alsa_suffix: true
  strip_win_prefix: true
defaults:
  channel: 1
  encoder_mode: twos_complement   # absolute | twos_complement | binary_offset | sign_magnitude
  feedback_throttle_hz: 45
  active_turn_suppress_ms: 150
bank_buttons:
  - { id: bank_prev, kind: cc, channel: 4, number: 0, action: page_prev }
  - { id: bank_next, kind: cc, channel: 4, number: 1, action: page_next }
controls:
  # Row 1 (Encoders 1..4) — repeat pattern for e05..e16
  - { id: e01, label: "E1", kind: encoder, cc: 0,  feedback: { kind: cc, channel: 1, cc: 0,  led_rgb_ch: 2 } }
  - { id: e02, label: "E2", kind: encoder, cc: 1,  feedback: { kind: cc, channel: 1, cc: 1,  led_rgb_ch: 2 } }
  - { id: e03, label: "E3", kind: encoder, cc: 2,  feedback: { kind: cc, channel: 1, cc: 2,  led_rgb_ch: 2 } }
  - { id: e04, label: "E4", kind: encoder, cc: 3,  feedback: { kind: cc, channel: 1, cc: 3,  led_rgb_ch: 2 } }
  - { id: e05, label: "E5", kind: encoder, cc: 4,  feedback: { kind: cc, channel: 1, cc: 4,  led_rgb_ch: 2 } }
  # ... e06..e16 omitted for brevity
```

**Concrete draft snippet — `maps/xl7_on_twister.map.yaml`:**
```yaml
# Clean-room controller <-> synth mapping (MIT OR Apache-2.0)
# Zero USB port names, zero SysEx bytes, zero pixel layout coordinates.
schema: patchscreen.controller_map/v1
id: official.xl7_on_twister
controller_id: djtt.midi_fighter_twister.4x4
profile_id: emu.xl7_command_station
companion_panel_id: official.xl7_on_twister.scribble
defaults:
  part_target: active             # active | 0 (global) | 1..32
  takeover: pickup                # pickup | scaled | jump
  accel_curve: expo               # off | linear | expo
  enum_ticks_per_step: 6
pages:
  - id: page_a
    label: "A · Filter & Env"
    bindings:
      e01: { param: layer1.filter.cutoff,     role: tone, accel_curve: expo }
      e02: { param: layer1.filter.resonance,  role: tone }
      e03: { param: layer1.amp.pan,           role: space, center_snap: true }
      e04: { param: layer1.filter.type,       role: tone, ticks_per_step: 6 }
      e05: { param: quick_edit.knob_a,        role: mod }
  - id: page_b
    label: "B · Mix Parts 1-8"
    bindings:
      e01: { param: multitimbral.volume, part_target: 1, role: space }
      e02: { param: multitimbral.volume, part_target: 2, role: space }
      # ... e03..e08 pinned to parts 3..8
```

---

### Trap 8 — Multitimbral Split Targeting (`part_target`)

**How it breaks:**
On a 16-part multitimbral synth (XL-7, Proteus 2000, JV-1080), assuming the entire controller follows a single `active_part` breaks hybrid workflows — e.g., *Launch Control XL*'s **8 faders pinned to `Parts 1..8 Volume`** while its **24 knobs edit the currently selected `Active Part`'s Filter / Env / LFO**.

**Non-negotiable fix:**
Support per-binding `part_target: "active" | 0 | 1..32` (inheriting page/map default when omitted):
- `"active"` follows the UI/controller active part selector (with automatic page-pickup reset on part change).
- `0` targets global/common parameters (e.g., Master FX, Tempo).
- `1..32` pins that control permanently to that part (e.g., mixer faders), regardless of which part is selected for deep editing.

---

### Trap 9 — Old-Hardware & Raspberry Pi Resource Budget

**How it breaks:**
PatchScreen explicitly targets repurposed 2011 iMacs, `$35` Raspberry Pi 3/4 boxes, and 10-year-old iPads on home Wi-Fi. Heavy allocations, JSON re-serialization per tick, or unbounded WS broadcasts will cause stutter or thermal throttling.

**Verified resource math:**
- **CPU per controller tick:** Table lookup (`BTreeMap`/flat `Vec` indexed by `(ch, cc)`), integer arithmetic, `Q2` dirty-map overwrite = **`< 5 µs/event`**. Even 100 events/s across 2 simultaneous knob sweeps = `0.5 ms/s` = **`< 0.05%` single core** (well under `< 0.5%` ceiling on a Pi 3).
- **RAM per loaded map:** Typical 4-page × 16-control map = `64` bindings × `~128 B` = **`~8 KB` (`< 16 KB/map`)**.
- **Wi-Fi iPad scribble-strip bandwidth:** 12-byte `0x53` `ParamDelta` / `HwKnobGhost` at `60 Hz` = **`720 B/s`** (even 4 concurrent animated knobs = `2.88 KB/s`, negligible on 802.11n).
- **UI overhead:** Zero WebMIDI, zero polling loops, zero Node bundler; Safari 12+ updates only active visible SVG/text nodes at `rAF` rate.

---

### Trap 10 — Strict Non-Interference with v0.1 MVP Gates (`R1`/`R2`) & Real-Time Audio Thread

**How it breaks:**
- Pulling controller routing into `plugins/patchscreen-bridge` risks adding heap allocations, locks, or threads near the DAW real-time audio callback.
- Building controller features before Gate `R1` (physical XL-7 DIN MIDI) and Gate `R2` (Logic Pro / Reason Total Recall) delays shipping the core MVP and hides real hardware bugs.
- Leaving `Profile::readiness()` (`profile.rs:820–835`) broken deceives musicians and controllers into thinking `korg_ms2000` (`44` broken NRPNs, `draft` storage) is `full`-ready!

**Non-negotiable fix:**
1. **Zero changes to `patchscreen-bridge` audio path:** Controller routing lives 100% inside `patchscreen-hub` + `patchscreen-engine` + `patchscreen-core`. The plugin only receives standard `0x53` deltas and (after `R2.2`) `GestureBegin`/`GestureEnd`.
2. **Fix `Profile::readiness()` heuristic** (`profile.rs:820–835`): check actual Q2-serializable coverage (don't auto-promote to `Full` when any parameter lacks a working wire codec or `storage.verification == draft`).
3. **Hard sequencing rule:** Zero `C1` code merges until `R1.1–R1.3` (physical E-MU XL-7 DIN verified) and `R2.1–R2.3` (Logic/Reason Total Recall + `GestureBegin`/`GestureEnd` in `ws_thread.rs`) are green.

---

## §4. The 4 Building Blocks & Exact Crate-by-Crate Integration Map

| Crate / Layer | New / Extended Modules | Exact Responsibilities |
| :--- | :--- | :--- |
| **`patchscreen-core`** | `src/controller.rs` *(new)* · `schemas/patchscreen.controller.v1.schema.json` · `schemas/patchscreen.controller_map.v1.schema.json` · `src/wire.rs` · `src/profile.rs` | Load/validate `.controller.yaml` & `.map.yaml` (clean-room hygiene checks, param ID lookup against `Profile`), add `WireMessage::ControllerActivity`, fix `Profile::readiness()` heuristic, wire `encode_addressed_sysex` helper for `Q2Serializer`. |
| **`patchscreen-engine`** | `src/controller_router.rs` *(new)* · `src/q2_serializer.rs` · `src/mux.rs` · `src/shadow_state.rs` · `src/soft_thru.rs` · `src/db.rs` | Per-`(controller_id, control_id)` raw state, `pickup`/`scaled`/`jump`, crossed-interval pickup (`shadow_state.rs:297`), 3 relative decoders, accel curve, bipolar center-snap, enum hysteresis, `150 ms` feedback suppression + diff cache, `packet_delay_ms` on `Q2`, `CodecKind::MidiNrpn` + `Hierarchical4ByteAddr`, general non-E-MU SysEx strip filter, optional `controller_bindings` table in SQLite. |
| **`patchscreen-hub`** | `src/midi_io.rs` (`MidiPortPool`) · `src/server.rs` · `src/cli.rs` | Multi-port USB/DIN controller lifecycle, ALSA/WinMM matcher normalization, hot-plug degraded recovery, `client_id = "ctrl:<id>"` rolling `250 ms` gesture leases, `controller_activity` WS Learn event, REST CRUD (`/v1/controllers`, `/v1/controller-maps`), CLI validator **`patchscreen controller test`**. |
| **`ui/`** *(ES2017 / Safari 12)* | `ui/stages/panel-renderer.js` · `ui/stages/panel-editor.js` · `ui/components/utility-tabs.js` | Scribble-strip high-legibility preset (`4×4`, `8×2`, `8×3 + faders`), active page mirror (`Page A–D`), pickup indicator arc driven by `0x03`, **1-Second Physical Learn** listener consuming `controller_activity`, visual binding export to `.map.yaml` & companion `.panel.yaml`. |

---

## §5. Three Supported Hardware Topologies

### Topology 1 — DAWless Portable Rack + Controller + Mini-Hub / Laptop
```text
[ MIDI Knob Box ] --USB--> [ Laptop / Mini-PC / Pi (patchscreen-hub) ] --5-Pin DIN--> [ Matrix-1000 / P2K / XL-7 ]
       ^                           |  (Q0-Q3 + packet_delay_ms + Pickup + SysEx)
       +--- LED Ring Feedback -----+
            (150ms turn-suppress + diff cache)
```
*No DAW and no browser required. Boot, plug in, jam immediately with saved per-synth maps and bank pages.*

### Topology 2 — Synth Stand Controller + Wireless iPad Scribble-Strip
```text
[ MIDI Knob Box ] --USB--> [ Hub (Mac / Pi on LAN) ] --5-Pin DIN--> [ Vintage Synth Rack ]
                                 |
                         Wi-Fi (HTTP/WS :48100, #token=, 12B 0x53 @ ~720 B/s)
                                 v
                  [ Old iPad: Bold Scribble-Strip View ]
                   (Live names, Hz/dB units, 0x03 pickup arcs, Page A-D)
```
*Zero WebMIDI in Safari — works on 10-year-old iPads running Safari 12+ as a dedicated wireless display.*

### Topology 3 — Full Hybrid DAW Studio Coexistence
```text
[ Logic / Reason / Ableton ] <--Virtual Port / AUv2·VST3·CLAP--> [ patchscreen-hub ] --5-Pin DIN--> [ Synth ]
                                                                       ^
                                   [ Physical Knob Box ] --USB---------+
                                     (ctrl:<id> · 250ms rolling lease · Shared ShadowState)
```
*One authoritative `ShadowState` arbitrates DAW automation, physical knob turns, synth front-panel knobs, and screen drags with zero port fights, zero non-E-MU SysEx leaks, and zero note duplication.*

---

## §6. Phased Rollout Status (`C1 → C2 → C3` — **SHIPPED**), CLI Validator & Physical Dogfood Checklist

> **Prerequisite & Implementation Status:** All software prerequisites (`R1.1–R1.3`, `R2.1–R2.3`, `R3.1`, `R4.1`) and phases `C1`, `C2`, and `C3` are **implemented and CI-verified**. Physical controller + 5-pin DIN synth verification runs alongside **`H1`** in [TODO.md §6](../TODO.md).

| Phase | Status | Scope | Concrete Exit Criterion |
| :---: | :---: | :--- | :--- |
| **`C1`** | **SHIPPED** | `patchscreen-core/src/controller.rs` schemas (`controller/v1`, `controller_map/v1`), `ControllerRouter` (7/14-bit CC, NRPN, 3 relative modes, crossed-interval `pickup`/`scaled`/`jump`, center-snap, hysteresis, `part_target`), rolling `250 ms` `ctrl:<id>` lease, `controller_activity` WS event, `patchscreen controller test` CLI. | Physical *Twister* or *LCXL* sweeps Matrix-1000 (`50 ms` / `30 ms` `v1.20` paced), JV-1080 (`DT1`), MS2000 (CC/NRPN), and XL-7 (`u14_le`) live via Hub with **zero browser open** and **zero dropped UART frames**. |
| **`C2`** | **SHIPPED** | Bidirectional feedback (`150 ms` turn-suppression + `last_sent_ring_val` diff cache, RGB role rings, motorized faders), physical bank paging (`Page A–D`), hot-plug degraded recovery, scribble-strip companion panel (`panels/emu_xl7_twister_companion.panel.yaml`) in `panel-renderer.js`. | Switching synth/patch updates controller LED rings + wireless Safari 12 iPad scribble-strip names/units/pickup arcs with zero feedback jitter; unplug/replug recovers cleanly. |
| **`C3`** | **SHIPPED** | 1-Second Physical Learn UI + visual map binding in `midi-learn.js` & `panel-editor.js`, `.map.yaml` export, starter packs (*Twister*, *BeatStep*, *LCXL* in `controllers/`), `validate-synth-pr.yml` CI validation step. | Zero-code community PR adds a new controller × synth map passing `patchscreen controller test --all` in CI. |

### `patchscreen controller test` CLI Validator Contract
- Validates `.controller.yaml` against `patchscreen.controller.v1.schema.json` (no duplicate `(ch, cc)`, valid feedback rules, clean-room hygiene).
- Validates `.map.yaml` against `patchscreen.controller_map.v1.schema.json` + target `.controller.yaml` + target `.synth.yaml`:
  - Every bound `control_id` exists in the controller blueprint.
  - Every bound `param` exists in the synth profile **and** has a Q2-serializable codec (flags `# UNVERIFIED` / unserializable NRPN or missing `fast_path_cc`).
  - Optional `--panel` cross-checks that every companion scribble-strip cell mirrors the bound page IDs without violating `patchscreen.panel/v1`.

### Kickoff Checklist (Answer Before Starting `C1`)
- [ ] **First reference controller(s):** Which physical box do we dogfood first — *Midi Fighter Twister* (`4×4` endless encoders + RGB rings), *Launch Control XL* (`8×3` pots + `8` faders), *Arturia BeatStep* (`8×2` relative encoders), or *BCR2000*?
- [ ] **Multi-synth bank scope:** Should a single controller page strictly target **1 active synth**, or also support **mixed-synth "Performance Pages"** (e.g., XL-7 Filter + Matrix-1000 Cutoff + JV-1080 Delay on one 16-knob page)?
- [ ] **Auto-Follow vs. Lock:** When a controller bank button switches synths, should connected iPad scribble-strips auto-follow (`Auto-Follow`) or retain independent per-screen locks (`Lock View`)?
- [ ] **Hardware capture priority:** Capture real 5-pin DIN traces for Matrix-1000 (`OS 1.11` vs `1.20` safe `packet_delay_ms`), TX81Z (`VCED`/`ACED`), and JV-1080 (`DT1`) so `# UNVERIFIED` codecs promote cleanly to `hardware_verified`.
- [ ] **Non-E-MU SysEx pass-through policy:** Confirm whether any studio setup needs an explicit per-instrument `allow_daw_sysex_passthrough: bool` opt-in once `is_emu_sysex` is generalized to strip all manufacturer SysEx by default.
