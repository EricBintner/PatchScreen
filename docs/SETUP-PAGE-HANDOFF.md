# PatchScreen — `/setup/` Page Handoff & Review Brief

> **Status:** Brief for the Phase 7 showcase, which was verified across `390×844`, `1440×900`, and `2200×1240` and has since been replaced on `/setup/` (see "Superseded in part" below). Kept for its intentions, its history and the product truths in section 5.  
> **Date:** December 2026  
> **Live Route:** `/setup/` ([`site/setup/index.html`](../site/setup/index.html) · dev preview `http://127.0.0.1:48173/setup/`)  
> **Companion Docs:** [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md) · [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) · [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md) · [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md) · [../site/README.md](../site/README.md)  
> **Superseded in part (2026-12-26):** `/setup/` was redesigned, and [SETUP-SCENE-CLARITY-DESIGN.md](SETUP-SCENE-CLARITY-DESIGN.md) is the current description of the scenarios, the detail control, the labels and the pairing colour. The body below is left as written for the Phase 7 scene, so read it with this guide:
>
> **History — no longer on the page**
> - **Rule 1, second bullet only:** the `2D` / `3D` switch, `Rear Ports`, and the variation pills (`Direct`, `MIDI Keys`, `Drum Pad`). The scene still rests flat; drag-to-orbit is now offered only at the "How it connects" detail level, with a **Reset view** button.
> - **Rule 3, all of it:** the `Main Synth · MIDI Hub` / `Aux Synth · Wireless` role labels and the "hub" framing. What it says about the tablet (the rack synth plugs into the computer, nothing touches the iPad) is still true and is restated as truth 1 in section 5.
> - **Rule 4:** the `MIDI Keys` / `Drum Pad` choice, its carry-over into the third scenario, and the controller being "always" in front of the rack synth. There is one fixed controller keyboard, drawn only at "In your studio".
> - **Rule 5, "Restrained Signal Color" and the `2-PORT MIDI` hub wording:** colour no longer encodes transport. It now says which screen belongs to which synth; every cable is graphite, and the DAW, speakers, controller keys and their cables never take a colour.
> - **Rule 6:** the signal legend (`MIDI` · `Wireless UI & Controllers`) is removed.
> - **Section 3, all of it:** the scenario table (`Classic Synth` / `Local Devices` / `DAW & Studio`, their headlines and pills) and the list of controls (`2D | 3D`, the old switcher labels).
> - **Section 4:** accurate as history up to Phase 7; "Phase 7 (Live on `/setup/`)" is no longer the live page.
> - **Sections 1 and 6:** wherever they name the old labels (`1:1`, "MIDI hub", `MIDI Keys` / `Drum Pad`).
>
> **Still holds**
> - **Rule 1, first bullet:** the flat, matte, two-colour World B look in one continuous WebGL scene.
> - **Rule 2, all of it:** non-linear finished scenarios; step-by-step wiring stays parked for `/how-to/`.
> - **Rule 4:** one fixed, progressive cast (keyboard synth → adds rack synth and iPad → adds the DAW), with no form-factor pickers.
> - **Rule 5, the opacity hierarchy:** synths and their screens at 100%; supporting gear (DAW, speakers, controller keys) and its chips at 50% / 58%.
> - **Rule 6, apart from the legend:** say less (no colour names, camera jargon or `Synth 1` / `Synth 2` in UI copy; wordless hardware; single-line chips; unlabelled controller keys), and scale space rather than hardware on large screens.
> - **Section 5:** all four product truths.

---

## 1. What This Page Is Trying to Achieve

Hardware musicians already know how to plug a MIDI cable into the back of a synthesizer. What they need to *feel* in the first five seconds of visiting `/setup/` is **why PatchScreen is worth setting on their desk**.

`/setup/` is intentionally **not** a step-by-step wiring manual or a troubleshooting lecture. It is an **interactive visual showcase** demonstrating one simple idea: classic hardware synthesizers become dramatically clearer and more enjoyable when every synth pairs **1:1 with a modern screen** through **one central computer MIDI hub**—while keeping the rest of your studio wired the way you already work.

- **Audience:** Synth players, studio owners, and external reviewers evaluating PatchScreen's visual clarity and storytelling before we build the separate `/how-to/` tutorial section.
- **Role in the Site:** The landing page (`/`) explains the product story on scroll with zero 3D overhead; `/setup/` opens an interactive drafting stage where visitors can immediately switch between complete studio setups resembling their own rig.
- **Engineering Deep Dive:** This brief focuses purely on **intentions, creative rules, and review scope**. For WebGL shaders, camera math, geometry dimensions, QA history, and the `/how-to/` roadmap, see [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md).

---

## 2. The 6 Primary Intentions & Design Rules

Every visual and UX decision on `/setup/` traces back to six deliberate rules:

### Rule 1 — Oversimplified IKEA / Braun Graphic Style in One Continuous WebGL Scene
- **Look & Feel:** Flat, matte, 2-color technical illustration grounded in **World B** machined aluminum (`#D2D7DE` canvas, `#1E2228` graphite ink) matching [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md). There is **no** glossy lighting, cast shadows, reflections, textures, or dark-mode neon—just crisp drafting-plate silhouettes that read like a Braun test instrument crossed with a classic IKEA manual.
- **3D Only Where Useful:** One continuous 3D scene glides smoothly between setups. Its resting view looks strictly flat and graphic (`2D`). Switching to `3D` unlocks drag-to-orbit inspection and reveals recessed rear ports (`Rear Ports`). Variation pills represent **hardware/rig choices** (`Direct`, `MIDI Keys`, `Drum Pad`) or **port inspection** (`Rear Ports`)—never arbitrary camera modes like `"Overhead"`.

### Rule 2 — Non-Linear Studio Scenarios (`Prev / Next` Deferred to `/how-to/`)
- Earlier iterations behaved like a numbered assembly wizard (`01` → `04`, `← Prev` / `Next →`, keyboard arrow stepping). That format works brilliantly for hands-on tutorials, so we **preserved it at git commit `1df01b5`** as the starting template for a future **`/how-to/`** section.
- `/setup/` deliberately removes step numbers, wizard arrows, and linear progression. Visitors jump directly into **finished, live studio scenarios** with working screens and active signal paths on frame one.

### Rule 3 — Clear Studio Roles (`Main Synth · MIDI Hub` vs. `Aux Synth · Wireless`)
- Callouts use **studio roles instead of random synthesis parameters or `"Synth 1"` / `"Synth 2"` numbers** so the architecture is unmistakable on sight:
  - **`Main Synth · MIDI Hub` (Laptop Screen):** Shows the computer physically wired to the MIDI hub box (`usb` + rear DIN) and running the main synth's 1:1 editor.
  - **`Aux Synth · Wireless` (Wireless iPad Screen):** Shows that the auxiliary 19" rack synth plugs into the **same computer MIDI hub—never into the tablet**. Its 1:1 screen opens over local Wi-Fi with a wide open-air gap behind the synth's rear MIDI cables and **zero cables, ports, or dongles touching the iPad**.
- One computer acts as the **MIDI Hub**, owning the physical MIDI ports once so extra synths, wireless screens, controllers, and your DAW share the rig cleanly without port fights.

### Rule 4 — Musically Complete Rigs (Fixed Progressive Cast & Rack Completeness)
- Rather than overwhelming visitors with form-factor pickers, `/setup/` follows **one curated progressive hardware cast** across the three scenarios: a classic **Keyboard synth** in Scenario 1 → adds a **19" Rack synth + wireless iPad** in Scenario 2 → adds a **DAW** in Scenario 3.
- Because a 19" rack synth has no built-in keys or pads, showing one alone reads as unplayable. In Scenarios 2 and 3, the rack synth is **always fronted by a playable 50%-opacity controller**—**`MIDI Keys` by default, or an optional 4×4 `Drum Pad`**. Whatever controller you pick in Scenario 2 automatically carries over into Scenario 3.

### Rule 5 — 50% Contextual Opacity & Strategic Signal Color
- Showing a complete studio creates a subtle design risk: extra gear can steal focus from PatchScreen itself. Our solution is strict visual hierarchy:
  - **100% Opacity (Hero Focus):** Classic synths and their 1:1 modern screens (plus the central `2-PORT MIDI` hub at `92%–100%`).
  - **50% Opacity (Supporting Context):** Out-of-scope studio essentials—**`MIDI Keys` / `Drum Pad` controllers, `Direct Audio`, and the `DAW`**—render softly at half opacity with matching muted callout chips (`58%`). You immediately understand how the whole studio works without the supporting gear competing for attention.
- **Restrained Signal Color:** Settled physical cables stay calm graphite (`#1E2228`). Vermilion (`#D94E28`) is reserved for primary hardware MIDI sync and the main synth's readout; cyan (`#1496B8` / `#29B6D8`) is reserved for wireless UI waves, hub-routed controllers, the virtual DAW link, and the aux synth's wireless readout.

### Rule 6 — Radical Anti-Redundancy & Large-Screen Breathing Room
- **Say Less:** The signal legend uses **dots + plain roles only** (`MIDI` · `Wireless UI & Controllers`)—UI copy never spells out color names like `"vermilion"` or `"cyan"`, camera jargon like `"ortho"`, `"detail"`, or `"overhead"`, or generic labels like `"Synth 1"` / `"Synth 2"`. Hardware decks are intentionally wordless, callouts stay single-line and high-signal (self-obvious `MIDI Keys` / `Drum Pad` labels are omitted so keys and pads stay completely uncovered), and redundant chrome—the `Groovebox | Rack | Keys` switcher, duplicate header scenario buttons, and bottom-left title repeat—was removed.
- **Scale Space, Not Chunkiness:** On phones (`390px`), framing stays tight and legible with zero horizontal overflow. On laptops and large/ultrawide desktops (`1280px → 2560px+`), the canvas fills the available width and devices naturally spread farther apart on the drafting desk—giving breathing room without stretching or distorting hardware proportions.

---

## 3. Guide to the 3 Live Scenarios

All three scenarios live inside one shared interactive scene ([`site/src/setup/sections.js`](../site/src/setup/sections.js)).

| Scenario | Live Headline | Variation Pills | What It Demonstrates |
| :--- | :--- | :--- | :--- |
| **`Classic Synth`** | *"A complete UI for your classic synth."* | *(none)* | One classic **Keyboard synth** connected once to the computer's MIDI hub (`Main Synth · MIDI Hub`) through a single `MIDI I/F`. `Direct Audio` sits at `50%` opacity going straight to speakers. Zero sub-buttons—just the core idea. |
| **`Local Devices`** | *"Add linked MIDI instruments on other local devices."* | `MIDI Keys` · `Drum Pad` | Keeps the keyboard synth and laptop (`Main Synth · MIDI Hub`), upgrades to `2-PORT MIDI`, and adds a **19" Rack aux synth** plugged into the same hub—never into the tablet. **`Aux Synth · Wireless`** floats over local Wi-Fi behind a wide open-air gap clear of the rear MIDI cables. A `50%` front controller (`MIDI Keys` or `4×4` `Drum Pad`, no covering chip) routes cleanly through the open center aisle. |
| **`DAW & Studio`** | *"Connect to your DAW just like always—with modern synth UIs at your fingertips."* | `Studio` · `Rear Ports` | Carries over the controller chosen in Scenario 2 and adds the **`DAW`** at `50%` opacity while `Main Synth · MIDI Hub` and `Aux Synth · Wireless` stay crisp at `100%`. **`Rear Ports`** swings around behind the hardware and fades front occluders so **`Main Synth`** and **`Aux Synth`** rear MIDI loops are unmistakably clear. |

### Interactive Controls Around the Stage
- **Top-Left (`2D | 3D`):** Always-direct toggle flipping between flat graphic projection and interactive drag-to-orbit 3D.
- **Bottom-Center Scenario Switcher (`Classic Synth | Local Devices | DAW & Studio`):** One compact pill bar jumping directly between complete setups in any order—no top-right form-factor switcher, no duplicate header scenario buttons, and no repeated bottom-left scenario title.

---

## 4. Brief Evolution Summary

How `/setup/` moved from an initial proof of concept to the current showcase:

- **`c5c95f1` — Initial IKEA WebGL Stage:** Built the isolated `/setup/` route (keeping `/` at `0 KB` WebGL), flat matte drafting-plate rendering, on-demand 3D detail view, and procedural `Groovebox` / `Rack` / `Keys` silhouettes.
- **`1df01b5` — Dual-Synth + iPad Wiring Manual *(Parked for `/how-to/`)*:** Added the second synth, `2-PORT MIDI`, cable-free wireless iPad, and step-by-step wiring walkthrough (`$5` dongle warning, rear `OUT → IN` crossover). Preserved untouched in git history as our blueprint for future `/how-to/` guides.
- **`d2d47af` — Initial Plan & Architecture Doc:** Documented the WebGL visual grammar, camera blend math, and prioritized `/how-to/` animated recipe backlog in [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md).
- **`84c3af6` — Storytelling Pivot, Declutter & Large-Screen Scaling:** Replaced wiring chores with 1:1 screen pairing, removed redundant copy/stickers/color words, added the `2D | 3D` toggle, and introduced responsive desk spacing for large desktop and ultrawide monitors.
- **Phase 7 (Live on `/setup/`) — Focused Progressive 3-Scenario Showcase:** Removed linear `← Prev` / `Next →` wizard chrome, `"Overhead"` camera-mode pills, the `Groovebox | Rack | Keys` switcher, duplicate header scenario buttons, bottom-left title repeats, and self-obvious controller callout chips. Established a single centered Scenario Switcher bar, one curated progressive hardware cast (`Keyboard` → `+19" Rack, 50% controller & wireless iPad` → `+50% DAW`) with `controllerVariant` carry-over and **50% contextual opacity**, role-based labels (**`Main Synth · MIDI Hub`** / **`Aux Synth · Wireless`** replacing parameter/number labels), crisp `usb` hub links (`0.95`), and tightened rear DIN loops widening the open-air gap before the wireless iPad.

---

## 5. Non-Negotiable Product & Hardware Truths

Every future `/setup/` or `/how-to/` update must preserve these realities:

1. **Zero Cables on the iPad:** Never depict any MIDI cable, USB dongle, port cutout, or power cord touching the wireless tablet on any of its four edges.
2. **Direct Analog Audio (`+0.00 ms`):** Audio flows straight from the synth's ¼" jacks to speakers, a mixer, or an audio interface. PatchScreen never streams audio, so sleeping a tablet adds zero audio latency.
3. **One Computer Owns a Synth's Physical MIDI Port:** One hub connects physically to the synth; DAWs link virtually without competing for raw MIDI ports, and wireless browsers connect over local Wi-Fi/Ethernet.
4. **Honest Open-Source & Browser Positioning:** Runs in plain local browsers (Safari 12+ floor)—no cloud account, no subscription, and no WebMIDI requirement. Free & open source on GitHub; free Mac, Windows & Linux desktop installers and optional `$9.99` iPad & Android companion apps are coming soon.

---

## 6. Review Focus vs. What Is Intentionally Parked

### Intentionally Deferred (Not Missing Bugs)
- **Step-by-step wiring tutorials:** `← Prev` / `Next →` navigation, numbered chapters, `$5` unbuffered cable warnings, and `OUT → IN` crossover animations live in the parked `1df01b5` template slated for a dedicated **`/how-to/`** section.
- **Brand mark placeholder:** The header currently uses the dotless `B6` SVG placeholder pending final logo refinement ([BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md)).
- **Direct 3D manipulation:** Clicking cables/boxes for tooltips, live draggable filter knobs, and named faceplate presets (e.g., E-MU XL-7, Oberheim Matrix-1000) are post-launch ideas captured in [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md).

### Most Helpful Reviewer Feedback Areas
1. **First-5-Second Clarity:** Do the three headlines immediately explain *what PatchScreen does* without needing technical MIDI background?
2. **50% Opacity Hierarchy:** Does dimming `MIDI Keys` / `Drum Pad`, `Direct Audio`, and `DAW` make the hero **Synth + 1:1 Screen** pop naturally—or does any muted device feel too faint/too loud?
3. **Framing Across Devices:** Does desk spacing feel balanced on phone (`390×844`), laptop (`1440×900`), and large desktop (`2200×1240+`)?
4. **Fixed Progressive Cast vs. Pickers:** Does walking `Keyboard synth` → `+19" Rack, controller & wireless iPad` → `+DAW` tell the full story immediately without missing the removed `Groovebox | Rack | Keys` switcher?
