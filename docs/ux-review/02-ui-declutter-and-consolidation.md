# UI Declutter, Duplication & Consolidation Audit

> **Status:** For Review  
> **Scope:** `ui/` live ES2017 codebase (read-only audit — zero source edits made)  
> **Source:** Adversarial UX Audit — Minimalist Angle (Swarm Board `#72`)  
> **Companion Docs:** [README.md](./README.md) · [01-linguistics-and-terminology-audit.md](./01-linguistics-and-terminology-audit.md) · [03-missing-workflows-and-bugs.md](./03-missing-workflows-and-bugs.md) · [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md) · [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md)

**Core Principle:** *Every control must fight for its pixel budget. If an element is repeated, purely instructional, idle chrome, or buried behind the wrong screen, cut it, collapse it, or relocate it.*

### Files Audited
- `ui/shell/app.js` (379 lines)
- `ui/components/patch-bar.js` (557 lines)
- `ui/components/broadcast-bar.js` (78 lines)
- `ui/components/part-strip.js` (174 lines)
- `ui/components/midi-learn.js` (327 lines)
- `ui/components/utility-tabs.js` (1,457 lines)
- `ui/stages/custom-grid.js` (378 lines)
- `ui/stages/xl7-hardware-map.js` (619 lines)
- Supporting CSS verified: `ui/shell/shell.css`, `ui/components/components.css`

---

## 1. Whole-Card, Control & Readout Duplication Audit (`D-01`..`D-12`)

Every item below renders the exact same information, card, or control in multiple places — creating drift, scroll bloat, and ambiguity over which copy is authoritative.

### `D-01` — Entire `Synth Settings & Experimental Hardware Writes` Card Duplicated Across Two Tabs
- **Where:**
  - **Synths & MIDI tab:** `ui/components/utility-tabs.js:702` → `renderSynthSettingsCardHtml(store, uiState)`
  - **Settings tab:** `ui/components/utility-tabs.js:944` → `renderSynthSettingsCardHtml(store, uiState)`
  - Cross-tab pointer drift: `ui/components/patch-bar.js:240,489` and `ui/components/utility-tabs.js:427,1296` both route users to `'synths'` (*"Enable in Synths & MIDI"*), leaving the **Settings** copy orphaned from every deep link.
- **Visual / Cognitive Cost:** An entire form card (Device ID, Soft Thru, Packet Delay, experimental write toggle, warning paragraph, Save button) lives in two peer tabs with identical shared draft state (`uiState.settingsDevId`, etc.). Users switching between `Settings` and `Synths & MIDI` reasonably wonder if the two cards configure different things.
- **Single Consolidation Target:** Render `renderSynthSettingsCardHtml` **once**, inside the proposed **Setup** tab (or strictly inside `Synths` if keeping 4 tabs), and point all `"Enable …"` CTAs to that single target.

### `D-02` — Entire `Routing, Ownership & Follow Mode` Card Duplicated Across Two Tabs
- **Where:**
  - **Synths & MIDI tab:** `ui/components/utility-tabs.js:699` → `renderHubStatusPillsHtml(store)` (`:183-220`)
  - **Diagnostics tab:** `ui/components/utility-tabs.js:840` → `renderHubStatusPillsHtml(store)` (`:183-220`)
- **Visual / Cognitive Cost:** Repeats the full card header, debounce explanation prose, Follow button, and 5–6 status pills (`Live Hub`/`Demo Mode`, `Token Paired`/`Unpaired`, `soft_thru`, `daw_ownership`, `bundle`, `UI update ready`) at the top of both tabs.
- **Single Consolidation Target:** Move high-level connection/ownership state into **Setup** (or `Hub & DAW` if keeping 4 tabs); keep `bundle` hash strictly inside **Diagnostics**.

### `D-03` — `Follow Mode` Control & State Appears in **4 Places**
- **Where:**
  1. Top bezel header `Pin | Follow` segmented toggle: `ui/shell/app.js:150-159` *(only visible when connected to Hub)*
  2. **Synths & MIDI** card button (`Follow HW Touch` / `Pinned`): `ui/components/utility-tabs.js:205-208` (via `:699`)
  3. **Diagnostics** card button (`Follow HW Touch` / `Pinned`): `ui/components/utility-tabs.js:205-208` (via `:840`)
  4. **Diagnostics** stat tile (`Follow Mode`): `ui/components/utility-tabs.js:851`
- **Visual / Cognitive Cost:** One boolean preference has three interactive toggles (with inconsistent labels: `Pin | Follow` vs. `Pinned | Follow HW Touch`) plus one read-only tile.
- **Single Consolidation Target:** Keep **one** canonical interactive control — the top bezel `Pin | Follow` toggle (`app.js:150-159`) — and show a plain status line only where needed in **Diagnostics** (no second toggle button).

### `D-04` — Diagnostics Tab Self-Duplicates Directly Stacked Cards
- **Where:**
  - Top card `renderHubStatusPillsHtml` (`utility-tabs.js:183-220` via `:840`) displays `modeText` (`Live Hub`/`Demo Mode`), `pairText`, `soft_thru`, `daw_ownership`, `bundle`, and `UI update ready`.
  - Immediately below it, `.sm-diag-grid` (`utility-tabs.js:842-856`) repeats:
    - `Hub Mode` (`:843`)
    - `WS Status` (`:845`)
    - `Soft Thru` (`:850`)
    - `Follow Mode` (`:851`)
- **Visual / Cognitive Cost:** Four of the thirteen telemetry tiles repeat pills rendered ~20 px above them, diluting genuine diagnostic signals (`Rev`, `Schema Hash`, `Q2 Wire Rate`, `Echo Window`, `TX / RX Frames`, `Last Error`).
- **Single Consolidation Target:** Remove `renderHubStatusPillsHtml` from **Diagnostics**; keep `.sm-diag-grid` as the single clean key/value telemetry grid for low-level hub stats.

### `D-05` — `Synths & MIDI` Per-Instrument Cards Echo the Card Directly Above Them
- **Where:**
  - `renderHubStatusPillsHtml` (`utility-tabs.js:699`) prints `soft_thru` (`:214`) and `daw_ownership` (`:215`).
  - Directly beneath it, `renderLiveHubInstrumentsHtml` (`utility-tabs.js:586-635` via `:700`) repeats `softThru:` (`:624`) and `DAW:` (`:625`) on **every** instrument card (with inconsistent casing: `soft_thru` vs. `softThru`).
- **Visual / Cognitive Cost:** When instruments inherit the Hub defaults (the common case), every card repeats identical pills already shown above the fold.
- **Single Consolidation Target:** Show `softThru` / `DAW` on an instrument card **only** when that instrument overrides the Hub default (or omit globally duplicated pills from the summary header when per-instrument cards are present).

### `D-06` — `Total Recall In Progress` Banner Duplicated Across Two Tabs
- **Where:**
  - **Synths & MIDI tab:** `ui/components/utility-tabs.js:701` → `renderRecallBannerHtml(store)` (`:148-181`)
  - **Diagnostics tab:** `ui/components/utility-tabs.js:841` → `renderRecallBannerHtml(store)` (`:148-181`)
- **Visual / Cognitive Cost:** Transient recall progress is pinned into two different Utility tabs while remaining invisible on the Main screen where a musician actually waits for recall to finish.
- **Single Consolidation Target:** Mount one global transient progress bar/toast when `recallProgress !== null` (or keep it strictly in one Utility tab — `Hub & DAW` / **Setup** — never both).

### `D-07` — Active Synth Identity Duplicated in Adjacent Top Bars
- **Where:**
  - Top bezel `<select class="sm-synth-select">`: `ui/shell/app.js:169-171` (always displays active synth name)
  - Patch Bar `.sm-synth-badge` immediately underneath: `ui/components/patch-bar.js:288-298` (`synth.shortName` + optional `synth.badge`)
- **Visual / Cognitive Cost:** Wastes ~110–170 px of horizontal Patch Bar width repeating the exact synth already displayed ~12 px above it. Directly violates **Law 4** in [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md#L49-L52).
- **Single Consolidation Target:** Delete `.sm-synth-badge` from `patch-bar.js:288-298`; keep synth identity exclusively in the top bezel `<select>`.

### `D-08` — Active Part / Layer Repeated **3×** on XL-7 Hardware Map (+ `mixer_vol` Redundancy)
- **Where:**
  1. OLED screen header: `ui/stages/xl7-hardware-map.js:223` → `Ch XX · Lx`
  2. OLED Filter stat tile: `ui/stages/xl7-hardware-map.js:234` → `Layer: Lx` *(directly underneath the interactive `L1..L4` switcher at `:562-567`!)*
  3. Bottom 16-Track channel strip header: `ui/components/part-strip.js:58` → `Active: Ch XX · Lx`
  - **Extra `mixer_vol` echo:** `ui/stages/xl7-hardware-map.js:262` renders `CH XX` right beside `Channel XX Volume` on the same footer line.
- **Visual / Cognitive Cost:** Redundant state echoes compete with actual sound-shaping values inside the constrained OLED viewport.
- **Single Consolidation Target:** Keep `Ch XX · Lx` once in the OLED header (`:223`) OR on the active strip pad highlight; delete the `Layer` stat tile (`:234`), trim `Active: Ch XX · Lx` from `part-strip.js:58`, and change `:262` to `Volume` (since the badge already shows `CH XX`).

### `D-09` — Double-Printed `PatchCords Matrix` Title Inside OLED
- **Where:**
  - OLED header: `ui/stages/xl7-hardware-map.js:221` prints `PatchCords Matrix`.
  - Immediately underneath inside `.sm-xl7-screen-body`: `ui/stages/xl7-hardware-map.js:249` passes `{ variant: 'compact', title: 'PatchCords Matrix' }` to `renderModMatrixHtml`.
- **Visual / Cognitive Cost:** Two identical section titles stacked inside the same dark OLED box waste ~24–28 px of scarce vertical matrix space.
- **Single Consolidation Target:** Omit/suppress the inner `title` when rendered in the OLED `compact` variant (keep only the OLED header at `:221`).

### `D-10` — Parameter Values Tripled Across Knob Cards, OLED Stat Tiles, Curve Headers & Footer Readout
- **Where:**
  - **XL-7 Hardware Map (`xl7-hardware-map.js`):**
    - Filter tab stat tiles (`:230-235`): `Freq`, `Cutoff`, `Reso`, `Layer`.
    - Envelope tab stat tiles (`:240-245`): `Attack`, `Decay`, `Sustain`, `Release`.
    - Bottom active readout bar (`:259-273`): repeats the selected knob's `value` and `CC xx` (defaulting to Cutoff at `:54`, so Cutoff appears simultaneously on **(1)** Knob A card, **(2)** OLED `Cutoff` stat tile `:232`, and **(3)** OLED active footer `:266`).
    - Cell header `CC xx` (`:320,325`) is repeated in the active footer (`:266`). *(Note: `xl7-hardware-map.js:336` deliberately sets `addr: ''` on `renderKnobCardHtml` to avoid a 3rd copy inside the knob card.)*
  - **Standard / Custom Grid (`custom-grid.js`):**
    - Filter curve header readout (`:271`): `fmtHz(cutoff) · Cut X · Res Y` repeats Cutoff and Reso shown directly beneath on the first two knob cards (`:294-322`).
    - Envelope curve header readout (`:283`): `A X · D Y · S Z · R W` repeats all four ADSR knob values directly beneath.
- **Visual / Cognitive Cost:** High numeric noise with low incremental value. The only genuinely derived value not already visible on a knob card is **`fmtHz(cutoff)`** (Hz readout mapped from raw `0–127`).
- **Single Consolidation Target:** Show **`fmtHz(cutoff)`** on the Filter curve (where raw MIDI values don't communicate frequency). Strip redundant raw `0–127` echoes from `custom-grid.js:271,283` and collapse the 4 OLED stat tiles in `xl7-hardware-map.js:230-245` into a single compact line (or show only `Freq Hz` on the curve). Keep the OLED active footer focused strictly on **live drag/selected parameter + pickup delta**.

### `D-11` — `HW <val>` Ghost / Pickup State Rendered **3×** Simultaneously
- **Where:**
  1. Knob SVG ghost arc: `ui/stages/xl7-hardware-map.js:339` and `ui/stages/custom-grid.js:312` *(note: `ui/components/components.css:635` even hides `.sm-xl7-cell .sm-ghost-badge` with `!important`)*
  2. Extra `.sm-xl7-hw-badge` text row injected above the knob card: `ui/stages/xl7-hardware-map.js:327-329` (`HW 64` / `HW 64 Synced`)
  3. OLED bottom active readout pickup text: `ui/stages/xl7-hardware-map.js:268-270` (`HW 64 pickup locked` / `HW 64 · +X above physical knob (gentle pickup)`)
- **Visual / Cognitive Cost:** Breaks uniform 4×4 grid alignment by adding a vertical block row to only the single cell with a physical ghost, while tripling the exact same `64` number.
- **Single Consolidation Target:** Keep the **knob SVG ghost arc** (spatial cue) + the **OLED pickup delta line** (numeric guidance when selected). Remove the layout-breaking `.sm-xl7-hw-badge` row (`xl7-hardware-map.js:327-329`).

### `D-12` — External Controller Badge, CC Count, `MIDI Learn` Toggle & Custom Grid Footer Duplicated
- **Where:**
  - **Controller / CC status (3 places):**
    - `<option>` suffix `(Ctrl)` in header dropdown: `ui/shell/app.js:107-109`
    - Header badge `Controller (N)`: `ui/shell/app.js:144-149`
    - Standard toolbar badge `N CC bound`: `ui/stages/custom-grid.js:125-127`
  - **`MIDI Learn` toggle (2 places):**
    - Standard toolbar: `ui/stages/custom-grid.js:128-129`
    - Synths & MIDI controller table header: `ui/components/midi-learn.js:197-199`
  - **Custom Grid bottom footer `.sm-cg-foot` (`custom-grid.js:332-342`):**
    - Repeats `synth.note` (already shown on Synths card at `utility-tabs.js:683`)
    - Repeats `patchState.patchTags` (already managed in Save popover and searchable in Patch Browser)
- **Visual / Cognitive Cost:** Scatters controller state across three adjacent chrome zones and burns a full bottom strip on static prose that musicians stop reading after session 1.
- **Single Consolidation Target:** Keep **one** `N CC` indicator (in the toolbar/collapsed Part Strip, or header only when `active`), drop `(Ctrl)` from `<option>`, and remove `.sm-cg-foot` completely.

> [!NOTE]
> **Adjacent Code Bug Cross-Reference (`app.js:356-358`):** While auditing `app.js` and `utility-tabs.js`, we verified that `app.js:357` guards typing focus against `data-sm-hub-url` / `data-sm-hub-token`, whereas `utility-tabs.js:795-796` actually emits `data-sm-diag-hub-url` / `data-sm-diag-hub-token` (and `:431` emits `data-sm-hw-slot-filter`). Store ticks can steal focus while typing. Tracked in full inside [03-missing-workflows-and-bugs.md](./03-missing-workflows-and-bugs.md).

---

## 2. Permanent Main-Panel Space Hogs & Vertical Pixel Budget

Every pixel consumed by permanent chrome pushes knobs, curves, and 16-channel strips off-screen — especially painful on `1024×768` iPad landscape and laptop split-screens.

### 2.1 Itemized Vertical Pixel Audit

| Chrome Element | Location | Current Approx. Height (incl. stack gap) | Why It Is Wasteful | Target State & Savings |
| :--- | :--- | :---: | :--- | :--- |
| **2-row Patch Bar** | `patch-bar.js:293-318`<br>`shell.css:766-773`<br>`components.css:967-974` | **~96–108 px** | **CSS bug:** `.sm-patch-bar` omits `display: flex` (an orphaned `.sm-patch-row` rule sits unused at `shell.css:775`). `.sm-patch-bar-left` and `.sm-patch-bar-right` permanently stack into **2 full rows** even on wide desktops. Redundant `.sm-synth-badge` eats horizontal space. | Add `display: flex; justify-content: space-between`, drop `.sm-synth-badge`, hide `Software Only` when unlinked → **44 px 1-row bar (saves ~48–56 px)** |
| **`Software Only` pill** | `patch-bar.js:88-110, 306` | *(Horizontal ~96 px)* | Always occupies Patch Bar width in the default unlinked state. Adds visual urgency for the normal baseline condition. | Collapse to zero when `hwSyncState === 'unlinked'`; render only when `synced`, `local_ahead`, or `hw_only`. *(Saves ~96 px horizontal)* |
| **Persistent `LIVE NAME BROADCAST` footer** | `broadcast-bar.js:32-75`<br>`custom-grid.js:328-330`<br>`xl7-hardware-map.js:581-583`<br>`shell.css:1204`, `components.css:1303` | **~50–60 px** | Permanent recessed dark rail with 4 chips (`Renamed/Hint`, `DAW Slot`, `MIDI-CI / OSC`, `Controller OLED`). When idle (`!last`), displays an onboarding hint + `Ready`. Belongs in transient feedback or Diagnostics log (`utility-tabs.js:872-880`). | Remove from resting main screens; trigger brief auto-dismissing toast on rename + keep history in Diagnostics → **(saves ~50–60 px)** |
| **Standard `Simple \| Deep` toolbar card** | `custom-grid.js:107-131`<br>`components.css:557` | **~76–80 px** | Full bordered row holding `Parameter Deck · 8 Macros`, `Simple (8) \| Deep (16)`, `N CC bound`, and `MIDI Learn` (each button has `min-height: 44px`). | Merge `Simple \| Deep` + `MIDI Learn` directly into the `Part Strip` row (`part-strip.js:77-110`) → **(saves ~68–76 px on Standard)** |
| **Custom Grid bottom `.sm-cg-foot`** | `custom-grid.js:332-342`<br>`components.css:598` | **~52–60 px** | Permanent full-width bordered card showing static `synth.note` prose and patch tag chips. | Delete entirely (notes belong on Synth card; tags live in Save popover / Patch Browser) → **(saves ~52–60 px on Standard)** |
| **XL-7 `.sm-xl7-hw-badge` row** | `xl7-hardware-map.js:327-329`<br>`components.css:640, 1157-1163` | **~24 px** *(row break)* | Breaks 4×4 matrix symmetry by inserting an extra block line above only the ghosted knob card while duplicating the knob arc + OLED hint. | Delete row; keep ghost arc + OLED pickup line → **restores crisp 4×4 grid rhythm (saves ~24 px/row height drift)** |
| **XL-7 OLED stat tiles + active footer** | `xl7-hardware-map.js:230-245, 259-273` | **~96–112 px** *(inside OLED)* | 4 boxed stat tiles (`Freq`, `Cutoff`, `Reso`, `Layer` or `A/D/S/R`) stacked above the active knob footer bar, repeating the same values. | Collapse tiles to a 1-line compact summary (or `Freq Hz` only on Filter tab) above a tight active readout → **(saves ~40–48 px inside OLED, giving curves room to breathe)** |
| **Verbose 1-Way banner** | `part-strip.js:38-49` | **~64–72 px** *(single-part synths)* | Multi-word sentence (*"Part & Layer selectors hidden for… Adjust tone below, then send snapshot."*) just to house one `Send to Hardware` button. | Compact chip `[1-Way · Single Part]` + `[Send Snapshot]` button inline with `Simple \| Deep` / `MIDI Learn` → **(saves ~44–56 px on mono-timbral synths)** |

### 2.2 Total Reclaimable Vertical Budget (Resting Main Screen)
- **Standard (`custom_grid`) view:** `Patch Bar (~52 px)` + `Toolbar merge (~72 px)` + `Broadcast Bar (~55 px)` + `Footer strip (~55 px)` = **~234 px reclaimed** (~140–160 px conservative even with slightly taller merged Part Strip + `44 px` touch targets on `1024×768`).
- **Hardware (`xl7_hardware_map`) view:** `Patch Bar (~52 px)` + `Broadcast Bar (~55 px)` + `OLED tile collapse (~44 px inside card)` + `hw-badge row fix (~24 px jitter)` = **~107 px outer stage + ~44–68 px inner matrix/OLED breathing room**.

### 2.3 Before vs. After Layout Wireframes

#### A. Standard (`custom_grid`) Screen

```text
BEFORE (6 stacked chrome bands wrapping the actual knobs — ~350 px of non-knob chrome):
┌────────────────────────────────────────────────────────────────────────────┐
│ [● E-MU XL-7 ▾]                              [Pin|Follow] [Std|HW|⚙]       │  Header
├────────────────────────────────────────────────────────────────────────────┤
│ [XL-7] [Bass 01 ▾] [• Edited] [Software Only]                              │  Patch Bar ROW 1
│ [Undo] [A|B] [Mutate] [Save Patch]                                         │  Patch Bar ROW 2 (CSS bug!)
├────────────────────────────────────────────────────────────────────────────┤
│ Part: [Ch 01][Ch 02][Ch 03][Ch 04][▾]    Layer: [L1][L2][L3][L4] [Sync HW] │  Part Strip
├────────────────────────────────────────────────────────────────────────────┤
│ [Filter Curve   1.2kHz · Cut 64 · Res 40] [Env Curve   A12 · D40 · S80 R32]│  Curves (echoing knob nums)
├────────────────────────────────────────────────────────────────────────────┤
│ PARAMETER DECK · 8 MACROS [Simple (8)|Deep (16)]   [2 CC bound] [MIDI Learn]│  Toolbar Card (redundant band)
├────────────────────────────────────────────────────────────────────────────┤
│  (Knob 1)  (Knob 2)  (Knob 3)  (Knob 4)                                    │
│  (Knob 5)  (Knob 6)  (Knob 7)  (Knob 8)                                    │
├────────────────────────────────────────────────────────────────────────────┤
│ ● LIVE NAME BROADCAST | Click any control label... [DAW] [MIDI-CI] [Ready] │  Permanent Broadcast Bar
├────────────────────────────────────────────────────────────────────────────┤
│ Flagship groovebox...                            [Bass] [Acid] [Z-Plane]   │  .sm-cg-foot (redundant)
└────────────────────────────────────────────────────────────────────────────┘

AFTER (3 crisp chrome rows — knobs & curves dominate above the fold):
┌────────────────────────────────────────────────────────────────────────────┐
│ [● E-MU XL-7 ▾]                              [Pin|Follow] [Std|HW|⚙]       │  42 px Header
├────────────────────────────────────────────────────────────────────────────┤
│ [Bass 01 ▾] [Browse…] [• Edited]   [Undo] [A|B] [Mutate] [Save]            │  44 px 1-Row Patch Bar*
├────────────────────────────────────────────────────────────────────────────┤
│ [Ch 01..04▾] [L1–L4] [Sync]   │   [Simple 8|Deep 16] [MIDI Learn]          │  52 px Merged Deck Strip
├────────────────────────────────────────────────────────────────────────────┤
│ [Filter Curve · 1.2 kHz]             [Envelope Contour]                    │  Clean Scopes (Hz only)
├────────────────────────────────────────────────────────────────────────────┤
│  (Knob 1)  (Knob 2)  (Knob 3)  (Knob 4)                                    │
│  (Knob 5)  (Knob 6)  (Knob 7)  (Knob 8)                                    │
└────────────────────────────────────────────────────────────────────────────┘
  * Sync pill appears ONLY when patch is linked to hardware memory.
  * Rename broadcast appears as a brief toast + full history in Diagnostics.
```

#### B. Hardware (`xl7_hardware_map`) Screen

```text
BEFORE:
┌────────────────────────────────────────────────────────────────────────────┐
│ [● E-MU XL-7 ▾]                              [Pin|Follow] [Std|HW|⚙]       │  Header
├────────────────────────────────────────────────────────────────────────────┤
│ [XL-7] [Bass 01 ▾] [• Edited] [Software Only]                              │  Patch Bar ROW 1
│ [Undo] [A|B] [Mutate] [Save Patch]                                         │  Patch Bar ROW 2
├────────────────────────────────────┬───────────────────────────────────────┤
│ XL-7 4×4 Matrix   [Quick|MixerVol] │ [Z-Plane|Env|PatchCords]  [L1–L4]     │
│ ┌──────┐┌──────┐┌──────┐┌──────┐   │ ┌───────────────────────────────────┐ │
│ │A CC74││B CC71││C ... ││D ... │   │ │ Z-PLANE FILTER       Ch 01 · L1   │ │  <- Ch/Layer copy #1
│ │[HW64]││      ││      ││      │   │ │          (Filter SVG)             │ │
│ │ (○)  ││ (○)  ││ (○)  ││ (○)  │   │ │ [1.2k][64][40][L1]  <- copy #2    │ │  <- 4 stat tiles
│ └──────┘└──────┘└──────┘└──────┘   │ │ ───────────────────────────────── │ │
│  ... (rows B–D, row A misaligned)  │ │ A Cutoff   64 · CC 74  <- copy #3 │ │  <- Active footer
│                                    │ │ HW 64 · +0 (pickup locked)        │ │
│                                    │ └───────────────────────────────────┘ │
├────────────────────────────────────┴───────────────────────────────────────┤
│ 16-TRACK MULTI STRIP  Active: Ch 01 · L1  <- copy #3                       │
│ [01][02][03][04] ... [16]                                                  │
├────────────────────────────────────────────────────────────────────────────┤
│ ● LIVE NAME BROADCAST | Click any control label... [DAW] [MIDI-CI] [Ready] │  Permanent Broadcast Bar
└────────────────────────────────────────────────────────────────────────────┘

AFTER:
┌────────────────────────────────────────────────────────────────────────────┐
│ [● E-MU XL-7 ▾]                              [Pin|Follow] [Std|HW|⚙]       │  42 px Header
├────────────────────────────────────────────────────────────────────────────┤
│ [Bass 01 ▾] [Browse…] [• Edited]   [Undo] [A|B] [Mutate] [Save]            │  44 px 1-Row Patch Bar
├────────────────────────────────────┬───────────────────────────────────────┤
│ XL-7 4×4 Matrix   [Quick|MixerVol] │ [Z-Plane|Env|PatchCords]  [L1–L4]     │
│ ┌──────┐┌──────┐┌──────┐┌──────┐   │ ┌───────────────────────────────────┐ │
│ │A CC74││B CC71││C ... ││D ... │   │ │ Z-PLANE FILTER       Ch 01 · L1   │ │  Single Ch/Layer badge
│ │ (○)  ││ (○)  ││ (○)  ││ (○)  │   │ │       (Taller Filter SVG)         │ │
│ └──────┘└──────┘└──────┘└──────┘   │ │            1.2 kHz                │ │  Hz only (no dup tiles)
│  ... (uniform 4×4 grid rhythm)     │ │ ───────────────────────────────── │ │
│                                    │ │ A Cutoff · 64 · CC 74  [HW: 64]   │ │  Single active readout
│                                    │ └───────────────────────────────────┘ │
├────────────────────────────────────┴───────────────────────────────────────┤
│ [01][02][03][04][05][06][07][08][09][10][11][12][13][14][15][16]           │  Tight 16-ch strip
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Utility & Settings Information Architecture Restructure

Today's Gear icon (`ui/shell/app.js:137-140`) opens **4 tabs** (`ui/components/utility-tabs.js:968-977`): `Settings | Patches | Synths & MIDI | Diagnostics`. They suffer from both **thin fragmentation** (`Settings` has only 2 cards, one duplicated) and **misplaced daily workflows** (`Patches` buried behind a gear icon; user-facing `Hub Connection` buried inside developer `Diagnostics`).

### 3.1 Card-by-Card Migration Table

| Current Tab | Current Card / Control (`utility-tabs.js`) | Problem Today | Proposed Destination | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Settings** | `Visual Skin` (`:895-938` via `:943`) | Standalone tab is too thin (just 2 cards). | **Setup** (merged tab) | Compact top appearance section. |
| **Settings** | `Synth Settings & Experimental HW Writes` (`:522-584` via `:944`) | **Exact duplicate** of `:702`. | **CUT duplicate** (keep once in **Setup**) | Point all deep links (`patch-bar.js:489`, `utility-tabs.js:1296`) to **Setup**. |
| **Patches** | `Software Library` search, tags, cards, Import/Export (`:447-520`) | Core daily task buried behind Gear icon (`app.js:217` even opens `'settings'`, not `'patches'`). | **Patches** (promoted out of Gear via Patch Bar `Browse…` trigger) | Keep Software Library as default sub-tab. |
| **Patches** | `Synth Memory (Experimental)` sub-tab (`:307-445`) | Good placement alongside Software Library; clean gated sub-tab. | **Patches** → `Synth Memory` sub-tab | Add explicit confirm step before `Push Local` (see [03-missing-workflows-and-bugs.md](./03-missing-workflows-and-bugs.md)). |
| **Synths & MIDI** | `Routing, Ownership & Follow Mode` (`:183-220` via `:699`) | Duplicate of `:840`; duplicates Header `Pin\|Follow` (`app.js:150-159`). | **Setup** → concise Hub Status row (no duplicate Follow button) | Keep `Pin\|Follow` exclusively in the bezel header. |
| **Synths & MIDI** | `Live Hub Instruments` (`:586-635` via `:700`) | Repeats `softThru` / `DAW` pills from `:699`. | **Setup** → merged under Active Devices / Hub | Show override badges only when different from Hub default. |
| **Synths & MIDI** | `Total Recall In Progress` banner (`:148-181` via `:701`) | Duplicate of `:841`; invisible on Main screen. | Global transient toast / progress bar (or **Hub & DAW** only) | Never duplicate across 2 tabs. |
| **Synths & MIDI** | `Synth Settings & Experimental HW Writes` (`:522-584` via `:702`) | Exact duplicate of `:944`. | **Setup** *(canonical single instance)* | Scoped clearly to the currently selected synth. |
| **Synths & MIDI** | Synth Selector Grid (`:637-691` via `:703`) | Mixes device picker with settings. | **Setup** → Synths & Devices section | Keeps `+ Add to Top Bar` and `Select Synth`. |
| **Synths & MIDI** | `DAW Boundary` prose note (`:704-707`) | Permanent onboarding boilerplate inside a config tab. | **CUT** (or move to docs / subtle tooltip) | Zero need to restate inside settings on every visit. |
| **Synths & MIDI** | External MIDI CC Binding table (`midi-learn.js:152-213` via `:708`) | `Simulate CC` dev button (`:182`) sits in musician table. | **Setup** → External Controller section *(move `Sim CC` to **Diagnostics**)* | Keep `Learn Mode`, CC dropdowns, `Clear`, and `Bind 8-Knob Box`. |
| **Diagnostics** | `Routing, Ownership & Follow Mode` (`:183-220` via `:840`) | Self-duplicates `.sm-diag-grid` directly beneath it. | **CUT** from Diagnostics | `.sm-diag-grid` already shows these fields. |
| **Diagnostics** | `Total Recall In Progress` banner (`:148-181` via `:841`) | Duplicate of `:701`. | **CUT** duplicate (keep single global/Setup indicator) | Only one owner. |
| **Diagnostics** | `.sm-diag-grid` telemetry tiles (`:842-856`) | Repeats `Hub Mode`, `WS Status`, `Soft Thru`, `Follow Mode`. | **Diagnostics** (dev/advanced tab) | Trim to genuinely diagnostic fields (`WS URL`, `Hub ID`, `Client ID`, `Rev`, `Schema Hash`, `Q2 Wire Rate`, `Echo Window`, `TX/RX`, `Last Error`). |
| **Diagnostics** | `Hub Connection` URL + Pairing Token (`:786-805`) | **User setup buried in Diagnostics!** Musicians shouldn't hunt inside Diagnostics to pair their Hub. | **Setup** → Hub Connection section *(move out of Diagnostics!)* | Fixes discoverability immediately; fix `data-sm-diag-hub-*` focus guard bug at same time. |
| **Diagnostics** | `0x53` 12-Byte Codec Self-Check (`:858-871`) | Pure engineering sanity check. | **Diagnostics** (dev/advanced tab) | Right home — just keep away from musicians. |
| **Diagnostics** | `Recent Name Broadcast Log` (`:872-880`) | Right home for protocol history; replaces permanent footer. | **Diagnostics** (dev/advanced tab) | Absorbs the removed `LIVE NAME BROADCAST` resting footer! |

### 3.2 Alignment & Tension with `docs/feature-roadmap-and-ux-curation.md`

| Anti-Clutter Law | Roadmap Mandate | Alignment / Tension with This Audit |
| :--- | :--- | :--- |
| **Law 1** (`feature-roadmap-and-ux-curation.md:43-44`) | `42 px` 1-line header freeze, **max 5 slots**, zero feature buttons in top header. | **Aligned — watch placement:** Do **not** add a new top-header `Patches` button that exceeds 5 slots. Instead, launch the promoted **Patches** drawer/view from a `Browse…` button (or clicking the patch selector) inside the `44 px` Patch Bar (`patch-bar.js`). |
| **Law 2** (`feature-roadmap-and-ux-curation.md:45-46`) | **2 screens (`MAIN \| UTILITY`), strictly 4 Utility tabs:** `Patches`, `Configs & Views`, `Synths`, `Hub & DAW`. Never add a 5th tab. | **Direct Tension (Decision Needed):** This audit recommends **collapsing today's 4 tabs → 2 (`Setup` + `Diagnostics`) + promoted `Patches`** because `Configs & Views` does not exist yet in `ui/` and `Settings` currently has only 2 cards (1 duplicated). **Two clean options:**<br>• **Option A (Now / Lean):** Use `Patches` (via Patch Bar) + Gear → `Setup \| Diagnostics`. Zero empty/thin tabs today.<br>• **Option B (Roadmap-ready 4 tabs):** Keep Law 2's 4-tab ceiling (`Patches \| Configs & Views \| Synths \| Hub & DAW`) when Phase 2.5 lands, **still** enforcing zero duplicated cards, moving `Hub Connection` out of dev diagnostics into `Hub & DAW`, and removing the redundant `Settings` tab. |
| **Law 4** (`feature-roadmap-and-ux-curation.md:49-52`) | **1-row Stage Action Ribbon (`44 px`), max 5 right-side pills, zero duplicate identity.** Explicitly: *"Remove duplicate Synth Badge from `patch-bar.js`."* | **100% Aligned:** Directly confirms our **P0 #1** fix (`shell.css:766-773` missing `display: flex`, remove `.sm-synth-badge`, collapse `Software Only` when unlinked). |
| **Law 5 & Law 6** (`feature-roadmap-and-ux-curation.md:53-59`) | Zero raw `0x03`/`0x04`/`Q2 B/s`/`Rev #` on Main Stage; capability- & count-gating (collapse-to-zero optional UI). | **100% Aligned:** Directly backs demoting `LIVE NAME BROADCAST` (`MIDI-CI / OSC` paths) from the Main Stage and hiding `Software Only` / verbose 1-Way prose when irrelevant. |

---

## 4. Ranked Cut / Consolidate / Relocate Action Checklist

| Priority | ID | File:Line | Action | Destination | Pixel / Cognitive Savings | Dependencies |
| :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| **P0** | `C-01` | `ui/shell/shell.css:766-773, 775`<br>`ui/components/patch-bar.js:88-110, 288-318` | **Fix `.sm-patch-bar` to 1 row:** add `display: flex; justify-content: space-between` (remove orphaned `.sm-patch-row`), delete duplicate `.sm-synth-badge`, hide `Software Only` pill when `hwSyncState === 'unlinked'`. | Single `44 px` Stage Action Ribbon (Law 4) | **~48–56 px vertical** on *every* main screen + **~96–260 px horizontal** | Verify `1024 px` iPad wrap budget |
| **P0** | `C-02` | `ui/components/broadcast-bar.js:32-75`<br>`ui/stages/custom-grid.js:328-330`<br>`ui/stages/xl7-hardware-map.js:581-583` | **Remove permanent resting `LIVE NAME BROADCAST` footer.** Replace idle rail with transient auto-dismissing toast on rename. | Toast notification + existing log in **Diagnostics** (`utility-tabs.js:872-880`) | **~50–60 px vertical** on *every* main screen; eliminates idle OSC/MIDI-CI noise | Ensure `store.renameControl` emits toast |
| **P0** | `C-03` | `ui/stages/custom-grid.js:107-131, 332-342`<br>`ui/components/part-strip.js:77-110` | **Delete `.sm-cg-foot`** (static `synth.note` + tags) and **merge `Simple \| Deep` + `MIDI Learn` into the `Part Strip`** row. | Consolidated Deck Strip on Standard view | **~120–136 px vertical** across 2 eliminated horizontal bands | Check responsive wrap at `820 px` breakpoint |
| **P1** | `C-04` | `ui/components/utility-tabs.js:699, 701, 702, 840, 841, 944`<br>`ui/components/patch-bar.js:240, 489`<br>`ui/components/utility-tabs.js:427, 1296` | **Deduplicate whole cards:** render `Synth Settings` **once** (update deep links); remove `renderHubStatusPillsHtml` & duplicate `Recall` banner from Diagnostics; keep `Pin \| Follow` **only** in header (`app.js:150-159`); trim echoed `Hub Mode`/`WS Status`/`Soft Thru`/`Follow Mode` tiles from `.sm-diag-grid` (`:842-856`) and echoed `softThru`/`DAW` pills on non-overriding instrument cards (`:624-625`). | Single authoritative copy per concept | Eliminates 3 full duplicate cards + 4× Follow duplication; prevents contradictory state | Coordinate target tab ID with `C-05` |
| **P1** | `C-05` | `ui/components/utility-tabs.js:786-805, 940-979`<br>`ui/shell/app.js:137-140, 217` | **Restructure Utility tabs:** promote **Patches** out of Gear via a Patch Bar `Browse…` trigger; merge `Settings` + `Synths & MIDI` + `Hub Connection` into **Setup**; isolate dev tools (`0x53`, telemetry, `Sim CC`, Broadcast Log) in **Diagnostics**. *(Or align with Law 2's 4-tab ceiling once `Configs & Views` lands — see §3.2.)* | Lean IA matching musician mental model | Eliminates thin/grab-bag tabs; surfaces Hub pairing & Patch Browser immediately | Resolve Law 2 Option A vs. B with owner |
| **P1** | `C-06` | `ui/stages/xl7-hardware-map.js:221, 230-245, 249, 259-273`<br>`ui/components/part-strip.js:58` | **Declutter XL-7 OLED:** remove `Layer` stat tile (`:234`), remove duplicate inner `PatchCords Matrix` title (`:249`), collapse 4 stat tiles into 1 compact line (or `Freq Hz` only on Filter tab), change `CH XX \| Channel XX Volume` (`:262`) to `CH XX \| Volume`, remove `Active: Ch XX · Lx` echo from `part-strip.js:58`. | Clean OLED viewport with room for curves | **~40–48 px inside OLED** + removes 3× value/layer echoes | Update live DOM readout selectors (`[data-sm-xl7-stat]`) |
| **P2** | `C-07` | `ui/stages/xl7-hardware-map.js:327-329`<br>`ui/components/components.css:640, 1157-1163` | **Remove `.sm-xl7-hw-badge` row** injected above ghosted knob cards. | Ghost SVG arc on knob + pickup delta in OLED footer | Eliminates vertical misalignment in 4×4 matrix (~24 px jitter per row) | Confirm pickup text stays readable in `mixer_vol` vs `quick_edit` |
| **P2** | `C-08` | `ui/components/part-strip.js:38-49` | **Trim verbose 1-Way banner copy** to compact `[1-Way · Single Part]` + `[Send Snapshot]`. | Inline inside merged Deck Strip (`C-03`) | **~44–56 px vertical** on mono-timbral synths (Matrix-1000, TX81Z) | Coordinate copy with `01-linguistics-and-terminology-audit.md` |
| **P2** | `C-09` | `ui/shell/app.js:107-109, 144-149`<br>`ui/stages/custom-grid.js:125-127`<br>`ui/components/midi-learn.js:197-199` | **Deduplicate CC/Ctrl badges:** drop `(Ctrl)` `<option>` suffix when header badge is present; keep a single `N CC` indicator (not both header + toolbar). | Single concise badge | Removes 2 redundant badges on non-HW-map synths | None |
| **P2** | `C-10` | `ui/stages/custom-grid.js:271, 283` | **Trim raw `0–127` numeric echoes** from Filter & Envelope curve headers; retain only derived **`fmtHz(cutoff)`** on Filter curve. | Clean scope headers | Reduces visual scanning noise over 6 adjacent knobs | Keep `data-sm-readout="filter"` updating `fmtHz` |
| **P2** | `C-11` | `ui/shell/app.js:356-358`<br>`ui/components/utility-tabs.js:795-796, 431` | **Fix typing-focus guard attribute mismatch** (`data-sm-hub-*` vs. `data-sm-diag-hub-*`, plus add `data-sm-hw-slot-filter`). | `app.js` focus guard | Prevents WebSocket ticks from wiping cursor focus while typing | None *(also tracked in `03-missing-workflows-and-bugs.md`)* |
