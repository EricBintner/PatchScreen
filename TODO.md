# PatchScreen — Master Internal Engineering TODO

> **Status:** Active Execution Checklist (Reconciled against `HEAD` + Generalized Hardware & Customer Entry Point Rules)  
> **Companion Docs:** [docs/ADVERSARIAL-REVIEW.md](docs/ADVERSARIAL-REVIEW.md) · [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) · [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) · [docs/feature-roadmap-and-ux-curation.md](docs/feature-roadmap-and-ux-curation.md) · [docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) · [SYNTHS.md](SYNTHS.md)

---

## 0. Non-Negotiable Architecture Invariants (Enforce Across All PRs)

- [x] **Zero-cap wire & storage types:** Keep `0x53` binary parameter indices at `u16` (`0..65,535` params/profile), `part` at `u8` (`0` global, `1..255` parts), and `parameters[]` / `banks[]` dynamically sized from schema + runtime hardware state.
- [ ] **Ban fixed parameter/slot ceilings in UI & Engine:** Remove remaining fixed-size control assumptions (the 16-slot `new Array(16)` ceiling in `ui/shell/store.js` is now removed; hardcoded 32-macro `FIXED_MACROS` indices in `plugins/synthmod-bridge/src/params.rs` remain open).
- [ ] **Generalized Modular / Expanded Hardware Overlay Model ("More Than Default"):**
  Treat stock YAML profiles as the **base model**, overlaid at runtime (via auto-discovery SysEx inquiry *or* user checkbox in `Utility → Synths`) by modular hardware extensions—never hardcoding E-MU-only special cases:
  1. **Bank & Waveform Overlays** *(e.g., E-MU `1..4` SIMM ROMs via `0x0A/0x09`, Roland `SR-JV80` / `SRX` expansion slots, Korg/Alesis PCM & Program RAM/ROM cards, Kurzweil ROM blocks)* → dynamically append discovered/enabled `banks[]` and extend waveform/riff `enum_values` without editing the base YAML.
  2. **Parameter & Capability Overlays / Firmware Profiles** *(e.g., Yamaha `PLG150` synthesis plug-in boards adding FM/AN blocks, community firmware upgrades like Matrix-1000 `1.20` lowering `packet_delay_ms` and enabling live edits, vendor OS updates adding filter types or mod slots)* → allow additive overlay blocks and capability overrides (`packet_delay_ms`, extra `parameters[]`, extra `enum_values`).
  3. **Topology & Multi-Unit Scaling** *(e.g., `16`-part 1-port vs `32`-part dual-port `A/B` racks, multiple identical synths distinguished by `sysex_device_id` `0x00..0x7E`)* → scale parts and MIDI port bindings dynamically per configured instrument instance.
- [x] **Zero-Node Safari-12 UI & RT-Safe Bridge Isolation:** Keep core `ui/` plain `ES2017` (`jsc`-verified, zero Node build step), and keep `synthmod-bridge` free of `tokio`, `axum`, `rusqlite`, `midir`, and GPL crates (`cargo deny check` + `cargo tree` gate).

---

## 1. Active Hardening Gates (`R0 → R1 → R2 → R3 → R4`)

### Gate `R0` — Baseline Hygiene & Immediate MIDI Safety (`1–2 days`)
- [x] **Fix UI theme test drift:** Verified passing on `HEAD` (`d09b8a8`: `jsc ui/tests/smoke-jsc.js`: **`1,134` assertions, `0` failed**; `cargo test --workspace`: **`79/79` passed**) with the 3 locked visual skins (`hardware`, `metal`, `vector`) in `ui/shell/synths.js` & `tokens.css`.
- [x] **Fix `N×` DAW MIDI note duplication bug:** Updated `HubState::handle_daw_virtual_in` (and added `handle_daw_virtual_in_for`, `c923a00`, `crates/synthmod-hub/src/server.rs:466–517`) so incoming virtual-port DAW notes route strictly to the target/primary port-owning instrument (`inst_slot == 0`) instead of looping across all loaded profiles.
- [x] **Explicit profile readiness metadata:** Added `ProfileReadiness` (`full | storage_stub | draft`) and `parameter_count` on `InstrumentSummary` (`/v1/instruments`) and UI badges. *(Note: `Profile::readiness()` at `profile.rs:820–835` needs tightening so `korg_ms2000` isn't auto-marked `full` from `>=25` params while `storage.verification: draft` and `44` NRPNs remain unserialized.)*

### Gate `R1` — Real Hardware Gate: Live 5-Pin DIN + Dynamic Expansion Discovery (`3–5 days`)
- [ ] **Wire `LiveDinTransport` for `LibrarianEngine`:** Replace `&mut inst.sim` in `hw_scan_handler`, `hw_pull_handler`, `hw_write_handler`, and `hw_restore_backup_handler` (`crates/synthmod-hub/src/server.rs:1650–1860`) with a real `MidiBridge` + `SysexAssembler` single-in-flight transport whenever `!midi.mock_mode` (retaining `VirtualSynthSim` strictly for `--no-midi` / offline demo & CI).
- [ ] **Enforce `packet_delay_ms` on `Q2` live edits:** Update `PriorityMux::poll_tx()` (`crates/synthmod-engine/src/mux.rs:511–531`) — currently applies `packet_delay_ms` only on `Q3` `enqueue_q3_dump` (`L396–416`) — so `Q2` pacing respects `interval_ms = (len * 1000 / bps).max(wire_ms + pkt_delay_ms)`, protecting vintage UART buffers during rapid knob sweeps.
- [ ] **Generalize `is_emu_sysex` DAW Virtual Out strip (`sysex_asm.rs:98–100`):** Strip non-E-MU SysEx (`F0 41 ...` Roland, `F0 43 ...` Yamaha, `F0 10 ...` Oberheim) from DAW Virtual Out so multi-synth SysEx never leaks back to DAW MIDI tracks.
- [ ] **Generalized Runtime Hardware Discovery & Manual Expansion Selector:**
  - Parse hardware config responses (starting with E-MU `0x0A → 0x09` SIMM ROM discovery + standard `F0 7E <dev> 06 01/02 F7` Device Identity firmware version) into runtime `HardwareOverlay` records stored per `inst_id` in SQLite `instrument_prefs`.
  - Allow manual expansion board / firmware selection in `Utility → Synths` for 1-way MIDI setups or synths whose expansion boards cannot be queried over SysEx (e.g., older SR-JV80 / PCM card hosts without bidirectional DIN wired).
- [ ] **Proteus 2000 1U Rack full parameter parity:** Expand `profiles/emu_proteus2000.synth.yaml` from its 15-param starter list to the full 736+ parameter mapping shared via `emu_xl7_params.csv` (Port A `1..16` ready immediately; dual-port `A+B` `1..32` unlocked with `MidiPortPool` in Gate `R4`).
- [x] **Live MIDI port discovery, hot-rebind, LAN pairing API & Hub/Screen UI clarity pass:** Added `GET /v1/midi/ports`, runtime port hot-rebind on `PUT /v1/instruments/{id}/settings`, and `GET /v1/hub/pairing`, plus matching `ui/` updates (Hub vs. Screen Client role card, Pair iPad / Second Screen link, live MIDI port dropdowns, `My Rig` vs. `All Supported Synths` separation, and guided No-MIDI setup card).
- [ ] **1-click SysEx health ping (`POST /v1/instruments/{id}/ping`):** Trigger a non-destructive Device Inquiry / config ping from `Synths & MIDI` to verify bidirectional DIN cabling and catch unbuffered USB-MIDI cables.
- [ ] **Physical E-MU hardware sign-off:** Verify `0x0A/0x09` ROM discovery, `0x0C/0x0B` fast bank name scan, `K=1` live knob sweeps while playing notes/clock, RAM-only audition (`0` Flash wear), and safe Backup-Before-Write + `0A 01` unlock footer on real hardware.

### Gate `R2` — Real DAW Total-Recall Gate: Logic Pro & Reason (`4–7 days`)
- [ ] **Fix all 3 Tier 2B recall bugs (`server.rs` & `recall.rs`):**
  1. Populate `dump_blobs` from SQLite `raw_blob` storage instead of passing `BTreeMap::new()` (`server.rs:2965`).
  2. Sequence Bank/Program Change selection *after* `Q3` bulk upload finishes instead of enqueueing in `Q1` ahead of `Q3` (`recall.rs:262–274`).
  3. Emit real asynchronous `RecallProgress` and `RecallResult` from the `Q3` drain loop with working `RecallCancel`.
- [ ] **Profile-driven DAW Bridge macros & config UI:** Replace XL-7-hardcoded `FIXED_MACROS` (`plugins/synthmod-bridge/src/params.rs`) with dynamic profile-driven `automatable_priority` mapping, and add Bridge instance configuration (`inst_id`, `tier`, `allow_flash_writes`, `AutomationMapUpdate`) under `Utility → Hub & DAW`.
- [ ] **Inbound HW/Web → DAW automation write-back:** Connect `WsToAudioEvent` (`plugins/synthmod-bridge/src/lib.rs:89`) + push **`GestureBegin`/`GestureEnd` in `ws_thread.rs`** (currently never pushed!) to host parameter automation write-back.
- [ ] **Live host sandbox verification:** Test `SynthModBridge.component` inside Logic Pro `AUHostingService` (confirming `Info.auv2.plist` token read + localhost WS; resolve minor `aufx` vs `aumf` `auval` warning) and `SynthModBridge.vst3` inside Reason.
- [ ] **Remote LAN Hub config in `synthmod-bridge`:** Persist configurable `hub_url` + pairing token in `PluginChunkV1` / plugin config so a modern USB4 workstation DAW can recall patches on a standalone LAN Hub without moving MIDI cables.

### Gate `R3` — Uncapped Schema-Driven UI & 5 Essential Features (`1–2 weeks`)
- [x] **Remove 16-slot UI cap (`ui/shell/store.js`):** Controls now size dynamically from `/v1/instruments/{id}/schema` + `paramKeyToSlot` lookup so any synth—whether 12 params, 81 params (`ms2000`), 736 params (`xl7`), or 3,000+ params across expansion boards—binds cleanly without fixed slot ceilings.
- [ ] **Fix `ShadowState::hw_ghost_values` pickup crossing & `Profile::readiness()` heuristic:** Replace exact-equality `== Some(&value)` (`crates/synthmod-engine/src/shadow_state.rs:297`) with crossed-interval detection, and tighten `Profile::readiness()` (`crates/synthmod-core/src/profile.rs:820–835`) so `korg_ms2000` is not auto-labeled `full` with `44` unserialized NRPNs / `draft` storage.
- [ ] **Ship the 5 Essential UX features (under the 6 Anti-Clutter Laws):**
  - [ ] `1A` Hub-side 512-step Undo/Redo, `A | B` Compare, and safe `Init Patch`
  - [ ] `2A` Full-Bank / CR2032 Battery-Death Insurance Vault (content-addressed SHA-256 `.syx` dedup, pause-on-play)
  - [ ] `2B` Read-Only Visual Patch Diff (including unmapped byte change notice)
  - [ ] `3A` Scoped Smart Mutate (block-scoped Gaussian drift with safety blocklist)
  - [ ] `5` Collapsible 1-Tap `Q1` Audition Strip (`Note · Maj · Min · m7 · Riff` + Hold + 3-Layer Panic)

### Gate `R4` — Multi-Port / Multi-Synth Engine & Non-E-MU Deep Profiles (`Phase 3`)
- [ ] **`MidiPortPool` (multi-cable & 32-channel `A+B` support):** Support multiple simultaneous USB-MIDI ports (e.g., Proteus 2000 / XV-5080 dual `MIDI IN A+B` 32-channel operation, or XL-7 + JV-1080 + Matrix-1000 running in parallel) plus shared-cable daisy-chain `sysex_device_id` arbitration.
- [ ] **Generalize `Q2Serializer` live-edit codecs (`crates/synthmod-engine/src/q2_serializer.rs:96–102, 176–221`):** Implement **`CodecKind::MidiNrpn`** (fixes `korg_ms2000` `44/81` broken NRPNs), wire **`Profile::encode_addressed_sysex`** (fixes `roland_jv1080` `6/6` `dt1_write` params), add **Oberheim Matrix-1000 `F0 10 06 06`** (`0/12` `fast_path_cc` today) & **Yamaha TX81Z `VCED`/`ACED`** (`0/11` `fast_path_cc` today), and generalize `decode_sysex_frame` beyond `"param_edit"`.
- [ ] **Promote starter profiles from `storage_stub` → `full`:** Deepen Roland JV-1080 (+ SR-JV80 board overlays), Oberheim Matrix-1000 (`1.11` + `1.20` firmware overlay), Waldorf Blofeld, Sequential Prophet Rev2, and Yamaha TX81Z.
- [ ] **Optional External Sequencer / Network MIDI (RTP-MIDI) In selector:** Per-instrument input selector allowing a standalone Hub to merge incoming LAN workstation notes (`Network Session` / `rtpmidid`) into `Q0/Q1` alongside its local virtual DAW port.
- [ ] **Zero-dependency inline SVG QR code renderer in Settings:** Render a crisp inline SVG QR code inside the **"Pair iPad / Second Screen"** card alongside the copyable LAN pairing URL (Safari-12-safe ES2017, zero external deps).
- [ ] **Post-MVP Dedicated Controller Programmer Mode (`C1 → C2 → C3`):** Hub-side `ControllerPort` (CC/14-bit/NRPN/relative modes, pickup/takeover, bidirectional LED ring feedback, 1-sec physical Learn, portable `synthmod.controller_map/v1` files) — see [docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md).

---

## 2. Customer Entry Point & Universal Binary Packaging TODO

See [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) for full product architecture and user flows.

- [ ] **macOS Universal 2 Binary Build Script (`x86_64` + `arm64`):**
  - Add `scripts/build-universal-macos.sh` compiling both `synthmod` (`synthmod-hub`) and `synthmod-bridge` (`.clap`, `.vst3`, `.component`) for `aarch64-apple-darwin` and `x86_64-apple-darwin`, merging Mach-O binaries with `lipo -create`, and verifying with `lipo -info` + `otool -l`.
  - Pin and test the lowest practical `MACOSX_DEPLOYMENT_TARGET` (targeting old Intel Macs on `10.13`–`10.15`+) so repurposed 2012–2016 Macs can run the Hub natively.
- [ ] **Zero-Terminal Customer App Launcher (`PatchScreen.app`):**
  - Wrap `synthmod hub` + bundled `ui/` + `profiles/` into a double-clickable macOS `.app` / lightweight menu-bar helper (Open Browser Screen, Show Tablet QR / Pairing Link, Select USB-MIDI Port, Quit / Launch at Login) with zero Tauri/Electron dependency.
- [ ] **First-Run Setup & USB-MIDI Diagnostics Polish:**
  - Guided empty-state when no USB-to-MIDI interface is detected (live hot-plug refresh, IN↔OUT cable loopback/SysEx sanity ping, warning banner if SysEx responses time out on unbuffered cheap USB-MIDI cables).
- [ ] **Signed & Notarized Installer Pipeline (`.pkg` / `.dmg`) + Linux/Windows Release Matrix:**
  - Build single-click macOS `.pkg` installing `PatchScreen.app` + optional `/Library/Audio/Plug-Ins/{Components,VST3,CLAP}` bundles; add GitHub Actions cross-builds for Linux (`x86_64` + Raspberry Pi `aarch64`) and Windows (`x86_64`).

---

## 3. Public Ecosystem & Synth Onboarding Funnel TODO

- [x] Publish honest public synth matrix & request guide in [SYNTHS.md](SYNTHS.md).
- [x] Add structured GitHub Issue Forms (`.github/ISSUE_TEMPLATE/synth_request.yml` & `feature_request.yml`) capturing expansion cards/ROMs, firmware revisions, SysEx docs, and hardware beta-tester volunteers.
- [ ] Document the declarative `overlays:` / `expansions:` YAML schema extension in `docs/SPEC.md` (`v0.2`) and `docs/CONTRIBUTING_PROFILES.md` once validated in Gate `R1` so community contributors can contribute expansion-board files (e.g., `emu_rom_mo_phatt.overlay.yaml`, `roland_sr_jv80_vintage.overlay.yaml`) as cleanly as base synth profiles.

---

## 4. AI-First Hardware Panel Design System & Visual Editor (Major Upgrade)

See [docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) for the full strategy, primitive specs, `synthmod.panel/v1` Korg MS2000 blueprint example, `AGENTS.md` authoring workflow, and granular master checklist.

### Part 1 — Essential Core & Flagship AI-Authoring Wedge (`P1 → P3`)
- [x] **`P1` Hardware Control Design System & Sandbox:** Extended `tokens.css` & `knob.js`; added Safari-12-safe `controls-basic.js` (`fader`, `selector` incl. `led_cycle`, `toggle`, `button` incl. `step_key`) and `controls-display.js` (`lcd_2line`, `seven_seg`, curve/mod/FM wrappers, silkscreen framing); upgraded `ui/showcase/` into Catalog + Browser Panel Sandbox.
- [x] **`P2` `synthmod.panel/v1` Schema, Renderer & Validator:** Authored `schemas/synthmod.panel.v1.schema.json`; unlocked 16-slot UI cap (`ui/shell/store.js`); built universal `ui/stages/panel-renderer.js`; added Hub panel loader + `synthmod panel test` CLI validator; migrated E-MU XL-7 to `panels/emu_xl7.panel.yaml`.
- [x] **`P3` `AGENTS.md`, Korg MS2000 Dogfood & PR CI:** Shipped root `AGENTS.md` + `CLAUDE.md` + Tier 1 AI-noob copy prompt (`docs/BUILD-MY-SYNTH-PROMPT.md`) + `.github/ISSUE_TEMPLATE/panel_submission.yml`; dogfooded `profiles/korg_ms2000.synth.yaml` + `panels/korg_ms2000.panel.yaml`; wired `.github/workflows/validate-synth-pr.yml` PR CI and Two-Axis verification badges in `SYNTHS.md`.

### Part 2 — Inline Visual Hardware Panel Editor (`P4 → P5`, Shipped Core)
- [x] **`P4` Phase 2A — In-Place Layout Tweaker (`Edit` Mode):** Quiet `Edit Layout` button on Hardware View, copy-on-edit persistence in SQLite `ui_views` (`PUT /v1/instruments/{id}/panels/{id}` & `DELETE` reset, plus `localStorage` offline fallback), Inspector drawer, drag + iPad tactile nudge moves, section/`tab_group` manager, 50-step Undo/Redo, and deterministic `Export .panel.yaml` / `Copy YAML`.
- [x] **`P5` Phase 2B — Full Visual Faceplate Studio:** Blank/Duplicate/Import panels, palette drag-to-cell snap preview (+ 1-tap iPad add), multi-viewport (`Desktop 1440` / `iPad 1024` / `Compact 768`) + 3-skin simulator, clean-room local memory-only Reference Photo Trace Overlay, `v1.5` primitives (`wheel`, `xy_pad`, `joystick`, `patch_bay`), and PR CI GFM + ASCII layout summary (`synthmod panel test --all --markdown-summary`). *(Future nice-to-have: headless browser PR screenshot bot.)*

---

## 5. Dedicated Hardware MIDI Controller Programmer Mode (`C1 → C3`, Post-`R1`/`R2` / Gate `R4`)

See [docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) for the full 10-point adversarial stress-test, wire-math budgets, market validation, and clean-room 3-file YAML drafts.

### `C1` — Hub-Side `ControllerPort`, Translation & 1-Second Physical Learn
- [ ] Define `synthmod.controller/v1` (`.controller.yaml`: CCs, feedback rules, bank buttons) & `synthmod.controller_map/v1` (`.map.yaml`: pages `A–D` mapped to canonical profile `param` IDs + `part_target: "active" | 0 | 1..32`).
- [ ] Build headless `ControllerRouter` (`crates/synthmod-engine/src/controller_router.rs`) with per-`(controller_id, physical_control_id)` raw pot state, 7-bit/14-bit CC, NRPN, 3 relative modes (`twos_complement`, `binary_offset`, `sign_magnitude`), crossed-interval `pickup` / `scaled` / `jump` takeover, bipolar `64→0` center snap, `dt` accel (`1×..16×`), and `ticks_per_step = 6` enum accumulator.
- [ ] Assign `client_id = "ctrl:<id>"` with rolling `250 ms` gesture lease to arbitrate cleanly against screen drags, synth knobs, and DAW automation (depends on `R2.2` `GestureBegin`/`GestureEnd` in `ws_thread.rs`).
- [ ] Wire `ControllerPort` inside `MidiPortPool` with ALSA suffix / Windows `MIDIIN2` normalization, optional `F0 7E 7F 06 01 F7` Device Inquiry matching, graceful unplug recovery, and `controller_activity` WS event for 1-second physical Learn.

### `C2` — Bidirectional Feedback, Bank Paging & Scribble-Strip Companion Panels
- [ ] Echo `ShadowState` diffs back to controller MIDI Out (LED rings, RGB role color, motorized faders) with `150 ms` active-turn TX suppression lease and `last_sent_ring_val` diff cache.
- [ ] Ship pure `synthmod.panel/v1` companion starter grids (`4×4` Twister, `8×2` BeatStep, `8×3 + 8` Launch Control XL) with `tab_group` pages `A–D` and bold scribble-strip units (`Hz`, `dB`, enum names) — **zero MIDI bytes in `.panel.yaml`**.

### `C3` — Visual Binding, Validator CLI & Community Map Packs
- [ ] Add 1-second Learn-to-cell binding inside `ui/stages/panel-editor.js` + deterministic `.map.yaml` export.
- [ ] Add `synthmod controller test` CLI validator & PR CI hygiene check for `.controller.yaml` and `.map.yaml`.
- [ ] Curate shareable community controller × synth packs (Twister, BeatStep, Launch Control XL, BCR2000) and optional multi-synth performance pages.
