# Feature Roadmap, Hardware Wire-Math & Anti-Clutter UX Curation

> **Status:** Verified 3-Stage Feasibility & UX Curation (Promoted from Swarm Research)  
> **Date:** December 2026  
> **Companion Docs:** [PLAN.md](PLAN.md) · [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) · [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) · [ui-component-plan.md](ui-component-plan.md) · [SPEC.md](SPEC.md)  
> **Hard Gate Dependency:** All Phase 2 features below are strictly gated behind **`Gate R0 → R1 → R2`** in [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) — **zero** feature work enters before physical XL-7 DIN MIDI and Logic Pro / Reason Total Recall pass live.

---

## 1. Master 9-Feature Triage Matrix (15 Evaluated Sub-Capabilities)

Every candidate feature was stress-tested against **31.25 kbps 5-pin DIN MIDI physics (`3,125 B/s`, `0.32 ms/byte`)**, real hardware CPU/memory limits, the **`0.00 ms` live audio RTL / zero-DSP Hub invariant**, Safari 12 (`ES2017`) compatibility, and permissive licensing (`deny.toml`).

| # | Feature / Sub-Feature | **Final Verdict** | Target Gate / Phase | Disclosure Tier | Verified Wire / Hardware Math & Curation Rationale |
| :-: | :--- | :---: | :---: | :---: | :--- |
| **1A** | **Fearless Editing Core:** Hub 512-Step Undo/Redo, `A \| B` Compare & Clean 1-Tap `Init Patch` | **`ESSENTIAL`** | **Gate R3 (`M2.1`)** | **L0 + L1** | Moves `U1` 16-slot client stub into `ShadowState` (`history.rs`, `gesture_begin`/`end` coalescing, DAW automation excluded, sorted diff-only `Q2` emit: `54.4 ms` GCRA / `41.0 ms` wire finish idle `K=8`, `237 ms` playing `K=1` for 12-param swap; `parameters[].default` Init excluding XL-7 `897`/`898`/`129`; Matrix-1000 `275 B` `0x0D` fast path). **Anti-clutter:** no permanent sibling `[Redo]` button — surface `[Redo]` inside 5 s Undo toast + `Cmd+Shift+Z` + Save menu. |
| **1B** | **RAM Breadcrumb Snapshots** *(5th persistence noun)* | **`IMPROBABLE / CUT`** | **CUT** *(Use `A\|B` or `Save Copy`)* | None | Breaks the locked **4-Noun Model** (`Synth · UI/View · Patch · Saved Config`) by inventing a redundant 5th noun alongside 512-step Undo, Slot B, `Save Copy`, and `Saved Config (snapshot)`. |
| **2A** | **CR2032 / Full-Bank "Battery-Death Insurance" Vault** *(Async `Q3` pause-on-play pull, SHA-256 dedup, plain `.syx` export, manual capture)* | **`ESSENTIAL`** | **Gate R3 (`M2.2`)** *(CLI post-R2)* | **L2 + L4** | **Hardware honesty:** XL-7/P2K is **Flash** (**no CR2032 battery!** — `1,627 B/preset` × `512` = `833,024 B` → **`4.44 min` / `4 min 27 s` DIN wire floor**, `4.7–7.4 min` wall time — zero false battery nags!). JV-1080 (`~42–43 s`), Matrix-1000 (`~28–32 s`), TX81Z (`~1.5 s`) are **CR2032 SRAM** (`user_storage_type: ram`). Content-addressed SHA-256 `vault_blobs` cuts 12 monthly XL-7 backups by **88%** (`9.9 MB → 1.18 MB`). Snoozable `>90 d` inline badge **only** for `ram` synths. |
| **2B** | **Visual Patch Diff** *(Read-Only Comparator · Phase 2.5 Cherry-Pick)* | **`ESSENTIAL`** *(Read-Only)* · **`NICE-TO-HAVE`** *(Cherry-Pick)* | **Gate R3 (`M2.2`)** · **Ph 2.5** *(Cherry-Pick)* | **L1 + L2** | ~150 LOC pure comparator (`0 B` MIDI); surfaces `unmapped_bytes_changed` honestly when raw blobs differ outside `field_map`. Opens from existing clickable `• Edited` pill (**0 new buttons**) & `Utility → Patches`. Keep Gate R3 drawer strictly **read-only**. |
| **3A** | **Scoped Smart Mutate** *(Bounded Gaussian Drift + Block Scope + Hard Safety Blocklist)* | **`ESSENTIAL`** | **Gate R3 (`M2.1`)** | **L0 + L1** | Upgrades locked Patch Safety Bar's naive uniform `±15%` client stub to Hub-side Gaussian drift (`mutate.rs`, zero extra crates via 20-line `SplitMix64` + Box-Muller) with hard `never` blocklist on MIDI ch, volume, tuning, amp attack/release. Fast burst (`29–64 ms` idle `K=8`, `115–314 ms` play `K=1`). |
| **3B** | **Continuous `A ↔ B` Morph Slider** *(Two-Phase Priority-Subset + Release Commit)* | **`NICE-TO-HAVE`** | **Phase 2.5 (`M2.4`)** | **L1 Only** | Naive 16–30 param SysEx drag collapses to `1.7–3.3 Hz` playing (`0.64–2.4 Hz` Matrix-1000). Viable **only** via integer deadband + live subset cap (`M=8` CC/idle `K=8`, `M=4` play `K=1`, `M=0` Step-and-Release on `≥40 ms` synths) + release commit. Tucked strictly inside `[A\|B\|▾]` popover. |
| **3C** | **4-Corner XY Vector Pad** | **`IMPROBABLE / CUT`** | **CUT from Core** *(Ph 3+ JS Stage only)* | None | 4-patch union (`30–60+` differing params) chokes 31.25 kbps DIN SysEx and breaks the frozen 7-primitive `patchscreen.view/v0.1` vocabulary. |
| **4A** | **Performance "Super Knob" Macros** *(1→4–8 scaled targets, CC-first, reserved `0x53` `0xFF00..0xFF07`)* | **`NICE-TO-HAVE`** | **Phase 2.5** | **L2 + L3** | Reuses 12-byte `0x53` frames via reserved `param_index` `0xFF00..0xFF07` (**0** protocol break, **0** new tables, **0** new primitives; `4×CC = 52.1 Hz` play; `4×cross-layer XL-7 K=2 = 9.8 Hz` w/ `25.6 ms` skew — surface live wire-budget pill & XL-7 CC tip). Guard `store.js` with dedicated `macroValues: Int32Array(8)` instead of expanding LUT. |
| **4B** | **External Hub-Generated Tempo-Synced LFOs** *(20–30 Hz over DIN)* | **`IMPROBABLE / CUT`** | **CUT** | None | 1–2 SysEx LFOs consume `57.6–153.6%` of `625 B/s` `Q2` play cap, cause 7-bit CC zipper noise & Nyquist aliasing, corrupt scalar `ShadowState`/DAW automation/echo matching, need µs `0xF8` PLL (`±5.8 BPM` raw USB jitter), and duplicate native synth/DAW LFOs. |
| **5** | **Collapsible 1-Tap Audition Strip** *(Note / Chord / 4-Note Riff + Hold + 3-Layer Panic)* | **`ESSENTIAL`** | **Gate R3 (`M2.1`)** | **L0 + L1 + L2** | Essential for keyboardless racks (`p2000`, `m1000`, `jv1080`, `tx81z`); mirrors physical XL-7/P2K `AUDITION` button. Direct `Q1` (`6–24 B/s`), bypasses DAW Virtual Out & `soft_thru`, auto-stops on DAW transport start, tracks exact active notes + `CC64/123/120` hard Panic. Strictly 5 modes (`Note · Maj · Min · m7 · Riff`); fused single pill `[▶│C3]`. |
| **6A** | **Multi-Synth "Studio Combi" Recall** *(Parallel DIN diff recall + shared macro + Combi Audition)* | **`NICE-TO-HAVE`** | **Gate R4 / Phase 3 (`M3.2`)** | **L2 + L3** | Parallel recall (`~316 ms` for XL-7+JV-1080+M-1000 across 3 independent ports; `~582–599 ms` daisy-chained; `0 B` unchanged). Strictly gated behind Gate R4 `MidiPortPool` + `saved_configs` `CHECK` rebuild (`'studio_combi'`). Hide `[Single\|Combis]` & `[+ New Combi]` when configured synths `< 2`. |
| **6B** | **Hub Live MIDI Keyboard Zone / Split / Transpose Router** | **`IMPROBABLE / CUT`** | **CUT** | None | Violates Explicit DAW Boundary; invites stuck-note & sustain-zone races; poorly duplicates Logic Track Stacks / Reason Combinator / Ableton Instrument Racks. |
| **7** | **2-Second Audio Previews in Patch Finder** *(Sidecar `.m4a` + Manual Attach; Ph 3 CLI Auto-Sampler)* | **`NICE-TO-HAVE`** *(In-Hub = **`CUT`**)* | **Ph 2.5** *(Sidecar)* · **Ph 3** *(L4 CLI)* | **L2 + L4** | **HARD CUT in-Hub CoreAudio** (breaks zero-DSP Hub, macOS TCC silent-zero mic trap, DAW Hog Mode). iOS 12 Safari rejects `.ogg`/`.opus` until iOS 18.4 → canonical `.m4a` AAC-LC (`~18–26 MB` / 1,000 clips in `~/.patchscreen/previews/<sha256>.m4a`), Bearer `fetch()` + sync-unlocked `webkitAudioContext.decodeAudioData()` callback. Ph 3 standalone CLI uses `cpal`+`hound` (`Apache-2.0`) + OS `afconvert`/external `ffmpeg`. **Icon rule:** **`[♪]`** for local 2 s audio clips vs **`[▶]`** for live MIDI audition; hide `[♪]` when absent. |
| **8** | **1-Click "MPE Setup" for Multitimbral 90s Racks** *(Setup Macro & `Q1` MPE Router)* | **`IMPROBABLE / CUT`** | **CUT** | None | 4-note MPE @ 100 Hz (`PB 3 B + CP 2 B + CC74 3 B`) = **`3,200 B/s` (`102.4%` DIN overflow**, `0%` Running Status savings) before Notes/Clock/`Q2`; XL-7/JV-1080/TX802 hard-cap symmetric bend at **`±12 st`**; Master Ch 1 Sustain (`CC 64`) fails on Member Ch 2–9; XL-7 `single_shared` edit buffer traps edits; stock M-1000 6809 chokes. Zero UI chrome. |
| **9** | **Drop-In Scala (`.scl` / `.kbm`) Microtuning Loader** *(MTS `408 B` + Ph 3 JV-1080/TX81Z)* | **`NICE-TO-HAVE`** | **Ph 2.5** *(L4 CLI)* · **Ph 3** *(L2 UI)* | **L2 (Gated) + L4** | XL-7/P2K & Prophet Rev2 natively take standard **`408 B` MMA MTS** (`130.56 ms` `Q3` stopped, 12 User tables, `1/64` st, `PRESET_KBD_TUNE` ID `923` = `12..23`, `mts_xor_7bit` hook). JV-1080 = `23 B` `DT1` 12-note octave only (strict reject non-12-note); TX81Z = `274 B` `LM  MCRTE1`; Matrix-1000/Blofeld = `none`. `tune` crate is `MIT`. Store drop-in files in `~/.patchscreen/tunings/` (**0 new SQLite tables**); DOM-omit UI on unsupported synths. |

### Triage Tally
- **`ESSENTIAL` (Gate R3 / Phase 2):** **5 capabilities** (`1A`, `2A`, `2B` Read-Only, `3A`, `5`)
- **`NICE-TO-HAVE` (Phase 2.5 / Gate R4 / Phase 3):** **5 capabilities** (`3B`, `4A`, `6A`, `7`, `9`) *(plus `2B` Cherry-Pick Apply)*
- **`IMPROBABLE / PERMANENTLY CUT`:** **6 capabilities** (`1B`, `3C`, `4B`, `6B`, `7-InHub`, `8`)

---

## 2. The 6 Hard Anti-Clutter UX Laws

Normative across all Phase 2+ work to keep the screen calm and prevent *"Midi Quest button-soup"*:

1. **Law 1 — 4-Noun Identity Header Freeze (`42 px`, 1 Line, Max 5 Slots):**  
   `[🔒 SYNTH: <Name> ▾]` · `[UI: <Named View> ▾]` · `Ch 01 · <Patch> • [Cfg: <Name>]` · `[● MAIN | UTILITY]` · `●` (Hub/DAW health). **Zero** feature buttons (Audition, Undo, Diff, Mutate, Vault, Tuning, Macro, Combi) may ever enter the top `42 px` header.
2. **Law 2 — Top-Level Navigation Freeze (2 Screens, 4 Utility Tabs):**  
   Strictly `[MAIN | UTILITY]` and 4 tabs: **`Patches`** (Library + `HW Memory & Vault` sub-switch), **`Configs & Views`** (Named Views + Saved Configs + Super Knobs + conditional Combis), **`Synths`** (Hardware + Setup Checklist + MIDI-Learn + collapsed capability-gated Microtuning), and **`Hub & DAW`** (Bridge config/mapping + Tier 2B recall progress + `Q0–Q3` Diagnostics + `0x53` telemetry). Never add a 5th Utility tab.
3. **Law 3 — Frozen 7-Primitive View Vocabulary (`patchscreen.view/v0.1`):**  
   Strictly `part_strip`, `knob_grid`, `fader_bank`, `filter_curve`, `env_graph`, `mod_list`, `control_row` (+ `block_tabs`). Rejected: `xy_pad`, `audition_keyboard`, `macro_bar`, `diff_table`.
4. **Law 4 — 1-Row Main-Screen Stage Action Ribbon (`44 px`, Max 5 Right-Side Pills, Zero Duplicate Identity):**  
   Remove duplicate Synth Badge from `patch-bar.js`. Exact 5 right-hand pills (`458 px` total, leaving `150 px` calm whitespace on `1024 px` iPads):
   `[ ▶ │ C3 ]` · `[ ↶ Undo ]` · `[ A │ B │ ▾ ]` · `[ Mutate │ ▾ ]` · `[ Save ]`.  
   At most **1 floating L1 popover** open at a time (`0 px` layout shift; `Escape`/outside tap closes).
5. **Law 5 — Icon & Noun Disambiguation + Diagnostics Isolation:**  
   - **4 nouns frozen:** `Synth` · `UI/View` · `Patch` · `Saved Config`.
   - **`[▶]`** = Live Hardware MIDI Audition (`Q1` Note On/Off).
   - **`[♪]`** = Local 2-Second Recorded Audio Preview (`0 B` MIDI, shown **only** when clip exists).
   - Zero raw `0x03`/`0x04`/`Q2 B/s`/`Rev #` telemetry on Main Stage.
6. **Law 6 — Capability- & Count-Gating (Collapse-to-Zero Optional UI):**  
   If a synth lacks microtuning, DOM-omit the accordion. If `< 2` synths are configured, hide Combis. If a patch has no audio preview, hide `[♪]`. Destructive/long-running actions (`Vault Backup`, `Init Patch`, `HW Write`) live only in popovers, modals, or Utility tabs.

---

## 3. Tightened Placement Wireframes

### 3.1 Main Screen (`1024–1440 px` Desktop / iPad Landscape)

```text
╔══════════════════════════════════════════════════════════════════════════════════════════════════════════════╗
║ [🔒 XL-7 ▾] │ [UI: XL-7 4×4 Twin ▾] │ Ch 01 · Acid Bass 04 • [Cfg: Techno Live] │ [● MAIN | UTILITY] │ ● HUB ║  42px (5 slots MAX)
╠══════════════════════════════════════════════════════════════════════════════════════════════════════════════╣
║ [Acid Bass 04 ▾]  [• Edited (Diff)]  U0:014          [▶│C3]  [↶ Undo]  [A│B│▾]  [Mutate│▾]  [Save]           ║  44px (5 pills, 150px free)
╠═══════════════════════════════════════════╤══════════════════════════════════════════════════════════════════╣
║ MODE: [● QUICK EDIT] [MIX VOL] [PAN]      │ EXPANDED VECTOR DISPLAY  [● Z-PLANE] [DAHDSR] [CORDS] [ARP]      ║
║  (4×4 A–P Knobs — live schema-bound)      │ Layer: [L1●][L2][L3][L4] · Type: 4P Lowpass (01)                 ║
║                                           │ Live SVG Filter Curve / 6-Stage DAHDSR / PatchCords              ║
║  [Optional L3 Super Knobs (4A) appear     │ (Diagnostics, 0x03/0x04 & Q2 B/s live in Utility -> Hub & DAW)   ║
║   only when mapped in a Named View]       │                                                                  ║
╠═══════════════════════════════════════════╧══════════════════════════════════════════════════════════════════╣
║ 16-TRACK MULTI STRIP: [*01 DAW][02 ON][03 ON][04 MUT][05]...[16]                                             ║
╚══════════════════════════════════════════════════════════════════════════════════════════════════════════════╝

  L1 MUTUALLY EXCLUSIVE POPOVERS (0px resting footprint · max 1 open at a time · Esc dismisses):
  • [C3] on [▶│C3]      → [▶ Play][Hold] │ [Note|Maj|Min|m7|Riff] │ Root:[C3▾] │ [! Panic]
  • [▾]  on [A│B│▾]     → [Copy A→B] [Copy B→A] [Diff A vs B] │ (Ph 2.5) Morph A ──●── B
  • [▾]  on [Mutate│▾]  → Scope:[All Safe|Filter|Envs|Mod|FX|Arp] · Drift:[10%|22%|45%] · [Apply]
  • [• Edited (Diff)]   → Read-only changed-only diff rows + unmapped HW bytes footer (0 B MIDI)
  • [Save]              → Name + Mood Tags + [Save][Save Copy] │ Footer: [↺ Init Patch] [Redo]
```

**`1024 px` iPad Width Proof:** Left cluster (`~384 px`) + Right 5 pills (`458 px`) = **`842 px` inside `992 px` usable width (`150 px` breathing room)**; hide optional `U0:014` text below `900 px`.

### 3.2 Utility Screen (Strictly 4 Existing Tabs)

```text
║  [● Patches ]     [ Configs & Views ]     [ Synths ]     [ Hub & DAW ]                                       ║
```

- **`Patches`:** Sub-switch `[● Library] [HW Memory & Vault]`.
  - Library cards show **`[♪]`** *only* when a `.m4a` clip exists; `[Diff]` opens read-only comparator; `Attach Clip…` lives in card `[···]`.
  - `HW Memory & Vault` holds the Vault card (`"Full-Bank Flash Vault (~4.7 min · pauses on play)"` on XL-7 vs `"CR2032 RAM Vault (~28 s)"` + snoozable `>90 d` pill on SRAM synths) + `[Listen Manual Dump]` + cancelable progress + `.syx` export path.
- **`Configs & Views`:** Saved Configs (`[All | Single | Combis*]` hidden if `< 2` synths) + collapsed `▸ Super Knobs (0–8)` editor (Ph 2.5).
- **`Synths`:** Selected synth hardware drawer + Setup Checklist + `soft_thru` + 2nd-controller MIDI-Learn + collapsed `▸ Microtuning (Scala .scl/.kbm)` (Ph 3, DOM-omitted if `protocol == "none"`).
- **`Hub & DAW`:** DAW Bridge instance config & `AutomationMapUpdate` (added in **Gate R2**!), live Tier 2B progress + Cancel, `Q0–Q3` wire meters, `0x53` telemetry.

---

## 4. SQLite Schema & Dependency Impact Summary

| Gate / Phase | Features | New External Crates | SQLite Schema Delta (Baseline = **8 Tables** in `db.rs`) |
| :--- | :--- | :---: | :--- |
| **Gate R3 (`M2.1`)** | `1A` Undo/`A\|B`/Init · `3A` Scoped Mutate · `5` Audition Strip | **0** *(pure Rust)* | **0 new tables** (`history.rs`, `mutate.rs`, `audition.rs` in RAM). |
| **Gate R3 (`M2.2`)** | `2A` Vault Insurance · `2B` Read-Only Diff | **0** *(pure Rust)* | **3 content-addressed tables:** `vault_blobs`, `vault_runs`, `vault_entries` (88% dedup). |
| **Phase 2.5** | `3B` Morph · `4A` Super Knobs · `7` Sidecar Previews · `9` CLI Tuning | **0** *(Hub)* · `tune` (`MIT`, CLI) | 3 nullable columns on `presets` (`preview_sha256`, `preview_mime`, `preview_duration_ms`). **0** tables for tuning (`~/.patchscreen/tunings/`). |
| **Gate R4 / Phase 3** | `6A` Studio Combis · `7` CLI Auto-Sampler · `9` UI Tuning | `cpal`+`hound` (`Apache-2.0`, CLI only; OS `afconvert` / external `ffmpeg`) | 1 transactional `saved_configs` `CHECK` rebuild (`'studio_combi'`). |
