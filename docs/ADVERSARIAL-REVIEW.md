# Synth Modernizer — Code-Verified Adversarial Review (`dff88c2`)

> **Status:** Complete Code-Verified Adversarial Audit against `HEAD` (`dff88c2`)  
> **Date:** December 2026  
> **Scope:** Plans, architecture, stated Variant A purpose, and actual on-disk implementation across `crates/`, `plugins/`, `profiles/`, and `ui/`.  
> **Companion Docs:** [PLAN.md](PLAN.md) · [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) · [SPEC.md](SPEC.md) · [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md) · [ui-component-plan.md](ui-component-plan.md)

---

## Executive Verdict

**Is this plan accomplishable? YES — with high confidence — if we stop expanding horizontally and close 4 real-world gates in order.**

Our Rust foundation is unusually clean and solid: `57/57` workspace tests pass, `cargo deny check` passes with zero copyleft/banned crates, `synthmod-bridge` has zero `tokio`/`axum`/`rusqlite`/`midir`/`vst3-sys` dependencies, `auval -strict -v aufx smbr SMod` **passes**, and `profiles/emu_xl7.synth.yaml` carries 736 parameters passing 12/12 golden vectors and 1/1 storage golden test.

**However**, reverse-engineering our own code against our stated promises exposes a sharp **horizontal scope drift before first real hardware/DAW verification**, plus **10 code-verified cracks** — including **4 critical blockers** that cause our flagship Variant A promises (live hardware librarian, Tier 2B DAW total recall, DAW automation write-back, and multi-synth live MIDI) to fail or misbehave on physical hardware and inside Logic Pro / Reason today.

---

## §1. Reverse-Engineering Our True Purpose vs. What We Actually Built

| Dimension | Stated Purpose & Locked Variant A Plan | Actual On-Disk Reality (`dff88c2`) |
| :--- | :--- | :--- |
| **Core Mission** | Calm, razor-thin modern screen + zero-port-fight DAW Total Recall for vintage 5-pin DIN synths, starting with the E-MU XL-7. | Strong Rust engine core, **zero bytes verified** on a physical E-MU XL-7, Logic Pro `AUHostingService`, or Reason Studio. |
| **v0.1 Wedge (Variant A)** | Headless `synthmod-hub` + AUv2/VST3/CLAP Total-Recall Bridge + bare diagnostic/librarian web page first; rich UI in Phase 2; multi-synth roster in Phase 3. | **Inverted priority in practice:** built a 23-file zero-Node UI (`shell/`, `components/`, `stages/`, `showcase/`), 3 hardware skins, MIDI-Learn, Broadcast Bar, and 8 synth profile YAMLs — while Hardware Librarian endpoints still point to `VirtualSynthSim`, Tier 2B recall drops blobs over WS, and inbound DAW automation write-back is discarded. |
| **Frontend Stack** | `PLAN.md` & `IMPLEMENTATION-PLAN.md` promised a Node/`esbuild` + `preact@^10.26.6` rewrite in `M2.1`. | `ui/` is already a substantial zero-Node plain `ES2017` app with `jsc` smoke tests — creating two contradictory frontend plans. |
| **Profile Completeness** | 8 official beta synth profiles (`emu_xl7`, `p2000`, `jv1080`, `m1000`, `blofeld`, `rev2`, `tx81z`, `generic_cc`). | Only `emu_xl7.synth.yaml` (736 params) is a deep profile. The other 7 hardware profiles have 6–22 params (storage-sim proofs, not full playable editors), and `oberheim_matrix1000.synth.yaml` cannot emit live edits at all. |
| **Documentation Integrity** | Single source of truth for execution status and architecture. | Severe drift: `IMPLEMENTATION-PLAN.md` still said *"Code Scaffolding On Hold"*, *"Not Yet On Disk"*, *"Rust Not installed"*, and *"6-table DB"* (actual `db.rs` has **8 tables**); `ui-component-plan.md` lists 4 themes while `ui/shell/` implements 3 different skins and fails `smoke-jsc.js`. |

---

## §2. Empirical Command Verification Baseline (`dff88c2`)

Every claim below was run directly against `HEAD` (`dff88c2`) on macOS arm64 (`rustc 1.100.1`):

| Command / Check | Result | Exact Observed Output / Note |
| :--- | :---: | :--- |
| `cargo test --workspace --quiet` | **PASS** | `57 passed, 0 failed` (20 + 6 + 9 + 4 + 6 + 12 tests). |
| `cargo deny check` | **PASS** | `advisories ok, bans ok, licenses ok, sources ok` (minor duplicate warning: `windows_x86_64_msvc` `0.42.2` vs `0.52.6`). |
| `cargo tree -p synthmod-bridge \| grep -E "tokio\|axum\|rusqlite\|midir\|vst3-sys"` | **PASS** | `OK: bridge clean` (0 forbidden crates). |
| `auval -strict -v aufx smbr SMod` | **PASS** | `AU VALIDATION SUCCEEDED` (1 warning: `WARNING: AU implements MusicDeviceMIDIEvent but is of type 'aufx' (it should be 'aumf')`). |
| `cargo run --quiet -p synthmod-hub -- profile test --all` | **PASS** | `13/13 passed` (`emu_xl7`: 736 params, 12/12 golden, 1/1 storage golden; 7 other profiles: 6–22 params each). |
| `cargo run --quiet -p synthmod-hub -- profile sim --all` | **PASS** | `13/13 passed` (11 `SIM PASS`, 2 `SKIP` S0 software-only). |
| `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js` | **FAIL** | **`FAIL: 4 themes loaded`** at `ui/tests/smoke-jsc.js:237` (expects 4 themes; `ui/shell/synths.js` has 3). |

---

## §3. The 10 Code-Verified Smoking Guns (Severity-Ranked)

### #1 — [CRITICAL · Live HW] Hardware Librarian HTTP Endpoints Talk ONLY to `VirtualSynthSim`, Never Real DIN MIDI
- **Where:** [server.rs](../crates/synthmod-hub/src/server.rs) — `hw_scan_handler` (`L1653`), `hw_pull_handler` (`L1710`), `hw_write_handler` (`L1794`), `hw_restore_backup_handler` (`L1847`).
- **Root Cause:** Every endpoint passes `&mut inst.sim` directly into `LibrarianEngine::{scan_bank, pull_slot, live_write, restore_backup}`. No live DIN `LibrarianTransport` implementation exists anywhere in `synthmod-hub`.
- **Impact:** Clicking *Scan Names*, *Scan Bank*, *Pull & Edit*, *Write to HW*, or *Restore Backup* in the UI operates purely on an in-memory mock simulator even when a physical E-MU XL-7 is plugged in.
- **Fix (Gate R1):** Implement `LiveDinTransport` backed by `MidiBridge` + `SysexAssembler` + single-in-flight timeout/retry, routing to real hardware whenever `!midi.mock_mode` (keeping `VirtualSynthSim` strictly for offline `--no-midi` demo/tests).

### #2 — [CRITICAL · DAW Recall Tier 2B] Three Fatal Bugs Break Live Tier 2B Total Recall
- **Where:** [server.rs](../crates/synthmod-hub/src/server.rs) (`L2965`, `L3021–3056`) and [recall.rs](../crates/synthmod-engine/src/recall.rs) (`L225`, `L262–274`).
- **Three Independent Bugs:**
  1. **Empty `dump_blobs`:** `server.rs:2965` hardcodes `dump_blobs: BTreeMap::new()`. Every cold Tier 2B recall over WS hits `recall.rs:225` and fails with `InvalidDump: missing dump payload for SHA-256`.
  2. **Inverted `Q1 > Q3` Ordering:** `recall.rs:262–274` enqueues the slow `~1.72 s` Flash dump upload in `Q3` AND the Bank/Program Change slot selection in `Q1`. Because `Q1 > Q3`, the synth receives the Program Change *before* the new patch finishes uploading!
  3. **Fake Synchronous Progress / Result:** `server.rs:3021–3056` broadcasts all `RecallProgress` events immediately, clears `inst.active_recall_seq = None`, and returns `RecallResult { status: Ok }` *before* `Q3` drains a single packet on the wire — immediately clearing the UI progress bar (`ui/tests/smoke-jsc.js:609`) and defeating `RecallCancel`.
- **Impact:** Tier 2B scratch-slot recall passes isolated unit tests but cannot complete a cold upload, select the right patch, display real progress, or be canceled over a real WebSocket + DIN link.
- **Fix (Gate R2):** Load referenced `raw_blob` bytes from SQLite into `dump_blobs`, emit post-upload Bank/PC only after `Q3` completes (completion callback on `BulkDumpJob`), and emit `RecallProgress` / final `RecallResult` from the real `Q3` drain tick while honoring `RecallCancel`.

### #3 — [CRITICAL · DAW Bridge] Inbound HW/Web → DAW Automation Dropped + Zero Bridge Config Surface + Untested `AUHostingService` Sandbox
- **Where:** [lib.rs](../plugins/synthmod-bridge/src/lib.rs) (`L89–91`), [ws_thread.rs](../plugins/synthmod-bridge/src/ws_thread.rs) (`L483–484`, `L518`), [state.rs](../plugins/synthmod-bridge/src/state.rs) (`L64–69`), [params.rs](../plugins/synthmod-bridge/src/params.rs) (`L30–63`), and [Info.auv2.plist](../plugins/synthmod-bridge/Info.auv2.plist).
- **Root Cause:**
  - `lib.rs:89–91` pops `self.ws_rx` and discards every `WsToAudioEvent` (`RemoteParamValue` pushed from `ws_thread.rs:518`).
  - `ws_thread.rs:483–484` ignores `WireMessage::GestureBegin | WireMessage::GestureEnd`. Zero host parameter write-back (`ParamSetter` / `begin_set_parameter` / `set_parameter_normalized` / `end_set_parameter`) is ever invoked.
  - No plugin editor (`fn editor(...)`) exists. `state.rs:64–69` hardcodes `inst_id: "xl7"`, `mode: ClaimMode::Multi`, `tier: RecallTier::Tier1MultiMacro`, and `allow_flash_writes: false`. `params.rs:30–63` hardcodes XL-7-only `FIXED_MACROS` (`param_index: 10, 11, 18..33, 121, 122, ...`), breaking multi-synth generality inside DAWs.
  - The Hub UI (`ui/`) has zero controls to configure a Bridge instance's `inst_id`/`tier`/`allow_flash_writes` or send `AutomationMapUpdate`.
  - `Info.auv2.plist`'s scoped `temporary-exception.files.home-relative-path.read-only` (`["/.synthmod/hub.token"]`) has **never** been tested inside Logic Pro `AUHostingService`, nor has `.vst3` been loaded in Reason.
- **Impact:** Variant A's flagship *"Hardware/web ↔ DAW touch-write automation"* does not function yet, and users cannot change a Bridge instance's target synth, part, recall tier, or Flash-write opt-in without editing Rust code.
- **Fix (Gate R2):** Live-test `.component` in Logic Pro `AUHostingService` and `.vst3` in Reason first; implement main-thread host param write-back (or verify exact `nih-plug` CLAP API constraints and scope honestly); add Bridge config + `AutomationMapUpdate` UI in `Utility → Hub & DAW`; load Bridge macro mappings from the active instrument profile instead of hardcoded XL-7 indices.

### #4 — [CRITICAL · Multi-Synth Live MIDI] Single Global `MidiBridge` + Catastrophic N× DAW Note Duplication
- **Where:** [cli.rs](../crates/synthmod-hub/src/cli.rs) (`L653`), [server.rs](../crates/synthmod-hub/src/server.rs) (`L237`, `L444–458`).
- **Root Cause:**
  - `cli.rs:653` opens **one** `MidiBridge` (`"SynthMod XL-7"` virtual port + 1 physical In/Out port pair) shared by every loaded instrument profile.
  - `server.rs:444–458` (`handle_daw_virtual_in`) loops over **all** `guard.instruments.values_mut()` and sends each instrument's drained mux output to the same `self.midi.send_din_out(&pkt)`. Loading `N` profiles via `--profiles-dir` duplicates every single DAW MIDI note `N` times on the physical DIN cable!
  - `server.rs:237` routes `soft_thru` only to the first online instrument found in map iteration order.
- **Impact:** Multi-synth live rigs cannot run simultaneously, and running the Hub with `--profiles-dir profiles/` on real MIDI hardware will multiply DAW notes across the single DIN port.
- **Fix (Gate R0 immediate guard + Gate R4 full pool):** Immediately route `handle_daw_virtual_in` strictly to the port-owning primary instrument (Gate R0, ~10 LOC safety fix). In Gate R4, implement `MidiPortPool` with per-instrument physical DIN/virtual ports and shared-port daisy-chain arbitration.

### #5 — [HIGH · Non-XL-7 Live Editing Broken] `Q2Serializer` Only Encodes E-MU `param_id_wire` + Basic CC; Non-XL-7 Profiles Are Storage Stubs
- **Where:** [q2_serializer.rs](../crates/synthmod-engine/src/q2_serializer.rs) (`L96–102`, `L195`), [roland_jv1080.synth.yaml](../profiles/roland_jv1080.synth.yaml) (`L72–74`), [oberheim_matrix1000.synth.yaml](../profiles/oberheim_matrix1000.synth.yaml) (`L48–71`).
- **Root Cause:**
  - `q2_serializer.rs:96–102` rejects any SysEx parameter missing `param_id_wire`, breaking live parameter edits on Roland JV-1080 (which uses `addr_4b` `dt1_write`).
  - `oberheim_matrix1000.synth.yaml:48–71` marks all 12 parameters `codec_ref: cc_fast` (`CodecKind::MidiCc`) with **no `fast_path_cc`** (real Matrix-1000 requires `F0 10 06 06 <param> <val> F7` SysEx, not MIDI CCs!), failing immediately at `q2_serializer.rs:195`.
  - All 7 non-XL-7 hardware profiles contain only 6–22 parameters (storage-sim proofs, not complete editors).
- **Impact:** Live parameter tweaking on non-XL-7 hardware profiles fails or sends nothing.
- **Fix (Gate R4):** Explicitly classify profiles as `full` vs `storage_stub`; extend `Q2Serializer` to Roland `addr_4b`, Matrix-1000 `0x06` SysEx, and Rev2 NRPN; deepen JV-1080 and Matrix-1000 only after XL-7 passes Gates R1 & R2.

### #6 — [HIGH · Vintage CPU Safety] `PriorityMux` Ignores `packet_delay_ms` on `Q2`
- **Where:** [mux.rs](../crates/synthmod-engine/src/mux.rs) (`L511–545`).
- **Root Cause:** `PriorityMux::poll_tx()` paces `Q2` purely by byte-rate GCRA (`len * 1000 / bps`) and only applies `packet_delay_ms` on `Q3`.
- **Impact:** Rapid slider sweeps will overrun slow 1980s/1990s MIDI UART buffers (e.g., Matrix-1000 `50 ms`, JV-1080 `20 ms`).
- **Fix (Gate R1):** Enforce `interval_ms = (len * 1000 / bps).max(wire_ms + pkt_delay_ms)` for `Q2` pacing in `PriorityMux::poll_tx()`.

### #7 — [HIGH · UI Depth Ceiling] UI Hardcoded to 16 Controls Despite 736-Param XL-7 Profile
- **Where:** [store.js](../ui/shell/store.js) (`L119`, `L341`, `L568`).
- **Root Cause:** `uiSlotToWireIndex = new Array(16)` and static control arrays in `ui/shell/synths.js` lock the UI to 16 Quick-Edit slots.
- **Impact:** 720 of `emu_xl7.synth.yaml`'s 736 parameters (Z-Plane filter types, 6-stage DAHDSRs, LFOs, 24 PatchCords) cannot be viewed or edited in the browser today.
- **Fix (Gate R3):** Replace the 16-slot static ceiling with schema-driven rendering over `/v1/instruments/{id}/schema` under the 6 Anti-Clutter Laws in [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md).

### #8 — [MEDIUM · Failing Test on `HEAD`] Stale `ui/tests/smoke-jsc.js` Theme Assertion
- **Where:** [synths.js](../ui/shell/synths.js) (`L17–36`), [tokens.css](../ui/shell/tokens.css) (`L1–80`), [smoke-jsc.js](../ui/tests/smoke-jsc.js) (`L237`, `L250`).
- **Root Cause:** The 3 distinct visual skins (`hardware`, `metal`, `vector`) are **DECIDED** (replacing the earlier `braun`, `swiss`, `console`, `fluid` draft, which looked too similar). `smoke-jsc.js` was simply never updated from asserting 4 themes to 3 skins.
- **Impact:** Local UI smoke suite fails on `HEAD` (`FAIL: 4 themes loaded`).
- **Fix (Gate R0):** Update `ui/tests/smoke-jsc.js:237,250` to assert the decided 3 skins (`hardware`, `metal`, `vector`). *(Docs already updated.)*

### #9 — [LOW · Minor `auval` Warning] `aufx` vs `aumf` Component Type
- **Where:** [Info.auv2.plist](../plugins/synthmod-bridge/Info.auv2.plist) / `clap-wrapper` AUv2 export.
- **Observed:** `auval -strict -v aufx smbr SMod` succeeds with `WARNING: AU implements MusicDeviceMIDIEvent but is of type 'aufx' (it should be 'aumf')`.
- **Fix (Gate R2):** Verify inside Logic Pro whether `aufx` causes any MIDI routing warning or insert friction; either suppress `MusicDeviceMIDIEvent` export or switch subtype wrapper to `aumf` if Logic prefers it.

### #10 — [HIGH · Doc Drift & Unpromoted Research] Contradictory Planning Docs
- **Where:** [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md), [PLAN.md](PLAN.md), [ui-component-plan.md](ui-component-plan.md).
- **Root Cause:** Docs lagged behind `dff88c2` (*"Code Scaffolding On Hold"*, *"Not Yet On Disk"*, *"Rust Not installed"*, *"6-table DB"* vs actual 8 tables in [db.rs](../crates/synthmod-engine/src/db.rs) `L24–154`, and contradictory Preact/esbuild vs zero-Node `ES2017` plans). Verified 9-feature deep research and UX curation also remained trapped in scratch files until promoted to [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md).
- **Fix (This Pass):** All planning documents reconciled to `dff88c2` in this review pass.

---

## §4. Strategic Decisions Reconciled / Open for User Sign-Off

1. **Decision 1 — Keep Plain Web Files vs. Node/Preact Build Step *(Pending Plain-English Confirmation)*:**  
   Adopted in reconciled plans: keep core `ui/` as plain HTML/CSS/JS files that browsers run directly with no Node.js install or build step (what `ui/` already is), retiring the earlier `M2.1` Node/`esbuild` + `preact@^10.26.6` rewrite plan. Confirm whenever ready.
2. **Decision 2 — 3 Visual Skins (`hardware`, `metal`, `vector`) *(DECIDED)*:**  
   Permanently keep the 3 distinct visual skins currently in [tokens.css](../ui/shell/tokens.css) (`Classic Hardware`, `Brushed Metal`, `Retro Vector P31`). The earlier 4-theme draft (`braun`, `swiss`, `console`, `fluid`) is retired; `smoke-jsc.js` simply needs its test check updated from 4 to 3 in Gate `R0`.
3. **Decision 3 — Honest Profile Readiness Tiers *(Adopted in Reconciled Plans)*:**  
   Label every profile explicitly as **`full`** (e.g., `emu_xl7`, 736 params, live edit + storage verified) vs **`storage_stub`** (6–22 params, storage-sim proof only) so stub profiles are never advertised as complete editors.

---

## §5. De-Risked "Real Gates First" Execution Plan (`R0 → R1 → R2 → R3 → R4`)

> **Offline-First Note (No Physical Synth Connected Yet):** All **software-side fixes** in Gates `R0`, `R1`-prep (`LiveDinTransport` + `mux.rs` `Q2` delay), `R2`-prep (3 Tier 2B recall bugs, Bridge config UI, profile-driven macros, automation write-back), and `R3` (736-param schema UI + 5 Essential features) can be built and verified offline using mocks/simulators first. Physical 5-pin DIN XL-7 and live Logic Pro / Reason host validation stay cleanly queued for when hardware is hooked up.

```mermaid
flowchart LR
    R0["Gate R0 (1-2 d)<br/>Fix smoke-jsc themes<br/>+ N x MIDI note dup fix"] --> R1["Gate R1 (3-5 d)<br/>Live XL-7 DIN gate<br/>LiveDinTransport + Q2 delay"]
    R1 --> R2["Gate R2 (4-7 d)<br/>Logic/Reason DAW gate<br/>Tier 2B + Bridge config/auto"]
    R2 --> R3["Gate R3 (1-2 wks)<br/>736-param schema UI<br/>+ 5 Essential features only"]
    R3 --> R4["Gate R4 (Phase 3)<br/>MidiPortPool + JV-1080/M1K<br/>codecs + Nice-to-Have"]
```

| Gate | Est. Effort | Concrete Tickets | Hard Exit Criteria (No Skipping!) |
| :--- | :---: | :--- | :--- |
| **Gate R0 — Stop the Bleeding** | `1–2 days` | • Apply Decision 2 theme alignment (`synths.js`, `tokens.css`, `smoke-jsc.js`).<br>• Fix `handle_daw_virtual_in` N× note-duplication bug (`server.rs:444–458`) to target only the primary port-owning instrument.<br>• Confirm `auval` warning tracked for R2. | `cargo test --workspace`, `cargo deny check`, `cargo tree -p synthmod-bridge` isolation check, **AND** `jsc ui/tests/smoke-jsc.js` all **100% green**. |
| **Gate R1 — Real Hardware Gate (Physical XL-7 on 5-Pin DIN)** | `3–5 days` | • Implement `LiveDinTransport` for `LibrarianEngine` (wire `hw_scan`/`hw_pull`/`hw_write`/`hw_restore` when `!midi.mock_mode`).<br>• Enforce `packet_delay_ms` on `Q2` in `mux.rs:511–545`.<br>• Add profile readiness tier tag (`full` vs `storage_stub`). | On a **physical E-MU XL-7** (`Multi`, `Rechannelize=Never`, `Local=Off`, `Pkt Delay=0 ms`): `0x0A`/`0x09` config read, `0x0C`/`0x0B` bank name scan, `K=1` playing knob sweeps `≤3.84 ms` HOL with zero dropped notes/clock, RAM-only audition `0` Flash writes, safe Backup-Before-Write + `0A 01` unlock footer verified on 1 test slot. |
| **Gate R2 — Real DAW Gate (Variant A Proof in Logic Pro & Reason)** | `4–7 days` | • Live-test `SynthModBridge.component` inside Logic Pro `AUHostingService` (`~/.synthmod/hub.token` read + loopback WS; fallback broad `resourceUsage` only if scoped denied) & `.vst3` in Reason.<br>• Fix all 3 Tier 2B bugs (`dump_blobs` DB fetch, post-`Q3` Bank/PC ordering, real async `RecallProgress`/`RecallResult`/`RecallCancel`).<br>• Add Bridge config (`inst_id`, `tier`, `allow_flash_writes`) + `AutomationMapUpdate` UI in `Utility → Hub & DAW`.<br>• Replace hardcoded XL-7 `FIXED_MACROS` with profile-driven slot mapping.<br>• Wire inbound `WsToAudioEvent` → host automation write-back (or honestly document exact `nih-plug` CLAP API limit and scope v0.1 to DAW→HW + Recall). | Real Logic Pro **and** Reason projects save → scramble hardware → reopen → restore exact state (`0 B` unchanged on re-recall), `AUHostingService` token read confirmed, Tier 2B progress bar reflects real wire transfer & cancels cleanly, zero audio dropouts when Hub restarts mid-playback. |
| **Gate R3 — Deep 736-Param UI + 5 Essential Features Only** | `1–2 weeks` | • Break the 16-slot ceiling in `ui/shell/store.js` via schema-driven rendering of `/v1/instruments/{id}/schema` under the 6 Anti-Clutter Laws.<br>• Implement **only** the 5 verified `ESSENTIAL` features from [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md): **`1A`** (Hub 512-step Undo/A\|B/Init), **`2A`** (CR2032/Full-Bank Vault Insurance), **`2B`** (Read-Only Visual Patch Diff), **`3A`** (Scoped Smart Mutate), **`5`** (Collapsible 1-Tap `Q1` Audition Strip + 3-Layer Panic). | Full XL-7 Z-Plane/DAHDSR/LFO/PatchCord editing works smoothly in Safari 12+ / desktop browser; 5-pill `44 px` Stage Action Ribbon fits `1024 px` iPad with `150 px` breathing room; zero new header slots or Utility tabs. |
| **Gate R4 — True Multi-Synth Hardware Engine (Phase 3)** | *Later* | • Implement `MidiPortPool` (independent DIN/virtual ports + shared-port daisy-chain arbitration).<br>• Extend `Q2Serializer` to Roland `addr_4b` (`dt1_write`), Matrix-1000 `F0 10 06 06` SysEx, and Rev2 NRPN.<br>• Deepen JV-1080 & Matrix-1000 from `storage_stub` to `full` profiles.<br>• Only then pull Phase 2.5/3 Nice-to-Have features (`3B`, `4A`, `6A`, `7`, `9`). | Adding Roland JV-1080 alongside XL-7 runs both simultaneously on separate DIN ports with **0** duplicated notes and **0** UART buffer drops. |

---

## §6. Anti-Scope-Creep Guardrails (What NOT to Do Next)

1. **No new synth profiles** until Gates R1 & R2 pass on physical XL-7 + Logic Pro / Reason.
2. **No Node.js / Preact / TypeScript migration** — core `ui/` stays zero-Node plain `ES2017`.
3. **No Phase 2.5/3 Nice-to-Have features** (`3B` Morph, `4A` Super Knobs, `6A` Studio Combis, `7` Sidecar Audio Previews, `9` Scala Microtuning) before Gate R3 completes.
4. **Permanent cuts stay cut:** `1B` RAM Breadcrumbs (5th noun), `3C` 4-Corner XY Vector Pad (core), `4B` External Hub LFOs, `6B` Hub Live Keyboard Zone/Split Router, `7-InHub` In-Hub CoreAudio Capture, and `8` 1-Click MPE Setup / `Q1` MPE Router.
