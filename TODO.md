# PatchScreen — Master Internal Engineering TODO

> **Status:** Active Execution Checklist (Reconciled Dec 25 against Wave 1+2 Hardening, 736-Param Proteus 2000, DAW Bridge `R2.1/R2.2`, 5-Essentials UX, & `Q1 → Q8` Execution Queue)  
> **Companion Docs:** [docs/ADVERSARIAL-REVIEW.md](docs/ADVERSARIAL-REVIEW.md) · [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) · [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) · [docs/feature-roadmap-and-ux-curation.md](docs/feature-roadmap-and-ux-curation.md) · [docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) · [SYNTHS.md](SYNTHS.md)

---

## 0. Non-Negotiable Architecture Invariants (Enforce Across All PRs)

- [x] **Zero-cap wire & storage types:** Keep `0x53` binary parameter indices at `u16` (`0..65,535` params/profile), `part` at `u8` (`0` global, `1..255` parts), and `parameters[]` / `banks[]` dynamically sized from schema + runtime hardware state.
- [x] **Ban fixed parameter/slot ceilings in UI & Engine:** Removed the 16-slot `new Array(16)` UI control ceiling (`ui/shell/store.js`), lifted the `1..16` Multi Mixer channel ceiling to dynamic `1..=partCount` (`1..32` on Proteus 2000 in `ui/stages/multi-mixer.js` & `ui/shell/store.js`), and replaced XL-7-locked `FIXED_MACROS` with profile-driven `automatable_priority` macro hydration on `Welcome` (`plugins/synthmod-bridge/`).
- [ ] **Generalized Modular / Expanded Hardware Overlay Model ("More Than Default"):**
  Treat stock YAML profiles as the **base model**, overlaid at runtime (via auto-discovery SysEx inquiry *or* user checkbox in `Utility → Synths`) by modular hardware extensions—never hardcoding E-MU-only special cases:
  1. **Bank & Waveform Overlays** *(e.g., E-MU `1..4` SIMM ROMs via `0x0A/0x09`, Roland `SR-JV80` / `SRX` expansion slots, Korg/Alesis PCM & Program RAM/ROM cards, Kurzweil ROM blocks)* → dynamically append discovered/enabled `banks[]` and extend waveform/riff `enum_values` without editing the base YAML.
  2. **Parameter & Capability Overlays / Firmware Profiles** *(e.g., Yamaha `PLG150` synthesis plug-in boards adding FM/AN blocks, community firmware upgrades like Matrix-1000 `1.20` lowering `packet_delay_ms` and enabling live edits, vendor OS updates adding filter types or mod slots)* → allow additive overlay blocks and capability overrides (`packet_delay_ms`, extra `parameters[]`, extra `enum_values`).
  3. **Topology & Multi-Unit Scaling** *(e.g., `16`-part 1-port vs `32`-part dual-port `A/B` racks, multiple identical synths distinguished by `sysex_device_id` `0x00..0x7E`)* → scale parts and MIDI port bindings dynamically per configured instrument instance.
- [x] **Zero-Node Safari-12 UI & RT-Safe Bridge Isolation:** Keep core `ui/` plain `ES2017` (`jsc`-verified, zero Node build step), and keep `synthmod-bridge` free of `tokio`, `axum`, `rusqlite`, `midir`, and GPL crates (`cargo deny check` + `cargo tree` gate).

---

## 1. Active Hardening Gates (`R0 → R1 → R2 → R3 → R4`)

### Gate `R0` — Baseline Hygiene & Immediate MIDI Safety (`COMPLETE`)
- [x] **Fix UI theme test drift:** Verified passing (`jsc ui/tests/smoke-jsc.js`: **`1,439+` assertions, `0` failed**; `cargo test --workspace`: **`103+` test runs passed**) across the 3 locked visual skins (`hardware`, `metal`, `vector`) in `ui/shell/synths.js` & `tokens.css`.
- [x] **Fix `N×` DAW MIDI note duplication bug:** Updated `HubState::handle_daw_virtual_in` (and added `handle_daw_virtual_in_for`, `c923a00`, `crates/synthmod-hub/src/server.rs`) so incoming virtual-port DAW notes route strictly to the target/primary port-owning instrument (`inst_slot == 0`) instead of looping across all loaded profiles.
- [x] **Explicit & honest profile readiness metadata:** Added `ProfileReadiness` (`full | storage_stub | draft`) and `parameter_count` on `InstrumentSummary` (`/v1/instruments`) and UI badges, and tightened `Profile::readiness()` (`crates/synthmod-core/src/profile.rs`) so `full` requires `>=25` params **plus** non-`none`, non-`draft` `storage` (`emu_xl7` & `emu_proteus2000` → `full`; `korg_ms2000` → `storage_stub`; `generic_cc_synth` → `draft`).

### Gate `R1` — Real Hardware Gate: Live 5-Pin DIN + Dynamic Expansion Discovery (`SW COMPLETE → Q1 HW SIGN-OFF`)
- [x] **Wire `LiveDinTransport` for `LibrarianEngine`:** Implemented `LiveDinTransport` (`crates/synthmod-hub/src/midi_io.rs` & `server.rs`) with stale-RX drain, timeout + `1×` retry, and non-blocking RX tap dispatch across `hw_scan_handler`, `hw_pull_handler`, `hw_write_handler`, and `hw_restore_backup_handler` whenever `!midi.is_mock_mode()` (returning `503 HARDWARE_OFFLINE` when DIN ports are unbound, and retaining `VirtualSynthSim` strictly for `--no-midi` / offline demo & CI).
- [x] **Enforce `packet_delay_ms` on `Q2` live edits:** Added `PriorityMux::set_q2_packet_delay_ms` (`crates/synthmod-engine/src/mux.rs`) enforcing `interval_ms = (len * 1000 / bps).max(wire_ms + pkt_delay_ms)` on `Q2` emissions in `poll_tx()`, and wired live `instrument_prefs.packet_delay_ms` updates in `crates/synthmod-hub/src/server.rs` (Hub startup, `PUT /v1/instruments/{id}/settings`, and `handle_recall_snapshot`).
- [x] **Generalize DAW Virtual Out SysEx strip (`sysex_asm.rs` & `soft_thru.rs`):** Added `is_sysex_frame` (preserving `is_emu_sysex` compatibility) so `SoftThruRouter::route_din_message` strips **all** multi-vendor SysEx frames (`F0 18` E-MU, `F0 41` Roland, `F0 42` Korg, `F0 43` Yamaha, `F0 10` Oberheim, `F0 7E/7F` Universal) from DAW Virtual Out.
- [ ] **Generalized Runtime Hardware Discovery & Manual Expansion Selector *(Queued in `Q3`)*:**
  - Parse hardware config responses (starting with E-MU `0x0A → 0x09` SIMM ROM discovery + standard `F0 7E <dev> 06 01/02 F7` Device Identity firmware version) into runtime `HardwareOverlay` records stored per `inst_id` in SQLite `instrument_prefs`.
  - Allow manual expansion board / firmware selection in `Setup` for 1-way MIDI setups or synths whose expansion boards cannot be queried over SysEx (e.g., older SR-JV80 / PCM card hosts without bidirectional DIN wired).
- [x] **Proteus 2000 1U Rack full 736-parameter parity:** Expanded `profiles/emu_proteus2000.synth.yaml` from 15 starter params to full **736-parameter** 1:1 parity via `emu_xl7_params.csv` (`14/14` golden + `1/1` storage golden + `SIM PASS`, 32-part `[0, 31]` dual-DIN capability, Composer ROM ID `4` defaults, and `1..32` UI Multi Mixer support; dual-cable `A+B` DIN transport queued in **`Q5`**).
- [x] **Live MIDI port discovery, hot-rebind, LAN pairing API & Hub/Screen UI clarity pass:** Added `GET /v1/midi/ports`, runtime port hot-rebind on `PUT /v1/instruments/{id}/settings`, and `GET /v1/hub/pairing`, plus matching `ui/` updates (Hub vs. Screen Client role card, Pair iPad / Second Screen link, live MIDI port dropdowns, `My Rig` vs. `All Supported Synths` separation, and guided No-MIDI setup card).
- [x] **1-click SysEx health ping (`POST /v1/instruments/{id}/ping`):** Added non-destructive Universal Device Inquiry ping endpoint (`live_din` | `mock_sim` | `no_midi_port`) and `Test MIDI Link` button (`data-sm-ping-midi`) in `Synth Settings` to verify bidirectional DIN cabling and catch unbuffered USB-MIDI cables.
- [ ] **Physical E-MU hardware sign-off *(Queued in `Q1`)*:** Verify `0x0A/0x09` ROM discovery, `0x0C/0x0B` fast bank name scan, `K=1` live knob sweeps while playing notes/clock, RAM-only audition (`0` Flash wear), and safe Backup-Before-Write + `0A 01` unlock footer on real hardware.

### Gate `R2` — Real DAW Total-Recall Gate: Logic Pro & Reason (`SW COMPLETE → Q2 HOST SIGN-OFF`)
- [x] **Fix Tier 2B recall hydration, Bank/PC sequencing & cancellation (`server.rs` & `recall.rs`):**
  1. Populated `RecallRequest.dump_blobs` from SQLite (`presets`, `hw_slots`, `hw_slot_backups`, normalized via `storage.encode_dump`).
  2. Sequenced Tier 2B cold-miss `CC 0` / `CC 32` / `Program Change` packets *after* the `0A 01` unlock footer on the `Q3` `BulkDumpJob` (`recall.rs`) instead of emitting them prematurely in `q1_messages`.
  3. Wired `ActiveRecallMeta` (`seq → q3_job_ids`) so `WireMessage::RecallCancel` stops active `Q3` dump jobs via `inst.mux.cancel_q3_dump(...)` and emits `RecallResult { status: Canceled }` + `RecallProgress { cancelable: false }`.
- [x] **Profile-driven DAW Bridge macros (`Welcome` hydration):** Added `automation_map_from_schema` ordered by `automatable_priority` in `plugins/synthmod-bridge/` so non-XL-7 synths hydrate profile-driven macro labels and ranges on `Welcome`.
- [ ] **Hub UI DAW Bridge instance configuration card *(Queued in `Q2`)*:** Surface per-Bridge instance configuration (`inst_id`, `tier`, `allow_flash_writes`, `AutomationMapUpdate`) inside `Setup`.
- [x] **Inbound HW/Web → DAW automation write-back & WS gesture framing:** Connected wait-free, zero-alloc/zero-lock `WsToAudioEvent` drain in `SynthModBridge::process()` (`set_slot_normalized_atomic` without echo loops) and pushed `WireMessage::GestureBegin` / `GestureEnd` from `ws_thread.rs`.
- [ ] **Live host sandbox & `auval` verification *(Queued in `Q2`)*:** Test `SynthModBridge.component` inside Logic Pro `AUHostingService` (confirming `Info.auv2.plist` token read + localhost/LAN WS, Touch/Latch host automation recording, and resolving the minor `aufx` vs `aumf` `auval` warning) and `SynthModBridge.vst3` inside Reason.
- [x] **Remote LAN Hub config in `synthmod-bridge`:** Persisted backward-compatible `hub_url` (default `ws://127.0.0.1:48100/v1/ws`) on Bridge `PluginChunkV1` with live reconnect on `ChunkReloaded`.

### Gate `R3` — Uncapped Schema-Driven UI & 5 Essential Features (`CORE SW COMPLETE`)
- [x] **Remove 16-slot UI cap & 16-channel Multi Mixer cap (`ui/shell/store.js`, `ui/stages/multi-mixer.js`, `ui/shell/synths.js`):** Controls size dynamically from `/v1/instruments/{id}/schema` + `paramKeyToSlot`, Multi Mixer channels scale dynamically to `1..=partCount` (`1..32` on Proteus 2000), and pre-schema `synths.js` `wireIndex`/bank IDs match `.synth.yaml` 1:1.
- [x] **Fix `ShadowState::hw_ghost_values` pickup crossing & `Profile::readiness()` heuristic:** Replaced exact-equality ghost pickup with crossed-interval detection + continuous post-pickup tracking (`crates/synthmod-engine/src/shadow_state.rs`), and tightened `Profile::readiness()` (`crates/synthmod-core/src/profile.rs`).
- [x] **Ship the 5 Essential UX features (under the 6 Anti-Clutter Laws):**
  - [x] `1A` Client-side 30-step full-context Undo/Redo, `A | B` Compare (`Copy A→B`/`B→A`, `Revert to Saved`), and safe `Init Patch` *(optional Hub-side 512-step `history.rs` queued in **`Q5`**)*
  - [x] `2A` 1-Click JSON Vault Backup download (`synthmod.backup/v1` incl. `hw_backups` & `views`) + Backup-Before-Write `hw_slot_backups` *(Hub-side 3-table SHA-256 `.syx` full-bank pull `vault.rs` queued in **`Q5`**)*
  - [x] `2B` Read-Only Visual Patch Diff (`Current vs Saved` | `A vs B` popover via `Compare Changes…` in `[A | B | ▾]`)
  - [x] `3A` Scoped Smart Mutate (`subtle` = `0.06` / `bold` = `0.18` drift with strict volume/pan/tuning/channel/bank/clock/attack/release safety blocklist + 1-step Undo)
  - [x] `5` (`S-04`) Collapsible 1-Tap MIDI-only `Q1` Audition Strip (`Note · Maj · Min · m7` + `Hold` + 3-Layer `Panic` via `POST /v1/instruments/{id}/audition`, bypassing DAW Virtual Out; zero fake WebAudio)

### Gate `R4` — Multi-Port / Multi-Synth Engine & Non-E-MU Deep Profiles (`CODECS SHIPPED → Q5 / Q6`)
- [ ] **`MidiPortPool` (multi-cable & 32-channel `A+B` support — *Queued in `Q5`*):** Support multiple simultaneous USB-MIDI ports (e.g., Proteus 2000 / XV-5080 dual `MIDI IN A+B` 32-channel operation, or XL-7 + JV-1080 + Matrix-1000 running in parallel) plus shared-cable daisy-chain `sysex_device_id` arbitration.
- [x] **`Q2Serializer` NRPN, Addressed SysEx (`dt1_write`) & Blofeld `22/22` CC live-edit support:** Implemented 7/14-bit **`CodecKind::MidiNrpn`** (+ bipolar offset-64 & `fast_path_cc` fallback, unlocking `sequential_prophet_rev2`), wired **`Profile::encode_addressed_sysex`** (`$addr_4b` `dt1_write` unlocking `roland_jv1080` `6/6` params), and added `fast_path_cc: 15/16` on `waldorf_blofeld.synth.yaml` (`22/22` CCs).
- [ ] **Remaining vintage SysEx live-edit codecs & multi-vendor RX decode *(Queued in `Q6`)*:** Add **Oberheim Matrix-1000 `F0 10 06 06`**, **Yamaha TX81Z `VCED`/`ACED`**, verified **Korg MS2000** NRPN addresses, and generalized multi-vendor `decode_sysex_frame` beyond `"param_edit"`.
- [ ] **Promote starter profiles from `storage_stub` → `full` *(Queued in `Q6`)*:** Deepen Roland JV-1080 (+ SR-JV80 board overlays), Oberheim Matrix-1000 (`1.11` + `1.20` firmware overlay), Waldorf Blofeld, Sequential Prophet Rev2, and Yamaha TX81Z.
- [ ] **Optional External Sequencer / Network MIDI (RTP-MIDI) In selector *(Queued in `Q5`)*:** Per-instrument input selector allowing a standalone Hub to merge incoming LAN workstation notes (`Network Session` / `rtpmidid`) into `Q0/Q1` alongside its local virtual DAW port.
- [x] **Zero-dependency inline SVG QR code renderer & full UI bundle hash:** Shipped pure-JS `ES2017` ISO/IEC 18004 V1–V8 ECC-L QR SVG encoder (`ui/components/qr-code.js`, independently verified via macOS CoreImage `CIDetectorTypeQRCode`) in `Setup → Pair iPad / Second Screen`, and expanded `compute_ui_bundle_hash` (`crates/synthmod-hub/src/server.rs`) across `ui/shell/`, `ui/components/`, and `ui/stages/`.
- [ ] **Post-MVP Dedicated Controller Programmer Mode (`C1 → C2 → C3` — *Queued in `Q7`*):** Hub-side `ControllerPort` (CC/14-bit/NRPN/relative modes, pickup/takeover, bidirectional LED ring feedback, 1-sec physical Learn, portable `synthmod.controller_map/v1` files) — see [docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md).

---

## 2. Customer Entry Point & Universal Binary Packaging TODO

See [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) for full product architecture and user flows.

- [x] **macOS Universal 2 Binary Build Script (`x86_64` + `arm64`):**
  - Shipped `scripts/build-universal-macos.sh` (`--check`, `--native`, and default Universal 2) compiling both `synthmod` (`synthmod-hub`) and `synthmod-bridge` (`.clap`, `.vst3`, `.component`) for `aarch64-apple-darwin` and `x86_64-apple-darwin`, merging Mach-O binaries with `lipo -create`, verifying with `lipo -info` + `otool -l`, and ad-hoc signing with `codesign --force --deep -s -` (no `--timestamp`).
  - Pinned `MACOSX_DEPLOYMENT_TARGET=10.15` so repurposed Intel Macs run the Hub and DAW Bridge natively.
- [ ] **Zero-Terminal Customer App Launcher (`PatchScreen.app` — *Queued in `Q4`*):**
  - Wrap `synthmod hub` + bundled `ui/` + `profiles/` into a double-clickable macOS `.app` / lightweight menu-bar helper (Open Browser Screen, Show Tablet QR / Pairing Link, Select USB-MIDI Port, Quit / Launch at Login) with zero Tauri/Electron dependency.
- [x] **First-Run Setup & USB-MIDI Diagnostics Polish:**
  - Shipped guided `No MIDI Interface Detected` empty-state, live OS MIDI port hot-rebind, and 1-click `Test MIDI Link` SysEx Device Inquiry health ping (`POST /v1/instruments/{id}/ping`) catching unbuffered/miswired USB-MIDI cables.
- [ ] **Signed & Notarized Installer Pipeline (`.pkg` / `.dmg`) + Linux/Windows Release Matrix *(Queued in `Q4`)*:**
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

---

## 6. Dependency-Ordered Execution Queue (`Q1 → Q8`)

All offline Wave 1+2 software hardening gates (`LiveDinTransport`, `Q2` `packet_delay_ms`, multi-vendor SysEx strip, 736-param Proteus 2000 + 32-part UI Mixer, Tier 2B SQLite `dump_blobs` + post-`Q3` Bank/PC + `RecallCancel`, Bridge `GestureBegin`/`GestureEnd` + `WsToAudioEvent` write-back + profile macros + `hub_url`, crossed-interval knob pickup, tightened `Profile::readiness()`, `Q2Serializer` `MidiNrpn` + `$addr_4b` `dt1_write`, Blofeld `22/22` CCs, 5-Essentials client UX, CoreImage-verified SVG pairing QR, full UI bundle hash, and `build-universal-macos.sh`) are **complete and green**. Execute remaining hardware-dependent and post-MVP milestones in strict dependency order:

| Queue | Milestone | Prerequisite | Scope & Exit Gate |
| :---: | :--- | :--- | :--- |
| **`Q1`** | **Physical E-MU XL-7 / Proteus 2000 5-Pin DIN Sign-Off** *(`Gate R1` Exit)* | Physical XL-7 / P2K + buffered USB-MIDI DIN interface | Connect physical XL-7 (`Multi`, `Rechannelize=Never`, `Local=Off`, `Pkt Delay=0 ms`); verify `POST /ping` inquiry, `0x0A/0x09` config read, `0x0C/0x0B` fast bank name scan, `K=1` sweeps while playing notes/clock (`≤3.84 ms` HOL, `0` dropped notes), RAM-only audition (`0` Flash wear), and Backup-Before-Write + ROM-ID-preserving (`0E 00`) `0A 01` unlock footer; promote XL-7 to `hardware_verified` × `hardware_matched`. |
| **`Q2`** | **`auval aufx/aumf` Check, Live Logic Pro (`AUHostingService`) & Reason VST3 Sign-Off + Hub Bridge Config UI** *(`Gate R2` Exit)* | macOS Logic Pro + Reason hosts (parallelizable with `Q1`) | Run `./scripts/build-universal-macos.sh`; validate `auval -strict -v aufx smbr SMod` & resolve `aufx` vs `aumf` `MusicDeviceMIDIEvent` behavior (`R2.3`); verify `Info.auv2.plist` sandboxed `~/.synthmod/hub.token` read + WS handshake in Logic Pro `AUHostingService` and `.vst3` in Reason; verify save → scramble → reopen Total Recall (Tier 1/2A/2B), Touch/Latch automation recording, and Hub UI Bridge config card (`inst_id`, `tier`, `allow_flash_writes`, `AutomationMapUpdate`). |
| **`Q3`** | **Runtime `HardwareOverlay` Discovery & `.overlay.yaml` `v0.2` Spec** *(`Gate R1/R3` Expansion)* | `Q1` live `0x0A/0x09` SysEx capture | Persist E-MU `0x0A → 0x09` SIMM ROM IDs + `F0 7E <dev> 06 02` identity into per-`inst_id` `HardwareOverlay` records in SQLite `instrument_prefs`; add manual expansion/firmware checkboxes in `Setup` (1-way synths, `SR-JV80`, Matrix-1000 `v1.20`); publish declarative `overlays:` / `*.overlay.yaml` schema in `docs/SPEC.md` (`v0.2`) & `docs/CONTRIBUTING_PROFILES.md`. |
| **`Q4`** | **`PatchScreen.app` Launcher, Signed/Notarized `.pkg` & Linux/Windows Release CI** *(`Packaging`)* | `Q1` + `Q2` sign-off | Wrap Universal 2 `synthmod hub` + `ui/` + `profiles/` into zero-Electron macOS `PatchScreen.app` (`MACOSX_DEPLOYMENT_TARGET=10.15`), Apple Developer ID codesign + notarize `.pkg`/`.dmg` (optional `/Library/Audio/Plug-Ins/{Components,VST3,CLAP}`), and add GitHub Actions cross-builds for Linux (`x86_64`, Raspberry Pi `aarch64`) + Windows (`x86_64`), unlocking the `/download` site route. |
| **`Q5`** | **`MidiPortPool` Multi-Cable 32-Ch Engine + Hub `.syx` Vault / 512-Step History + Live Mixer CC `07`/`10` Wire Emit** *(`Gate R4` Transport)* | `Q1` single-cable DIN baseline | Replace single global `MidiBridge` (`cli.rs`) with per-instrument `MidiPortPool` (dual-cable 32-ch Proteus 2000 `MIDI IN A+B`, simultaneous multi-synth DIN rigs, shared-bus `sysex_device_id` arbitration, ALSA/WinMM port normalization, optional `RTP-MIDI` input merge); wire live Multi Mixer CC `07`/`10`/Bank+PC emission, Hub-side 3-table SHA-256 `.syx` Full-Bank Vault (`vault.rs`), and optional 512-step Hub `history.rs`. |
| **`Q6`** | **Deep Non-E-MU Profiles & Vintage Live-Edit SysEx Codecs** *(`Gate R4` Profiles)* | `Q3` overlay spec + `Q5` `MidiPortPool` | Add Oberheim Matrix-1000 (`F0 10 06 06`) & Yamaha TX81Z (`VCED`/`ACED`) codecs in `Q2Serializer`, verified Korg MS2000 NRPN table, and multi-vendor `decode_sysex_frame`; expand **Roland JV-1080** (+ `SR-JV80` overlays), **Oberheim Matrix-1000** (`v1.11`/`v1.20`), **Waldorf Blofeld**, **Sequential Prophet Rev2**, and **Yamaha TX81Z** from `storage_stub` to `full` + `.panel.yaml` blueprints. |
| **`Q7`** | **`C1 → C3` Dedicated Hardware MIDI Controller Programmer Mode** *(`Post-MVP`)* | `R1.2` + `R2.2` + `R3.1` *(done)* + `Q5` `MidiPortPool` | **`C1`:** `.controller.yaml` + `.map.yaml`, `ControllerRouter` (7/14-bit CC/NRPN + 3 relative modes + pickup), `ctrl:<id>` `250 ms` gesture lease, 1-sec `controller_activity` physical Learn. **`C2`:** `150 ms`-suppressed LED-ring/motorized feedback + pure `.panel.yaml` grids (Twister/BeatStep/LCXL). **`C3`:** `panel-editor.js` Learn-to-cell binding, `synthmod controller test` CLI, community packs. |
| **`Q8`** | **`/how-to/` Interactive WebGL Wiring Tutorials** *(`site/` Phase 8)* | `site/` `/setup/` Phase 7 *(done)* + `Q4` packaging flow | Extract shared `site/src/webgl-manual/` (`1` pooled WebGL `<canvas>` over static World B SVG poster cards) and revive parked snapshot `1df01b5` into `H1`–`H7` tutorials (Legacy FireWire/iMac Standalone, USB Controller `MIDI Learn`, DAW Zero-Port-Fights, Synth Front-Panel MIDI Check, Wireless iPad, `MIDI THRU` vs Buffered Thru, `$5` Dongle Troubleshooting). |
