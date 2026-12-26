# PatchScreen — `/setup/` Page Handoff & Review Brief

> **Status:** Live Interactive 3-Scenario Showcase (Phase 7 implemented & verified across `390×844`, `1440×900`, and `2200×1240`)  
> **Date:** December 2026  
> **Live Route:** `/setup/` ([`site/setup/index.html`](../site/setup/index.html) · dev preview `http://127.0.0.1:48173/setup/`)  
> **Companion Docs:** [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md) · [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) · [CASE-STUDY-PAGE-HANDOFF.md](CASE-STUDY-PAGE-HANDOFF.md) · [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md) · [../site/README.md](../site/README.md)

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

### Rule 3 — Unmistakable 1:1 Screen-to-Synth Pairing & Central Hub Storytelling
- Visual color cues pair each synth directly with its dedicated screen without needing paragraphs of explanation:
  - **Synth 1 ↔ Laptop Screen:** Live resonant filter curve view.
  - **Synth 2 ↔ Wireless iPad Screen:** Live 4-stage ADSR envelope view over local Wi-Fi—with **zero cables, ports, or dongles touching the iPad**.
- One computer acts as the **MIDI Hub**, owning the physical MIDI ports once so extra synths, wireless screens, controllers, and your DAW share the rig cleanly without port fights.

### Rule 4 — Musically Complete Rigs (The Rack Synth Completeness Rule)
- A 19" rack synth has no built-in keyboard or pads. Showing a rack module sitting alone makes the studio feel unplayable and confuses musicians.
- Whenever a **`Rack`** synth appears in *any* scenario (as Synth 1 or Synth 2), a playable controller—**MIDI Keyboard (`MIDI Keys`) by default, or an optional 4×4 MIDI Drum Pad (`Drum Pad`)**—automatically connects in front of it. On `Classic Synth`, picking `Rack` automatically hides the bare `Direct` option so the rig always makes musical sense.

### Rule 5 — 50% Contextual Opacity & Strategic Signal Color
- Showing a complete studio creates a subtle design risk: extra gear can steal focus from PatchScreen itself. Our solution is strict visual hierarchy:
  - **100% Opacity (Hero Focus):** Classic synths and their 1:1 modern screens (plus the central `2-PORT MIDI` hub at `92%–100%`).
  - **50% Opacity (Supporting Context):** Out-of-scope studio essentials—**`MIDI Keys` / `Drum Pad` controllers, `Direct Audio`, and the `DAW`**—render softly at half opacity with matching muted callout chips (`58%`). You immediately understand how the whole studio works without the supporting gear competing for attention.
- **Restrained Signal Color:** Settled physical cables stay calm graphite (`#1E2228`). Vermilion (`#D94E28`) is reserved for primary hardware MIDI sync and Synth 1's filter readout; cyan (`#1496B8` / `#29B6D8`) is reserved for wireless UI waves, hub-routed controllers, the virtual DAW link, and Synth 2's envelope readout.

### Rule 6 — Radical Anti-Redundancy & Large-Screen Breathing Room
- **Say Less:** The signal legend uses **dots + plain roles only** (`MIDI` · `Wireless UI & Controllers`)—UI copy never spells out color names like `"vermilion"` or `"cyan"`, or camera jargon like `"ortho"`, `"detail"`, or `"overhead"`. Hardware decks are intentionally wordless, callouts stay single-line, and duplicate button rows were cut entirely.
- **Scale Space, Not Chunkiness:** On phones (`390px`), framing stays tight and legible with zero horizontal overflow. On laptops and large/ultrawide desktops (`1280px → 2560px+`), the canvas fills the available width and devices naturally spread farther apart on the drafting desk—giving breathing room without stretching or distorting hardware proportions.

---

## 3. Guide to the 3 Live Scenarios

All three scenarios live inside one shared interactive scene ([`site/src/setup/sections.js`](../site/src/setup/sections.js)).

| Scenario | Live Headline | Variation Pills | What It Demonstrates |
| :--- | :--- | :--- | :--- |
| **`Classic Synth`** | *"A complete UI for your classic synth."* | `Direct` *(hidden on Rack)* · `MIDI Keys` · `Drum Pad` | One synth paired 1:1 with a modern filter screen right behind it. `Direct Audio` sits at `50%` opacity going straight to speakers; adding a controller (or switching to `Rack`) brings in a `50%` MIDI keyboard or 4×4 drum pad out front. |
| **`Local Devices`** | *"Add linked MIDI instruments on other local devices."* | `MIDI Keys` · `Drum Pad` | Two synths sharing one central `2-PORT MIDI` hub. Synth 1 pairs with the laptop screen; Synth 2 pairs with a **100% cable-free wireless iPad** over local Wi-Fi. Any `Rack` synth automatically gets a `50%` front controller routed cleanly through the open center aisle (never near the iPad). |
| **`DAW & Studio`** | *"Connect to your DAW just like always—with modern synth UIs at your fingertips."* | `Studio` · `Rear Ports` | Shows how PatchScreen drops into a full DAW rig. The `DAW` and front controller sit at `50%` opacity while both synths and their 1:1 screens remain crisp at `100%`. **`Rear Ports`** swings around behind the hardware and fades front occluders so all four symmetric rear MIDI loops are unmistakably clear. |

### Interactive Controls Around the Stage
- **Top-Left (`2D | 3D`):** Always-direct toggle flipping between flat graphic projection and interactive drag-to-orbit 3D.
- **Top-Right (`Groovebox | Rack | Keys`):** Swaps Synth 1's physical form factor live (Synth 2 automatically pairs to a complementary shape so dual rigs stay visually diverse).
- **Bottom Bar & Right Rail:** Named scenario tabs (`Classic Synth`, `Local Devices`, `DAW & Studio`) jump instantaneously in any order—no forced sequence.

---

## 4. Brief Evolution Summary

How `/setup/` moved from an initial proof of concept to the current showcase:

- **`c5c95f1` — Initial IKEA WebGL Stage:** Built the isolated `/setup/` route (keeping `/` at `0 KB` WebGL), flat matte drafting-plate rendering, on-demand 3D detail view, and procedural `Groovebox` / `Rack` / `Keys` silhouettes.
- **`1df01b5` — Dual-Synth + iPad Wiring Manual *(Parked for `/how-to/`)*:** Added the second synth, `2-PORT MIDI`, cable-free wireless iPad, and step-by-step wiring walkthrough (`$5` dongle warning, rear `OUT → IN` crossover). Preserved untouched in git history as our blueprint for future `/how-to/` guides.
- **`d2d47af` — Initial Plan & Architecture Doc:** Documented the WebGL visual grammar, camera blend math, and prioritized `/how-to/` animated recipe backlog in [SETUP-AND-HOWTO-WEBGL-PLAN.md](SETUP-AND-HOWTO-WEBGL-PLAN.md).
- **`84c3af6` — Storytelling Pivot, Declutter & Large-Screen Scaling:** Replaced wiring chores with 1:1 screen pairing, removed redundant copy/stickers/color words, added the `2D | 3D` toggle, and introduced responsive desk spacing for large desktop and ultrawide monitors.
- **Current Working Tree (Phase 7) — 3-Scenario Showcase:** Removed linear `← Prev` / `Next →` wizard chrome, introduced the non-linear 3-scenario layout, added the 4×4 `Drum Pad` controller and **Rack Completeness Rule**, established **50% contextual opacity** for supporting gear, routed the right controller cleanly in front of `2-PORT MIDI`, tightened Wi-Fi arc clearance, and removed `"Overhead"` variation pills (pills represent hardware/rig choices or port inspection only, keeping `2D | 3D` always consistent).

---

## 5. Non-Negotiable Product & Hardware Truths

Every future `/setup/` or `/how-to/` update must preserve these realities:

1. **Zero Cables on the iPad:** Never depict any MIDI cable, USB dongle, port cutout, or power cord touching the wireless tablet on any of its four edges.
2. **Direct Analog Audio (`+0.00 ms`):** Audio flows straight from the synth's ¼" jacks to speakers, a mixer, or an audio interface. PatchScreen never streams audio, so sleeping a tablet adds zero audio latency.
3. **One Computer Owns a Synth's Physical MIDI Port:** One hub connects physically to the synth; DAWs link virtually without competing for raw MIDI ports, and wireless browsers connect over local Wi-Fi/Ethernet.
4. **Honest Open-Source & Browser Positioning:** Runs in plain local browsers (Safari 12+ floor)—no cloud account, no subscription, and no WebMIDI requirement. Free & open source on GitHub; signed `$19` Mac & Windows installers are coming soon.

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
4. **Minor Label Polish:** On 3/4 `Classic Synth` `Rack` views, the muted `MIDI Keys` / `Drum Pad` callout sits slightly over the upper edge of the faded keys/pads. Let us know if nudging it forward below the controller edge reads cleaner.
