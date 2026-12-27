# PatchScreen — `/setup/` Scene Clarity Redesign (Design Spec)

> **Status:** Implemented on `/setup/` per [SETUP-SCENE-CLARITY-PLAN.md](SETUP-SCENE-CLARITY-PLAN.md).
> **Date:** 2026-12-26
> **Route:** `/setup/` (`site/src/setup/`)
> **Supersedes:** Rule 3, section 3 (the scenario table and control list) and parts of Rules 1, 4, 5 and 6 in [SETUP-PAGE-HANDOFF.md](SETUP-PAGE-HANDOFF.md); the banner at the top of that document lists exactly which parts are history. Its Rule 2 and the four product truths in its section 5 still hold in full.
> **Companion docs:** [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md) · [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md) · [marketing-site-plan.md](marketing-site-plan.md)

---

## 1. Goal

A visitor should be able to say, within five seconds of seeing the scene:

> "It's a dedicated screen for my synth, instead of the tiny two-line display."

Within thirty seconds they should also understand that each synth gets its own screen, and that their DAW is untouched and optional.

The scene today is well drawn but says something closer to "here is how to wire a MIDI studio". This spec changes what the scene shows and what its controls do. It does not change the rendering style, the engine, or the page layout.

## 2. Problems this fixes

| # | Today | Why it hurts the message |
|---|---|---|
| 1 | The synth's own display draws the same filter curve as the laptop (`createFilterCurveReadout` is shared by synth, laptop and tablet). | The two-line display the product replaces never appears, so there is no "before". |
| 2 | The screen is a laptop labelled "Main Synth · MIDI Hub", showing one curve. | It reads as a computer doing plumbing, not as that synth's screen. |
| 3 | The simplest scenario has four devices and four cables, and the cables are the boldest marks. | The first impression is a wiring diagram. |
| 4 | Scenario 2 adds a second synth, a tablet, wireless and a controller keyboard together, with a MIDI Keys / Drum Pad choice. | Four ideas at once, and the only choice offered is about gear that is not the product. |
| 5 | Colour encodes transport (MIDI vs wireless and controllers). | It does not say which screen belongs to which synth, and cyan means two things. |
| 6 | The DAW scenario's copy is about a "central MIDI hub" and "port conflicts". | It makes the DAW look essential. |
| 7 | Controls are scenario, per-scenario pills, 2D/3D and Rear Ports. | None of them answers "how much detail do I want". |

## 3. The model: two independent controls

The scene has exactly two controls. They never overlap in what they change.

**Scenario** picks the rig. Three options, any order:

| id | Switcher label | Adds |
|---|---|---|
| `one-synth` | One synth | Keyboard synth and its screen (laptop) |
| `two-synths` | Two synths | Rack synth and its screen (iPad) |
| `with-daw` | With a DAW | The DAW, ghosted and optional |

**Detail** picks how much of the studio is drawn. Three levels:

| id | Control label | Shows |
|---|---|---|
| `idea` (default) | The idea | Synths, their screens, and one thin cable per synth |
| `connect` | How it connects | The real signal path: MIDI interface, DIN and USB cables, Wi-Fi link, optional DAW link |
| `studio` | In your studio | Everything in `connect`, plus ghosted speakers and controller keys |

Detail is a single global setting. It persists when the scenario changes, including when the scenario changes by scrolling the copy column.

### 3.1 What is on stage in each cell

Hero items are drawn at 100% opacity. Ghosts are drawn at 50%.

| | `idea` | `connect` adds | `studio` adds |
|---|---|---|---|
| **`one-synth`** | Keyboard synth, laptop screen, one cable synth → laptop | MIDI interface (1-port) replaces the one cable: DIN pair synth ⇄ interface, USB interface → laptop | Speakers (ghost) with direct audio cable |
| **`two-synths`** | As above, plus rack synth, iPad screen, one cable rack → laptop | MIDI interface (2-port): both DIN pairs, USB, Wi-Fi link laptop → iPad | Speakers (ghost), controller keys in front of the rack (ghost) |
| **`with-daw`** | As `two-synths`, plus DAW monitor (ghost). No line touches the DAW. | As `two-synths`, plus dashed optional link DAW → laptop (ghost) | As `two-synths` |

The single cable at `idea` stands for a USB-MIDI cable. `connect` is where the interface box and the two DIN directions are shown.

### 3.2 Invariants

These are the rules that make the message hold. Each one is testable in `resolveScenePose`.

1. **Nothing ever attaches to the tablet.** No cable has the tablet as an endpoint in any cell.
2. **Hero actors do not move when detail changes.** Synth, laptop, rack synth and tablet have the same world positions at all three detail levels within a scenario.
3. **Hero actors do not move when the DAW appears.** The four hero actors have identical world positions in `two-synths` and `with-daw`. The camera may reframe to fit the DAW; the actors do not shift.
4. **The DAW is always a ghost.** Its opacity is 50% in every cell where it is visible, and it has no cable at `idea`.
5. **Ghosts never take a pair colour.** DAW, speakers, controller keys and their cables are graphite only.

## 4. Scene changes

### 4.1 The "before": a two-line display on every synth

Both synths get a new character-LCD readout in place of the curve readout: two rows of character cells on a backlit strip, representing a parameter name and a value. At the scene's scale the cells are blocks, not legible glyphs.

In `one-synth` a callout chip labelled **Built-in display** points at the keyboard synth's LCD. This chip appears only in `one-synth`.

When the hardware knob animates, the second row of the LCD changes and the big screen's curve and matching knob move together. The contrast between a row of blocks and a full panel is the point of the animation.

### 4.2 The screen looks like that synth's panel

The laptop and tablet readouts become a small panel instead of a single curve:

- a header bar in the pair colour,
- the live curve,
- a row of knobs matching the count on the paired hardware (six on the keyboard synth, four on the rack synth), with the knob that is being turned highlighted.

### 4.3 Colour means pairing

| Pair | Colour | Applied to |
|---|---|---|
| Keyboard synth + laptop screen | Vermilion `#D94E28` | Screen header bar, synth LCD backlight, the synced knob on both, the screen's callout chip |
| Rack synth + iPad screen | Cyan `#1496B8` | The same four places, plus the Wi-Fi link at `connect` |

On the dark screens the rack pair's header bar and synced knob use the brighter cyan `#29B6D8` for legibility; `#1496B8` is too dim against the near-black glass.

All physical cables are graphite and thinner than today. At `idea` cables do not pulse. At `connect` and `studio` one small pulse in the pair colour travels along each synth's DIN cable toward the interface; the cable itself stays graphite. The controller-keys cable is no longer cyan and never pulses.

The legend ("MIDI" / "Wireless UI & Controllers") is removed. The coloured chips carry the meaning.

### 4.4 Labels

| Chip | Where | Tone |
|---|---|---|
| Keyboard synth's screen | Laptop, all cells | Vermilion |
| Rack synth's screen | Tablet, `two-synths` and `with-daw` | Cyan |
| Built-in display | Keyboard synth LCD, `one-synth` only | Graphite |
| Your DAW · optional | DAW, `with-daw` | Ghost |
| MIDI interface | Interface, `connect` and `studio` | Ghost |
| Direct audio | Speakers, `studio` | Ghost |

Controller keys stay unlabelled.

These words do not appear anywhere in `/setup/` UI copy: "Hub", "Main Synth", "Aux", "1:1", "Local Devices". "Your computer" is used wherever the copy needs to name the machine.

### 4.5 Camera and orbit

All three detail levels rest in the flat projection. The 2D | 3D toggle is removed.

Drag-to-orbit is available only at `connect`. Dragging blends in perspective as it does today; a **Reset view** button appears while the view is orbited; leaving `connect` or changing scenario resets it. The dedicated Rear Ports camera preset is removed from `/setup/` and parked for `/how-to/`.

### 4.6 Removed from the scene

- MIDI Keys / Drum Pad choice and the drum-pad controller variant. One fixed ghost keyboard remains.
- Speakers at the default detail level.
- The `largeKeys1` actor and `keys1Hub` and `audio2Direct` cables, which no cell uses.

## 5. Copy

**Page header**

- Eyebrow: Studio scenarios
- Heading: A dedicated screen for your classic synth.
- Sub: See it with one synth, with two, or alongside your DAW.

**Scenario cards** (eyebrow is the switcher label)

| Scenario | Title | Description |
|---|---|---|
| One synth | A full screen for your classic synth. | Everything behind the two-line display, laid out on one screen. One MIDI cable to your computer. |
| Two synths | Every synth gets its own screen. | Plug a second synth into the same computer and open its screen on an iPad over Wi-Fi. Nothing plugs into the tablet. |
| With a DAW | Works alongside your DAW—or without one. | PatchScreen is only the synth's screen. Your DAW stays exactly as it is; an optional plugin saves patches with your song. |

The closing "Free on desktop" block is unchanged.

## 6. Controls and layout

- **Scenario switcher:** stays bottom-centre of the stage, with the new labels.
- **Detail control:** a three-segment pill in the top-left of the stage, where 2D | 3D is today. `aria-pressed` on each segment, group label "Detail".
- **Scenario cards:** the per-scenario pill rows are removed. Scrolling a card into view still selects its scenario.
- **Phone (390px):** both controls must fit without horizontal overflow at the existing 10px mono size.

## 7. Code shape

No new modules. The change is contained in the existing setup units:

| File | Change |
|---|---|
| `site/src/setup/sections.js` | New scenario ids, labels and copy. `subsections` and `detailView` removed. New `DETAIL_LEVELS` export. Actor and cable id lists updated: adds cables `midiDirect` and `midi2Direct`; removes actor `largeKeys1` and cables `keys1Hub` and `audio2Direct`. |
| `site/src/setup/sceneState.js` | `resolveScenePose({ sectionId, detailLevel, orbitActive, spread })`. Builds each cell from the table in 3.1. `subsectionId`, `detailActive` and `controllerVariant` inputs removed. |
| `site/src/setup/SetupGuide.jsx` | State becomes `activeSectionId` + `detailLevel` + `orbitActive`. Renders the detail control (so it also works over the static fallback). Header copy, legend removal, card pill removal. |
| `site/src/setup/SetupCanvas.jsx` | 2D | 3D toggle removed. Orbit gated on `connect`, with Reset view. |
| `site/src/setup/webgl/actors.js` | New character-LCD readout for both synths. Panel readout for laptop and tablet. Drum-pad variant and `largeKeys1` removed. |
| `site/src/setup/webgl/cables.js` | New `midiDirect` and `midi2Direct` routes. Thinner cable radius. Tone handling for graphite-only ghosts. |
| `site/src/setup/SetupStaticFallback.jsx` | Takes `sectionId` + `detailLevel` and draws the same nine cells. Prerendered HTML is `one-synth` at `idea`. |

## 8. Fallbacks

- **Reduced motion or WebGL failure:** the static fallback renders the selected cell; both controls still work.
- **No JavaScript (prerender):** `one-synth` at `idea`, with all three scenario cards' copy in the document.

## 9. Testing

**Unit (`site/src/setup/__tests__/sections.test.js`, rewritten for the new model)**

- Three scenarios and three detail levels exist with the labels above.
- For all nine cells, the visible actors and cables match the table in 3.1.
- Each invariant in 3.2.
- Chip labels per cell match 4.4; no forbidden term from 4.4 appears in any label, title or description.
- Spread and projection tests carry over unchanged.

**Visual (in the browser, all nine cells)**

- 390×844, 1440×900 and 2200×1240: no overflow, no chip covering a hero screen, both controls reachable.
- `one-synth` at `idea` shows exactly two devices and one cable.
- Switching `two-synths` → `with-daw` leaves both pairs visibly still.
- Static fallback matches the WebGL cell for each of the nine.

## 10. Out of scope

- Replacing the landing page's hero photo with this scene. Undecided; separate decision.
- Using a tablet instead of a laptop as the screen in `one-synth`.
- Step-by-step wiring, the Rear Ports preset, and named faceplates, which stay parked for `/how-to/`.
- Any change to the landing page (`/`) scroll story.

## 11. Follow-up after implementation

Update [SETUP-PAGE-HANDOFF.md](SETUP-PAGE-HANDOFF.md) and [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md) to describe the new scenarios, the detail control and pairing colour, and [../site/README.md](../site/README.md) if it lists the old scenario names.
