# 01 — Linguistics, Terminology & Affordance Audit

| Field | Value |
|---|---|
| **Status** | For Review |
| **Scope** | `ui/` live ES2017 codebase (11 files, 5,433 lines inspected) |
| **Source** | Adversarial UX Audit — Linguist Angle (`#73`) |
| **Persona** | Experienced studio musician who does **not** know MIDI SysEx internals, Rust, wire codecs, or internal architecture docs |
| **Related Docs** | [README.md](./README.md) · [02-ui-declutter-and-consolidation.md](./02-ui-declutter-and-consolidation.md) · [03-missing-workflows-and-bugs.md](./03-missing-workflows-and-bugs.md) · [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md) |

> **Executive Summary:** PatchScreen's UI currently speaks like its own engineering spec. Internal milestone IDs (`Tier 2B`, `U2`, `Q2`), raw `snake_case`/`camelCase` config keys (`soft_thru`, `softThru`, `experimental_hw_write`), wire algorithms (`LSB-first 7-to-8 packed SysEx`, `RQ1/DT1`, `VMEM bank container splice-write`), Git verbs (`Pull & Edit`, `Push Local`), and dev test-harness controls (`Simulate CC`, `0x53 12-Byte Codec Round-Trip Check`) leak directly onto primary musician screens. Meanwhile, core daily terms collide across views (`Standard`/`Hardware` vs. `Custom Grid`/`1:1 Hardware Map`, `Patch` vs. `Preset`, 5 verbs for saving to hardware, `Slot` used for both DAW automation and synth memory), and nearly every knob power-feature (rename, reset, fine drag, keyboard nudging) has zero discoverable cue—especially on touch tablets.

**Files Audited (Read-Only):**
`ui/shell/app.js` · `ui/shell/synths.js` · `ui/components/patch-bar.js` · `ui/components/broadcast-bar.js` · `ui/components/knob.js` · `ui/components/part-strip.js` · `ui/components/midi-learn.js` · `ui/components/mod-matrix.js` · `ui/components/utility-tabs.js` · `ui/stages/custom-grid.js` · `ui/stages/xl7-hardware-map.js`

---

## §1. Exhaustive Jargon Leak Inventory (`L-01`–`L-42`)

### 1.1 Internal Spec, Gate & Ticket IDs

| ID | File:Line | Verbatim UI String | Why It Confuses a Musician | Plain-English Fix |
|---|---|---|---|---|
| `L-01` | `ui/components/utility-tabs.js:157,167` | `Total Recall In Progress (tier2b_scratch_slots)` | Raw internal enum/snake_case ID printed directly inside a headline banner. Sounds like a crash token. | `Restoring synth parts…` |
| `L-02` | `ui/components/utility-tabs.js:164` | `aria-label="Tier 2B Recall Progress"` | Exposes internal architecture tier numbering to screen-reader users. | `aria-label="Session recall progress"` |
| `L-03` | `ui/components/patch-bar.js:229` | `Reserved (Tier 2B) — writes blocked` | Musicians have no idea what "Tier 2B" means or why slots 112–127 are suddenly blocked. | `Reserved for session recall (locked)` |
| `L-04` | `ui/components/utility-tabs.js:380,388,578` | `Reserved (Tier 2B)` / `Reserved for Tier 2B recall` / `reserved Tier 2B slots` | Repeats the same internal milestone label across status badge, button tooltip, and safety warning. | `Recall Slot (Locked)` / `Reserved for automatic session recall` / `reserved recall slots` |
| `L-05` | `ui/components/utility-tabs.js:81-85` | `S3 · Read/Write + Names` / `S2 · Read/Write` / `S2-Bank · Container Splice` / `S1 · Edit Buffer Only` / `S0 · Software Only` | Exposes the internal storage-tier taxonomy from `docs/research/patch-storage-and-beta-roster.md`. "Container Splice" and "Edit Buffer Only" are incomprehensible to non-protocol users. | `Full Bank + Names` / `Bank Read & Write` / `Full-Bank Backup Write` / `Live Sound Only` / `App Library Only` |
| `L-06` | `ui/components/utility-tabs.js:789` | `Hub Connection (U2 Live Binding)` | Internal implementation ticket ID (`U2`) leaked into the connection heading. | `Desktop Hub Connection` |
| `L-07` | `ui/components/utility-tabs.js:852` | `Q2 Wire Rate` | Internal priority-queue lane name (`Q2`) from the Rust engine mux. Keep strictly in advanced Diagnostics with a human tooltip. | `Control Bandwidth` *(tooltip: `Live parameter queue rate`)* |

### 1.2 Raw `snake_case`/`camelCase` Keys & Build Internals

| ID | File:Line | Verbatim UI String | Why It Confuses a Musician | Plain-English Fix |
|---|---|---|---|---|
| `L-08` | `ui/components/utility-tabs.js:214` | `soft_thru: auto` | Raw config key in `snake_case` with lowercase enum. | `MIDI Thru: Auto` |
| `L-09` | `ui/components/utility-tabs.js:624` | `softThru: auto` | Same setting rendered in `camelCase` 410 lines later—inconsistent *and* developer-facing. | `MIDI Thru: Auto` |
| `L-10` | `ui/components/utility-tabs.js:215` | `daw_ownership: Local UI` | Raw `snake_case` key; "ownership" sounds like licensing or DRM. | `Control Source: This Screen` |
| `L-11` | `ui/components/utility-tabs.js:216` | `bundle: <14-char hash>` | Build artifact hash meaningless outside engineering bug reports. | Hide from Setup/Synths; show only under `Diagnostics` as `UI Version: <short hash>` |
| `L-12` | `ui/components/utility-tabs.js:424` | `experimental_hw_write: ON` / `OFF` | Exposes the raw internal feature-flag name in uppercase boolean style. | `Synth Memory Writes: On` / `Off (Safe Mode)` |
| `L-13` | `ui/components/utility-tabs.js:233,242,550` | `Hub SQLite` / `live SQLite preset search & RAM audition` / `synced to Hub SQLite` | Leaks the embedded database engine (`SQLite`) and volatile-memory concept (`RAM audition`). Musicians care *where* patches live (Hub vs. Synth), not the DB engine. | `Hub Library` / `full Hub library search and live synth preview` / `synced to Hub` |
| `L-14` | `ui/components/utility-tabs.js:491-492` | `Paste a synthmod.backup/v1 JSON backup below.` / `placeholder="{ "schema": "synthmod.backup/v1", ... }"` | Exposes internal schema URI, raw JSON requirement, and old codename `synthmod`. | `Choose a PatchScreen backup file (.json) or paste backup data below.` |
| `L-15` | `ui/components/utility-tabs.js:861-862` | `0x53 12-Byte Codec Round-Trip Check` / `Frame for slot 0, part 1, UI slot 0 → wire index 18` | Unit-test UI for the binary wire protocol (`0x53` magic byte, `wireIdx`). Fine only inside a collapsed developer section—never mixed into musician setup. | Move under collapsed `Developer Diagnostics` as `Internal Link Self-Test (0x53)` |
| `L-16` | `ui/shell/app.js:162` | `title="New UI bundle available on Hub"` | Dev deployment jargon ("UI bundle", "Hub"). | `title="An updated interface is ready — click to reload"` |
| `L-17` | `ui/shell/app.js:317` | `Stage "<targetStageId>" is not registered.` | Raw frontend framework error referencing internal stage ID. | `Couldn't open this view. Switch to Standard view or reload.` |
| `L-18` | `ui/components/utility-tabs.js:578` | `Warning: Hardware writes are experimental. SynthMod always creates a backup before writing...` | Exposes working codename `SynthMod` instead of `PatchScreen` and mixes safety copy with `Tier 2B`. | `PatchScreen saves a backup before every write, keeps hidden synth settings intact, and locks read-only ROM and recall slots. Turn Memory Protect off on your synth first.` |

### 1.3 Protocol Dumps on User-Facing Synth & Knob Cards

| ID | File:Line | Verbatim UI String | Why It Confuses a Musician | Plain-English Fix |
|---|---|---|---|---|
| `L-19` | `ui/shell/synths.js:43` | `16-Part · 4×4 Hardware Map` | `Hardware Map` is an internal stage codename; top bar calls it `Hardware`. | `16-Part · 4×4 Knob Panel` |
| `L-20` | `ui/shell/synths.js:70` | `Quick Edit A–P mirror with live pickup ghost on Knob A (sequencer half intentionally left in your DAW).` | `live pickup ghost` is prototype jargon; `sequencer half` reads like an architecture memo. | `Mirrors Quick Edit knobs A–P with smooth knob takeover. Sequencing stays in your DAW.` |
| `L-21` | `ui/shell/synths.js:210` | `Mono-Timbral · 1-Way SysEx` | `SysEx` is protocol jargon; `Mono-Timbral` is accurate but stiff next to `1-Part`. | `1-Part · Send-Only` |
| `L-22` | `ui/shell/synths.js:235` | `1-part analog rack (1-way writes): Part/Layer clutter collapsed. Use Send to Hardware to push full snapshots.` | Meta design commentary (`Part/Layer clutter collapsed`) + dev-speak (`1-way writes`, `push full snapshots`). | `Single-part analog rack. Tweak below, then click Send to Synth to update the sound.` |
| `L-23` | `ui/shell/synths.js:237-252` | `PP 21`, `PP 24`, `PP 50`, … *(16 Matrix-1000 knob cards)* | Undocumented protocol abbreviation (`PP` = Matrix-1000 parameter number). Looks like random noise on every card. | `Param 21` (or hide wire address unless in `MIDI Mapping` / `Diagnostics`) |
| `L-24` | `ui/shell/synths.js:291,315` | `16-Part · 4-Byte DT1/RQ1` / `Classic 2U rompler with 4-byte addressed RQ1/DT1 storage and fast patch-name queries.` | Raw Roland SysEx command opcodes (`DT1/RQ1`) and byte width—totally opaque to musicians. | `16-Part · Fast Bank Scan` / `16-part rack synth with fast patch-name browsing and full bank backup.` |
| `L-25` | `ui/shell/synths.js:386` | `Desktop wavetable synth using raw 7-bit SysEx dumps with post-write screen settle delay.` | Wire encoding (`raw 7-bit SysEx dumps`) and hardware timing hack (`post-write screen settle delay`). | `Desktop wavetable synth with full patch read/write. Brief pause after saving lets the display update.` |
| `L-26` | `ui/shell/synths.js:433,458` | `Bi-Timbral · Packed 7-to-8` / `Modern analog polysynth using LSB-first 7-to-8 packed SysEx patch dumps.` | Pure DSP/wire-packing jargon (`LSB-first 7-to-8 packed`). Zero musical meaning. | `2-Part Analog Polysynth` / `Two-layer analog polysynth with full patch backup and recall.` |
| `L-27` | `ui/shell/synths.js:505,529` | `8-Part · VMEM Bank Container` / `4-op FM rack using 32-voice VMEM bank container splice-write (backup created automatically).` | Internal storage abstraction (`bank container splice-write`) + Yamaha SysEx bulk message name (`VMEM`). | `8-Part · 32-Patch Bank` / `4-op FM rack. Saves write the full 32-patch bank safely with an automatic backup first.` |
| `L-28` | `ui/shell/synths.js:531-546` | `VCED 1`, `VCED 2`, … *(16 TX81Z knob cards)* | Raw Yamaha SysEx edit-buffer message code (`VCED`). | `Edit 1` (or hide protocol address on main knob cards) |

### 1.4 DevOps, Git & Test-Harness Phrasing

| ID | File:Line | Verbatim UI String | Why It Confuses a Musician | Plain-English Fix |
|---|---|---|---|---|
| `L-29` | `ui/components/patch-bar.js:117,259` | `Dry-Run Ready · <bank> <slot>` / `Dry-Run Preview` | CLI/devops jargon (`Dry-Run`). Musicians say "Preview" or "Check". | `Ready to write · <bank> · <slot>` / `Preview Write` |
| `L-30` | `ui/components/patch-bar.js:123`, `ui/components/utility-tabs.js:357` | `· <bytes_to_send> B` | Raw byte counts mean nothing when checking whether a patch save is safe. | Omit from default view (show changed parameter count only); keep bytes in `Diagnostics`. |
| `L-31` | `ui/components/utility-tabs.js:353,398-399` | `Preview Push → <bank> <slot>` / `Pull & Edit` / `Push Local` | Raw Git terminology (`Pull`, `Push Local`) mapped onto synth memory slots. | `Preview Write → <bank> · <slot>` / `Load from Synth` / `Write to Slot` |
| `L-32` | `ui/components/utility-tabs.js:295` | `Audition (RAM)` | Leaks volatile memory (`RAM`). Worse, it currently loads patch state without triggering a note (see [03-missing-workflows-and-bugs.md](./03-missing-workflows-and-bugs.md)). | `Preview on Synth` *(or `Try Sound` once note audition lands)* |
| `L-33` | `ui/components/utility-tabs.js:416` | `Read-modify-write preserves unknown bytes.` | Classic systems-programming phrase. Musicians just want assurance their deep menu settings won't get wiped. | `Keeps hidden synth settings intact. Always creates a backup before writing.` |
| `L-34` | `ui/components/utility-tabs.js:202` | `Follow switches only on genuine hardware touch (500 ms debounce, drag-locked, never hijacked by DAW).` | Drops raw engineering parameters (`500 ms debounce`, `drag-locked`) into user help copy. | `Follows the synth you touch — ignores DAW playback and won't jump while you drag.` |
| `L-35` | `ui/components/midi-learn.js:69,71,77,182` | `or simulate a CC below` / `Click a control to bind, or simulate CC to map a 2nd physical knob controller.` / `Simulate CC` / `Sim CC` | **Test-harness leak into primary UI.** Real musicians expect to turn a physical knob on their controller, not "Simulate CC". | `Click a knob, then turn a hardware knob to map it.` *(Move `Simulate CC` strictly into `Diagnostics`.)* |
| `L-36` | `ui/components/broadcast-bar.js:47,66` | `Live Name Broadcast` | Sounds like a radio stream or telemetry daemon rather than syncing custom knob names. | `Label Sync` *(or remove idle footer entirely per [02-ui-declutter-and-consolidation.md](./02-ui-declutter-and-consolidation.md))* |
| `L-37` | `ui/components/broadcast-bar.js:52,71`, `ui/components/utility-tabs.js:876` | `MIDI-CI / OSC` / `/xl7/*` / `/xl7/p0` | Raw protocol acronyms and OSC route paths shown permanently at the bottom of the screen. | `External Sync: Ready` *(move raw OSC/MIDI-CI paths into hover tooltip or `Diagnostics`)* |
| `L-38` | `ui/components/broadcast-bar.js:53,72` | `Controller OLED` | Overly hardware-specific jargon (`OLED`). | `Controller Screen` |
| `L-39` | `ui/components/utility-tabs.js:73-76` | `Official Beta` / `Community Beta` | Internal release-channel taxonomy shown as pills on synth cards without explaining what's untested. | `Beta` / `Community Profile` *(with tooltip explaining verification level)* |
| `L-40` | `ui/components/utility-tabs.js:782,790,796` | `No token paired — open URL with #token=<secret>` / `Pair via URL fragment #token=<secret> (never query string token)` / `Pairing token (#token= secret)` | Leaks HTTP URL security-spec jargon (`URL fragment`, `query string token`) to a musician trying to pair an iPad. | `Not paired — paste the pairing code from your desktop app, or scan the QR link.` |
| `L-41` | `ui/shell/synths.js:33`, `ui/components/utility-tabs.js:891` | `Pitch-black P31 phosphor-green 1 px wireframe (oscilloscope style)` | CRT phosphor chemistry code (`P31`) and CSS pixel unit (`1 px`) in theme selector copy. | `Pitch-black green wireframe inspired by vintage oscilloscopes` |
| `L-42` | `ui/components/utility-tabs.js:843-855` | `WS Status` / `Rev` / `Schema Hash` / `Echo Window` / `TX / RX Frames` | Pure protocol diagnostics. Acceptable *only* inside an advanced Diagnostics view with brief tooltips explaining why a user would look at them. | Group under `Advanced Connection Info` with plain labels (`State`, `Sync Revision`, `Profile Version`, `Feedback Guard`, `Messages Sent / Received`) |

**Additional minor protocol/stiffness items worth tracking:**
- `ui/components/part-strip.js:42`: `Part & Layer selectors hidden for <synth>. Adjust tone below, then send snapshot.` — meta-UI explanation + `snapshot` jargon.
- `ui/components/patch-bar.js:314`: `title="Bounded tone variation (±15%)"` — stiff mathematical phrasing for `Mutate`.
- `ui/components/midi-learn.js:207`: column header `Synth Addr` — truncated abbreviation (`Address` or `Synth CC`).
- `ui/components/midi-learn.js:200`: `Bind 8-Knob Box (CC 16–23)` — magic numbers with no note about overwriting existing mappings.
- `ui/components/utility-tabs.js:337` vs `433`: `Scan Names` vs `Scan Bank` — unclear what `Scan Bank` reads that `Scan Names` doesn't.
- `ui/components/utility-tabs.js:558,562,570`: `SysEx Device ID (0–126)`, `MIDI Soft Thru`, `Packet Delay (ms)` — zero helper copy explaining *when* a musician should change these.
- `ui/components/utility-tabs.js:609,623`: `Confirmed` / `Unconfirmed` — unexplained badge (confirmed two-way reply from hardware?).
- `ui/components/utility-tabs.js:967-968`: `aria-label="Utility view"` / `aria-label="Utility sections"` — internal screen codename.
- `ui/stages/custom-grid.js:266`: `aria-label="Live Filter and Envelope Scopes"` — "Scopes" sounds like test equipment.
- `ui/stages/custom-grid.js:271`: `440 Hz · Cut 64 · Res 32` — mixes physical units (`Hz`) with raw 0–127 MIDI integers without context.
- `ui/stages/xl7-hardware-map.js:554`: `aria-label="Expanded Vector OLED Display"` — leaks design-concept wording.

---

## §2. The 12 Confusing / Overlapping Term Clusters (`T-01`–`T-12`)

### `T-01` — View Names (3 labels for 2 screens)
- **Where it collides:**
  - Top bar (`ui/shell/app.js:134-136`): `Standard` | `Hardware`
  - Disabled tooltip (`ui/shell/app.js:123`): `Hardware layout` | `Standard`
  - Synths cards (`ui/components/utility-tabs.js:662`): `1:1 Hardware Map + Custom Grid` | `Custom Grid Only`
  - Fallback screen (`ui/stages/xl7-hardware-map.js:507-509`): `1:1 Hardware Map` | `Custom Grid`
  - Source comment (`ui/shell/app.js:3`): `Custom Grid | 1:1 Hardware`
- **Canonical Term:** **`Standard`** and **`Panel`** (or **`Hardware Panel`**) everywhere—never `Custom Grid` or `1:1 Hardware Map` in UI copy.

### `T-02` — `Simple (8)` vs. `"8 Macros"`
- **Where it collides:** `ui/stages/custom-grid.js:112` labels the deck `Parameter Deck · 8 Macros` (when `Simple (8)` is selected) vs. `Parameter Deck · 16 Controls` (for `Deep (16)`).
- **Why it's wrong:** In synthesis, a **macro** maps one knob to multiple parameters simultaneously. Here, the 8 knobs are just the *first 8 single parameters* (Cutoff, Resonance, Attack, Decay, Sustain, Release, Filter Env, Level).
- **Canonical Term:** **`Essential (8)`** and **`All (16)`** (or keep **`Simple (8)`** / **`Deep (16)`** with heading **`Essential Controls (8)`** / **`All Controls (16)`**—drop the word `Macros`).

### `T-03` — `Patch` vs. `Preset`
- **Where it collides:**
  - `Patch`: `ui/components/patch-bar.js` (throughout), `ui/components/utility-tabs.js:972` (`Patches` tab), `ui/components/mod-matrix.js:86` (`in this patch`).
  - `Preset`: `ui/components/utility-tabs.js:242,244` (`live SQLite preset search`, `Hub presets`), `ui/components/mod-matrix.js:72` (`in this preset`) — **switching terms inside the same 95-line file!**
  - Exception: `ui/shell/synths.js:312,526` (`Preset A (ROM)`) is the literal silkscreened bank name on Roland/Yamaha hardware and should stay.
- **Canonical Term:** **`Patch`** for all user/app/library sounds; keep `Preset A` only when quoting a hardware ROM bank name.

### `T-04` — Controller Sprawl & the "2nd Box" Fallacy
- **Where it collides:**
  - `ui/shell/app.js:108`: `(Ctrl)` suffix in synth dropdown (reads like the Windows `Ctrl` key).
  - `ui/shell/app.js:147`: `Controller (N)` top-bar badge.
  - `ui/stages/custom-grid.js:128`: `MIDI Learn (2nd Box)` vs. `MIDI Learn`.
  - `ui/components/midi-learn.js:193`: `2nd MIDI Knob-Controller Binding`.
  - `ui/components/midi-learn.js:198`: `Learn Mode` / `Learn Mode: On`.
  - `ui/stages/xl7-hardware-map.js:508`: `2nd-controller MIDI Learn`.
- **Why it's wrong:** Calling it "2nd Box" assumes the musician already has a *first* hardware knob box—which makes zero sense on a knobless rack like the Proteus 2000 or Matrix-1000.
- **Canonical Term:** **`MIDI Learn`** (action) and **`External Controller`** (hardware device, e.g., `MIDI Mapping` table). Drop `(Ctrl)` and `"2nd Box"`.

### `T-05` — 5 Competing Verbs for Saving / Sending to Synth (+ 3 Sync Status Pills)
- **Verbs in conflict:**
  - `Save Patch` / `Save` / `Save Copy` (`ui/components/patch-bar.js:281-282,316`)
  - `Also save to synth (Experimental)` (`ui/components/patch-bar.js:252`)
  - `Send to Hardware` (`ui/components/part-strip.js:45`)
  - `Sync to Hardware` (`ui/components/part-strip.js:108`) — exact same `pushSnapshot()` handler as `L45`!
  - `Push Local` / `Preview Push` (`ui/components/utility-tabs.js:353,399`)
  - `HW Write ENABLED` (`ui/components/utility-tabs.js:553`)
- **Status pills in conflict (`ui/components/patch-bar.js:92-105`):** `Software Only`, `Local ahead · U0:001`, `Synced · U0:001`, `HW Only` — mixes `Software`, `Local`, and `HW` plus terse bank code `U0:001`.
- **Canonical Terms:**
  - **`Save`** = save to PatchScreen library.
  - **`Write to Synth`** = overwrite a permanent synth memory slot (always requires confirmation).
  - **`Send Sound`** = send current live settings to the synth without overwriting a saved slot (`pushSnapshot()`).
  - **Status pills:** Hide when unlinked; when linked use **`Synced`**, **`Unsaved to Synth`**, **`From Synth`**.

### `T-06` — `Hardware` / `HW` / `Synth` / `Device` / `Instrument`
- **Where it collides:**
  - `ui/shell/app.js:115,169`: `+ Manage Devices…`, `aria-label="Active Device"`.
  - `ui/components/utility-tabs.js:686`: `Select Synth`; `L415`: `Synth Memory`; `L632`: `Live Hub Instruments`.
  - `ui/components/patch-bar.js:105,245,252`: `HW Only`, `on hardware`, `Also save to synth`.
- **Canonical Term:** **`Synth`** everywhere for synthesizers (use `External Controller` for knob boxes; reserve `Device` only if a section genuinely lists both synths and controllers).

### `T-07` — `Part` vs. `Track` vs. `Channel` (+ `Layer` / `Tone`)
- **Where it collides:**
  - `ui/components/part-strip.js:79`: label `Part` next to buttons reading `Ch 01` (`L84`).
  - `ui/components/part-strip.js:87`: `aria-label="Select MIDI Part Channel"` (all three words jammed together).
  - `ui/components/part-strip.js:57`: `16-Track / Multi Channel Strip`.
  - `ui/stages/xl7-hardware-map.js:294,577`: `CH 01`, `mode: 'tracks'`.
  - `ui/shell/synths.js:46,130,294,436`: `L1–L4` (Layers) vs. `T1–T4` (Tones on JV-1080) vs. `A/B` (Rev2).
- **Canonical Term:** **`Part`** (with MIDI channel as secondary cue only if needed, e.g., `Part 1` / `Ch 1`). Reserve **`Layer`** for sub-voices inside a patch (keeping synth-native short labels like `T1` or `A/B` only inside that synth's panel). Stop calling multitimbral parts `Tracks` (tracks belong in the DAW).

### `T-08` — Gear Icon Overload & Misdirection
- **Where it collides:**
  - `ui/shell/app.js:138,217`: The gear button has `aria-label="Settings"`, `title="Settings"`, and opens `openUtility('settings')`.
  - `ui/components/utility-tabs.js:969-976`: That same screen holds **4 tabs** — `Settings`, `Patches`, `Synths & MIDI`, `Diagnostics`.
  - `ui/components/utility-tabs.js:702,944`: The entire `Synth Settings & Experimental Hardware Writes` card is duplicated inside *both* `Settings` and `Synths & MIDI`.
  - `ui/components/patch-bar.js:240,489` & `ui/components/utility-tabs.js:427,1296`: Warning buttons say `Enable in Synths & MIDI` even though the user came from a `Settings` gear icon and the toggle *also* sits on the `Settings` tab.
- **Canonical Fix:** Promote **`Patches`** out of the gear menu entirely. Consolidate Settings + Synths & MIDI + Hub Connection into one **`Setup`** view (with `Diagnostics` tucked away). See [02-ui-declutter-and-consolidation.md](./02-ui-declutter-and-consolidation.md).

### `T-09` — `Slot` Collision
- **Where it collides:**
  - `ui/components/broadcast-bar.js:59,70`, `ui/components/utility-tabs.js:822`: `DAW Slot` (meaning DAW automation parameter index).
  - `ui/components/patch-bar.js:258`, `ui/components/utility-tabs.js:439`: `Slot` (meaning synth flash/RAM memory slot `000–127`).
  - `ui/components/utility-tabs.js:862`: `UI slot 0` (meaning knob card position).
- **Canonical Term:** Reserve **`Slot`** exclusively for **synth memory slots** (`000–127`). Call DAW slots **`DAW Param`** and UI slots **`Knob #`**.

### `T-10` — `HW 64` / `Pickup` / `Ghost`
- **Where it collides:**
  - `ui/shell/synths.js:70`: `live pickup ghost`.
  - `ui/components/knob.js:399`: micro-badge `HW 64` with `title="Hardware pickup position"`.
  - `ui/stages/xl7-hardware-map.js:75`: `HW 64 pickup locked` *(sounds broken/frozen!)*.
  - `ui/stages/xl7-hardware-map.js:78`: `HW 64 · +12 above physical knob (gentle pickup)`.
  - `ui/stages/xl7-hardware-map.js:141,328`: `HW 64` / `HW 64 Synced`.
- **Canonical Term:** **`Physical Knob`** / **`Matched`** / **`Takeover`**. E.g., badge tooltip: `Physical knob is at 64`, active hint when matched: `Matched to physical knob (64)`, active hint when offset: `Physical knob at 64 — turn past 64 to take over`.

### `T-11` — `PatchCords` vs. `Modulation Matrix` vs. `Modulation Routes`
- **Where it collides:**
  - `ui/stages/xl7-hardware-map.js:221,559`: `PatchCords` / `PatchCords Matrix` (E-MU-specific brand term).
  - `ui/components/mod-matrix.js:67,72,86`: `Active Modulation Matrix`, `No active PatchCords in this preset.` (compact), `No active modulation routes in this patch.` (grid).
  - `ui/stages/custom-grid.js:325`: `Active Modulation Matrix`.
- **Canonical Term:** **`Mod Matrix`** (universal term across XL-7, Matrix-1000, JV-1080, Blofeld, Rev2). Optionally add subtitle `(E-MU PatchCords)` only on E-MU synths. Drop redundant `"Active"` in the heading.

### `T-12` — `Pin` / `Follow` & `In Top Bar ✓`
- **Where it collides:**
  - `ui/shell/app.js:153-157`: `Pin` | `Follow` with `aria-label="Follow Physical Touch"`.
  - `ui/components/utility-tabs.js:195,851`: `Pinned` | `Follow HW Touch`.
  - `ui/components/utility-tabs.js:659`: `In Top Bar ✓` / `+ Add to Top Bar` — **misleading**, because toggling it does *not* put a button in the top bar; it adds/removes the synth from the top-left `<select>` dropdown (`ui/shell/app.js:102-115`).
- **Canonical Terms:** **`Lock View` | `Auto-Follow`** (with tooltip `Switch screen automatically when you turn a knob on a synth`) and **`In Switcher ✓` / `+ Add to Switcher`** (for the synth dropdown).

---

## §3. The 9 Invisible Affordances & Interaction Discovery Gaps (`A-01`–`A-09`)

| ID | Interaction | File:Line | Desktop Reality | Touch / iPad Reality | Recommended Low-Clutter Cue |
|---|---|---|---|---|---|
| `A-01` | **Click label to rename** | `ui/components/knob.js:336-337`, `ui/components/broadcast-bar.js:50` | Only discovered via hover `title` (`Click to rename (default: Cutoff)`) or distant footer text. No cue that `Enter` saves, `Esc` cancels, or blank resets to default. | **Completely invisible** (no hover tooltips on touch). | Subtle hover/focus edit icon on desktop + faint underline/pencil tint on editable labels; inline placeholder hint `"Blank = default"` when editing. |
| `A-02` | **Double-click knob to reset** | `ui/components/knob.js:671-685` | **Zero cue anywhere** — not even a `title` tooltip. Worse, it resets to the *last saved patch value* (`getSavedParamValue`), not default or center `64`. | **Completely invisible** (and double-tap often triggers browser zoom on older Safari!). | Add tooltip `Double-click to revert to saved value` and a small revert tick dot on the knob track when modified from saved. |
| `A-03` | **Fine drag (`Shift` + `>40 px` horizontal latch)** | `ui/components/knob.js:563-567` | **Zero cue anywhere.** Dragging >40 px sideways *permanently latches* 4× slower fine drag for the rest of the gesture with no visual indicator or cursor change. | Unexpected sudden slowdown if a finger drifts sideways; no feedback explaining why. | Show compact `FINE` pill beside value + slight track glow while fine drag is active; add `Shift = fine` to knob drag hint. |
| `A-04` | **Keyboard nudging** | `ui/components/knob.js:687-721` | Dials have `tabindex="0"` supporting `Arrow` (`±4`), `Shift+Arrow` (`±1`), `Home` (`0`), `End` (`127`), with zero visible cue or `aria-keyshortcuts`. | N/A (unless hardware keyboard attached). | Add `aria-keyshortcuts="ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown Home End"` and include shortcuts in a one-line `?` help popover. |
| `A-05` | **Disabled `Hardware` button explanation** | `ui/shell/app.js:121-123` | Native `disabled` `<button>` elements **swallow mouse hover events in most browsers**, so Proteus 2000 & Matrix-1000 musicians never see why `Hardware` is greyed out. | Completely invisible. | Wrap the disabled button in a `<span title="...">` so hover works, or use `aria-disabled="true"` with a short inline toast/tooltip on tap. |
| `A-06` | **Learn Mode silently hijacks label clicks** | `ui/components/knob.js:727-730` | In MIDI Learn mode, clicking a knob's *name label* stops opening rename and silently selects it as the Learn target—with no visual indicator that renaming is paused. | Same silent mode switch on tap. | Hide/dim the rename affordance while Learn Mode is active and highlight the entire card with a clear `Tap to map` ring. |
| `A-07` | **Modulation arc only exists in 1 skin** | `ui/components/knob.js:220-240` | Blue modulation arc renders *only* when `themeNorm === 'hardware'`—silently disappears in `metal` and `vector`, and has **zero legend** explaining what it means. | Same. | Render subtle mod arcs across all 3 skins (or explain in skin tooltip) and show a tiny legend tooltip (`Blue arc = mod range`). |
| `A-08` | **Save popover `Enter` / `Esc` shortcuts** | `ui/components/patch-bar.js:499-508` | Keyboard users get `Enter` to save and `Esc` to close with zero hint. | N/A. | Add subtle `title="Enter to save · Esc to cancel"` or faint keycap badges on `Save` / `Cancel` in the popover. |
| `A-09` | **Renamed dot indicator** | `ui/components/knob.js:330-332` | Tiny dot with `aria-hidden="true"` and hover-only `title="Renamed from ..."`. Does not explain how to restore default name. | **Completely invisible** (and invisible to screen readers). | Add `aria-label` (or SR text) + inside rename input show a small `Reset` button when `label !== defaultLabel`. |

*(Side note: in `ui/stages/xl7-hardware-map.js:450-453`, clicking anywhere on a 4×4 matrix cell updates the OLED footer readout, which works well visually once selected, though nothing indicates unselected cells are clickable to inspect.)*

---

## §4. Comprehensive Before → After Copy Rewrite Table

### 4.1 Flagship 14 Rewrites (Highest User Impact)

| # | File:Line | Before | After |
|---|---|---|---|
| 1 | `ui/components/utility-tabs.js:167` | `Total Recall In Progress (tier2b_scratch_slots)` | `Restoring synth parts…` |
| 2 | `ui/components/patch-bar.js:229` | `Reserved (Tier 2B) — writes blocked` | `Reserved for session recall (locked)` |
| 3 | `ui/components/utility-tabs.js:424` | `experimental_hw_write: OFF` | `Synth Memory Writes: Off (Safe Mode)` |
| 4 | `ui/components/utility-tabs.js:398-399` | `Pull & Edit` / `Push Local` | `Load from Synth` / `Write to Slot` |
| 5 | `ui/components/utility-tabs.js:295` | `Audition (RAM)` | `Preview on Synth` |
| 6 | `ui/components/patch-bar.js:117` | `Dry-Run Ready · User Bank 0 001` | `Ready to write · User Bank 0 · 001` |
| 7 | `ui/components/utility-tabs.js:416` | `Read-modify-write preserves unknown bytes.` | `Keeps hidden synth settings intact. Always creates a backup first.` |
| 8 | `ui/components/utility-tabs.js:202` | `500 ms debounce, drag-locked, never hijacked by DAW` | `Follows the synth you touch — ignores DAW playback and won't jump while you drag.` |
| 9 | `ui/shell/synths.js:458` | `Modern analog polysynth using LSB-first 7-to-8 packed SysEx patch dumps.` | `Two-layer analog polysynth with full patch backup and recall.` |
| 10 | `ui/components/midi-learn.js:71` | `Click a control to bind, or simulate CC to map a 2nd physical knob controller.` | `Click a knob, then turn a hardware knob to map it.` *(move `Simulate CC` to Diagnostics)* |
| 11 | `ui/stages/custom-grid.js:112` | `Parameter Deck · 8 Macros` | `Essential Controls (8)` |
| 12 | `ui/stages/xl7-hardware-map.js:75` | `HW 64 pickup locked` | `Matched to physical knob (64)` |
| 13 | `ui/stages/xl7-hardware-map.js:78` | `HW 64 · +12 above physical knob (gentle pickup)` | `Physical knob is at 64 — turn past 64 to take over` |
| 14 | `ui/components/broadcast-bar.js:52` | `MIDI-CI / OSC /xl7/*` | `External Sync: Ready` *(raw path in hover/Diagnostics)* |

### 4.2 Remaining Surfaced Strings by File

#### `ui/shell/app.js`
| Line | Before | After |
|---|---|---|
| `108` | `<name> (Ctrl)` | `<name> (MIDI Mapped)` *(or omit when header badge is visible)* |
| `115` | `+ Manage Devices…` | `+ Manage Synths…` |
| `123` | `No Hardware layout on <synth> — use Standard or bind a MIDI controller in Settings` | `<synth> has no front-panel knob layout. Use Standard view or map an external controller in Setup.` |
| `136` | `Hardware` | `Panel` *(or `Hardware Panel`)* |
| `147` | `Controller (N)` | `N Mapped` *(tooltip: `N controls mapped to an external MIDI controller`)* |
| `153-157` | `Follow Physical Touch` / `Pin` / `Follow` | `Auto-Follow Synth` / `Lock View` / `Auto-Follow` |
| `162` | `New UI bundle available on Hub` | `Update ready — click to reload` |
| `169` | `aria-label="Active Device"` | `aria-label="Active Synth"` |
| `317` | `Stage "<id>" is not registered.` | `This view couldn't load. Switch to Standard view or reload.` |

#### `ui/shell/synths.js`
| Line | Before | After |
|---|---|---|
| `33` | `Pitch-black P31 phosphor-green 1 px wireframe (oscilloscope style)` | `Pitch-black green wireframe inspired by vintage oscilloscopes` |
| `43` | `16-Part · 4×4 Hardware Map` | `16-Part · 4×4 Knob Panel` |
| `70` | `Quick Edit A–P mirror with live pickup ghost on Knob A (sequencer half intentionally left in your DAW).` | `Mirrors Quick Edit knobs A–P with smooth takeover. Sequencing stays in your DAW.` |
| `154` | `Knobless 1U rack: Custom Grid is primary. Use MIDI Learn to pair any desk knob box.` | `Rack synth with no front-panel knobs. Use MIDI Learn to pair any desk controller.` |
| `210` | `Mono-Timbral · 1-Way SysEx` | `1-Part · Send-Only` |
| `235` | `1-part analog rack (1-way writes): Part/Layer clutter collapsed. Use Send to Hardware to push full snapshots.` | `Single-part analog rack. Tweak below, then click Send Sound to update the synth.` |
| `237-252` | `PP 21` … `PP 44` | `Param 21` … `Param 44` *(or hide on main knob card)* |
| `291` | `16-Part · 4-Byte DT1/RQ1` | `16-Part · Fast Bank Scan` |
| `315` | `Classic 2U rompler with 4-byte addressed RQ1/DT1 storage and fast patch-name queries.` | `16-part rack synth with fast patch-name browsing and full bank backup.` |
| `386` | `Desktop wavetable synth using raw 7-bit SysEx dumps with post-write screen settle delay.` | `Desktop wavetable synth with full patch backup and recall.` |
| `433` | `Bi-Timbral · Packed 7-to-8` | `2-Part · Analog Polysynth` |
| `505` | `8-Part · VMEM Bank Container` | `8-Part · 32-Patch Bank` |
| `529` | `4-op FM rack using 32-voice VMEM bank container splice-write (backup created automatically).` | `4-op FM rack. Saves write the full 32-patch bank safely with an automatic backup first.` |
| `531-546` | `VCED 1` … `VCED 16` | `Edit 1` … `Edit 16` *(or hide on main knob card)* |

#### `ui/components/patch-bar.js`
| Line | Before | After |
|---|---|---|
| `92` | `Software Only` | *(Hide when unlinked; tooltip only if needed: `Saved in PatchScreen library`)* |
| `101` | `Local ahead · U0:001` | `Unsaved to Synth · Bank 0 · 001` |
| `105` | `HW Only` | `From Synth (Unsaved)` |
| `123` | `· <n> B` | *(Remove byte count from popover)* |
| `240` | `Enable in Synths & MIDI` | `Enable in Setup` |
| `252` | `Also save to synth (Experimental)` | `Also write to synth memory (Beta)` |
| `259` | `Dry-Run Preview` | `Preview Write` |
| `314` | `title="Bounded tone variation (±15%)"` | `title="Subtle random tweak (±15%)"` |

#### `ui/components/part-strip.js`
| Line | Before | After |
|---|---|---|
| `41-42` | `Single Part · 1-Way` / `Part & Layer selectors hidden for <synth>. Adjust tone below, then send snapshot.` | `Send-Only Synth` / `Tweak below, then click Send Sound.` |
| `45` | `Send to Hardware` | `Send Sound` |
| `57` | `16-Track / Multi Channel Strip` | `Parts (1–16)` |
| `87` | `aria-label="Select MIDI Part Channel"` | `aria-label="Select Part"` |
| `108` | `Sync to Hardware` | `Send Sound` |

#### `ui/components/knob.js`
| Line | Before | After |
|---|---|---|
| `337` | `title="Click to rename (default: <name>)"` | `title="Click to rename · Blank resets to <name>"` |
| `392` | `title="Bound to external MIDI CC <n>"` | `title="Mapped to external knob CC <n>"` |
| `399` | `HW <val>` (`title="Hardware pickup position"`) | `<val>` indicator / `title="Physical knob is at <val>"` |

#### `ui/components/broadcast-bar.js`
| Line | Before | After |
|---|---|---|
| `47,66` | `Live Name Broadcast` | `Label Sync` |
| `51,70` | `DAW` / `DAW Slot` | `DAW` / `DAW Param` |
| `53,72` | `Controller OLED` | `Controller Screen` |

#### `ui/components/midi-learn.js`
| Line | Before | After |
|---|---|---|
| `69` | `Target: <name> — click another control to switch, or simulate a CC below.` | `Mapping <name> — turn a hardware knob, or click another control.` |
| `77,182` | `Simulate CC` / `Sim CC` | *(Move to Diagnostics as `Test CC Input`)* |
| `193` | `2nd MIDI Knob-Controller Binding (<synth>)` | `External Controller Mapping (<synth>)` |
| `200` | `Bind 8-Knob Box (CC 16–23)` | `Quick Map 8 Knobs (CC 16–23)` |
| `207` | `Synth Addr` | `Synth CC / Param` |

#### `ui/components/mod-matrix.js`
| Line | Before | After |
|---|---|---|
| `67` | `Active Modulation Matrix` | `Mod Matrix` |
| `72` | `No active PatchCords in this preset.` | `No modulation routes in this patch.` |
| `86` | `No active modulation routes in this patch.` | `No modulation routes in this patch.` |

#### `ui/stages/custom-grid.js`
| Line | Before | After |
|---|---|---|
| `112` | `Parameter Deck · 8 Macros` / `Parameter Deck · 16 Controls` | `Essential Controls (8)` / `All Controls (16)` |
| `128` | `MIDI Learn (2nd Box)` | `MIDI Learn` |
| `266` | `aria-label="Live Filter and Envelope Scopes"` | `aria-label="Filter and Envelope Preview"` |
| `294` | `aria-label="Named Control Deck"` | `aria-label="Synth Controls"` |

#### `ui/stages/xl7-hardware-map.js`
| Line | Before | After |
|---|---|---|
| `141,328` | `HW 64` / `HW 64 Synced` | `Knob 64` / `Matched` |
| `171,257` | `Mixer Vol preview across XL-7 channels 01–16` | `Volume levels for Parts 1–16 (preview only — see note)` *(until wired to store/CC)* |
| `507-509` | `No 1:1 Hardware Map for <synth>` / `Use the Custom Grid for named controls, curves, and 2nd-controller MIDI Learn.` / `Back to Custom Grid` | `No Hardware Panel for <synth>` / `Use Standard view for controls, filter/envelope curves, and MIDI Learn.` / `Back to Standard` |
| `544` | `Sound-engine half mirrored · sequencer stays in DAW` | `Mirrors sound controls A–P · sequencing stays in your DAW` |
| `554` | `aria-label="Expanded Vector OLED Display"` | `aria-label="Synth Display"` |

#### `ui/components/utility-tabs.js`
| Line | Before | After |
|---|---|---|
| `81-85` | `S3 · Read/Write + Names` / `S2 · Read/Write` / `S2-Bank · Container Splice` / `S1 · Edit Buffer Only` / `S0 · Software Only` | `Full Bank + Names` / `Bank Read & Write` / `Full-Bank Backup Write` / `Live Sound Only` / `App Library Only` |
| `164` | `aria-label="Tier 2B Recall Progress"` | `aria-label="Session recall progress"` |
| `192` | `Token Paired` / `Unpaired` | `Paired` / `Not Paired` |
| `214-215` | `soft_thru: auto` / `daw_ownership: Local UI` | `MIDI Thru: Auto` / `Control Source: This Screen` |
| `233,242` | `Hub SQLite` / `live SQLite preset search & RAM audition` | `Hub Library` / `search your full Hub library and preview sounds live` |
| `337` / `433` | `Scan Names` / `Scan Bank` | `Refresh Names` / `Read Full Bank` |
| `353` | `Preview Push → <bank> <slot>` | `Preview Write → <bank> · <slot>` |
| `380,388` | `Reserved (Tier 2B)` / `Reserved for Tier 2B recall` | `Recall Slot (Locked)` / `Reserved for automatic session recall` |
| `491-492` | `Paste a synthmod.backup/v1 JSON backup below.` | `Choose a PatchScreen backup (.json) or paste backup data below.` |
| `550` | `synced to Hub SQLite` / `Storage tier:` | `synced to Hub` / `Memory support:` |
| `553` | `HW Write ENABLED` / `Software-Only Safe` | `Writes Enabled` / `Safe Mode (Read-Only)` |
| `558,562,570` | `SysEx Device ID (0–126)` / `MIDI Soft Thru` / `Packet Delay (ms)` | Add plain sub-labels: `Match your synth's MIDI/SysEx ID` · `Forward incoming MIDI` · `Slow down writes for older synths` |
| `624` | `softThru: auto` | `MIDI Thru: Auto` |
| `659` | `In Top Bar ✓` / `+ Add to Top Bar` | `In Switcher ✓` / `+ Add to Switcher` |
| `662` | `1:1 Hardware Map + Custom Grid` / `Custom Grid Only` | `Panel + Standard Views` / `Standard View Only` |
| `789-796` | `Hub Connection (U2 Live Binding)` / `Pair via URL fragment #token=<secret>...` | `Desktop Hub Connection` / `Paste the pairing code from your desktop app, or open its pairing link.` |
| `861` | `0x53 12-Byte Codec Round-Trip Check` | `Internal Link Self-Test (0x53)` *(collapsed under Developer Diagnostics)* |
| `876` | `MIDI-CI / OSC` | `External Sync Path` |

---

## §5. Proposed Canonical UI Glossary & Voice/Tone Style Guide

### 5.1 One Noun per Concept, One Verb per Action

| Concept | Use This | Do NOT Use |
|---|---|---|
| Product brand | **PatchScreen** | `SynthMod`, `SYNTHMOD`, `synthmod` *(see brand note below)* |
| Connected instrument | **Synth** | `Device` (unless mixed with controllers), `HW`, `Instrument` |
| External MIDI knob box | **External Controller** | `2nd Box`, `2nd MIDI Knob-Controller`, `(Ctrl)` |
| Single saved sound | **Patch** | `Preset` *(except quoting a hardware ROM bank name like `Preset A`)* |
| Default multi-knob layout | **Standard** | `Custom Grid`, `Named Control Deck` |
| Synth-specific faceplate layout | **Panel** (or **Hardware Panel**) | `1:1 Hardware Map`, `Hardware layout` |
| Complexity toggle | **Essential (8)** / **All (16)** *(or `Simple` / `Deep`)* | `8 Macros` |
| Multitimbral voice slot (1–16) | **Part** | `Track` *(belongs in the DAW)*, `MIDI Part Channel` |
| Sub-voice inside a patch | **Layer** *(keep synth-native `T1–T4` / `A/B` codes inside that synth's panel)* | — |
| Flash/RAM patch location on synth | **Slot** | `Address` |
| DAW automation parameter target | **DAW Param** | `DAW Slot` |
| Hardware knob takeover indicator | **Physical Knob** / **Matched** | `Ghost`, `HW 64`, `Pickup locked` |
| Modulation routing panel | **Mod Matrix** | `Active Modulation Matrix`, bare `PatchCords` |
| Save to PatchScreen library | **Save** | `Commit`, `Persist` |
| Overwrite a synth memory slot | **Write to Slot** / **Write to Synth** | `Push Local`, `HW Write`, `Also save to synth` |
| Load a patch from synth memory | **Load from Synth** | `Pull & Edit` |
| Send live knob values (no slot overwrite) | **Send Sound** | `Send snapshot`, `Push snapshot`, `Sync to Hardware` |
| Preview a sound from the browser | **Preview on Synth** *(or `Try Sound` once note audition exists)* | `Audition (RAM)` |
| Preview a write safely before committing | **Preview Write** | `Dry-Run Preview`, `Dry-Run Ready` |
| Follow-on-hardware-touch toggle | **Lock View** / **Auto-Follow** | `Pin` / `Follow`, `Pinned` / `Follow HW Touch` |
| Synth dropdown inclusion toggle | **In Switcher ✓** / **+ Add to Switcher** | `In Top Bar ✓` / `+ Add to Top Bar` |

### 5.2 Brand Name Hygiene (`PatchScreen` vs. `synthmod`)
Per repository [README.md](../../README.md#L1-L5), the user-facing product name is **PatchScreen**, while `"Synth Modernizer"` / `synthmod` / `SynthMod` is strictly the internal working codename for Rust crates, CLI flags, JS namespaces (`window.SynthMod`), and early design docs. **Never expose `"SYNTHMOD"`, `"SynthMod"`, or `"synthmod"` in user-facing UI strings** (currently leaked at `ui/components/utility-tabs.js:491-492` and `ui/components/utility-tabs.js:578`).

### 5.3 Musician Copy vs. Diagnostics Copy Boundary
- **Main screens (`Standard`, `Panel`, `Patch Bar`, `Patches`, `Setup`):**
  - Zero snake_case/camelCase keys, zero hex constants (`0x53`), zero ticket/tier IDs (`Tier 2B`, `U2`, `Q2`, `S0–S3`), zero byte counts (`B`), zero wire algorithms (`7-to-8`, `RQ1/DT1`, `VMEM`, `VCED`, `PP`), zero database names (`SQLite`), and zero test-harness buttons (`Simulate CC`).
  - Every warning states **(a) what happens** and **(b) what to do next** in one plain sentence (e.g., *"Turn Memory Protect off on your synth, then try again."*).
- **`Diagnostics` tab (collapsed or clearly marked Advanced):**
  - May expose wire rates, hex codec self-tests (`0x53`), `TX/RX` frame counts, OSC/MIDI-CI paths, `Simulate CC` / `Test CC Input`, `UI Version` hash, and schema diagnostics—each paired with a plain-English label so support tickets stay readable.
- **Voice & Tone:**
  - Short, calm, tactile, studio-friendly sentences. Prefer verbs a synth player actually says out loud (*"Turn a knob"*, *"Write to slot"*, *"Keep hidden settings intact"*).
  - Never lecture the user about internal design trade-offs (*"Part/Layer clutter collapsed"*, *"sequencer half intentionally left in your DAW"*). Just present the clean interface and move on.
