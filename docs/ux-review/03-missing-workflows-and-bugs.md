# Missing Studio Workflows & UI Bug Register

> **Status:** For Review  
> **Scope:** `ui/` live zero-Node ES2017 codebase (studio musician audit across XL-7, Proteus 2000, Matrix-1000, and roster profiles)  
> **Date:** December 2026  
> **Source:** Adversarial UX Audit — Musician Angle (`#71`) + cross-referenced bug note (`#72`)  
> **Related Docs:** [README.md](./README.md) · [01-linguistics-and-terminology-audit.md](./01-linguistics-and-terminology-audit.md) · [02-ui-declutter-and-consolidation.md](./02-ui-declutter-and-consolidation.md) · [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md) · [ADVERSARIAL-REVIEW.md](../ADVERSARIAL-REVIEW.md) · [feature-roadmap-and-ux-curation.md](../feature-roadmap-and-ux-curation.md)

---

## Executive Summary

From the chair of a real studio musician running an **E-MU XL-7 Command Station**, **E-MU Proteus 2000**, and **Oberheim Matrix-1000**, the current interface already gets two foundational ideas right: keeping the sequencer out of the way (DAW boundary) and promoting inline custom naming, `A/B`, `Undo`, `Mutate`, and `Save Patch` onto the main surface.

However, **10 essential studio workflows are missing** and **9 concrete safety/correctness bugs** sit in the live UI code today—including **one-click unconfirmed hardware memory overwrites**, a **broken local-only XL-7 mixer** that resets when you switch views, **silent save failure optimism**, and **invisible offline/Demo state** that lets a musician tweak controls thinking they are hitting hardware when they are actually editing mock RAM.

> **Product Boundary Reminder:** Every gap and fix below respects the locked mission—**no sequencer, no drum pads, no piano roll**. The core goal remains simple, clear hardware control + custom naming/broadcasting + reliable patch recall and saving.

---

## §1. Missing Musician Workflows (`W-01`–`W-10`)

| ID | Workflow Gap | Severity | Primary Files | Gate Alignment |
| :---: | :--- | :---: | :--- | :---: |
| **`W-01`** | Persistent connection / offline / Demo / 1-way unconfirmed cue | **Critical** | `ui/shell/app.js:106,150-159`, `ui/shell/store.js:803` | P0 / Gate R0 |
| **`W-02`** | Fast main-screen Patch `<`/`>` stepping, search/tag filter & bank jump | **High** | `ui/shell/app.js:217`, `ui/shell/store.js:491`, `ui/components/patch-bar.js:299` | P0 / Gate R2–R3 |
| **`W-03`** | Hands-free Note/Chord Audition + MIDI Panic | **High** | `ui/components/utility-tabs.js:295`, `ui/components/patch-bar.js` | P1 / Gate R3 (`M2.1`) |
| **`W-04`** | `Init Patch`, `Revert to Saved`, and `Copy A→B / B→A` | **High** | `ui/components/patch-bar.js:308-317`, `ui/shell/store.js:2125-2126,2156` | P1 / Gate R3 (`M2.1`) |
| **`W-05`** | `Redo` symmetry + full `Undo` patch-context restore | **Medium** | `ui/shell/store.js:2121,2139-2154`, `ui/components/patch-bar.js:309` | P1 / Gate R3 (`M2.1`) |
| **`W-06`** | `Standard` parameter remapping, reordering & slot hiding | **High** | `ui/stages/custom-grid.js`, `ui/shell/synths.js` | P2 / Gate R3–R4 |
| **`W-07`** | 16-ch Multitimbral Overview (Preset / Vol / Pan / Mute / FX sends) | **High** | `ui/components/part-strip.js:54-73`, `ui/stages/xl7-hardware-map.js:15,56,287-306`, `ui/shell/store.js:2879-2897` | P2 / Gate R3 |
| **`W-08`** | MIDI In/Out port pickers in Synth Settings | **High** | `ui/shell/store.js:319-320,2341-2342`, `ui/components/utility-tabs.js:556-573` | P1 / Gate R1 |
| **`W-09`** | Complete 2nd physical knob-controller workflow | **Medium** | `ui/shell/app.js:121,144`, `ui/shell/store.js:2051-2059`, `ui/stages/xl7-hardware-map.js:503-513` | P2 / Gate R3–R4 |
| **`W-10`** | Broadcast pause/target picker + live HW patch-name length counter | **Medium** | `ui/components/patch-bar.js:272`, `ui/shell/store.js:2008-2037` | P2 / Gate R2–R3 |

---

### `W-01` — Persistent Connection / Offline / Demo / 1-Way Unconfirmed Cue

- **Evidence:**
  - `ui/shell/app.js:150-159` only renders the `Pin | Follow` group when `isHub` (`diag.wsStatus === 'connected'`). When disconnected, unauthorized (`#token=`), reconnecting, or in Demo mode, **nothing** in the top bar indicates live vs. mock state.
  - `ui/shell/app.js:106` only prefixes `● ` inside the `<select>` option when `opt.online` is true (`store.js:1829`). Offline synths have zero visual warning on the main screen.
  - `ui/shell/store.js:792-805` auto-dismisses all toasts after `3200 ms`, so `"Hub auth required (#token=)"` or `"Switched to offline Demo mode"` vanishes permanently.
  - `store.confirmed` (1-way / unconfirmed hardware state) and `diag.lastError` are invisible outside **Gear → Diagnostics** (`utility-tabs.js:843-855`).
- **Affected Synths:** All (`xl7`, `p2000`, `m1000`, `jv1080`, `blofeld`, `rev2`, `tx81z`); especially dangerous on 1-way `m1000` where silent disconnects look identical to normal editing.
- **Musician Impact:** You twist Cutoff for 20 seconds wondering why the sound isn't changing, only to realize the Hub dropped or you never paired the token—wasting creative flow and causing distrust in the tool.
- **DAW Boundary Check:** Strictly core hardware-control status; zero sequencer overlap.
- **Proposed Minimalist UX:**
  - Add **one** tiny, persistent status dot/pill in the top bar's right edge (never hidden when offline):
    - Green dot (tooltip/aria: `Live`) — connected and confirmed.
    - Amber dot + `1-Way` (or `Unconfirmed`) — connected, no read-back confirmation (e.g., Matrix-1000).
    - Amber pulsing + `Reconnecting` — WS drop in progress.
    - Neutral/grey pill `Demo` or `Auth Needed` — disconnected or unauthorized; clicking jumps directly to Hub connection setup.

---

### `W-02` — Fast Main-Screen Patch `<`/`>` Stepping, Search/Tag Filter & Bank Jump

- **Evidence:**
  - `ui/shell/app.js:217` hardcodes the Gear button click to `store.openUtility('settings')`, **overriding** `store.js:491`'s own default `utilityTab = 'patches'`. Musicians must click **Gear → Patches** (2 clicks) just to search patches, and **Gear → Patches → Synth Memory** (3 clicks) to inspect hardware banks.
  - `ui/components/patch-bar.js:299-301` only renders a flat native `<select class="sm-patch-select">` over `ps.patches`. There are **no `<` / `>` prev/next stepper buttons**, **no inline search box**, **no mood tag filter**, and **no bank/slot quick jump**.
- **Affected Synths:** All—acute on `xl7` (5 banks × 128 = **640** slots), `p2000` (5 banks × 128 = **640** slots), and `m1000` (3 banks × 100 = **300** demo slots; **1,000** on real hardware).
- **Musician Impact:** Flipping through basses or warm pads during a session forces you to leave your knobs, open a buried Gear tab, click another tab, search, load, and jump back. A native `<select>` cannot scale past ~30 items.
- **DAW Boundary Check:** Core patch recall/browsing mission.
- **Proposed Minimalist UX:**
  - Add compact `<` and `>` step buttons right beside the patch name in `patch-bar.js` (respecting active filter/bank order).
  - Turn the patch name/button into a **Browse…** trigger that opens the promoted first-class **Patches** browser (full view or slide-over drawer—see [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md)).
  - Include bank/slot jump (`U0:014` or `B0:055`) inside the browser search bar.

---

### `W-03` — Hands-Free Note/Chord Audition + MIDI Panic

- **Evidence:**
  - Zero note trigger, latch/hold, or All-Notes-Off / Panic control exists anywhere in `app.js`, `patch-bar.js`, `part-strip.js`, `utility-tabs.js`, `custom-grid.js`, or `xl7-hardware-map.js`.
  - `ui/components/utility-tabs.js:295` labels a button `Audition (RAM)` (which only calls `store.auditionPreset(presetId)` to load parameters into edit memory—it plays **no note**).
- **Affected Synths:** Critical for rack synths sitting across the room (`p2000`, `m1000`, `jv1080`, `tx81z`); very helpful on `xl7` and `blofeld` when working on an iPad without a keyboard in front of you.
- **Musician Impact:** You can't hear Envelope Attack/Release, Filter Cutoff, or patch swaps without reaching back to a controller keyboard or hitting play in the DAW.
- **DAW Boundary Check:** Matches physical E-MU `AUDITION` hardware buttons (`feature-roadmap-and-ux-curation.md` Feature `#5`: single-note/chord/4-note riff + hold + Panic, auto-stopped on DAW transport start, bypassing DAW output). **Not** a step sequencer or playable keyboard.
- **Proposed Minimalist UX:**
  - Single compact fused pill `[▶ | C3]` in the Patch Bar (per `feature-roadmap-and-ux-curation.md` Law 4), clicking `[▶]` triggers/holds a note, clicking `[C3]` opens a tiny popover (`Note · Maj · Min · m7 · Riff`, root note, `Hold`, `Panic`).
  - Include a quick `[▶]` audition button on each patch card in the browser.

---

### `W-04` — `Init Patch`, `Revert to Saved`, and `Copy A→B / B→A`

- **Evidence:**
  - `ui/components/patch-bar.js:308-317` offers only `Undo`, `A | B`, `Mutate`, and `Save Patch`.
  - `ui/shell/store.js:2125-2126` initializes **both** `A` and `B` buffers to the loaded patch when `selectPatch()` runs, and `store.switchAB()` (`store.js:2156-2164`) only toggles between them. There is no `Copy A→B` or `Copy B→A`.
  - There is no `Revert to Saved` (when `st.dirty === true`, reverting after 20 tweaks requires clicking `Undo` 20 times or switching patches away and back) and no `Init Patch` to start from a neutral template.
- **Affected Synths:** All.
- **Musician Impact:** Sound design requires safe reset points. If you mutate a bass patch and want to keep the original on `B` while pushing `A` further—or throw away edits and snap back to saved—the UI forces clunky workarounds.
- **DAW Boundary Check:** Core patch safety workflow; zero sequencer overlap.
- **Proposed Minimalist UX:**
  - Keep the main bar calm by tucking `Copy A→B`, `Copy B→A`, `Revert to Saved` (enabled when `dirty`), and `Init Patch` inside a compact caret menu on `[A | B | ▾]` and/or the `Save` popover (aligning with `feature-roadmap-and-ux-curation.md` §3.1).
  - Always push an undo snapshot before `Init`, `Revert`, or `Copy` so nothing is destructive.

---

### `W-05` — `Redo` Symmetry + Full `Undo` Patch-Context Restore

- **Evidence:**
  - `ui/shell/store.js:474,807-819,2139-2154` implements `undoStack` (capped at `MAX_UNDO = 30`) and `store.undo()`, but has **zero** `redoStack` or `store.redo()`.
  - `store.js:2121` calls `pushUndoSnapshot()` during `selectPatch()`, yet `pushUndoSnapshot()` (`store.js:810-815`) only captures `{ values, labels, dirty, activeAB }`—it omits `patchId`, `savedValues`, `savedLabels`, and the inactive A/B buffer. Undoing a patch change overwrites buffer `A` with the old values while leaving the patch title, `hwLink`, and `savedValues` pointing at the *new* patch!
  - `ui/components/patch-bar.js:309` shows `Undo` only as a clickable button with no shortcut hint (`Cmd+Z` / `Cmd+Shift+Z`).
- **Affected Synths:** All.
- **Musician Impact:** One accidental extra tap on `Undo` erases a happy accident with no way forward. Undoing after loading another patch corrupts the patch name vs. sounding parameters mismatch.
- **DAW Boundary Check:** Core editing safety.
- **Proposed Minimalist UX:**
  - Add `redoStack` + `store.redo()` and include `patchId`, `savedValues`, `savedLabels`, and both `A`/`B` buffers in undo snapshots.
  - To avoid cluttering the Patch Bar (`feature-roadmap-and-ux-curation.md` Feature `1A`), surface **`[Redo]`** inside the 5 s post-Undo toast plus `Cmd+Shift+Z` / `Ctrl+Shift+Z` and inside the `Save` popover menu.

---

### `W-06` — `Standard` Parameter Remapping, Reordering & Slot Hiding

- **Evidence:**
  - `ui/stages/custom-grid.js:242-322` iterates strictly over `synth.controls[0..7]` (`Simple`) or `synth.controls[0..15]` (`Deep`).
  - Users can rename a label via `store.renameControl(idx, name)` (`custom-grid.js:188-193`), **but cannot choose which parameter/CC/NRPN the knob actually controls**, cannot reorder slots, and cannot hide irrelevant slots (for example, `Layer Detune` on a 1-layer patch).
  - Real `emu_xl7.synth.yaml` exposes **736 parameters** (`ADVERSARIAL-REVIEW.md` §2), yet the UI is permanently locked to the 16 hardcoded slots in `ui/shell/synths.js`.
- **Affected Synths:** All—especially painful on deep synths (`xl7`, `p2000`, `jv1080`, `blofeld`, `rev2`, `tx81z`).
- **Musician Impact:** Renaming `Cutoff` to `Warmth` is nice, but if you want Knob 5 to control `Key Glide`, `Env 2 Decay`, or `Filter Type` on a Proteus 2000 or XL-7, you hit a brick wall.
- **DAW Boundary Check:** Core custom control + naming mission.
- **Proposed Minimalist UX:**
  - Inside an opt-in **"Edit Mapping"** mode (or popover on the knob card when unlocked—never cluttering normal playing mode), allow:
    1. Searching & binding any schema parameter (grouped by Block: Filter, Osc, Env, LFO, FX, Mod) to slot `0..15`.
    2. Drag/arrow reordering and optional hide/blank slot toggle.
    3. Saving mappings per patch or as a reusable view.

---

### `W-07` — 16-Channel Multitimbral Overview (Preset / Vol / Pan / Mute / FX Sends)

- **Evidence:**
  - `ui/components/part-strip.js:54-73` (`mode: 'tracks'`) renders 16 bare numbered channel pads (`01`..`16`) with **no preset name, no volume bar, no pan, no mute, and no activity indicator**.
  - `ui/components/part-strip.js:76-94` (`mode: 'compact'` used by `custom-grid.js`) shows quick buttons only for `Ch 01`–`Ch 04` and hides `Ch 05`–`Ch 16` inside a `<select>`.
  - `ui/stages/xl7-hardware-map.js:56,287-306` offers a `Mixer Vol` toggle, **but** it uses a disconnected local `mixerVolumes` array (see bug `B-02`), shows **no Pan, no Mute/Solo, no Preset name, and no FX A/B sends**, and is unavailable on `p2000`, `jv1080`, `blofeld`, or `tx81z`.
- **Affected Synths:** All multitimbral synths (`xl7`, `p2000`, `jv1080`, `blofeld`, `tx81z`, `rev2` 2-part). Properly **not** applicable to mono-timbral `m1000`.
- **Musician Impact:** When running 6–12 simultaneous sounds on an XL-7 or Proteus 2000, you constantly need to check *"what preset is on Ch 07, why is Ch 03 too loud, and let me mute Ch 05."* Today that requires menu-diving on the rack or guessing blindly.
- **DAW Boundary Check:** Strictly instrument **multi/mix** setup (preset assignment, volume, pan, mute, FX sends)—NOT note sequencing or MIDI clip editing.
- **Proposed Minimalist UX:**
  - Promote a dedicated **`Multi / Mixer`** view (shown only when `synth.multitimbral === true`; detailed verdict in [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md)) with 16 vertical/compact strips wired to real store + CC 07/10/91/93/Mute state and live `activePresets[ch]` names.

---

### `W-08` — MIDI In/Out Port Pickers in Synth Settings

- **Evidence:**
  - `ui/shell/store.js:319-320,1069-1070,2341-2342,2490-2491` defines, syncs, validates, exports, and imports `midi_in_port` and `midi_out_port`.
  - `ui/components/utility-tabs.js:556-573` (`renderSynthSettingsCardHtml`) exposes **only** `SysEx Device ID (0–126)`, `MIDI Soft Thru`, and `Packet Delay (ms)`—there are **no** MIDI Input or Output port dropdowns anywhere in the UI.
- **Affected Synths:** All.
- **Musician Impact:** A musician plugging in a new USB-MIDI interface (or swapping between an XL-7 and Proteus 2000 DIN pair) cannot pick or verify which MIDI port the synth is wired to from the browser—they are forced back to CLI flags.
- **DAW Boundary Check:** Core hardware connectivity setup.
- **Proposed Minimalist UX:**
  - Add `MIDI In` and `MIDI Out` `<select>` fields (populated from Hub port enumeration when live, clearly disabled with `"Connect Hub to choose ports"` when offline) to the single deduplicated Synth Settings card (`Setup` tab).

---

### `W-09` — Complete 2nd Physical Knob-Controller Workflow

- **Evidence:**
  - `ui/shell/app.js:121-123` disables the `Hardware` toggle button when `!hasHw` (`hasHardwareMap === false`), even though `ui/shell/store.js:1940` explicitly permits `layoutId = 'hardware_map'` when `hasBindingsFor(store.instId)` is true!
  - Even if unlocked in the store, `ui/stages/xl7-hardware-map.js:503-513` hard-rejects every synth with `synth.hasHardwareMap === false` and displays a `"Back to Custom Grid"` wall.
  - `ui/shell/store.js:2051-2059` stores `bindings[uiSlot] = ccNum` as a bare integer—with **no MIDI port/device ID, no MIDI channel, no relative-encoder vs. absolute-pot mode, and no pickup/takeover behavior**.
  - There is **no incoming MIDI CC listener** wired in `store.js` to route bound controller CCs into `setParam()`.
  - `ui/shell/app.js:144-149` renders a passive `Controller (N)` badge with no click action to inspect/edit bindings.
- **Affected Synths:** Knobless racks (`p2000`, `m1000`, `jv1080`, `tx81z`) and any desk controller user (`xl7`, `blofeld`, `rev2`).
- **Musician Impact:** Turning a Midi Fighter Twister, BeatStep, or BCR2000 into a dedicated faceplate for a Proteus 2000 stops halfway—you can click-assign a CC badge, but you can't tell it *which* controller/channel, *how* the encoder behaves, or reliably control it.
- **DAW Boundary Check:** Core tactile hardware control + custom scribble-strip naming.
- **Proposed Minimalist UX:**
  - Keep the controller workflow inside **Standard** view (no bloated third-party twin skin—see [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md)).
  - Expand binding schema to `{ port, channel, cc, mode: 'abs'|'rel', takeover: 'pickup'|'jump' }`.
  - Wire incoming CC messages into `store.setParam()`, add simple grid shapes (`4×2`, `4×4`, `8×2`) to match physical boxes, and make the `Controller (N)` badge open the binding drawer directly.

---

### `W-10` — Broadcast Pause/Target Picker + Live HW Patch-Name Length Counter

- **Evidence:**
  - `ui/shell/store.js:2008-2037`: Every `renameControl()` unconditionally broadcasts outward (`transport.sendControlRename(...)` + `recordBroadcast(...)`). There is no main-screen pause/mute toggle or target selector (DAW automation / MIDI-CI PE / OSC / external OLEDs).
  - `ui/components/patch-bar.js:272`: The Save popover patch-name `<input>` hardcodes `maxlength="40"` with **no live character counter** showing the synth's hardware memory name limit (`storage.name_max_len`: **8 chars** on Matrix-1000, **10 chars** on TX81Z, **12 chars** on JV-1080, **16 chars** on XL-7/P2000). Truncation only appears *after* clicking `Dry-Run Preview` (`store.js:2679-2682`).
  - No direct inline patch rename action exists without opening the Save popover and overwriting.
- **Affected Synths:** Broadcast controls affect all synths; truncation hits `m1000` (8 chars), `tx81z` (10 chars), and `jv1080` (12 chars) hardest.
- **Musician Impact:** Musicians naming `"Warm Analog Brass"` for a Matrix-1000 don't realize it gets chopped to `"Warm Ana"` until write preview—making banks of patches unreadable on the 3-digit/short LED rack. And when experimenting with temporary knob labels, you may not want to spam DAW automation track names live.
- **DAW Boundary Check:** Core custom naming/broadcasting & patch saving.
- **Proposed Minimalist UX:**
  - Inside the Save popover, show a live `"HW name: 8/8 (Warm Ana)"` preview counter **whenever** `saveToHw` is checked (or always subtly when `name.length > name_max_len`).
  - Add a compact target/pause toggle inside the rename/broadcast settings (or Setup tab) to select which outward targets receive live label updates.

---

## §2. Severity-Ranked Safety & Correctness Bug Register (`B-01`–`B-09`)

### Summary Table

| ID | Severity | Location | Bug Summary |
| :---: | :---: | :--- | :--- |
| **`B-01`** | **CRITICAL** | `ui/components/utility-tabs.js:1260-1265,1013-1024` | One-click unconfirmed `Push Local` hardware overwrite & unconfirmed `Delete` user patch |
| **`B-02`** | **HIGH** | `ui/stages/xl7-hardware-map.js:15,56,287-306,416-433` · `ui/shell/store.js:2879-2897` | XL-7 `Mixer Vol` uses private local array; never calls store, never sends CC 07, resets on view switch |
| **`B-03`** | **HIGH** | `ui/shell/store.js:2240-2253` | Silent save failure optimism (`'Saved & Synced'` even if HTTP `POST` fails) |
| **`B-04`** | **HIGH** | `ui/components/utility-tabs.js:296` · `ui/shell/store.js:844-849` | Hub preset `Load` silently falls back to `st.patches[0]` if preset isn't already cached locally |
| **`B-05`** | **HIGH** | `ui/shell/app.js:356-358` · `ui/components/utility-tabs.js:431,795-796` | WS tick typing-focus wipe caused by mismatched `data-sm-hub-*` vs. `data-sm-diag-hub-*` attributes + unguarded HW filter |
| **`B-06`** | **MEDIUM** | `ui/shell/store.js:1616-1624` | Cosmetic `L1..L4` Layer selector—does not scope values per layer or notify Transport |
| **`B-07`** | **MEDIUM** | `ui/shell/app.js:121` · `ui/shell/store.js:1938-1944` · `ui/stages/xl7-hardware-map.js:503-513` | Contradictory 2nd-controller `Hardware` toggle gate across `app.js`, `store.js`, and `xl7-hardware-map.js` |
| **`B-08`** | **LOW** | `ui/stages/custom-grid.js:80,236,270` · `ui/stages/xl7-hardware-map.js:88,526` · `ui/shell/store.js:307-313` | Stale `'braun'` theme fallbacks + TX81Z FM parameters plotted on a filter curve labeled `'4-Op FM Engine'` |
| **`B-09`** | **LOW** | `ui/shell/shell.css:766-775` · `ui/components/utility-tabs.js:563` | `.sm-patch-bar` missing `display: flex` (unused `.sm-patch-row`) + `MIDI Soft Thru` `<select>` double dropdown arrow styling defect |

---

### Deep-Dive Entries

#### `B-01` — [CRITICAL · Data Loss] One-Click Unconfirmed Hardware Overwrite & Unconfirmed Patch Delete
- **Where:**
  - `ui/components/utility-tabs.js:1260-1265` (`hwPushBtns` click handler)
  - `ui/components/utility-tabs.js:1013-1024` (`delBtns` click handler)
- **What Happens:**
  - In **Synth Memory**, clicking `Push Local` calls `store.previewHwWrite(...)`, writes the preview result to `state.hwPreviewResult`, and **on the very next line** unconditionally calls `store.writeHwSlot({ ..., dry_run: false, allow_hw_write: true })`—zero confirmation step, zero chance to inspect the diff, changed param count, or name truncation before overwriting real hardware memory.
  - In **Patches**, clicking `Delete` on a user patch calls `store.deletePatch(patchId)` immediately with zero confirmation or Undo toast. On a touch tablet, a mis-tap wipes a saved patch permanently.
- **Note on Backend Gate:** Paired with `ADVERSARIAL-REVIEW.md` `#1`, live hardware writes currently hit `VirtualSynthSim`—which means this dangerous UX pattern must be fixed **before** Gate R1 connects real DIN flash/EEPROM hardware.
- **Fix:**
  - `Push Local` must use a **2-step flow**: Step 1 opens the dry-run summary dialog (`old name → new name`, changed count, truncation warning, backup guarantee); Step 2 requires explicit **`Confirm Write`**.
  - `Delete` must either require an inline 2-tap confirm (`Delete` → `Sure?`) or support immediate undo via a 5 s toast.

---

#### `B-02` — [HIGH · Broken Feature] Local-Only XL-7 `Mixer Vol` (Zero Persistence, Zero MIDI, Resets on Switch)
- **Where:**
  - `ui/stages/xl7-hardware-map.js:15` (`DEFAULT_MIXER`), `:56` (`var mixerVolumes = DEFAULT_MIXER.slice();`), `:287-306` (`renderKnobMatrix`), `:416-433` (`mixRanges` input listener)
  - `ui/shell/store.js:2879-2897` (`store.getChannelVolume` / `store.setChannelVolume`)
- **What Happens:**
  - `xl7-hardware-map.js` maintains a **private local copy** of the 16 channel volumes. Moving any fader in `Mixer Vol` mode updates only the DOM and local closure array—it **never** calls `store.setChannelVolume(ch, vol)`, never fires `beginGesture`/`setParam`/`endGesture`, and never emits MIDI CC 07 to Transport.
  - Meanwhile, `store.setChannelVolume()` itself (`store.js:2888-2897`) only writes `st.mixerVolumes[idx]` without persisting to `localStorage`, calling `emit()`, or sending CC 07.
  - Switching from `Hardware` → `Standard` and back **silently resets all 16 faders** to `DEFAULT_MIXER` (`110, 96, 88, 102...`).
- **Fix:** Unify on store-backed channel state (`volume`, `pan`, `mute`, `fxA`, `fxB`) wired to Transport CC transmission, `localStorage`/Hub sync, and gesture/undo hooks.

---

#### `B-03` — [HIGH · Data Integrity] Silent Save Failure Optimism
- **Where:** `ui/shell/store.js:2240-2253`
- **What Happens:**
  - `store.savePatch()` unconditionally sets `st.dirty = false` and `st.syncStatus = def.oneWay ? 'Saved locally (1-way)' : 'Saved & Synced'` and shows toast `'Saved "<name>"'`, firing `hubHttpJson('POST', ...)` **without awaiting or checking its Promise rejection / HTTP status**.
  - If the Hub returns `500`, `401`, or drops mid-request, the UI falsely reassures the musician that the patch is safely synced to the Hub database.
  - Same optimistic fire-and-forget pattern appears in `deletePatch` (`store.js:2296`), `updateSynthSettings` (`store.js:2375`), `importBackup` (`store.js:2496`), and `writeHwSlot` (`store.js:2752`).
- **Fix:** Optimistically persist locally in `localStorage`, display `'Saved locally (syncing…)'`, and transition to `'Saved & Synced'` only on 2xx Hub response—otherwise show a persistent amber `'Local only — Hub sync failed'` pill + retry trigger.

---

#### `B-04` — [HIGH · Wrong Patch Loaded] Hub Preset `Load` Falls Back to `st.patches[0]`
- **Where:** `ui/components/utility-tabs.js:225-239,296`, `ui/shell/store.js:844-849,2117-2137`
- **What Happens:**
  - When connected to a live Hub, `renderPatchCardsHtml()` renders Hub search hits (`isHubHit: true`) with a `Load` button carrying `data-sm-util-load="<hit.preset_id>"`.
  - Clicking `Load` calls `store.selectPatch(patchId)` (`utility-tabs.js:1003`), which calls `getPatchById(st, patchId)` (`store.js:844-849`).
  - If that Hub preset is **not already** inside the local `st.patches` array (e.g., returned by FTS5 search before full sync), `getPatchById()` **silently returns `st.patches[0]`**—loading the wrong patch, wiping buffers `A`/`B`, and showing a toast claiming it loaded patch #0 while the user clicked a completely different result!
- **Fix:** Return `null` from `getPatchById()` when unmatched. For Hub hits not cached locally, fetch `GET /v1/instruments/<id>/patches/<preset_id>` (or handle via `auditionPreset` + snapshot hydration) and show an explicit error toast if unavailable.

---

#### `B-05` — [HIGH · Broken Input] WebSocket Tick Typing-Focus Wipe (Attribute Mismatch)
- **Where:**
  - `ui/shell/app.js:354-361`
  - `ui/components/utility-tabs.js:431` (`data-sm-hw-slot-filter="1"`), `:795` (`data-sm-diag-hub-url="1"`), `:796` (`data-sm-diag-hub-token="1"`)
- **What Happens:**
  - `app.js:356-358` tries to preserve keyboard focus during background store emits by checking:
    ```js
    activeEl.hasAttribute('data-sm-hub-url') || activeEl.hasAttribute('data-sm-hub-token')
    ```
  - Those attributes **do not exist** in `utility-tabs.js`, which instead renders `data-sm-diag-hub-url` and `data-sm-diag-hub-token`.
  - Meanwhile, the Hardware Memory slot filter input (`data-sm-hw-slot-filter`) and the Import JSON `<textarea>` (`data-sm-import-json`) and Synth Settings inputs (`data-sm-settings-dev-id`, `data-sm-settings-delay`) have **zero** focus guards.
  - Result: Every incoming WS frame or reconnect status emit re-renders `stageRoot.innerHTML`, stealing focus and interrupting typing mid-token or mid-URL. *(Also cross-noted in minimal audit `#72`.)*
- **Fix:** Harmonize attributes (or guard with a single shared `data-sm-keep-focus="1"` marker on every text/search/textarea input in Utility screens) and update only the results region when typing.

---

#### `B-06` — [MEDIUM · Misleading Control] Cosmetic `L1..L4` Layer Selector
- **Where:** `ui/shell/store.js:1616-1624`, `ui/components/part-strip.js:97-107`, `ui/stages/xl7-hardware-map.js:562-567`
- **What Happens:**
  - `store.setLayer(layer)` changes `st.activeLayer` and `store.activeLayer` and calls `emit()`—**nothing else**.
  - Typed arrays (`store.values`, `store.ghosts`, `store.unconfirmed`) are indexed solely by `(part, paramIndex)`, **not** by layer.
  - No Hub wire index mapping or Transport subscribe call changes. Clicking `L1` → `L2` → `L3` → `L4` on an XL-7 or Proteus 2000 updates the highlight LED while showing the **exact same 16 values**.
- **Fix:** Either wire `L1..L4` to layer-scoped Hub parameter indices (per `emu_xl7.synth.yaml` layer blocks) and notify the user when editing a shared/global Quick-Edit param, or hide/disable `L1..L4` until per-layer binding is live so the UI never fakes layer isolation.

---

#### `B-07` — [MEDIUM · Dead End] Contradictory 2nd-Controller `Hardware` Toggle Gate
- **Where:**
  - `ui/shell/app.js:121-123` (disables button when `!synth.hasHardwareMap`)
  - `ui/shell/store.js:1938-1944` (allows `layoutId = 'hardware_map'` when `hasBindingsFor(store.instId)`)
  - `ui/stages/xl7-hardware-map.js:503-513` (rejects `!synth.hasHardwareMap` and kicks user back to Custom Grid)
- **What Happens:** Three files implement three conflicting rules for whether a knobless rack with MIDI-Learn bindings can enter `Hardware` mode:
  1. `store.js` says **yes** (allows `hardware_map` if bindings exist).
  2. `app.js` says **no** (disables the button even if bindings exist, and native `disabled` swallows the tooltip!).
  3. `xl7-hardware-map.js` says **no** (shows a `"No 1:1 Hardware Map"` dead-end screen).
- **Fix:** Align all three to one clear rule: keep `Hardware` strictly for synths with real front-panel hardware maps (`hasHardwareMap === true`), and support 2nd-controller binding/grid shaping cleanly inside `Standard` view (matching [04-ui-layout-types-evaluation.md](./04-ui-layout-types-evaluation.md) §2.5).

---

#### `B-08` — [LOW · Visual Drift] Stale `'braun'` Theme Fallbacks & Misleading TX81Z Filter Curve
- **Where:**
  - `ui/stages/custom-grid.js:80,236` (`storeRef.getTheme ? storeRef.getTheme() : 'braun'`)
  - `ui/stages/xl7-hardware-map.js:88,526` (`storeRef.getTheme ? storeRef.getTheme() : 'braun'`)
  - `ui/shell/store.js:307-313` (normalized themes to `'hardware' | 'metal' | 'vector'`)
  - `ui/shell/synths.js:512,531-532` & `ui/stages/custom-grid.js:270-275`
- **What Happens:**
  - Two stage files still fall back to removed legacy theme ID `'braun'` instead of `'hardware'`.
  - On **Yamaha TX81Z** (a 4-operator FM synth with **no filter**), `custom-grid.js:270-275` renders `renderFilterCurveSvg(op4_level, feedback)` under the header `'4-Op FM Engine'`, displaying fake lowpass Hz frequency readouts (`fmtHz(cutoff)`) for an FM operator level!
  - Also on **Matrix-1000**, `env` curve graphs `VCF Env` (`attack/decay/sustain/release`) with no cue that `VCA Env` (`vca_attack`, `vca_release`) is separate.
- **Fix:** Update fallback theme ID to `'hardware'`. Gate curve visualizations by synth capability (`hasFilter` / `envLabel`), showing a clean FM/operator graphic or compact param readout when a synth has no filter.

---

#### `B-09` — [LOW · Layout & Control Polish] `.sm-patch-bar` Missing `display: flex` + `MIDI Soft Thru` Double Dropdown Arrow
- **Where:**
  - `ui/shell/shell.css:766-773` (`.sm-patch-bar`), `:775-780` (unused `.sm-patch-row`)
  - `ui/components/utility-tabs.js:563` (`<select class="sm-select" data-sm-settings-soft-thru="1">`)
- **What Happens:**
  - `.sm-patch-bar` omits `display: flex; align-items: center; justify-content: space-between;` (those rules sit on an unused `.sm-patch-row` class right below it!), forcing the Patch Bar into **2 permanent vertical rows** and wasting ~44–52 px on every screen. *(Detailed pixel budget & wireframe in [02-ui-declutter-and-consolidation.md](./02-ui-declutter-and-consolidation.md) §2.)*
  - On Safari/macOS, the `MIDI Soft Thru` `<select>` (`utility-tabs.js:563`) exhibits a double dropdown arrow visual defect when custom background chevron styling overlays native `<select>` appearance without resetting `-webkit-appearance: none` cleanly.
- **Fix:** Apply flex layout to `.sm-patch-bar` (and remove unused `.sm-patch-row` / rename classes consistently) and verify `-webkit-appearance: none; appearance: none;` across all `.sm-select` instances on Safari 12 and modern WebKit.

---

## §3. End-to-End Studio Friction Walkthroughs

### Scenario A — E-MU XL-7: 16-Part Session Tweaking & Saving

| Step | Today (Actual Friction) | Target Smooth Flow |
| :--- | :--- | :--- |
| **1. Confirm live rig** | No connection cue in top bar when Hub is down or unpaired (`W-01`). You tweak Cutoff for 15 s before realizing nothing moved on the XL-7. | Persistent top-bar status dot (`Live` / `Demo` / `Reconnecting`); one click opens Hub connection if offline. |
| **2. Find a bass patch** | Click **Gear** (lands on `Settings`, not `Patches`!), click **`Patches`**, type query, click **`Audition`**, realize it plays no note (`W-02`, `W-03`). | Click **`Browse…`** right on the Patch Bar (or `<`/`>` to step), filter `Bass`, tap **`[▶]`** to audition hands-free. |
| **3. Balance Ch 01–08** | Switch to `Hardware` → `Mixer Vol`. Sliders move locally without sending CC 07, no preset names/pan/mute exist, and switching back to `Standard` resets all 16 faders (`W-07`, `B-02`). | Open **`Multi / Mixer`** view: see preset name on each channel, balance Vol/Pan/Mute/FX sends with live CC feedback, click a channel strip to edit its sound. |
| **4. Edit Layer 2 timbre** | Click `L2` on OLED panel — nothing changes because `setLayer` doesn't scope values (`B-06`). | Either edit real `L2` params or see an explicit note that Quick Edit affects the active macro bank. |
| **5. Compare & save** | Tweak too far; no `Revert to Saved`, no `Copy A→B`, no `Redo` if you tap `Undo` twice (`W-04`, `W-05`). Saving marks `'Saved & Synced'` even if the Hub POST failed (`B-03`). | Use `A|B|▾` (`Copy A→B`, `Revert`), `Undo` + 5 s `Redo` toast; save confirms true Hub sync status. |

---

### Scenario B — E-MU Proteus 2000: Desk Browsing & 2nd Knob-Box Editing

| Step | Today (Actual Friction) | Target Smooth Flow |
| :--- | :--- | :--- |
| **1. Connect desk knob box** | `Hardware` button is greyed out with an unreachable disabled tooltip (`B-07`). Opening `MIDI Learn` lets you assign a CC badge, but there is no port/channel/takeover config and incoming CCs don't drive the store (`W-09`). | In **`Standard`** view, pick grid shape (`4×2`, `4×4`, `8×2`), open MIDI Learn with port + channel + abs/rel + pickup takeover, turn a physical knob to map. |
| **2. Map custom params** | You want Knob 3 to control Filter Type or Env 2 Decay; you can only *rename* the label (`W-06`). | Unlock **Edit Mapping**, pick any Proteus 2000 schema parameter for Knob 3, give it a custom scribble-strip name. |
| **3. Audition across the room** | Rack sits 6 ft away with no keyboard on your lap; you can't trigger a note (`W-03`). | Tap `[▶ | C3]` in the Patch Bar (with `Hold` or `Riff`) to audition continuously while twisting knobs. |
| **4. Check 16-ch setup** | `part-strip.js` hides Ch 05–16 in a dropdown; no mixer view exists at all (`W-07`). | Open **`Multi / Mixer`** (same view as XL-7!) to see all 16 channels, presets, volumes, pans, and mutes. |

---

### Scenario C — Oberheim Matrix-1000: 1-Way Analog Patch Save

| Step | Today (Actual Friction) | Target Smooth Flow |
| :--- | :--- | :--- |
| **1. Know 1-way sync state** | Top bar shows no `1-Way` / `Unconfirmed` indicator (`W-01`); you rely on a verbose sentence banner in `part-strip.js`. | Single compact amber `1-Way` indicator in top bar + clean `[Send Snapshot]` button. |
| **2. Save an 8-char name** | Save popover lets you type `"Analog Brass Swell"` (18 chars) with zero warning until you click Dry-Run (`W-10`). | Live counter next to input: `HW Name: 18/8 → "Analog B"`. |
| **3. Push to User Bank 0** | Navigate **Gear → Patches → Synth Memory**, click **`Push Local`** — **overwrites the hardware slot instantly with zero confirmation!** (`B-01`). | Click **`Write to Slot`**, inspect mandatory 2-step summary (`old → new name`, changed params, truncation warning, auto-backup confirmation), then click **`Confirm Write`**. |
| **4. Filter slot list live** | While typing a slot filter in `Synth Memory`, incoming WS updates blow away input focus (`B-05`). | Focus stays locked smoothly while filtering slots in real time. |
