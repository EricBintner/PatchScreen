# UI Layout Types Evaluation & Navigation Options

> **Status:** For Review  
> **Scope:** Evaluation of existing 2-layout model + 5 candidate UI layout/view types across the synth roster  
> **Date:** December 2026  
> **Source:** Adversarial UX Audit — Musician Angle (`#71`)  
> **Related Docs:** [README.md](./README.md) · [01-linguistics-and-terminology-audit.md](./01-linguistics-and-terminology-audit.md) · [02-ui-declutter-and-consolidation.md](./02-ui-declutter-and-consolidation.md) · [03-missing-workflows-and-bugs.md](./03-missing-workflows-and-bugs.md) · [ui-architecture-and-concepts-plan.md](../ui-architecture-and-concepts-plan.md) · [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md)

---

## Executive Verdict

The current **2-Layout Model** (`Standard` + `Hardware`) solves the core dilemma well for single-patch editing—but it leaves two real studio jobs homeless (**multitimbral 16-part mixing** and **fast patch browsing**), while prematurely fragmenting other needs.

| Candidate UI Type | Verdict | Placement |
| :--- | :---: | :--- |
| **1. Multi / Mixer View** (16-part Preset + Vol + Pan + Mute + FX sends) | **`YES`** | New view — shown **only** on multitimbral synths (auto-hidden on Matrix-1000) |
| **2. Patch / Library View** (First-class Patch Browser) | **`YES`** | Promote **out of Gear** via Patch Bar `Browse…` (drawer or top-level view) |
| **3. Perform / Macro Strip View** (6–8 big touch controls) | **`MERGE`** | Fold into `Standard` → **`Simple (8)`** via a compact Focus / tablet-size mode |
| **4. Modulation / Routing View** (Editable PatchCords / Mod Matrix) | **`MERGE`** *(defer top-level)* | Upgrade existing `Deep (16)` matrix & XL-7 OLED `PatchCords` tab once backend writes exist |
| **5. Controller Twin View** (Mirroring 3rd-party MIDI knob boxes) | **`NO`** | Reject standalone view; solve inside `Standard` with grid shapes + MIDI Learn + real CC routing |

> **Guiding Principle:** No sequencer reinvention, no "Midi Quest button-soup." Every new view must serve a **distinct daily studio job** across the core goals (simple clear control + custom naming/broadcasting + patch saving) that cannot live cleanly inside an existing surface.

---

## §1. Stress-Testing the Current 2-Layout Model (`Standard` + `Hardware`)

Today's `ui/` implements two main-stage layouts (`ui/shell/app.js:132-136`):
- **`Standard`** (`custom_grid` — `ui/stages/custom-grid.js`): `Simple (8)` / `Deep (16)` knob grid + Filter/Env SVG curves + static Mod Matrix (in Deep) + compact Part/Layer strip.
- **`Hardware`** (`xl7_hardware_map` — `ui/stages/xl7-hardware-map.js`): E-MU XL-7 `4×4` Quick Edit knob matrix (`A–P`) + Expanded Vector Display + 16-Track selector strip.

How well does that hold up across our real synth archetypes?

| Synth Archetype | Examples in `ui/shell/synths.js` | `Standard` Verdict | `Hardware` Verdict | Where the 2-Layout Model Breaks Today |
| :--- | :--- | :--- | :--- | :--- |
| **Knob-rich multitimbral groovebox** | E-MU **XL-7** (`16` parts, `4` layers, `4×4` knobs, `hasHardwareMap: true`) | Great for focused 8-knob tweaking & renaming; missing param remap (`W-06`). | Strong spatial match to physical `A–P` knobs (`xl7-hardware-map.js`). | **No real 16-ch Multi/Mixer** (`Mixer Vol` is a broken local stub, `B-02`). `Patches` buried in Gear (`W-02`). `L1..L4` cosmetic (`B-06`). |
| **Knobless multitimbral rack** | E-MU **Proteus 2000**, Roland **JV-1080**, Waldorf **Blofeld** (`16` parts, `hasHardwareMap: false`) | Essential primary view; badly needs param remapping + working CC routing (`W-06`, `W-09`). | Correctly omitted—no physical knob matrix worth mirroring. | **No 16-ch Multi/Mixer at all** (can't see presets/vol/pan/mute across Ch 01–16; `part-strip.js` hides Ch 05–16 in a `<select>`). `Hardware` button shows dead disabled state (`B-07`). |
| **Mono-timbral 1-way rack** | Oberheim **Matrix-1000** (`1` part, `oneWay: true`, `hasHardwareMap: false`) | Ideal! Single-part collapse keeps screen calm. | Correctly omitted. | **Zero persistent `1-Way` status** (`W-01`), no live **8-char name truncation counter** (`W-10`), and **unconfirmed HW overwrite** (`B-01`). |
| **FM / Bi-timbral desktop & rack** | Yamaha **TX81Z** (`8` parts, 4-Op FM), Sequential **Prophet Rev2** (`2` parts, `hasHardwareMap: false`) | Works as a generic 8/16-knob grid. | Correctly omitted (Rev2 could *optionally* earn a community hardware map later). | **TX81Z plots FM operator level on a Filter curve (`B-08`)**; `8`-part TX81Z lacks a compact Multi overview; `Rev2` needs A/B layer clarity. |

**Takeaway:** The 2-layout model works remarkably well for **single-patch sound sculpting**, especially when knobless racks stay on `Standard`. The two genuine holes are **managing a 16-part multitimbral rig** (`Multi / Mixer`) and **finding/auditioning patches without leaving the studio flow** (`Patch / Library`).

---

## §2. Deep Evaluation of 5 Candidate UI Types

### 1. Multi / Mixer View — Verdict: **`YES`** *(Multitimbral Synths Only)*

- **Core User Need:** On an E-MU XL-7, Proteus 2000, JV-1080, Blofeld, or TX81Z, musicians routinely run **4–16 simultaneous parts** (pad on Ch 01, bass on Ch 02, stab on Ch 03, strings on Ch 07, percussion on Ch 10). Today you cannot see at a glance which preset lives on each channel, balance volumes/pans, mute a part, or tweak FX sends.
- **Synth Applicability:**
  - **Show on:** `xl7` (16-ch), `p2000` (16-ch), `jv1080` (16-ch), `blofeld` (16-ch), `tx81z` (8-ch), and compact 2-ch mode for `rev2`.
  - **Auto-hide on:** `m1000` (`multitimbral: false`).
- **Why It Earns a Dedicated View:**
  - You cannot cram 16 readable channel strips—each needing **Ch #, Preset Name, Volume fader/dial, Pan, Mute/Solo, and FX A/B sends**—into the compact bottom `part-strip.js` without creating unreadable micro-widgets.
  - It directly replaces XL-7's broken local-only `Mixer Vol` hack (`B-02` in `xl7-hardware-map.js:56,287-306`) with a **single unified view** shared across every multitimbral synth (XL-7 *and* Proteus 2000!).
- **Anti-Bloat Guardrails:**
  - Strictly mixer/multi parameters (Preset name/click-to-jump, Vol `CC 07`, Pan `CC 10`, Mute/Solo, FX Sends `CC 91/93` or XL-7 `CC 82/83`). **No** EQ graphs, fake VU meters without real audio, compressor plugins, or step/clip timelines.
  - Clicking a channel's **Edit** / header jumps straight to `Standard` or `Hardware` on that channel.
  - Responsive: 16 horizontal compact strips on desktop/iPad landscape, 2×8 or scrollable strip deck on smaller tablets.
- **Backend / Wire Dependencies:**
  - Unify `store.js:2879-2897` channel state (`volume`, `pan`, `mute`, `fxA`, `fxB`) with real `Q2` CC emit + Hub `ShadowState` persistence (`active_presets[ch]`).
  - Gate cleanly behind **Gate R1/R3** (`Q2` CC emit works already on XL-7; per-channel preset name sync uses `active_presets` already hydrated in `store.js:1140-1142`).
  - Must handle `31.25 kbps` DIN pacing cleanly on bulk "recall all 16 channel levels."
- **DAW Boundary Check:** Pass — managing a synth's internal multitimbral mix/preset allocation is instrument setup, not DAW sequencing or audio mixing.

---

### 2. Patch / Library View — Verdict: **`YES`** *(Promote Out of Gear!)*

- **Core User Need:** Loading, searching, tag-filtering, auditioning, and safely organizing **300–1,000+ patches** per synth is one of the **three headline goals** of the app—not a rare "Setting."
- **Synth Applicability:** Every synth in the roster (`xl7`, `p2000`, `m1000`, `jv1080`, `blofeld`, `rev2`, `tx81z`).
- **Why It Earns First-Class Promotion:**
  - Today it is buried **2 clicks deep** behind the Gear icon (`app.js:217` forces `openUtility('settings')`!) and hardware slot memory is **3 clicks deep** (`Gear → Patches → Synth Memory`).
  - Meanwhile, the main Patch Bar (`patch-bar.js:299`) offers only an unsearchable native `<select>`.
- **Recommended Form (Two Viable Patterns — see §4 for Sign-Off):**
  - **Option A — Slide-Over Library Drawer (Preferred for fast tweaking):** Triggered by clicking **`Browse…`** (or the patch name) in the Patch Bar. Keeps the live knobs/curves partially visible so you can search, filter by mood tags, click **`[▶]`** to audition, and immediately tweak Cutoff without losing context.
  - **Option B — Full Top-Level `Patches` View:** Cleaner on small iPads (`1024 px`) and when managing large **Synth Memory** bank tables, export/import backups, or Vault runs (`feature-roadmap-and-ux-curation.md` Feature `2A`).
  - *Best pragmatic combo:* Support **Option A/B from the same `Patches` component**, defaulting to a wide drawer on `≥1200 px` or clean full view on smaller screens—either way, **never buried inside Gear → Settings!**
- **Anti-Bloat Guardrails:**
  - Keep **two** clean sub-tabs inside `Patches`: `Library` (software patches + tags + search + `[▶]` MIDI audition + `[♪]` optional 2 s clip when present) and `Synth Memory` (bank/slot table with mandatory **2-step `Confirm Write`** fixing `B-01`).
  - Pair with `<` and `>` prev/next steppers right on the main Patch Bar (`W-02`) for eyes-closed cycling.
- **Backend / Wire Dependencies:**
  - Fix **`B-04`** (Hub preset `Load` fallback bug) and **`B-05`** (filter input focus wipe) immediately.
  - Live DIN `Scan` / `Pull` / `Write` / `Restore` depend on **Gate R1** (`ADVERSARIAL-REVIEW.md` `#1`).
- **DAW Boundary Check:** Pass — pure patch management and recall.

---

### 3. Perform / Macro Strip View — Verdict: **`MERGE`** *(Into `Standard` → `Simple (8)`)*

- **Core User Need:** Big, touch-friendly 6–8 named knobs/faders with bold custom scribble-strip labels for standing live playing or small iPads/tablets (e.g., iPad Mini on a synth stand).
- **Synth Applicability:** All synths.
- **Why It Should NOT Be a Separate Top-Level View:**
  - `custom_grid` **already** has a `Simple (8)` / `Deep (16)` toggle (`ui/stages/custom-grid.js:119-120`).
  - Creating a third top-level `"Perform"` view would duplicate the Patch Bar, knob rendering, rename/broadcast logic, MIDI Learn state, and navigation tabs—directly violating the calm, minimal surface goal.
- **How to Merge It Cleanly:**
  - Add a lightweight **`Focus`** toggle (or responsive tablet density class) inside `Standard` when `Simple (8)` is active:
    1. Collapse Filter/Env curves, toolbar chrome, and part-strip clutter.
    2. Expand the 8 knob cards to oversized touch-friendly targets (`≥64–80 px` dials, large bold custom names, crisp value readouts).
    3. Keep only essential safety controls visible: **Patch name + `<`/`>`**, **`[▶ | C3]` Audition**, **`Undo`**, and **`A | B`**.
  - **Future Phase 2.5 bonus:** When Hub-side **Super Knobs** (`feature-roadmap-and-ux-curation.md` Feature `4A`, `0xFF00..0xFF07`) land, they plug straight into those exact 8 slots—zero new view needed.
- **Backend / Wire Dependencies:** None required for the Focus/tablet sizing upgrade; `0xFF00..0xFF07` Super Knobs are Phase 2.5.
- **DAW Boundary Check:** Pass — pure tactile control and custom naming.

---

### 4. Modulation / Routing View — Verdict: **`MERGE`** *(Defer Top-Level Until Writable Backend Exists)*

- **Core User Need:** Editing E-MU **PatchCords** (24 cords per layer on XL-7/Proteus 2000) and **Matrix-1000** mod matrix (10 modulation paths) is genuinely important for serious sound designers.
- **Synth Applicability:** High value on `xl7`, `p2000`, `m1000`, `blofeld`, `rev2`; low/different on `tx81z` (FM algorithm routing).
- **Why NOT a Top-Level View Today:**
  - Right now, `synth.modRoutes` in `ui/shell/synths.js` (`L115-120,199-203,280-284`) consists of **3–4 hardcoded read-only display strings**. There is **no** Hub/SysEx write contract, **no** source/dest enum dropdowns, and **no** store mutation method in `store.js`.
  - Shipping a top-level `Modulation` tab today would be an empty, uneditable placeholder—pure bloat.
- **Staged Path Forward:**
  1. **Now / Gate R3 (`MERGE`):** Keep modulation inside **`Standard → Deep (16)`** (`custom-grid.js:324-326`) and the **XL-7 OLED `PatchCords` tab** (`xl7-hardware-map.js:246-252`). Clean up duplicate titles (noted in `02-ui-declutter-and-consolidation.md`).
  2. **Once Writable (`Gate R4+`):** Replace the static read-only `renderModMatrixHtml` list *in place* with editable `Source ▾ → Dest ▾ | Amount` rows (plus `+ Add Route` / delete / bipolar bar). Keep `Simple (8)` free of modulation clutter.
  3. **Revisit Top-Level Only If:** Full 24-cord E-MU per-layer editing proves too cramped inside `Deep (16)` during real studio use.
- **Backend / Wire Dependencies:** Requires deep synth profile parameter coverage beyond stubs (`ADVERSARIAL-REVIEW.md` `#5`) and `Q2` serialization for Matrix-1000 `0x06` / E-MU cord IDs.
- **DAW Boundary Check:** Pass — voice modulation is synth sound design, not sequencing.

---

### 5. Controller Twin View — Verdict: **`NO`** *(Bloat as a Standalone View)*

- **Core User Need:** Musicians with knobless racks (`p2000`, `m1000`, `jv1080`, `tx81z`) want a clear visual screen sitting above a physical desk knob box (e.g., DJ TechTools Midi Fighter Twister, Arturia BeatStep, Behringer BCR2000, Faderfox UC4) showing *"what does knob #5 on my box control right now?"*
- **Why a Standalone "Controller Twin" View Is Bloat:**
  - Attempting to draw photorealistic or 1:1 hardware twins of dozens of third-party MIDI controllers is a **bottomless maintenance and licensing trap**.
  - A knobless rack user doesn't actually want fake LED rings matching a BeatStep bezel photo—they want **fast mapping + working CC routing + huge custom scribble-strip names arranged in the same rows/columns as their box.**
- **Better Solution Inside `Standard` View (95% of Value, 5% of Complexity):**
  1. Add a tiny **Grid Shape** picker (`4×2`, `4×4`, `8×2`) inside `Standard` view so the cards visually mirror the physical rows/columns of a Twister (`4×4`), BeatStep (`8×2`), or compact 8-knob strip (`4×2`).
  2. Fix the broken `W-09` / `B-07` plumbing: add MIDI **port + channel + abs/rel + pickup takeover** to bindings and actually route incoming CCs into `store.setParam()`.
  3. Keep custom scribble-strip names prominent (and broadcast outward to controller OLEDs when supported!).
  4. Resolve the `app.js:121` / `store.js:1940` / `xl7-hardware-map.js:503` contradiction by keeping `Hardware` strictly for synths with real front-panel maps (`hasHardwareMap === true`).
- **DAW Boundary Check:** Pass — tactile hardware control & scribble-strip naming without duplicating DAW MIDI learn layers.

---

## §3. Synth-Archetype × UI-View Applicability Matrix

Legend: **`PRIMARY`** = default/essential · **`YES`** = available when relevant · **`MERGED`** = lives inside `Standard` / `Hardware` · **`HIDE`** = auto-hidden / omitted (never shown as a disabled dead button).

| UI View / Mode | **XL-7** *(16-pt, 4×4 knobs)* | **Proteus 2000** *(16-pt, knobless)* | **JV-1080** *(16-pt, knobless)* | **Matrix-1000** *(1-pt, 1-way)* | **Blofeld** *(16-pt, desktop)* | **Prophet Rev2** *(2-pt, bi-timbral)* | **TX81Z** *(8-pt, FM)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`Standard`** (`Simple 8` / `Deep 16` + Focus) | `YES` | `PRIMARY` | `PRIMARY` | `PRIMARY` | `PRIMARY` | `PRIMARY` | `PRIMARY` |
| **`Hardware`** (`1:1` physical knob mirror) | `PRIMARY` *(opt-in)* | `HIDE` | `HIDE` | `HIDE` | `HIDE` | `HIDE` *(future opt-in)* | `HIDE` |
| **`Multi / Mixer`** *(proposed `YES`)* | `YES` *(16 ch)* | `YES` *(16 ch)* | `YES` *(16 ch)* | **`HIDE`** | `YES` *(16 ch)* | `YES` *(2 ch A/B)* | `YES` *(8 ch)* |
| **`Patches` Browser** *(promoted `YES`)* | `YES` *(Lib + Mem)* | `YES` *(Lib + Mem)* | `YES` *(Lib + Mem)* | `YES` *(Lib + Mem)* | `YES` *(Lib + Mem)* | `YES` *(Lib + Mem)* | `YES` *(Lib + Bank)* |
| **`Perform / Focus`** *(merged)* | `MERGED` *(Simple 8)* | `MERGED` *(Simple 8)* | `MERGED` *(Simple 8)* | `MERGED` *(Simple 8)* | `MERGED` *(Simple 8)* | `MERGED` *(Simple 8)* | `MERGED` *(Simple 8)* |
| **`Modulation / Cords`** *(merged, deferred)* | `MERGED` *(Deep + OLED)* | `MERGED` *(Deep)* | `MERGED` *(Deep)* | `MERGED` *(Deep)* | `MERGED` *(Deep)* | `MERGED` *(Deep)* | `HIDE` *(FM algo)* |
| **`Controller Twin`** *(rejected)* | `NO` *(Grid shape)* | `NO` *(Grid shape)* | `NO` *(Grid shape)* | `NO` *(Grid shape)* | `NO` *(Grid shape)* | `NO` *(Grid shape)* | `NO` *(Grid shape)* |

---

## §4. Top-Bar Navigation Options & Simplicity Guardrails

### Hard Guardrails (Preserving a Calm Instrument Surface)
1. **Never** add a `"Panel"` button, wordy `"Custom Grid"` / `"1:1 Hardware Map"` prose, or `"SYNTHMOD"` branding in the top header.
2. Left side stays anchored to **`Active Device ▾`** (with online/demo/1-way status indicator clearly visible—fixing `W-01`).
3. **Never** show disabled dead buttons for unavailable views (e.g., hide `Hardware` on Proteus 2000 / Matrix-1000 and hide `Mixer` on Matrix-1000 rather than greying them out with swallowed tooltips).
4. **Keep top bar 1 single line (`~42–44 px`)** with generous whitespace on `1024 px` iPads.
5. **Note on `feature-roadmap-and-ux-curation.md` Law 2:** Law 2 locked `[MAIN | UTILITY]` with 4 Utility tabs (`Patches`, `Configs & Views`, `Synths`, `Hub & DAW`). Promoting `Patches` and `Multi / Mixer` onto the main stage view switch is a deliberate **UX trade-off** flagged in [README.md](./README.md) §4 for user sign-off.

---

### Three Concrete Header Options for Sign-Off

#### Option A — Compact View Switcher on Right + Patch Bar `Browse…` *(Recommended)*
```text
XL-7 (16-part, has Hardware Map):
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ [XL-7 ▾]  ● Live                [Pin|Follow]   [Standard | Hardware | Mixer]   [ ⚙ ]   │
└─────────────────────────────────────────────────────────────────────────────────────────┘
Patch Bar (1 line below):
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ [<] [Z-Plane Acid Line  ▾] [>]  [Browse…]  [• Edited]   [▶|C3] [Undo] [A|B|▾] [Mutate] [Save] │
└─────────────────────────────────────────────────────────────────────────────────────────┘

Matrix-1000 (1-part, no Hardware Map — automatically minimal!):
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ [Matrix-1000 ▾]  ● 1-Way                       [Pin|Follow]                    [ ⚙ ]   │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```
- **Pros:** Calmest header; **0** dead buttons on Matrix-1000; `Patches` is **1 click** away right where musicians already look (the Patch Bar) with zero extra header clutter; `Multi / Mixer` sits naturally beside `Standard` / `Hardware`.
- **Cons:** Adds one extra segment (`Mixer`) on multitimbral synths (still only 3 short words).

#### Option B — `Standard | Hardware | Mixer | Patches` All in Top-Right Segmented Group
```text
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ [XL-7 ▾]  ● Live      [Pin|Follow]   [Standard | Hardware | Mixer | Patches]   [ ⚙ ]   │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```
- **Pros:** Every primary destination is visible in the exact same segmented bar; `Patches` works well as a full-screen browser on smaller tablets.
- **Cons:** Busier on `1024 px` iPads when `Pin | Follow` + `Update Ready` are also visible; slightly tighter horizontal margin.

#### Option C — Keep Strictly 2-Screen `[MAIN | UTILITY]` (Law 2 Strict), Fix Tab Order Only
```text
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ [XL-7 ▾]  ● Live          [Standard | Hardware]   [Pin|Follow]   [Patches] [ ⚙ ]       │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```
- **Pros:** Smallest delta from `docs/feature-roadmap-and-ux-curation.md` Law 1 & Law 2; keeps `Mixer` inside `Hardware` mode (after fixing `B-02`)—though Proteus 2000 still needs `Mixer` access inside `Standard`!
- **Cons:** Leaves knobless multitimbral racks (`p2000`, `jv1080`, `blofeld`, `tx81z`) without a first-class 16-ch mixer unless they add a `Mixer` toggle inside `Standard`.

**Recommendation:** Adopt **Option A** — `Active Device ▾` + persistent status dot on the left, `[Standard | Hardware | Mixer]` (each auto-hidden when inapplicable) + `[Pin|Follow]` (only when Hub connected) + `[⚙]` on the right, and **`<` `[Patch]` `>` `Browse…`** right inside the 1-line Patch Bar. It keeps the header serene, eliminates dead controls, gives Proteus 2000 and XL-7 the same clean 16-ch Mixer, and brings Patches straight out of Settings.
