# PatchScreen — Master Internal Engineering TODO

> **Status:** Active Execution Checklist (Pass 3 Security Audit & Architectural Review + Follow-Up Wins COMPLETE — `165` Rust tests, `2,658` `smoke-jsc.js` assertions, `0` clippy warnings, `4/4` JSON Schemas; Remaining Queue `H1 → H2 → P1 → P2 → P3 → P4`)  
> **Companion Docs:** [docs/SECURITY-AND-ARCHITECTURE-AUDIT.md](docs/SECURITY-AND-ARCHITECTURE-AUDIT.md) · [docs/ADVERSARIAL-REVIEW.md](docs/ADVERSARIAL-REVIEW.md) · [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) · [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) · [docs/feature-roadmap-and-ux-curation.md](docs/feature-roadmap-and-ux-curation.md) · [docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) · [SYNTHS.md](SYNTHS.md)

---

## 0. Non-Negotiable Architecture Invariants (Enforce Across All PRs)

- [x] **Zero-cap wire & storage types:** Keep `0x53` binary parameter indices at `u16` (`0..65,535` params/profile), `part` at `u8` (`0` global, `1..255` parts), and `parameters[]` / `banks[]` dynamically sized from schema + runtime hardware state.
- [x] **Ban fixed parameter/slot ceilings in UI & Engine:** Removed the 16-slot `new Array(16)` UI control ceiling (`ui/shell/store.js`), lifted the `1..16` Multi Mixer channel ceiling to dynamic `1..=partCount` (`1..32` on Proteus 2000 in `ui/stages/multi-mixer.js` & `ui/shell/store.js`), and replaced XL-7-locked `FIXED_MACROS` with profile-driven `automatable_priority` macro hydration on `Welcome` (`plugins/patchscreen-bridge/`).
- [x] **Generalized Modular / Expanded Hardware Overlay Model ("More Than Default"):**
  Stock YAML profiles act as the **base model**, overlaid at runtime via declarative **`patchscreen.overlay/v1`** (`crates/patchscreen-core/src/overlay.rs`, `profiles/overlays/*.overlay.yaml`, live `GET/PUT /v1/instruments/{id}/overlays` `/schema` expansion, and `Setup → Synth Settings` checkboxes)—never hardcoding E-MU-only special cases:
  1. **Bank & Waveform Overlays** *(shipped: `emu_rom_composer.overlay.yaml`, `roland_sr_jv80_vintage.overlay.yaml`)* → dynamically append `banks[]` and extend `enum_values` + enum `range[1]` without editing the base YAML.
  2. **Parameter & Capability Overlays / Firmware Profiles** *(shipped: `oberheim_matrix1000_v120.overlay.yaml`)* → apply additive `parameters[]`, `semantic_blocks[]`, `codecs`, and `packet_delay_ms` overrides (live-updating `PriorityMux` `Q2` pacing).
  3. **Topology & Multi-Unit Scaling** *(shipped: `MidiPortPool` `Port A` `1..16` + `Port B` `17..32` + `ControllerPort` + per-instance `sysex_device_id`)* → scale parts and MIDI port bindings dynamically per configured instrument instance.
- [x] **Zero-Node Safari-12 UI & RT-Safe Bridge Isolation:** Keep core `ui/` plain `ES2017` (`jsc`-verified, zero Node build step), and keep `patchscreen-bridge` free of `tokio`, `axum`, `rusqlite`, `midir`, and GPL crates (`cargo deny check` + `cargo tree` gate).

---

## 1. Active Hardening Gates (`R0 → R1 → R2 → R3 → R4`)

### Gate `R0` — Baseline Hygiene & Immediate MIDI Safety (`COMPLETE`)
- [x] **Fix UI theme test drift:** Verified passing (`jsc ui/tests/smoke-jsc.js`: **`1,825` assertions, `0` failed**; `cargo test --workspace`: **`120+` Rust tests passed**) across the 3 locked visual skins (`hardware`, `metal`, `vector`) in `ui/shell/synths.js` & `tokens.css`.
- [x] **Fix `N×` DAW MIDI note duplication bug:** Updated `HubState::handle_daw_virtual_in` (and added `handle_daw_virtual_in_for`, `c923a00`, `crates/patchscreen-hub/src/server.rs`) so incoming virtual-port DAW notes route strictly to the target/primary port-owning instrument (`inst_slot == 0`) instead of looping across all loaded profiles.
- [x] **Explicit & honest profile readiness metadata:** Added `ProfileReadiness` (`full | storage_stub | draft`) and `parameter_count` on `InstrumentSummary` (`/v1/instruments`) and UI badges, and tightened `Profile::readiness()` (`crates/patchscreen-core/src/profile.rs`) so `full` requires `>=25` params **plus** non-`none`, non-`draft` `storage` (`emu_xl7` & `emu_proteus2000` → `full`; `korg_ms2000` → `storage_stub`; `generic_cc_synth` → `draft`).

### Gate `R1` — Real Hardware Gate: Live 5-Pin DIN + Dynamic Expansion Discovery (`SW COMPLETE → H1 HW SIGN-OFF`)
- [x] **Wire `LiveDinTransport` for `LibrarianEngine`:** Implemented `LiveDinTransport` (`crates/patchscreen-hub/src/midi_io.rs` & `server.rs`) with stale-RX drain, timeout + `1×` retry, and non-blocking RX tap dispatch across `hw_scan_handler`, `hw_pull_handler`, `hw_write_handler`, and `hw_restore_backup_handler` whenever `!midi.is_mock_mode()` (returning `503 HARDWARE_OFFLINE` when DIN ports are unbound, and retaining `VirtualSynthSim` strictly for `--no-midi` / offline demo & CI).
- [x] **Enforce `packet_delay_ms` on `Q2` live edits:** Added `PriorityMux::set_q2_packet_delay_ms` (`crates/patchscreen-engine/src/mux.rs`) enforcing `interval_ms = (len * 1000 / bps).max(wire_ms + pkt_delay_ms)` on `Q2` emissions in `poll_tx()`, and wired live `instrument_prefs.packet_delay_ms` + overlay overrides in `crates/patchscreen-hub/src/server.rs`.
- [x] **Generalize DAW Virtual Out SysEx strip (`sysex_asm.rs` & `soft_thru.rs`):** Added `is_sysex_frame` (preserving `is_emu_sysex` compatibility) so `SoftThruRouter::route_din_message` strips **all** multi-vendor SysEx frames (`F0 18` E-MU, `F0 41` Roland, `F0 42` Korg, `F0 43` Yamaha, `F0 10` Oberheim, `F0 7E/7F` Universal) from DAW Virtual Out.
- [x] **Declarative `HardwareOverlay` Engine, Live Schema Application & Manual Expansion Selector:**
  - Shipped `patchscreen.overlay/v1` (`crates/patchscreen-core/src/overlay.rs` + `Profile::apply_overlay(s)` + `discovery_match` matchers for `emu_rom_id` & `identity_version_prefix`), 3 clean-room `.overlay.yaml` packs (`emu_rom_composer`, `roland_sr_jv80_vintage`, `oberheim_matrix1000_v120`), live `GET/PUT /v1/instruments/{id}/overlays` reloading `/schema` + `schema_hash`, and `Hardware Expansions & Firmware Overlays` checkboxes in `Setup → Synth Settings`. *(Live physical `0x0A → 0x09` DIN auto-discovery check included in **`H1`**.)*
- [x] **Proteus 2000 1U Rack full 736-parameter parity & 1U faceplate:** Expanded `profiles/emu_proteus2000.synth.yaml` to **736 parameters** via `emu_xl7_params.csv` (`14/14` golden + `1/1` storage golden + `SIM PASS`, 32-part `[0, 31]` dual-DIN capability), shipped `panels/emu_proteus2000.panel.yaml` (`53/736` params), and wired `1..32` UI Multi Mixer + `MidiPortPool` `Port A+B` live `/mixer` routing.
- [x] **Live MIDI port discovery, hot-rebind, LAN pairing API & Hub/Screen UI clarity pass:** Added `GET /v1/midi/ports`, runtime port hot-rebind on `PUT /v1/instruments/{id}/settings`, and `GET /v1/hub/pairing`, plus matching `ui/` updates (Hub vs. Screen Client role card, Pair iPad / Second Screen link, live MIDI port dropdowns, `My Rig` vs. `All Supported Synths` separation, and guided No-MIDI setup card).
- [x] **1-click SysEx health ping (`POST /v1/instruments/{id}/ping`):** Added non-destructive Universal Device Inquiry ping endpoint (`live_din` | `mock_sim` | `no_midi_port`) and `Test MIDI Link` button (`data-sm-ping-midi`) in `Synth Settings` to verify bidirectional DIN cabling and catch unbuffered USB-MIDI cables.
- [ ] **Physical E-MU hardware sign-off *(Queued as `H1`)*:** Verify `0x0A/0x09` ROM discovery, `0x0C/0x0B` fast bank name scan, `K=1` live knob sweeps while playing notes/clock, RAM-only audition (`0` Flash wear), and safe Backup-Before-Write + `0A 01` unlock footer on real hardware.

### Gate `R2` — Real DAW Total-Recall Gate: Logic Pro & Reason (`SW + AUVAL COMPLETE → H2 HOST SESSION`)
- [x] **Fix Tier 2B recall hydration, Bank/PC sequencing, deferred `slot_leases` & async `Q3` progress/cancellation (`server.rs` & `recall.rs`):**
  1. Populated `RecallRequest.dump_blobs` from SQLite (`presets`, `hw_slots`, `hw_slot_backups`, encoded to per-part `slot_start + (part - 1)` with E-MU 36-byte `0x10 0x03` header & `0xF0..0xF7` frame-safe `Q3` packets).
  2. Sequenced Tier 2B cold-miss `CC 0` / `CC 32` / `Program Change` packets *after* the channel-targeted `16 B` `K=2` `01 01 <ch> 00 0A 01 <rom>` unlock footer on `BulkDumpJob` (`recall.rs`) and fixed bipolar CC `+ 64` wire offset.
  3. Wired `RecallEngine::plan_recall_deferred` (`pending_leases`) so `flush_mux_tx` emits incremental `RecallProgress` and commits `slot_leases` + `RecallResult::Ok` strictly *after* `Q3` finishes draining (discarding pending leases cleanly on `RecallCancel` without cache poisoning).
- [x] **Profile-driven DAW Bridge macros & dynamic host rescan (`Welcome` hydration):** Added `automation_map_from_schema` (including `CompiledSchema` cache for XL-7's 96 User Macros) + dynamic `clap_param_info.name` (`CLAP_PARAM_RESCAN_INFO`) in `plugins/patchscreen-bridge/`.
- [x] **Hub UI DAW Bridge instance configuration card:** Shipped `DAW Total-Recall Bridge` card (`Setup`) synced via `GET/PUT /v1/instruments/{id}/bridge-config` (`recall_tier`: `tier1|tier2a|tier2b`, `allow_flash_writes`, `hub_url`, profile-hydrated `macro_params`).
- [x] **Inbound HW/Web → DAW automation write-back & WS gesture framing:** Built zero-mutex/zero-alloc `#[repr(C)] BridgeClapInstance` (`ProcessStatus::KeepAlive`) flushing `FloatParam` values, pushing live `CLAP_EVENT_PARAM_{GESTURE_BEGIN,VALUE,GESTURE_END}` (`CLAP_EVENT_IS_LIVE`) onto `clap_process.out_events` for Logic/Reason `Touch`/`Latch` recording, and suppressing 8-block release-tail echo loops.
- [x] **Resolve `auval -strict` `aufx` vs `aumf` MIDI warning (`R2.3`):** Updated `plugins/patchscreen-bridge/Info.auv2.plist` to `aumf` + `LSMinimumSystemVersion = 10.15` (`plutil -lint` & `/usr/bin/auval -v aumf psbr PScr -strict` verified clean, build outputs isolated under gitignored `target/bridge-build`).
- [ ] **Live Logic Pro (`AUHostingService`) & Reason VST3 interactive host session sign-off *(Queued as `H2`)*:** Verify `PatchScreenBridge.component` inside Logic Pro `AUHostingService` (`Info.auv2.plist` token read + WS + Touch/Latch automation recording) and `PatchScreenBridge.vst3` inside Reason (save → scramble → reopen Total Recall).
- [x] **Remote LAN Hub config in `patchscreen-bridge`:** Persisted backward-compatible `hub_url` (default `ws://127.0.0.1:48100/v1/ws`) on Bridge `PluginChunkV1` with live reconnect on `ChunkReloaded`.

### Gate `R3` — Uncapped Schema-Driven UI & 5 Essential Features (`COMPLETE`)
- [x] **Remove 16-slot UI cap & 16-channel Multi Mixer cap (`ui/shell/store.js`, `ui/stages/multi-mixer.js`, `ui/shell/synths.js`):** Controls size dynamically from `/v1/instruments/{id}/schema` + `paramKeyToSlot`, Multi Mixer channels scale dynamically to `1..=partCount` (`1..32` on Proteus 2000 with live `POST /v1/instruments/{id}/mixer` wire emit), and pre-schema `synths.js` `wireIndex`/bank IDs match `.synth.yaml` 1:1.
- [x] **Fix `ShadowState::hw_ghost_values` pickup crossing & `Profile::readiness()` heuristic:** Replaced exact-equality ghost pickup with crossed-interval detection + continuous post-pickup tracking (`crates/patchscreen-engine/src/shadow_state.rs`), and tightened `Profile::readiness()` (`crates/patchscreen-core/src/profile.rs`).
- [x] **Ship the 5 Essential UX features (under the 6 Anti-Clutter Laws):**
  - [x] `1A` Client 30-step full-context Undo/Redo + Hub-side 512-step `HistoryEngine` (`crates/patchscreen-engine/src/history.rs`), `A | B` Compare (`Copy A→B`/`B→A`, `Revert to Saved`), and safe `Init Patch`
  - [x] `2A` Hub-side content-addressed SHA-256 `.syx` `VaultEngine` (`vault_blobs` + `vault_entries` in `db.rs` + `/v1/instruments/{id}/vault*` capture/export) + 1-Click JSON Vault Backup download (`patchscreen.backup/v1`) + Backup-Before-Write `hw_slot_backups`
  - [x] `2B` Read-Only Visual Patch Diff (`Current vs Saved` | `A vs B` popover via `Compare Changes…` in `[A | B | ▾]`)
  - [x] `3A` Scoped Smart Mutate (`subtle` = `0.06` / `bold` = `0.18` drift with strict volume/pan/tuning/channel/bank/clock/attack/release safety blocklist + 1-step Undo)
  - [x] `5` (`S-04`) Collapsible 1-Tap MIDI-only `Q1` Audition Strip (`Note · Maj · Min · m7` + `Hold` + 3-Layer `Panic` via `POST /v1/instruments/{id}/audition`, bypassing DAW Virtual Out; zero fake WebAudio)

### Gate `R4` — Multi-Port / Multi-Synth Engine, Vintage Codecs & Controller Mode (`ENGINE COMPLETE → P2 DEEP TABLES`)
- [x] **`MidiPortPool` (multi-cable & 32-channel `Port A+B` support):** Shipped `MidiPortPool` (`crates/patchscreen-hub/src/midi_io.rs`) managing per-instrument `Port A` (`Parts 1..16`), secondary `Port B` (`Parts 17..32`), dedicated bidirectional `ControllerPort` entries, ALSA `client:port` / WinMM `MIDIIN2` name normalization, and live `POST /v1/instruments/{id}/mixer` `Q1` dispatch.
- [x] **`Q2Serializer` NRPN, Addressed SysEx (`dt1_write`), Vintage Single-Param SysEx (`sedit`/`vced_edit`) & Multi-Vendor RX Decode:** Implemented 7/14-bit **`CodecKind::MidiNrpn`** (Prophet Rev2), **`Profile::encode_addressed_sysex`** (`$addr_4b` `dt1_write` Roland JV-1080), **Oberheim Matrix-1000 `sedit` (`F0 10 06 06`, `12/12` params)**, **Yamaha TX81Z `vced_edit` (`F0 43 1n 12`, `11/11` params)**, **Waldorf Blofeld `22/22` CCs**, and inbound multi-vendor `decode_live_edit_sysex` (`E-MU`, `Roland DT1`, `Matrix-1000`, `TX81Z`).
- [ ] **Promote starter profiles from `storage_stub` → `full` *(Queued as `P2`)*:** Expand full parameter dictionaries & `.panel.yaml` faceplates for Roland JV-1080, Oberheim Matrix-1000, Waldorf Blofeld, Sequential Prophet Rev2, and Yamaha TX81Z, and verify Korg MS2000's 44 NRPN numbers on hardware.
- [ ] **Optional External Sequencer / Network MIDI (`RTP-MIDI`) In selector *(Post-MVP)*:** Per-instrument input selector allowing a standalone Hub to merge incoming LAN workstation notes (`Network Session` / `rtpmidid`) into `Q0/Q1` alongside its local virtual DAW port.
- [x] **Zero-dependency inline SVG QR code renderer & full UI bundle hash:** Shipped pure-JS `ES2017` ISO/IEC 18004 V1–V8 ECC-L QR SVG encoder (`ui/components/qr-code.js`, CoreImage-verified) in `Setup → Pair iPad / Second Screen`, and deterministic recursive `compute_ui_bundle_hash` across `ui/{shell,components,stages,showcase}/`.
- [x] **Dedicated Hardware MIDI Controller Programmer Mode (`C1 → C2 → C3`):** Shipped end-to-end across `patchscreen-core`, `patchscreen-engine`, `patchscreen-hub`, `ui/`, `controllers/`, `panels/`, and PR CI (see §5 below).

---

## 2. Customer Entry Point & Universal Binary Packaging TODO

See [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) for full product architecture and user flows.

- [x] **macOS Universal 2 Binary Build Script (`x86_64` + `arm64`):**
  - Shipped `scripts/build-universal-macos.sh` (`--check`, `--native`, and default Universal 2) compiling both `patchscreen` (`patchscreen-hub`) and `patchscreen-bridge` (`.clap`, `.vst3`, `.component`) for `aarch64-apple-darwin` and `x86_64-apple-darwin`, merging Mach-O binaries with `lipo -create`, verifying with `lipo -info` + `otool -l`, and ad-hoc signing with `codesign --force --deep -s -` (no `--timestamp`).
  - Pinned `MACOSX_DEPLOYMENT_TARGET=10.15` so repurposed Intel Macs run the Hub and DAW Bridge natively.
- [x] **Zero-Terminal Customer App Launcher (`PatchScreen.app`):**
  - Shipped `scripts/build-macos-app.sh` (`--check`, `--native`, `--universal`) assembling a zero-Electron native/Universal 2 Mach-O `PatchScreen.app` (`Contents/MacOS/{PatchScreen,patchscreen}` + `Contents/Resources/{ui,profiles,panels,controllers}` + `Info.plist` `LSMinimumSystemVersion=10.15`), verified via `plutil -lint`, `lipo -info`, `otool -l`, and `codesign --verify --deep --strict`.
- [x] **First-Run Setup & USB-MIDI Diagnostics Polish:**
  - Shipped guided `No MIDI Interface Detected` empty-state, live OS MIDI port hot-rebind, and 1-click `Test MIDI Link` SysEx Device Inquiry health ping (`POST /v1/instruments/{id}/ping`) catching unbuffered/miswired USB-MIDI cables.
- [x] **Cross-OS GitHub Actions Release Build Matrix (`.github/workflows/release-builds.yml`):**
  - Shipped `workflow_dispatch` + `v*` tag release pipeline building macOS Universal 2 (`PatchScreen.app` + CLAP/VST3/AUv2), Linux (`x86_64-unknown-linux-gnu` + Raspberry Pi `aarch64-unknown-linux-gnu`), and Windows (`x86_64-pc-windows-msvc`) archives + `SHA256SUMS.txt`.
- [ ] **Free Signed & Notarized Desktop Installers (macOS `.pkg` / `.dmg` + Windows/Linux GitHub Releases) *(Queued as `P1`)*:**
  - Ship free, open-source cross-OS desktop binaries via GitHub Releases after `H1`/`H2`, and sign/notarize the free single-click macOS `.pkg`/`.dmg` (`PatchScreen.app` + optional `/Library/Audio/Plug-Ins/{Components,VST3,CLAP}`) with an Apple Developer ID certificate (`$99/yr`, shared with the iPadOS App Store companion app) + `notarytool` stapling, unlocking the live `/download` site link.

---

## 3. Public Ecosystem & Synth Onboarding Funnel TODO

- [x] Publish honest public synth matrix & request guide in [SYNTHS.md](SYNTHS.md).
- [x] Add structured GitHub Issue Forms (`.github/ISSUE_TEMPLATE/synth_request.yml` & `feature_request.yml`) capturing expansion cards/ROMs, firmware revisions, SysEx docs, and hardware beta-tester volunteers.
- [x] Document the declarative **`patchscreen.overlay/v1`** (`profiles/overlays/*.overlay.yaml`) schema extension in [docs/SPEC.md §2.9](docs/SPEC.md) (`v0.2`) and [docs/CONTRIBUTING_PROFILES.md](docs/CONTRIBUTING_PROFILES.md) so community contributors can contribute expansion-board and firmware overlay files cleanly alongside base synth profiles.

---

## 4. AI-First Hardware Panel Design System & Visual Editor (Major Upgrade)

See [docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) for the full strategy, primitive specs, `patchscreen.panel/v1` Korg MS2000 blueprint example, `AGENTS.md` authoring workflow, and granular master checklist.

### Part 1 — Essential Core & Flagship AI-Authoring Wedge (`P1 → P3`)
- [x] **`P1` Hardware Control Design System & Sandbox:** Extended `tokens.css` & `knob.js`; added Safari-12-safe `controls-basic.js` (`fader`, `selector` incl. `led_cycle`, `toggle`, `button` incl. `step_key`) and `controls-display.js` (`lcd_2line`, `seven_seg`, curve/mod/FM wrappers, silkscreen framing); upgraded `ui/showcase/` into Catalog + Browser Panel Sandbox.
- [x] **`P2` `patchscreen.panel/v1` Schema, Renderer & Validator:** Authored `schemas/patchscreen.panel.v1.schema.json`; unlocked 16-slot UI cap (`ui/shell/store.js`); built universal `ui/stages/panel-renderer.js`; added Hub panel loader + `patchscreen panel test` CLI validator; migrated E-MU XL-7 to `panels/emu_xl7.panel.yaml`.
- [x] **`P3` `AGENTS.md`, Korg MS2000 Dogfood & PR CI:** Shipped root `AGENTS.md` + `CLAUDE.md` + Tier 1 AI-noob copy prompt (`docs/BUILD-MY-SYNTH-PROMPT.md`) + `.github/ISSUE_TEMPLATE/panel_submission.yml`; dogfooded `profiles/korg_ms2000.synth.yaml` + `panels/korg_ms2000.panel.yaml`; wired `.github/workflows/validate-synth-pr.yml` PR CI and Two-Axis verification badges in `SYNTHS.md`.

### Part 2 — Inline Visual Hardware Panel Editor (`P4 → P5`, Shipped Core)
- [x] **`P4` Phase 2A — In-Place Layout Tweaker (`Edit` Mode):** Quiet `Edit Layout` button on Hardware View, copy-on-edit persistence in SQLite `ui_views` (`PUT /v1/instruments/{id}/panels/{id}` & `DELETE` reset, plus `localStorage` offline fallback), Inspector drawer, drag + iPad tactile nudge moves, section/`tab_group` manager, 50-step Undo/Redo, and deterministic `Export .panel.yaml` / `Copy YAML`.
- [x] **`P5` Phase 2B — Full Visual Faceplate Studio:** Blank/Duplicate/Import panels, palette drag-to-cell snap preview (+ 1-tap iPad add), multi-viewport (`Desktop 1440` / `iPad 1024` / `Compact 768`) + 3-skin simulator, clean-room local memory-only Reference Photo Trace Overlay, `v1.5` primitives (`wheel`, `xy_pad`, `joystick`, `patch_bay`), and PR CI GFM + ASCII layout summary (`patchscreen panel test --all --markdown-summary`). *(Future nice-to-have: headless browser PR screenshot bot.)*

---

## 5. Dedicated Hardware MIDI Controller Programmer Mode (`C1 → C3`, Shipped Core)

See [docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) for the full 10-point adversarial stress-test, wire-math budgets, market validation, and 3-file YAML contracts.

### `C1` — Hub-Side `ControllerPort`, Translation & 1-Second Physical Learn
- [x] Defined `patchscreen.controller/v1` (`.controller.yaml`) & `patchscreen.controller_map/v1` (`.map.yaml`) in `crates/patchscreen-core/src/controller.rs` + Draft 2020-12 JSON Schemas (`schemas/patchscreen.controller*.v1.schema.json`).
- [x] Built headless `ControllerRouter` (`crates/patchscreen-engine/src/controller_router.rs`) with per-`(controller_id, control_id)` raw pot state, 7-bit/14-bit CC, NRPN, 3 relative modes (`RelTwosComplement`, `RelBinaryOffset`, `RelSignMagnitude`), crossed-interval `Pickup` (`0x03` ghost projection) / `Scaled` / `Jump` takeover, bipolar `64→0` center snap, `dt_ms` accel (`1×..8×`), and `ticks_per_step = 6` enum accumulator.
- [x] Assigned `client_id = "ctrl:<id>"` with rolling `250 ms` gesture lease arbitrating cleanly against screen drags, synth knobs, and DAW Bridge `GestureBegin`/`GestureEnd`.
- [x] Wired `ControllerPort` inside `MidiPortPool` with ALSA `client:port` / WinMM `MIDIIN2` normalization, live Hub `ControllerRouter` translation (`POST /v1/controllers/event` + RX routing), and `controller_activity` WebSocket broadcast for 1-second physical Learn.

### `C2` — Bidirectional Feedback, Bank Paging & Scribble-Strip Companion Panels
- [x] Echoed `ShadowState` diffs back to controller MIDI Out (`poll_led_feedback`) with `150 ms` active-turn TX suppression lease and `last_sent_ring_val` diff cache.
- [x] Shipped clean-room controller templates (`djtechtools_midi_fighter_twister`, `arturia_beatstep`, `novation_launch_control_xl`) + pure `patchscreen.panel/v1` 4-page Twister companion grid (`panels/emu_xl7_twister_companion.panel.yaml`, `64/736` params, zero MIDI bytes).

### `C3` — Visual Binding, Runtime Hot-Load, Validator CLI & Community Map Packs
- [x] Added Controller Map Builder (`ui/components/midi-learn.js`) + `Learn Knob` / `Export .map.yaml` / **`Apply to Hub`** (`PUT /v1/instruments/{id}/controller-maps/{map_id}` runtime hot-load + `Page A–D` `select_page` sync) inside `ui/stages/panel-editor.js` and `crates/patchscreen-hub/src/server.rs`.
- [x] Added `patchscreen controller test [<path> | --all]` CLI validator (`crates/patchscreen-hub/src/cli.rs`) and `.github/workflows/validate-synth-pr.yml` PR CI step (alongside `schemas/patchscreen.overlay.v1.schema.json` & `cargo-deny-action`).
- [x] Shipped starter clean-room controller × synth map packs (`controllers/twister_emu_xl7.map.yaml`, `controllers/twister_korg_ms2000.map.yaml`); additional community packs (*BCR2000*, mixed-synth performance pages) welcome via PR.

---

## 6. Remaining Execution Queue (`H1 → H2 → P1 → P2 → P3 → P4`)

Waves 1–4, **Pass 2 Cold-Eye 4-Layer Remediation Waves A+B** ([docs/ADVERSARIAL-REVIEW.md §7](docs/ADVERSARIAL-REVIEW.md)), and **Pass 3 Defensive Security Audit & Follow-Up Wins** ([docs/SECURITY-AND-ARCHITECTURE-AUDIT.md](docs/SECURITY-AND-ARCHITECTURE-AUDIT.md)) completed all offline core, engine, Hub concurrency/locking/auth/headers, `MidiPortPool` `Port A+B`, CLAP `out_events` DAW Bridge write-back & FFI bounds, `patchscreen.overlay/v1` (`4/4` JSON Schemas), 512-step Hub `/history`, SHA-256 `.syx` `/vault*` UI+Hub round-trip, `C1–C3` Controller Programmer Mode + runtime `.map.yaml` hot-load, `auval -strict` (`aumf`), hardened Cocoa `posix_spawn` `PatchScreen.app` + Sparkle 2.9.6 SHA-256 verification, and cross-OS `release-builds.yml` CI milestones (`165` Rust tests, `2,658` `smoke-jsc.js` assertions, `0` clippy warnings). Only physical-hardware sign-off, live commercial DAW host testing, free notarized desktop releases, deep non-E-MU parameter dictionaries, `/how-to/` WebGL tutorials, optional `$9.99` native tablet companion apps, and open owner-decision items in [docs/SECURITY-AND-ARCHITECTURE-AUDIT.md §2](docs/SECURITY-AND-ARCHITECTURE-AUDIT.md) remain:

| Queue | Milestone | External Dependency | Exact Scope & Exit Gate |
| :---: | :--- | :--- | :--- |
| **`H1`** | **Physical E-MU XL-7 / Proteus 2000 5-Pin DIN Hardware Sign-Off** *(`Gate R1` Exit)* | Physical XL-7 / P2K + buffered USB-MIDI DIN interface (+ optional USB knob box) | Connect physical XL-7 (`Multi`, `Rechannelize=Never`, `Local=Off`, `Pkt Delay=0 ms`); verify `POST /ping` inquiry, live `0x0A/0x09` SIMM ROM auto-discovery capture, `0x0C/0x0B` fast bank name scan, `K=1` playing sweeps (`≤3.84 ms` HOL, `0` dropped notes), RAM-only audition (`0` Flash wear), and Backup-Before-Write + ROM-ID-preserving (`0E 00`) `0A 01` unlock footer; promote XL-7 to `hardware_verified` × `hardware_matched`. |
| **`H2`** | **Live Logic Pro (`AUHostingService`) & Reason VST3 Interactive Session Sign-Off** *(`Gate R2` Exit)* | macOS Logic Pro + Reason DAW hosts (`auval -strict` `aumf` & Bridge UI already green) | Load `PatchScreenBridge.component` (`aumf`) inside Logic Pro `AUHostingService` and `PatchScreenBridge.vst3` inside Reason; confirm sandboxed `~/.patchscreen/hub.token` read + WS handshake, save → scramble → reopen Total Recall (Tier 1/2A/2B), and Touch/Latch host automation lane recording. |
| **`P1`** | **Free Signed & Notarized Desktop Installers & `/download` Activation** *(`Release`)* | Apple Developer ID Application & Installer certificates (`$99/yr`, shared w/ iPadOS) + `H1`/`H2` sign-off | Publish free Windows/Linux/macOS GitHub Releases, sign `PatchScreen.app` and CLAP/VST3/AUv2 bundles (`build-macos-app.sh` / `build-universal-macos.sh`) with Developer ID hardened runtime + `--timestamp`, notarize & staple the free `.pkg`/`.dmg` via `xcrun notarytool`, and activate the `/download` route on `site/`. |
| **`P2`** | **Full Parameter Dictionaries for Non-E-MU Profiles (`storage_stub → full`)** *(`Ecosystem`)* | Public MIDI charts + community/maintainer hardware checks (`sedit`/`vced`/`dt1`/NRPN codecs already green) | Expand **Roland JV-1080**, **Oberheim Matrix-1000**, **Waldorf Blofeld**, **Sequential Prophet Rev2**, and **Yamaha TX81Z** from `6–22` starter parameters to full parameter dictionaries + `.panel.yaml` faceplates, and verify **Korg MS2000**'s `44` `# UNVERIFIED` NRPN addresses on physical hardware. |
| **`P3`** | **`/how-to/` Interactive WebGL Studio Wiring Tutorials** *(`site/` Phase 8)* | Committed `/setup/` Phase 7 WebGL guide (`2611e52`) | Extract shared `site/src/webgl-manual/` (`1` pooled WebGL `<canvas>` over static World B SVG poster cards) and revive snapshot `1df01b5` into `H1`–`H7` wiring tutorials (Legacy FireWire/iMac Standalone, USB Controller `MIDI Learn`, DAW Zero-Port-Fights, Synth Front-Panel MIDI Check, Wireless iPad, `MIDI THRU` vs Buffered Thru, `$5` Dongle Troubleshooting). |
| **`P4`** | **Optional Dual-Mode V1 Native Tablet Apps (`$9.99` iPadOS first → `$9.99` Android second)** *(`Monetization`)* | Shared `$99/yr` Apple Dev account (`P4a`); `$25` Google Play account + 14-day / 12-tester closed beta (`P4b`) | Keep browser/Safari 12+ mode free forever. Both **iPadOS (`P4a`)** and **Android (`P4b`)** ship **Dual-Mode V1** (`$9.99` one-time each, Guideline 4.2 compliant): **(1) Wi-Fi LAN Companion** — 1-tap Bonjour/NSD Hub discovery (`NWBrowser` / `NsdManager`), true edge-to-edge fullscreen, screen wake-lock, Keychain/Keystore persistent pairing token, and haptic detents; **(2) Direct USB-to-5-Pin-DIN Standalone Hub** — plug a class-compliant USB-to-5-pin-DIN MIDI interface straight into the tablet (zero computer required) by embedding pure-Rust `patchscreen-core` + `patchscreen-engine` (with bundled SQLite) as a static library behind native `CoreMIDI` / `android.media.midi` and serving the exact same `ui/` over in-app loopback. Sequence Android second once community testers can fill Google Play's closed-beta gate organically. |
