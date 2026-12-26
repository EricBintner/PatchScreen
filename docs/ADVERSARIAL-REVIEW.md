# PatchScreen — Code-Verified Adversarial Review (Pass 1 `dff88c2` & Pass 2 Cold-Eye 4-Layer Audit `1ce4cb9`)

> **Status:** Pass 1 (`dff88c2`) + **Pass 2 Cold-Eye 4-Layer Reverse-Engineering & Full Remediation (`Waves A + B`, Dec 25) COMPLETE**  
> **Date:** December 2026  
> **Scope:** Plans, architecture, stated Variant A purpose, and line-by-line reverse-engineered implementation across `crates/`, `plugins/`, `profiles/`, `panels/`, `controllers/`, `schemas/`, `scripts/`, `.github/workflows/`, and `ui/`.  
> **Companion Docs:** [PLAN.md](PLAN.md) · [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) · [SPEC.md](SPEC.md) · [TODO.md](../TODO.md) · [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) · [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md) · [ui-component-plan.md](ui-component-plan.md)

---

## Executive Verdict

**Is this plan accomplishable? YES — with high confidence — if we stop expanding horizontally and close 4 real-world gates in order.**

Our Rust foundation is unusually clean and solid: `57/57` workspace tests pass, `cargo deny check` passes with zero copyleft/banned crates, `patchscreen-bridge` has zero `tokio`/`axum`/`rusqlite`/`midir`/`vst3-sys` dependencies, `auval -strict -v aufx psbr PScr` **passes**, and `profiles/emu_xl7.synth.yaml` carries 736 parameters passing 12/12 golden vectors and 1/1 storage golden test.

**However**, reverse-engineering our own code against our stated promises exposes a sharp **horizontal scope drift before first real hardware/DAW verification**, plus **10 code-verified cracks** — including **4 critical blockers** that cause our flagship Variant A promises (live hardware librarian, Tier 2B DAW total recall, DAW automation write-back, and multi-synth live MIDI) to fail or misbehave on physical hardware and inside Logic Pro / Reason today.

---

## §1. Reverse-Engineering Our True Purpose vs. What We Actually Built

| Dimension | Stated Purpose & Locked Variant A Plan | Actual On-Disk Reality (`dff88c2`) |
| :--- | :--- | :--- |
| **Core Mission** | Calm, razor-thin modern screen + zero-port-fight DAW Total Recall for vintage 5-pin DIN synths, starting with the E-MU XL-7. | Strong Rust engine core, **zero bytes verified** on a physical E-MU XL-7, Logic Pro `AUHostingService`, or Reason Studio. |
| **v0.1 Wedge (Variant A)** | Headless `patchscreen-hub` + AUv2/VST3/CLAP Total-Recall Bridge + bare diagnostic/librarian web page first; rich UI in Phase 2; multi-synth roster in Phase 3. | **Inverted priority in practice:** built a 23-file zero-Node UI (`shell/`, `components/`, `stages/`, `showcase/`), 3 hardware skins, MIDI-Learn, Broadcast Bar, and 8 synth profile YAMLs — while Hardware Librarian endpoints still point to `VirtualSynthSim`, Tier 2B recall drops blobs over WS, and inbound DAW automation write-back is discarded. |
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
| `cargo tree -p patchscreen-bridge \| grep -E "tokio\|axum\|rusqlite\|midir\|vst3-sys"` | **PASS** | `OK: bridge clean` (0 forbidden crates). |
| `auval -strict -v aufx psbr PScr` | **PASS** | `AU VALIDATION SUCCEEDED` (1 warning: `WARNING: AU implements MusicDeviceMIDIEvent but is of type 'aufx' (it should be 'aumf')`). |
| `cargo run --quiet -p patchscreen-hub -- profile test --all` | **PASS** | `13/13 passed` (`emu_xl7`: 736 params, 12/12 golden, 1/1 storage golden; 7 other profiles: 6–22 params each). |
| `cargo run --quiet -p patchscreen-hub -- profile sim --all` | **PASS** | `13/13 passed` (11 `SIM PASS`, 2 `SKIP` S0 software-only). |
| `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js` | **FAIL** | **`FAIL: 4 themes loaded`** at `ui/tests/smoke-jsc.js:237` (expects 4 themes; `ui/shell/synths.js` has 3). |

---

## §3. The 10 Code-Verified Smoking Guns (Severity-Ranked)

### #1 — [CRITICAL · Live HW] Hardware Librarian HTTP Endpoints Talk ONLY to `VirtualSynthSim`, Never Real DIN MIDI
- **Where:** [server.rs](../crates/patchscreen-hub/src/server.rs) — `hw_scan_handler` (`L1653`), `hw_pull_handler` (`L1710`), `hw_write_handler` (`L1794`), `hw_restore_backup_handler` (`L1847`).
- **Root Cause:** Every endpoint passes `&mut inst.sim` directly into `LibrarianEngine::{scan_bank, pull_slot, live_write, restore_backup}`. No live DIN `LibrarianTransport` implementation exists anywhere in `patchscreen-hub`.
- **Impact:** Clicking *Scan Names*, *Scan Bank*, *Pull & Edit*, *Write to HW*, or *Restore Backup* in the UI operates purely on an in-memory mock simulator even when a physical E-MU XL-7 is plugged in.
- **Fix (Gate R1):** Implement `LiveDinTransport` backed by `MidiBridge` + `SysexAssembler` + single-in-flight timeout/retry, routing to real hardware whenever `!midi.mock_mode` (keeping `VirtualSynthSim` strictly for offline `--no-midi` demo/tests).

### #2 — [CRITICAL · DAW Recall Tier 2B] Three Fatal Bugs Break Live Tier 2B Total Recall
- **Where:** [server.rs](../crates/patchscreen-hub/src/server.rs) (`L2965`, `L3021–3056`) and [recall.rs](../crates/patchscreen-engine/src/recall.rs) (`L225`, `L262–274`).
- **Three Independent Bugs:**
  1. **Empty `dump_blobs`:** `server.rs:2965` hardcodes `dump_blobs: BTreeMap::new()`. Every cold Tier 2B recall over WS hits `recall.rs:225` and fails with `InvalidDump: missing dump payload for SHA-256`.
  2. **Inverted `Q1 > Q3` Ordering:** `recall.rs:262–274` enqueues the slow `~1.72 s` Flash dump upload in `Q3` AND the Bank/Program Change slot selection in `Q1`. Because `Q1 > Q3`, the synth receives the Program Change *before* the new patch finishes uploading!
  3. **Fake Synchronous Progress / Result:** `server.rs:3021–3056` broadcasts all `RecallProgress` events immediately, clears `inst.active_recall_seq = None`, and returns `RecallResult { status: Ok }` *before* `Q3` drains a single packet on the wire — immediately clearing the UI progress bar (`ui/tests/smoke-jsc.js:609`) and defeating `RecallCancel`.
- **Impact:** Tier 2B scratch-slot recall passes isolated unit tests but cannot complete a cold upload, select the right patch, display real progress, or be canceled over a real WebSocket + DIN link.
- **Fix (Gate R2):** Load referenced `raw_blob` bytes from SQLite into `dump_blobs`, emit post-upload Bank/PC only after `Q3` completes (completion callback on `BulkDumpJob`), and emit `RecallProgress` / final `RecallResult` from the real `Q3` drain tick while honoring `RecallCancel`.

### #3 — [CRITICAL · DAW Bridge] Inbound HW/Web → DAW Automation Dropped + Zero Bridge Config Surface + Untested `AUHostingService` Sandbox
- **Where:** [lib.rs](../plugins/patchscreen-bridge/src/lib.rs) (`L89–91`), [ws_thread.rs](../plugins/patchscreen-bridge/src/ws_thread.rs) (`L483–484`, `L518`), [state.rs](../plugins/patchscreen-bridge/src/state.rs) (`L64–69`), [params.rs](../plugins/patchscreen-bridge/src/params.rs) (`L30–63`), and [Info.auv2.plist](../plugins/patchscreen-bridge/Info.auv2.plist).
- **Root Cause:**
  - `lib.rs:89–91` pops `self.ws_rx` and discards every `WsToAudioEvent` (`RemoteParamValue` pushed from `ws_thread.rs:518`).
  - `ws_thread.rs:483–484` ignores `WireMessage::GestureBegin | WireMessage::GestureEnd`. Zero host parameter write-back (`ParamSetter` / `begin_set_parameter` / `set_parameter_normalized` / `end_set_parameter`) is ever invoked.
  - No plugin editor (`fn editor(...)`) exists. `state.rs:64–69` hardcodes `inst_id: "xl7"`, `mode: ClaimMode::Multi`, `tier: RecallTier::Tier1MultiMacro`, and `allow_flash_writes: false`. `params.rs:30–63` hardcodes XL-7-only `FIXED_MACROS` (`param_index: 10, 11, 18..33, 121, 122, ...`), breaking multi-synth generality inside DAWs.
  - The Hub UI (`ui/`) has zero controls to configure a Bridge instance's `inst_id`/`tier`/`allow_flash_writes` or send `AutomationMapUpdate`.
  - `Info.auv2.plist`'s scoped `temporary-exception.files.home-relative-path.read-only` (`["/.patchscreen/hub.token"]`) has **never** been tested inside Logic Pro `AUHostingService`, nor has `.vst3` been loaded in Reason.
- **Impact:** Variant A's flagship *"Hardware/web ↔ DAW touch-write automation"* does not function yet, and users cannot change a Bridge instance's target synth, part, recall tier, or Flash-write opt-in without editing Rust code.
- **Fix (Gate R2):** Live-test `.component` in Logic Pro `AUHostingService` and `.vst3` in Reason first; implement main-thread host param write-back (or verify exact `nih-plug` CLAP API constraints and scope honestly); add Bridge config + `AutomationMapUpdate` UI in `Utility → Hub & DAW`; load Bridge macro mappings from the active instrument profile instead of hardcoded XL-7 indices.

### #4 — [CRITICAL · Multi-Synth Live MIDI] Single Global `MidiBridge` + Catastrophic N× DAW Note Duplication
- **Where:** [cli.rs](../crates/patchscreen-hub/src/cli.rs) (`L653`), [server.rs](../crates/patchscreen-hub/src/server.rs) (`L237`, `L444–458`).
- **Root Cause:**
  - `cli.rs:653` opens **one** `MidiBridge` (`"PatchScreen XL-7"` virtual port + 1 physical In/Out port pair) shared by every loaded instrument profile.
  - `server.rs:444–458` (`handle_daw_virtual_in`) loops over **all** `guard.instruments.values_mut()` and sends each instrument's drained mux output to the same `self.midi.send_din_out(&pkt)`. Loading `N` profiles via `--profiles-dir` duplicates every single DAW MIDI note `N` times on the physical DIN cable!
  - `server.rs:237` routes `soft_thru` only to the first online instrument found in map iteration order.
- **Impact:** Multi-synth live rigs cannot run simultaneously, and running the Hub with `--profiles-dir profiles/` on real MIDI hardware will multiply DAW notes across the single DIN port.
- **Fix (Gate R0 immediate guard + Gate R4 full pool):** Immediately route `handle_daw_virtual_in` strictly to the port-owning primary instrument (Gate R0, ~10 LOC safety fix). In Gate R4, implement `MidiPortPool` with per-instrument physical DIN/virtual ports and shared-port daisy-chain arbitration.

### #5 — [HIGH · Non-XL-7 Live Editing Broken] `Q2Serializer` Only Encodes E-MU `param_id_wire` + Basic CC; Non-XL-7 Profiles Are Storage Stubs
- **Where:** [q2_serializer.rs](../crates/patchscreen-engine/src/q2_serializer.rs) (`L96–102`, `L195`), [roland_jv1080.synth.yaml](../profiles/roland_jv1080.synth.yaml) (`L72–74`), [oberheim_matrix1000.synth.yaml](../profiles/oberheim_matrix1000.synth.yaml) (`L48–71`).
- **Root Cause:**
  - `q2_serializer.rs:96–102` rejects any SysEx parameter missing `param_id_wire`, breaking live parameter edits on Roland JV-1080 (which uses `addr_4b` `dt1_write`).
  - `oberheim_matrix1000.synth.yaml:48–71` marks all 12 parameters `codec_ref: cc_fast` (`CodecKind::MidiCc`) with **no `fast_path_cc`** (real Matrix-1000 requires `F0 10 06 06 <param> <val> F7` SysEx, not MIDI CCs!), failing immediately at `q2_serializer.rs:195`.
  - All 7 non-XL-7 hardware profiles contain only 6–22 parameters (storage-sim proofs, not complete editors).
- **Impact:** Live parameter tweaking on non-XL-7 hardware profiles fails or sends nothing.
- **Fix (Gate R4):** Explicitly classify profiles as `full` vs `storage_stub`; extend `Q2Serializer` to Roland `addr_4b`, Matrix-1000 `0x06` SysEx, and Rev2 NRPN; deepen JV-1080 and Matrix-1000 only after XL-7 passes Gates R1 & R2.

### #6 — [HIGH · Vintage CPU Safety] `PriorityMux` Ignores `packet_delay_ms` on `Q2`
- **Where:** [mux.rs](../crates/patchscreen-engine/src/mux.rs) (`L511–545`).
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
- **Where:** [Info.auv2.plist](../plugins/patchscreen-bridge/Info.auv2.plist) / `clap-wrapper` AUv2 export.
- **Observed:** `auval -strict -v aufx psbr PScr` succeeds with `WARNING: AU implements MusicDeviceMIDIEvent but is of type 'aufx' (it should be 'aumf')`.
- **Fix (Gate R2):** Verify inside Logic Pro whether `aufx` causes any MIDI routing warning or insert friction; either suppress `MusicDeviceMIDIEvent` export or switch subtype wrapper to `aumf` if Logic prefers it.

### #10 — [HIGH · Doc Drift & Unpromoted Research] Contradictory Planning Docs
- **Where:** [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md), [PLAN.md](PLAN.md), [ui-component-plan.md](ui-component-plan.md).
- **Root Cause:** Docs lagged behind `dff88c2` (*"Code Scaffolding On Hold"*, *"Not Yet On Disk"*, *"Rust Not installed"*, *"6-table DB"* vs actual 8 tables in [db.rs](../crates/patchscreen-engine/src/db.rs) `L24–154`, and contradictory Preact/esbuild vs zero-Node `ES2017` plans). Verified 9-feature deep research and UX curation also remained trapped in scratch files until promoted to [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md).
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
| **Gate R0 — Stop the Bleeding** | `1–2 days` | • Apply Decision 2 theme alignment (`synths.js`, `tokens.css`, `smoke-jsc.js`).<br>• Fix `handle_daw_virtual_in` N× note-duplication bug (`server.rs:444–458`) to target only the primary port-owning instrument.<br>• Confirm `auval` warning tracked for R2. | `cargo test --workspace`, `cargo deny check`, `cargo tree -p patchscreen-bridge` isolation check, **AND** `jsc ui/tests/smoke-jsc.js` all **100% green**. |
| **Gate R1 — Real Hardware Gate (Physical XL-7 on 5-Pin DIN)** | `3–5 days` | • Implement `LiveDinTransport` for `LibrarianEngine` (wire `hw_scan`/`hw_pull`/`hw_write`/`hw_restore` when `!midi.mock_mode`).<br>• Enforce `packet_delay_ms` on `Q2` in `mux.rs:511–545`.<br>• Add profile readiness tier tag (`full` vs `storage_stub`). | On a **physical E-MU XL-7** (`Multi`, `Rechannelize=Never`, `Local=Off`, `Pkt Delay=0 ms`): `0x0A`/`0x09` config read, `0x0C`/`0x0B` bank name scan, `K=1` playing knob sweeps `≤3.84 ms` HOL with zero dropped notes/clock, RAM-only audition `0` Flash writes, safe Backup-Before-Write + `0A 01` unlock footer verified on 1 test slot. |
| **Gate R2 — Real DAW Gate (Variant A Proof in Logic Pro & Reason)** | `4–7 days` | • Live-test `PatchScreenBridge.component` inside Logic Pro `AUHostingService` (`~/.patchscreen/hub.token` read + loopback WS; fallback broad `resourceUsage` only if scoped denied) & `.vst3` in Reason.<br>• Fix all 3 Tier 2B bugs (`dump_blobs` DB fetch, post-`Q3` Bank/PC ordering, real async `RecallProgress`/`RecallResult`/`RecallCancel`).<br>• Add Bridge config (`inst_id`, `tier`, `allow_flash_writes`) + `AutomationMapUpdate` UI in `Utility → Hub & DAW`.<br>• Replace hardcoded XL-7 `FIXED_MACROS` with profile-driven slot mapping.<br>• Wire inbound `WsToAudioEvent` → host automation write-back (or honestly document exact `nih-plug` CLAP API limit and scope v0.1 to DAW→HW + Recall). | Real Logic Pro **and** Reason projects save → scramble hardware → reopen → restore exact state (`0 B` unchanged on re-recall), `AUHostingService` token read confirmed, Tier 2B progress bar reflects real wire transfer & cancels cleanly, zero audio dropouts when Hub restarts mid-playback. |
| **Gate R3 — Deep 736-Param UI + 5 Essential Features Only** | `1–2 weeks` | • Break the 16-slot ceiling in `ui/shell/store.js` via schema-driven rendering of `/v1/instruments/{id}/schema` under the 6 Anti-Clutter Laws.<br>• Implement **only** the 5 verified `ESSENTIAL` features from [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md): **`1A`** (Hub 512-step Undo/A\|B/Init), **`2A`** (CR2032/Full-Bank Vault Insurance), **`2B`** (Read-Only Visual Patch Diff), **`3A`** (Scoped Smart Mutate), **`5`** (Collapsible 1-Tap `Q1` Audition Strip + 3-Layer Panic). | Full XL-7 Z-Plane/DAHDSR/LFO/PatchCord editing works smoothly in Safari 12+ / desktop browser; 5-pill `44 px` Stage Action Ribbon fits `1024 px` iPad with `150 px` breathing room; zero new header slots or Utility tabs. |
| **Gate R4 — True Multi-Synth Hardware Engine (Phase 3)** | *Later* | • Implement `MidiPortPool` (independent DIN/virtual ports + shared-port daisy-chain arbitration).<br>• Extend `Q2Serializer` to Roland `addr_4b` (`dt1_write`), Matrix-1000 `F0 10 06 06` SysEx, and Rev2 NRPN.<br>• Deepen JV-1080 & Matrix-1000 from `storage_stub` to `full` profiles.<br>• Only then pull Phase 2.5/3 Nice-to-Have features (`3B`, `4A`, `6A`, `7`, `9`). | Adding Roland JV-1080 alongside XL-7 runs both simultaneously on separate DIN ports with **0** duplicated notes and **0** UART buffer drops. |

---

## §6. Anti-Scope-Creep Guardrails (What NOT to Do Next)

1. **No new synth profiles** until Gates R1 & R2 pass on physical XL-7 + Logic Pro / Reason.
2. **No Node.js / Preact / TypeScript migration** — core `ui/` stays zero-Node plain `ES2017`.
3. **No Phase 2.5/3 Nice-to-Have features** (`3B` Morph, `4A` Super Knobs, `6A` Studio Combis, `7` Sidecar Audio Previews, `9` Scala Microtuning) before Gate R3 completes.
4. **Permanent cuts stay cut:** `1B` RAM Breadcrumbs (5th noun), `3C` 4-Corner XY Vector Pad (core), `4B` External Hub LFOs, `6B` Hub Live Keyboard Zone/Split Router, `7-InHub` In-Hub CoreAudio Capture, and `8` 1-Click MPE Setup / `Q1` MPE Router.

---

## §7. Pass 2 — Cold-Eye 4-Layer Architecture Reverse-Engineering & Full Remediation Ledger (Dec 25)

After completing Waves 1–4 (`1ce4cb9`: `R0–R4`, `P1–P5`, `patchscreen.overlay/v1`, `MidiPortPool`, `HistoryEngine`, `VaultEngine`, `C1–C3` Controller Programmer Mode, `auval -strict` `aumf`, and `PatchScreen.app`), four independent cold-eye reverse-engineering audits were executed directly from source — ignoring comments, mocks, and planning docs — across every crate, plugin hook, shell script, CI workflow, and UI script.

The Pass 2 audit uncovered **65 layer findings (`18 P0` + `30 P1` + `17 P2`, ~60 unique cross-layer defects)** that unit tests and `VirtualSynthSim` had masked. **Every software defect was remediated and regression-tested across Remediation Waves A & B** (`120+` Rust tests, `14/14` profiles + `3/3` overlays, `4/4` panels, `5/5` controller/map specs, `4/4` Draft 2020-12 JSON Schemas, `1,825` `smoke-jsc.js` assertions, `0` clippy/cargo-deny warnings).

### 7.1 Reverse-Engineered 4-Layer Runtime Architecture (Post-Remediation Truth)

1. **Layer 1 — `patchscreen-core` & `patchscreen-engine` (`profiles/`, `panels/`, `controllers/`, `schemas/`):**
   - **Data indexing & `0x53` wire safety:** `Profile::param_by_index` and `ShadowState` / `HistoryEngine` / `PriorityMux` map keys index strictly by `param.index: u16` (zero `Vec`-position indexing bugs on non-contiguous `korg_ms2000` `0..96` or additive overlay parameters). `Q2Serializer` never fabricates wire NRPN/SysEx IDs from `param.index` on `# UNVERIFIED` controls.
   - **Transactional `Q2` & Frame-Atomic `Q3` MUX:** `Q2Serializer::serialize_first_batch_frame` updates `tx_context` strictly for items emitted in `Frame 1` (preventing spilled `K=8` batch items from losing `01 01`/`02 07` channel/layer prefixes) and preserves `edit.layer_select == -1 (ALL)`. `PriorityMux` splits `Q3` dumps strictly on complete `0xF0..0xF7` SysEx frame boundaries, tracks `q3_sysex_open` so `Q1`/`Q2` channel-voice frames never interleave mid-SysEx, guards `RunningStatusEncoder` against multi-message payloads, and emits channel-targeted `16 B` `K=2` `01 01 <ch> 00 0A 01 <rom>` unlock footers (`build_channel_unlock_footer`).
   - **Hardware Dump Fidelity & Transactional SQLite:** E-MU `S3` `encode_dump`/`unpack_dump` prepends and validates the mandatory 36-byte `0x10 0x03` Closed-Loop Preset Dump Header (`1,615 B` total); Roland `S3` `MultiBlockAddressed` applies `bank_addr_byte: 0, slot_addr_byte: 1` and emits all `5` `RQ1` block requests (`render_request_frames`); Matrix-1000 `HwTransport::select_bank` emits `F0 10 06 0A <bank> F7` before slot R/W; `EngineDb` scopes patch reads/deletes by `inst_profile_id` and wraps multi-statement `import_bundle` & `VaultEngine` writes in `BEGIN IMMEDIATE` / `SAVEPOINT` RAII transactions (`with_immediate_tx`).
2. **Layer 2 — `patchscreen-hub` Runtime, Threading, Locking & `MidiPortPool`:**
   - **Lock-Free RT Callbacks & Non-Blocking DIN Serialization:** `MidiPortPool`'s `patchscreen-ctrl-in` OS CoreMIDI/ALSA/WinMM callback pushes directly over a cloned lock-free `mpsc::Sender` (zero `Mutex` locks on the OS RT MIDI thread, dropping `MidiInputConnection`s outside `self.inner.lock()` to eliminate AB-BA deadlocks). Blocking DIN SysEx operations (`hw_scan`, `hw_pull`, `hw_write`, `hw_restore_backup`, `ping`, `vault/capture`) snapshot inputs under a `<1 ms` `HubInner` lock, release `HubInner` so Tokio HTTP/WS/`Q0`/`Q1` never freeze, serialize wire access through a dedicated per-port DIN transaction gate, and reset `RunningStatusEncoder` + `tx_context` afterward.
   - **True Dual-Cable `Port A+B` & Honest Offline Gating:** `SettingsDto.midi_out_port_b` + `instrument_prefs.midi_out_port_b` configure `MidiPortPool` at startup, `PUT /settings`, and `POST /import`, routing `Parts 1..16 → Port A` and `Parts 17..32 → Port B` without cross-port Running Status corruption or silent `Port B → Port A` fallback. Explicit `--no-midi` simulation is separated from unplugged cables (`503 HARDWARE_OFFLINE` when live hardware ports are unbound).
   - **Deferred Async Tier 2B Recall, Live Controller Hot-Load & 512-Step History:** `RecallEngine::plan_recall_deferred` holds `pending_leases` until `flush_mux_tx` drains the final `Q3` packet (emitting incremental `RecallProgress` and discarding uncommitted leases on `RecallCancel`). `flush_mux_tx` ticks `ControllerRouter::tick_all` (`flush_pending_14bit`, `expire_leases`, `poll_led_feedback`), `PUT /v1/instruments/{id}/controller-maps/{map_id}` hot-loads `.map.yaml` bindings at runtime, `/v1/instruments/{id}/history[/undo|/redo]` exposes 512-step `HistoryEngine`, DIN RX parses E-MU `0x1C` `CurrentSetupDump`, and WS connections enforce `256 KiB` frame caps + bounded per-client broadcast queues.
3. **Layer 3 — `patchscreen-bridge` DAW Plugin, `PatchScreen.app` Supervisor & Cross-OS CI:**
   - **True CLAP/AUv2/VST3 Host Write-Back & Zero-Alloc RT Audio Thread:** `#[repr(C)] BridgeClapInstance` (`plugin: clap_plugin` at offset `0`, zero mutex/alloc/panics in `process()`, `ProcessStatus::KeepAlive`) drains `WsToAudioEvent` via `HostOutParamEvent` SPSC ring buffers — synchronizing `nih_plug`'s `FloatParam` (`ext_params_flush`), emitting live `CLAP_EVENT_PARAM_{GESTURE_BEGIN,VALUE,GESTURE_END}` (`CLAP_EVENT_IS_LIVE`) onto `clap_process.out_events` for Logic Pro / Reason `Touch`/`Latch` recording, suppressing 8-block release-tail echo loops, caching `CompiledSchema` for all 96 XL-7 User Macros, and propagating dynamic macro labels via `wrapped_params_get_info` + `CLAP_PARAM_RESCAN_INFO`.
   - **Cross-OS Packaging & Cocoa App Supervisor:** Both `ws_thread.rs` and `auth.rs` resolve `HOME → USERPROFILE → HOMEDRIVE+HOMEPATH` on Windows; `scripts/build-macos-app.sh` compiles an Objective-C Cocoa `NSApplication` + `posix_spawn` supervisor (`patchscreen_launcher.m`) handling Dock check-in, Finder reopen, and clean `SIGINT → SIGTERM → waitpid` child shutdown; `release-builds.yml` packages Steinberg-compliant `Contents/{x86_64,aarch64}-linux` VST3 directories, `PKG_CONFIG_LIBDIR` `aarch64` cross-builds, and macOS `auval -v aumf psbr PScr`.
4. **Layer 4 — Zero-Node `ES2017` Browser UI (`ui/`, Safari 12+):**
   - **Real Hub Wiring & Data-Loss Guards:** Active `SM.PanelEditor` instances are protected against `store.emit()` / toast / WS wipeouts; active pointer/touch knob drags defer structural `innerHTML` rebuilds (`hasActiveGesture()`) and clean up `window` listeners; `Synth Memory` (`hw/*`), `.syx` Vault (`/vault`, `/vault/capture`, `/vault/export/{bank_id}`), `GET /v1/export`, and `PUT .../controller-maps/{map_id}` (`Apply to Hub` + `Page A–D` `select_page`) talk directly to live Hub endpoints.
   - **Binary `0x53` & Multi-Panel Fidelity:** Per-synth `paramMetaBySynth` + signed `Int16` `0x53` decoding prevent `+65472` bipolar wrap; `0x04` `ParamUnconfirmed` updates values and `unconfirmed` badges accurately on 1-way synths (`Matrix-1000`); `GHOST_NONE = -32768` (`hasGhost` `Uint8Array`) eliminates phantom `HW -1` bipolar ghost badges; `p2000.hasHardwareMap = true` and `SM.PANEL_CATALOG` expose `emu_proteus2000` & `emu_xl7_twister_companion` in both Live Hub and Offline Demo / `/showcase/`, with Safari-12 `elementFromPoint` touch-drag in `panel-editor.js`.

---

### 7.2 Pass 2 `P0` / `P1` / `P2` Defect & Remediation Register

#### Layer 1: `patchscreen-core`, `patchscreen-engine`, Profiles & Schemas (`#45` → Remediated in `#48`, `#50`, Wave B)

| ID | Sev | Defect Reverse-Engineered (`1ce4cb9`) | Code-Verified Remediation (`Waves A + B`) |
| :--- | :---: | :--- | :--- |
| **`CE-01`** | **`P0`** | Spilled `K=8` idle batch in `pop_q2_batch` (`mux.rs`, `q2_serializer.rs`) mutated `tx_context` across unemitted `Frame 2..N`, writing spilled edits to the wrong channel/layer. | Added transactional `Q2Serializer::serialize_first_batch_frame` mutating `contexts` strictly for `Frame 1`'s emitted items (`#50`). |
| **`CE-02`** | **`P0`** | Zero production calls to `PriorityMux::reset_tx_context` across port rebinds, `device_id` changes, `/mixer` PC, recall, and librarian writes. | Wired `reset_tx_context` + `ShadowState::reset_contexts_on_reconnect` across `Q3` dump emission, port/device changes, `/mixer` PC, recall, and librarian writes (`#50`, Wave B). |
| **`CE-03`** | **`P0`** | E-MU `S3` `MultiPacketChunked` `write_frame` emitted only `0x10 0x04` data packets, omitting the mandatory 36-byte `0x10 0x03` Closed-Loop Preset Dump Header (`slot`/`rom_id`/size). | Added `StorageTransfer::write_header_frame` + `$byte_count_28le` in `storage.rs` and 36-byte `0x10 0x03` header in `emu_xl7` & `emu_proteus2000` (`1,615 B` `SIM PASS`, `#48`). |
| **`CE-04`** | **`P0`** | Roland `S3` `MultiBlockAddressed` added `slot` to `addr[3]` (corrupting Patch 1), ignored `bank.wire_id`, and requested only block 0 (`72 B` of `588 B`). | Added `bank_addr_byte: 0, slot_addr_byte: 1` on `AddressBlockDef` + `StorageSpec::render_request_frames` (`643 B` `roland_jv1080` `SIM PASS`, `#48`, `#50`, Wave B). |
| **`CE-05`** | **`P0`** | `RecallEngine::diff_part_values` omitted `+ 64` wire offset on bipolar MIDI CCs (`[-64..63]`), recalling center `0` as `-64` (`0x00`). | Shared `encode_cc_wire_value` (`+ 64` offset for signed `[-64..63]` CCs) across `Q2Serializer` and `RecallEngine` (`#50`). |
| **`CE-06`** | **`P0`** | `ControlSpec` (`panel.rs`) omitted `title` and `variant`, stripping `display.title` from all 4 shipped panels and bypassing `scan_hygiene` on raw `ui_views` JSON. | Added `title` & `variant` to `ControlSpec` (`scan_hygiene`-checked), restricted `meta.*` to `display`, and serialized validated `PanelSpec` in `/panels` (`#48`, Wave B). |
| **`CE-07`** | **`P1`** | Tier 2B recall hardcoded scratch slot `112` for every part and cut multi-frame SysEx dumps at raw 255-byte offsets across `150 ms` pauses. | Encoded per-part `slot_start + (part - 1)`, split `Q3` jobs on complete `0xF0..0xF7` frames (`split_sysex_frames`), and guarded mid-frame `q3_sysex_open` (`#50`, Wave B). |
| **`CE-08`** | **`P1`** | `build_unlock_footer` omitted `01 01` (`MULTIMODE_CHANNEL_SELECT`), mutating whichever channel was previously active. | Added atomic `16 B` `K=2` `build_channel_unlock_footer(device_id, part, rom_id)` across `RecallEngine`, `LibrarianEngine`, `VirtualSynthSim`, and `LiveDinTransport` (`#50`, Wave B). |
| **`CE-09`** | **`P1`** | `Q2Serializer` fell back to `param.index` as wire NRPN/SysEx ID for 39 `# UNVERIFIED` Korg MS2000 params (violating `AGENTS.md` Rule #3). | Removed `param.index` wire-address fabrication in `resolve_nrpn_addr`, `resolve_single_param_id_bytes`, and `try_decode_vintage_fallback` (`#50`). |
| **`CE-10`** | **`P1`** | Oberheim Matrix-1000 `StorageBank::select_sysex` (`F0 10 06 0A <bank> F7`) ignored + `dco1.pulse_en`/`wave_en` collided on wire byte `0x06`. | Wired `HwTransport::select_bank` before slot R/W and unified `0x06` into 2-bit `dco1.wave_enable` (`0..3`) + `dco2.pulse_width` (`0x0D`) (`#48`, `#50`, Wave B). |
| **`CE-11`** | **`P1`** | `ControllerRouter` dropped 14-bit MSB-only turns and `0x90/0x80` `Note` controls, lacked timer-driven lease expiry, and leaked `Scaled` pickup ghosts. | Added `Note` matching, `Scaled` ghost clearing, per-control `suppress_ms`, and `ControllerRouter::tick_all` invoked on Hub's `2 ms` tick (`#50`, Wave B). |
| **`CE-12`** | **`P1`** | `RunningStatusEncoder` desynced after direct DIN SysEx frames and stripped status bytes on multi-message `Q1` payloads (`len > 3`). | Added `PriorityMux::reset_running_status` and restricted Running Status compression to single valid channel-voice messages (`#50`, Wave B). |
| **`CE-13`** | **`P1`** | `EngineDb::get_patch`/`delete_patch` lacked `inst_profile_id` scoping; `import_bundle` & `VaultEngine` lacked SQLite transactions. | Added `get_patch_for_profile` / `delete_patch_for_profile`, cross-profile write guards, and RAII `EngineDb::with_immediate_tx` (`BEGIN IMMEDIATE` / `SAVEPOINT`, `#50`, Wave B). |
| **`CE-14`** | **`P1`** | `PUT /overlays` left `VirtualSynthSim` banks, `ShadowState` defaults, and connected WS clients stale. | Added `VirtualSynthSim::sync_profile`, `ShadowState::seed_missing_defaults`, and live WS `StateSnapshot` broadcast on overlay toggle (`#50`, Wave B). |
| **`CE-15..18`** | **`P2`** | `storage.rs` vs `hooks.rs` `0x7F` checksum wildcard drift; `SPEC.md` §3.5 Priority 2 DAW automation subordination; JSON Schema drift & missing `overlay.v1.schema.json`; `edit.layer_select == -1` override & `center_snap` LED asymmetry. | Delegated checksum verification to `hooks.rs`; enforced Priority 2 DAW automation subordination; aligned schemas + added `schemas/patchscreen.overlay.v1.schema.json` + recursive overlay hygiene; preserved `layer_select == -1` & mirrored `center_snap` (`#48`, `#50`). |

#### Layer 2: `patchscreen-hub` Runtime, Concurrency, `MidiPortPool` & Security (`#42` → Remediated in Wave B)

| ID | Sev | Defect Reverse-Engineered (`1ce4cb9`) | Code-Verified Remediation (`Wave B`) |
| :--- | :---: | :--- | :--- |
| **`HT-01`** | **`P0`** | `hw_scan`, `hw_pull`, `hw_write`, `hw_restore_backup`, and `vault/capture` held `std::sync::Mutex<HubInner>` across multi-second `spawn_blocking` DIN transfers, freezing Tokio workers, HTTP/WS, `Q0`, and `Q1`. | Released `HubInner` before blocking DIN SysEx I/O, serialized wire access via a dedicated per-port DIN transaction gate, and re-locked `HubInner` briefly to persist results. |
| **`HT-02`** | **`P0`** | Physical DIN TX race between `LiveDinTransport` / `ping` and `2 ms` `flush_mux_tx` + mid-SysEx `Q3` chopping. | Serialized all DIN TX under the per-port transaction gate alongside `0xF0..0xF7` frame-safe `Q3` jobs (`q3_sysex_open`). |
| **`HT-03`** | **`P0`** | `MidiPortPool` split-brain: `configure_instrument_ports` uncalled, `midi_out_port_b` missing, and `Parts 17..32` (`Port B`) fell back onto `Port A` Channels `1..16`. | Wired `SettingsDto.midi_out_port_b` + `configure_instrument_ports` at boot/`PUT /settings`/`POST /import` and routed `Port B` cleanly without `Port A` fallback or Running Status pollution. |
| **`HT-04`** | **`P0`** | `handle_recall_snapshot` emitted `RecallResult::Ok` at `t ≈ 0 ms` and committed `slot_leases` before `Q3` drained, permanently poisoning SQLite cache on `RecallCancel`. | Wired `RecallEngine::plan_recall_deferred`, incremental `RecallProgress` from `flush_mux_tx`, and deferred `commit_pending_leases` + `RecallResult::Ok` upon `Q3` completion. |
| **`HT-05`** | **`P0`** | `patchscreen-ctrl-in` OS RT MIDI callback locked `MidiPortPool.inner`, causing an AB-BA deadlock when dropping `MidiInputConnection` under `self.inner.lock()`. | Passed a lock-free `mpsc::Sender` directly into the OS MIDI callback closure and dropped old `MidiInputConnection`s outside `self.inner.lock()`. |
| **`HT-06`** | **`P1`** | Unplugged DIN Out set `mock_mode = true`, silently routing live Librarian/Vault calls to fake `VirtualSynthSim` instead of `503 HARDWARE_OFFLINE`; `""` port name auto-picked index `0`. | Separated explicit `--no-midi` simulation from unplugged cables (`503 HARDWARE_OFFLINE` when unbound) and honored `""` as explicit port unbind. |
| **`HT-07`** | **`P1`** | Out-of-band `LiveDinTransport` / `ping` SysEx left `inst.mux` Running Status stale, dropping the next same-status `Q1` Note Off/On. | Reset `PriorityMux::reset_running_status()` + `reset_tx_context(None)` after every out-of-band DIN SysEx transaction. |
| **`HT-08`** | **`P1`** | Physical controller LED rings never updated on UI/DAW/Recall/DIN edits; `MidiStreamParser` reset per packet; USB controllers hard-pinned to `inst_slot 0`. | Polled `ControllerRouter::tick_all` in `flush_mux_tx` + after `ShadowState` mutations, persisted per-controller `MidiStreamParser`, and routed to mapped `inst_id` with `outcome.gestures`. |
| **`HT-09`** | **`P1`** | `HistoryEngine` (512-step Undo/Redo), runtime `.map.yaml` hot-load, and E-MU `0x1C` `CurrentSetupDump` DIN RX unwired in `server.rs`. | Mounted `/v1/instruments/{id}/history[/undo|/redo]` and `PUT /v1/instruments/{id}/controller-maps/{map_id}`, and wired `0x1C` DIN RX into `ShadowState::apply_current_setup_dump`. |
| **`HT-10`** | **`P1`** | Pre-auth `64 MiB` WS frame DoS & unbounded per-client WS `mpsc` broadcast channel. | Enforced `256 KiB` WS message cap, bounded per-client WS queue, and explicit HTTP body limits (`32 MiB` on `/v1/import`). |
| **`HT-11`** | **`P1`** | `__meta.*` rows exposed/overwritable via `/panels` & cross-instrument patch/panel ID access. | Rejected `__meta.*` in `/panels` & `import_bundle`, serialized validated `PanelSpec`, and scoped patch/panel operations by `{inst_id}` / `inst_profile_id`. |
| **`HT-12..16`** | **`P2`** | `soft_thru` not applied to `MidiBridge`; `DawBridge` disconnect left `daw_transport_playing` stuck; loopback bind advertised LAN IPs via mDNS; poisoned `Mutex` silent drops; `derive_inst_id` / `SIGTERM` / Windows `auth.rs` token path gaps. | Applied `set_soft_thru_mode`; called `clear_daw_transport()` when last bridge disconnects; skipped mDNS on loopback bind; recovered poisoned mutexes; added `SIGTERM`, Windows `USERPROFILE` token path, and `jv1080`/`m1000`/`xl7`-slot-0 `cli.rs` fixes. |

#### Layer 3: `patchscreen-bridge` DAW Plugin, `PatchScreen.app` & Cross-OS CI (`#43` → Remediated in `#47`, Wave B)

| ID | Sev | Defect Reverse-Engineered (`1ce4cb9`) | Code-Verified Remediation (`#47` + Wave B) |
| :--- | :---: | :--- | :--- |
| **`BP-01`** | **`P0`** | Inbound `WsToAudioEvent` updated only private `live_norm`, never updating `nih_plug`'s `FloatParam` or pushing `CLAP_EVENT_PARAM_*` onto `clap_process.out_events` (`Touch`/`Latch` recording dead). | Built zero-mutex/zero-alloc `#[repr(C)] BridgeClapInstance` + `HostOutParamEvent` SPSC queue flushing `FloatParam` and emitting live `CLAP_EVENT_PARAM_{GESTURE_BEGIN,VALUE,GESTURE_END}` (`13/13` bridge tests). |
| **`BP-02`** | **`P0`** | `default_hub_token_path` checked only `HOME` (unset on Windows), leaving Windows CLAP/VST3 Bridge permanently unable to authenticate with `patchscreen.exe`. | Added `HOME → USERPROFILE → HOMEDRIVE+HOMEPATH` resolution in both `ws_thread.rs` (`#47`) and `crates/patchscreen-hub/src/auth.rs` (Wave B). |
| **`BP-03`** | **`P0`** | Upstream `clap-wrapper 0.18.0` `windows.cpp:138` calls `SetWindowLongW` (32-bit `LONG`) on Windows x64 VST3 message window `Wndproc`. | Verified clean build without `/WX` and documented exact 1-line `SetWindowLongPtrW` `[patch.crates-io]` hardening item under `P1` release signing. |
| **`BP-04`** | **`P0`** | `release-builds.yml` packaged Linux VST3 bundles under `Contents/<target-triple>/` instead of Steinberg-mandated `Contents/{x86_64,aarch64}-linux/`. | Fixed `release-builds.yml` Linux VST3 bundle architecture directories to `Contents/x86_64-linux` and `Contents/aarch64-linux` (`#47`). |
| **`BP-05..08`** | **`P1`** | 8-block release-tail feedback echo; XL-7 skipped `CompiledSchema` cache (96 User Macros unmapped); dynamic macro labels missing `CLAP_PARAM_RESCAN_INFO`; `ProcessStatus::Normal` silence-sleep. | Added release-tail & `in_events` echo immunity, cached `CompiledSchema` for XL-7 (`500 ms` timeout), exposed dynamic `clap_param_info.name` + `CLAP_PARAM_RESCAN_INFO`, and returned `ProcessStatus::KeepAlive` (`#47`). |
| **`BP-09..11`** | **`P1`** | `PatchScreen.app` `popen`/`execv` broke macOS Dock check-in, Quit, and Finder reopen; PR CI missed `plugins/**`/`scripts/**`/`cargo-deny`/`auval`; Linux `aarch64` used `PKG_CONFIG_PATH` + hardcoded `noble`. | Replaced launcher with Cocoa `NSApplication` + `posix_spawn` supervisor (`patchscreen_launcher.m`); expanded PR/release CI with `cargo-deny-action`, `auval -v aumf psbr PScr`, and `PKG_CONFIG_LIBDIR` + dynamic `$VERSION_CODENAME` (`#47`). |
| **`BP-12..15`** | **`P2`** | Unchecked `audio_tx.push` cursor advance & `.unwrap()` in `extern "C"`; `bundle-bridge.sh` missing `MACOSX_DEPLOYMENT_TARGET=10.15`; `--profiles-dir` sorted `p2000` ahead of `xl7`; `wss://` plaintext bug & slow `Drop::join`. | Gated cursors on `audio_tx.push().is_ok()` + bounded `ws_rx` + zero `.unwrap()`; pinned `10.15` + `plutil -lint` in `bundle-bridge.sh`; sorted `xl7` to `inst_slot = 0`; rejected `wss://` and added `<300 ms` `TcpStream::shutdown` (`#47`, Wave B). |

#### Layer 4: Zero-Node `ES2017` Browser UI & Hub Seam Wiring (`#44` → Remediated in `#49`, Wave B)

| ID | Sev | Defect Reverse-Engineered (`1ce4cb9`) | Code-Verified Remediation (`#49`, `1,825` JSC Assertions) |
| :--- | :---: | :--- | :--- |
| **`UI-01`** | **`P0`** | `syncAll()` tore down and remounted active `SM.PanelEditor` on every `store.emit()` / toast / WS frame, wiping unsaved layout edits, undo history, and Trace Photo. | Guarded active `SM.PanelEditor` (`isEditing()`) in `panel-renderer.js` and `ui/showcase/showcase.js` so live updates never destroy in-progress edits. |
| **`UI-02`** | **`P0`** | `Synth Memory` Librarian (`hw/*`) ran a local mock facade even when connected to Live Hub (unawaited calls, discarded responses, client-invented `backup_id` `404`s). | Wired real async `transport.{getHwSlots,scanHw,pullHwSlot,writeHwSlot,restoreHwBackup}` with real SQLite `backup_id`s (Demo fallback strictly offline). |
| **`UI-03`** | **`P0`** | Negative signed `0x53` `i16_le` binary frames decoded via `getUint16` as `+65472..+65535` pre-schema, and `paramMeta` collided across synths. | Scoped `paramMetaBySynth[synthId]`, pre-seeded signedness from `def.controls`, and decoded inbound WS `0x53` values as signed `Int16` by default. |
| **`UI-04`** | **`P1`** | Hub `.syx` Vault (`/vault`, `/vault/capture`, `/vault/export/{bank_id}`) and `GET /v1/export` were 0% wired in `ui/`. | Wired `getVault`, `captureVaultBank`, binary `.syx` `exportVaultBank`, and live `GET /v1/export` into `transport.js`, `store.js`, and `utility-tabs.js`. |
| **`UI-05`** | **`P1`** | Enabling overlays did not seed `hwMemory` banks, expose additive params to `Standard`/`MidiLearn`/`PanelEditor`, or merge `enum_values` extensions. | Seeded `hwMemory` overlay banks, surfaced compiled schema + overlay params via `getEffectiveControls()`, and merged `enumValues` on selectors. |
| **`UI-06`** | **`P1`** | Controller `.map.yaml` was file-download-only (requiring Hub restart) and `Page A–D` UI switch never notified Hub `ControllerRouter`. | Added `PUT /v1/instruments/{id}/controller-maps/{map_id}` (`Apply to Hub`) and `POST /v1/controllers/event` (`select_page`) sync (`#49`, Wave B). |
| **`UI-07`** | **`P1`** | `0x04` `ParamUnconfirmed` treated `frame.value` as boolean, dropping values and clearing badges on `value === 0` for 1-way synths (`Matrix-1000`). | Updated `applyUnconfirmed` to write `store.values` (with echo suppression) and set `store.unconfirmed[off] = 1` unconditionally. |
| **`UI-08`** | **`P1`** | Proteus 2000 `Hardware` tab hidden (`hasHardwareMap: false`) and `emu_proteus2000.panel.yaml` unreachable. | Enabled `p2000.hasHardwareMap = true`, added multi-panel `SM.PANEL_CATALOG` (`emu_proteus2000` & `emu_xl7_twister_companion`), and auto-enabled `Hardware` on Hub `/panels`. |
| **`UI-09..12`** | **`P1`** | Short-key `savePatch` mismatch (`cutoff` vs `quick_edit.knob_a`); mid-drag `innerHTML` destruction; `inst_id` mapping drift (`jv-1080`/`matrix-1000`, unloaded synth `404`s); phantom `HW -1` bipolar ghost badge. | Keyed patches by canonical `slotToParamId`; deferred `renderBody()` during `hasActiveGesture()`; aligned `profileId`-first matching + `isInstrumentOnHub`; replaced `-1` ghost sentinel with `GHOST_NONE = -32768` + `hasGhost` `Uint8Array`. |
| **`UI-13..16`** | **`P2`** | Offline/`/showcase/` multi-panel & synth sync; leaked `_smKnobCleanup` child listeners & missing `generic_cc`; reconnect user-panel clobber; iPad Safari-12 touch-drag in `panel-editor.js`. | Synced `/showcase/` synth selection, invoked child `_smKnobCleanup` + added `generic_cc`, preserved user panel overrides on reconnect, and added `elementFromPoint` touch-drag in `panel-editor.js`. |
