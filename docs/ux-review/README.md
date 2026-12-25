# PatchScreen — Adversarial UX Review (`ui/` Live ES2017 Codebase)

> **Status:** Dec 23–24 Waves + UX Lock-In Pass Implemented (`S-01`, `S-02`, `S-03`, `S-07` Locked) — See [05-implementation-progress-and-open-questions.md](05-implementation-progress-and-open-questions.md) & [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](../DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md)  
> **Scope:** `ui/` live zero-Node `ES2017` codebase (`shell/`, `components/`, `stages/`) evaluated across E-MU XL-7, E-MU Proteus 2000, and Oberheim Matrix-1000 (+ secondary roster references JV-1080, Blofeld, Prophet Rev2, TX81Z)  
> **Date:** December 2026  
> **Source:** 3-Angle Read-Only Adversarial UX Swarm (`#71`, `#72`, `#73`)  
> **Related Docs:** [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md) (`R0–R4` backend/engine gates) · [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md) (wire-math triage & 6 Anti-Clutter UX Laws) · [ui-architecture-and-concepts-plan.md](../ui-architecture-and-concepts-plan.md) · [ui-component-plan.md](../ui-component-plan.md)

---

## Methodology & Relationship to Prior Reviews

Three independent, read-only critics audited the live `ui/` codebase with **zero edits** to code, profiles, or specifications:

1. **Linguist Critic (`#73`)** — audited every user-facing string, tooltip, ARIA label, badge, and interaction cue for developer jargon leaks, overlapping terminology, and invisible affordances.
2. **Minimalist Critic (`#72`)** — audited visual density, whole-card/readout duplication, permanent vertical space hogs, and over-fragmented Settings/Utility navigation.
3. **Musician Critic (`#71`)** — walked real studio workflows across **E-MU XL-7**, **E-MU Proteus 2000**, and **Oberheim Matrix-1000** to uncover workflow dead ends, safety/correctness bugs, and evaluate 5 candidate new UI layout types.

**How this package complements existing docs:**
- **[ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md)** covers **backend, engine, MIDI wire, DAW bridge, and profile readiness** hardening gates (`R0 → R4`). This UX review adds the **musician-facing surface audit** on top of `ui/` without overriding those gates.
- **[feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md)** established **31.25 kbps DIN wire-math limits** and the **6 Anti-Clutter UX Laws**. Where our UX findings create tension with Laws 1, 2, or 4 (for example, Patch Browser promotion or `Multi / Mixer` access), those tensions are explicitly surfaced in **§4** for user sign-off.
- **Brand naming note:** Public-facing docs in [README.md](../../README.md) use the working product name **PatchScreen**, while internal code, crates, and older planning docs still use `synthmod` / `"Synth Modernizer"`. This review **never proposes `"SYNTHMOD"`** as a user-facing UI brand name.

---

## §1. Document Index & Reading Order

Read in order `01 → 04` for a full pass, or jump straight to the document matching your decision area:

| # | Document | Focus Area | ID Prefix | Key Counts | Best For |
| :-: | :--- | :--- | :---: | :--- | :--- |
| **01** | [01-linguistics-and-terminology-audit.md](01-linguistics-and-terminology-audit.md) | Jargon leaks, term conflicts, invisible affordances, Before → After rewrites & canonical UI glossary | `L-` · `T-` · `A-` | `42` jargon leaks (`L-01..L-42`) · `12` term conflicts · `9` invisible affordances · `14+` flagship rewrites | Copywriting, design system, accessibility & onboarding |
| **02** | [02-ui-declutter-and-consolidation.md](02-ui-declutter-and-consolidation.md) | Whole-card/readout duplication, vertical pixel budget, Utility IA restructure & ranked cut list | `D-` | `12` duplication clusters · `~140–234 px` `Standard` / `~107 px` outer (`+ ~44–68 px` inner) `Hardware` · `11` ranked actions (`P0–P2`) | Visual layout cleanup, responsive iPad fit & IA |
| **03** | [03-missing-workflows-and-bugs.md](03-missing-workflows-and-bugs.md) | Missing studio workflows, severity-ranked safety/correctness bugs & end-to-end friction walkthroughs | `W-` · `B-` | `10` missing workflows (`W-01..W-10`) · `9` bugs (`B-01..B-09`, incl. 1 Critical, 4 High) | Prioritizing safety fixes, store/UI wiring & backend tickets |
| **04** | [04-ui-layout-types-evaluation.md](04-ui-layout-types-evaluation.md) | Stress-test of 2-layout model, 5 candidate new UI types, archetype matrix & header nav options | — | `2 YES` · `2 MERGE` · `1 NO` · `7` synth columns across `4` archetypes | Product scope & top-bar navigation sign-off |
| **05** | [05-implementation-progress-and-open-questions.md](05-implementation-progress-and-open-questions.md) | Implementation ledger (Dec 22–24 waves + UX Lock-In) & deferred post-MVP gate tracker | `S-` | `B/C/L/T/A` + Design System + Lock-In implemented · `4` locked (`S-01/02/03/07`) · `4` deferred (`S-04/05/06/08`) | Tracking shipped fixes & deferred decisions |

---

## §2. Executive Findings Snapshot

| Metric | Finding | Primary Source |
| :--- | :--- | :--- |
| **Jargon leaks** | `42` exposed internal IDs (`L-01..L-42`: `tier2b_scratch_slots`, `S3/S2-Bank`, `U2 Live Binding`, `Q2 Wire Rate`), raw keys (`soft_thru` vs `softThru`, `experimental_hw_write`), protocol dumps (`4-Byte DT1/RQ1`, `Packed 7-to-8`), and dev phrasing (`Dry-Run Preview`, `Simulate CC`) | [01](01-linguistics-and-terminology-audit.md) |
| **Terminology conflicts** | `12` overlapping clusters — e.g., 3 names for 2 views, `Simple (8)` mislabeled `"8 Macros"`, `Patch` vs `Preset`, 5 save/send verbs, `Part`/`Track`/`Channel`, `Slot` collision, `HW 64 / Pickup / Ghost`, and Gear icon misdirection | [01](01-linguistics-and-terminology-audit.md) |
| **Invisible affordances** | `9` hidden interactions with no touch/visual cue (click-to-rename, double-click reset to saved, `Shift` / `>40 px` fine-drag latch, keyboard nudging, disabled `Hardware` tooltip swallowing, Learn label hijack, skin-only mod arc, Save keys, tiny renamed dot) | [01](01-linguistics-and-terminology-audit.md) |
| **Reclaimable main-screen height** | **`~140–234 px`** on `Standard` (`custom_grid`) and **`~107 px` outer (`+ ~44–68 px` inner OLED/matrix)** on `Hardware` (`xl7_hardware_map`), via 1-row Patch Bar fix (`shell.css:766-773` missing `display: flex`), demoting idle Broadcast Bar, removing `.sm-cg-foot`, and merging `Simple\|Deep` + `MIDI Learn` into the Part Strip | [02](02-ui-declutter-and-consolidation.md) |
| **Whole-card duplication** | `12` duplication clusters (`Synth Settings` rendered in 2 tabs, `Follow Mode` in 4 places, `Hub Status` pills duplicated & echoed in Diagnostics, XL-7 Part/Layer & values tripled, `.sm-xl7-hw-badge` breaking uniform 4×4 cells) | [02](02-ui-declutter-and-consolidation.md) |
| **Missing musician workflows** | `10` core gaps (`W-01..W-10`): offline/Demo visibility, main-screen patch stepping/search, Note Audition + Panic, `Init`/`Revert`/`Copy A→B`, `Redo`, parameter remapping, 16-ch overview, MIDI port pickers, complete 2nd-controller routing, and broadcast mute/HW name-length counter | [03](03-missing-workflows-and-bugs.md) |
| **Safety & correctness bugs** | `9` bugs (`B-01..B-09`): **1 Critical** (unconfirmed `Push Local` HW overwrite & patch `Delete`), **4 High** (local-only XL-7 `Mixer Vol`, optimistic save failure, broken Hub preset `Load`, WS typing-focus wipe mismatch), **2 Medium** (cosmetic `L1..L4`, 2nd-controller trap), **2 Low** (stale `'braun'` fallback + TX81Z curve label, `.sm-patch-bar` CSS bug) | [03](03-missing-workflows-and-bugs.md) |
| **Candidate new UI types** | **`YES` (2):** `Multi / Mixer` (multitimbral only) & `Patch / Library` (promoted out of Gear) · **`MERGE` (2):** `Perform` → `Simple (8)`, `Mod Routing` → `Deep (16)`/OLED once writable · **`NO` (1):** standalone `Controller Twin` | [04](04-ui-layout-types-evaluation.md) |

**One-sentence takeaway:** Before adding any new views or chrome, fix the **1-click unconfirmed overwrite/delete safety bugs**, make **connection/Demo state and patch browsing unmistakable**, collapse **`~140–234 px` (`Standard`) / `~107 px` outer + `~44–68 px` inner (`Hardware`) of duplicated chrome**, and replace **developer jargon with one calm musical glossary**.

---

## §3. Master Phased Remediation Roadmap (`P0 → P3`)

Cross-doc remediation items mapped strictly against the backend/hardware hardening gates in [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md) (`R0 → R4`). **Frontend polish never bypasses live XL-7 (`R1`) or Logic Pro / Reason (`R2`) verification gates where backend/wire work is required.**

| Priority | Theme | Cross-Doc Item IDs | Aligned `ADVERSARIAL-REVIEW` Gate | Scope & Dependency Note |
| :---: | :--- | :--- | :---: | :--- |
| **`P0`** | **Safety, Correctness & High-Impact Pixel Relief** *(UI-only or tiny bug fixes)* | ✅ **`B-01`** (2-step `Write to Slot` / `Delete`)<br>✅ **`B-03`** (honest save-failure status)<br>✅ **`B-04`** (strict `selectPatch`, no `patches[0]` fallback)<br>✅ **`B-05`** (`data-sm-keep-focus` guard)<br>✅ **`B-08`**, **`B-09`** (`.sm-patch-bar` flex, `'hardware'` fallback, TX81Z FM preview)<br>✅ **`D-01`..`D-03` (`P0` cuts)** & **`W-01`** (persistent status pill) | **Gate `R0`** *(UI done; `smoke-jsc.js` verification in progress)* | Landed in `ui/` ([05 §1](05-implementation-progress-and-open-questions.md)). Closes data-loss traps, restores typing focus, and reclaims **`~140–234 px` (`Standard`) / `~107 px` outer (`+ ~44–68 px` inner, `Hardware`)**. |
| **`P1`** | **Calm Copy, IA Deduplication & Local Editing Ergonomics** | ✅ **`L-01..L-42`** & **`T-01..T-12`** (plain-English copy & canonical glossary)<br>✅ **`A-01..A-09`** (visible discovery cues)<br>✅ **`D-04`..`D-12` (`P1/P2` cuts)** + **`S-01`** (`2-tab Setup \| Diagnostics` Gear bar)<br>✅ **`W-02`** (steppers + slide-out Patch Drawer `S-02`), **`W-04`**, **`W-05`**, **`W-10`** (`S-07` `PatchScreen` + `Label Sync`) | **Gate `R0`–`R1` prep** *(UI done; full `1A` Hub Undo in Gate `R3`)* | Landed in `ui/` ([05 §1](05-implementation-progress-and-open-questions.md)). `S-01`, `S-02`, `S-03`, and `S-07` are locked & implemented (Dec 24). |
| **`P2`** | **Core Studio Workflows & Promoted Views** *(requires real backend/wire support)* | ✅ **`W-08`** (live OS `MIDI In/Out` port dropdowns + hot-rebind + pairing, Dec 23)<br>✅ **`S-02` & `S-03` UI** (slide-out Patch Drawer + flat console tabs + `multi-mixer.js` client state)<br>🟡 **`B-02`** (client persistence done; CC 07 wire emit in `R1–R3`)<br>🟡 **`B-06`** (honest `L1..L4` tooltip; true layer isolation in `R3`)<br>⬜ **`W-03`** (MIDI-only `Q1` Audition + Panic — **`S-04`**, Gate `R3`) | **Gates `R1` → `R2` → `R3`** *(respects live XL-7 & Logic/Reason exits first)* | Tracked in [05 §2](05-implementation-progress-and-open-questions.md). Gated behind **`R1` (physical XL-7 DIN)** and **`R2` (Logic Pro / Reason Total Recall)** per [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md). |
| **`P3`** | **Deep Customization, Dedicated Controller Mode & Multi-Synth Parity** | ⬜ **`W-06`** (`Standard` parameter remapping — **`S-05`**, deferred)<br>⬜ **`W-09`** (Hub-side `ControllerPort` dedicated programmer mode — **`S-06`**, see [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](../DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md))<br>⬜ **Focus / Perform & Writable Mod Matrix** (**`S-08`**, post-`R3`/`R4`; MS2000 Virtual Patch 1–4 already renders inside `panel_renderer`)<br>⬜ **Non-XL-7 codecs & deep profiles** (JV-1080, Matrix-1000, TX81Z) | **Gates `R3` → `R4`** *(Phase 3 multi-synth engine)* | Explicitly excludes standalone **Controller Twin** skinning (verdict: `NO` in [04](04-ui-layout-types-evaluation.md)) and Phase 2.5/3 Nice-to-Haves until `R3` completes. |

---

## §4. Product Decisions Status (`S-01`..`S-08`)

> Full rationale, implementation pointers, and deferral gates live in [05-implementation-progress-and-open-questions.md §2](05-implementation-progress-and-open-questions.md#2-decision--deferral-status-s-01s-08):

- [x] **1. Gear Tab Structure (`S-01` — LOCKED & IMPLEMENTED):** Collapsed to **2 tabs: `Setup` \| `Diagnostics`** (`Patches` removed from Gear tablist).

- [x] **2. Patch Browser Entry Point (`S-02` — LOCKED & IMPLEMENTED):** Minimal **slide-out Patch Drawer** over full-screen editors (`460 px` on `≥768 px`, full-width on `<768 px`) via Patch Bar `Browse…`.

- [x] **3. `Multi / Mixer` & View Switcher (`S-03`/`S-03b`/`S-03c` — LOCKED & IMPLEMENTED):** Minimal **flat console view tabs** (text + `2 px` underline, zero pill boxes) beside Gear, auto-hiding unavailable views (`XL-7`/`MS2000`: `Standard · Hardware · Mixer`; `Proteus 2000`: `Standard · Mixer`; `Matrix-1000`: hidden completely), plus `ui/stages/multi-mixer.js`.

- [x] **4. Broadcast Bar Relocation (`C-02` — LOCKED & IMPLEMENTED):** Removed permanent idle footer; replaced with a dismissible 1-line `Label Sync` confirmation strip on rename + full history in `Diagnostics` event log.

- [x] **5. Naming, Single `Label Sync` Toggle & Brand (`S-07` — LOCKED & IMPLEMENTED):** **`PatchScreen`** user-facing brand (zero `"SYNTHMOD"` / `"SynthMod"`, incl. `index.html` header `aria-label="PatchScreen Navigation"`), calm single `Label Sync` toggle, and auto-hidden unavailable view tabs.

- [ ] **6. Deferred Gate Items (`S-04`, `S-05`, `S-06`, `S-08`):** MIDI-only `Q1` Audition (`R3`), parameter remapping / `L1..L4` isolation (`R3`/post-MVP), Hub-side dedicated controller programmer mode ([DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](../DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md)), and `Focus`/writable `Mod Matrix` (post-`R3`/`R4`).

---

## §5. Review Scope & Non-Goals

- **Read-only scope:** This UX review package contains **documentation only**. Zero files under `ui/`, `crates/`, `plugins/`, `profiles/`, or normative specification documents (`docs/SPEC.md`, `docs/PLAN.md`, `docs/IMPLEMENTATION-PLAN.md`, `docs/ADVERSARIAL-REVIEW.md`) were modified.
- **Does NOT alter backend specifications:** Wire protocols (`0x53`, JSON messages), SQLite tables, DAW Bridge plugin architecture, and clean-room profile schemas remain governed by [SPEC.md](../SPEC.md) and [IMPLEMENTATION-PLAN.md](../IMPLEMENTATION-PLAN.md).
- **Does NOT violate the DAW boundary:** No sequencer, piano roll, clip launcher, drum pads, or keyboard split/zone router features are proposed. Notes, sequencing, and arrangement stay in the DAW; **PatchScreen** stays focused on sound editing, custom naming, multitimbral balancing, and reliable patch recall.
- **Does NOT introduce a Node.js build step:** All recommended UI improvements remain compatible with the zero-Node, plain `ES2017` Safari 12+ frontend architecture.
