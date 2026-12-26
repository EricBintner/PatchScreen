# PatchScreen — Brand, Creative Direction & Logo `B6` Handoff Brief

> **Status:** Locked Aesthetic (**World B**), Primary Logo Base (**`B6` — Continuous Unbroken Monoline: Frame-Into-Wave**, dotless default; **`B2`** kept as runner-up)  
> **Date:** December 2026  
> **Companion Docs:** [marketing-site-plan.md](marketing-site-plan.md) · [PLAN.md](PLAN.md) · [ui-component-plan.md](ui-component-plan.md)  
> **Origin Exploration Session:** Conversation `558d84b6-f83b-42e4-bd65-5e404fbed507` (saved visual references listed in §4)

---

## 1. Locked Creative & Visual Direction — "World B"

**World B — Machined Aluminum & Braun Industrial**

- **Cultural Reference:** Dieter Rams / Braun industrial design, Teenage Engineering machined aluminum, Brüel & Kjær / Nagra studio test gear. Calm, tactile, precise, and unmistakably built for nerdy hardware musicians.
- **Explicit Anti-References:** Zero SaaS white card grids, zero purple/blue neon glows, zero glassmorphism, zero sterile startup illustrations, zero hype copy.
- **App UI Skin Pairing:** **1:1 match → `[data-theme="metal"]` (`Brushed Metal`)** in [`ui/shell/tokens.css`](../ui/shell/tokens.css). *(The app itself also supports `hardware` and `vector` skins inside the product; the brand & website stay locked in World B.)*

### Exact Color Tokens

| Role | Token / Hex | Usage |
| :--- | :--- | :--- |
| **Chassis / Page Ground** | `#C6CCD4` / `#D2D7DE` | Satin bead-blasted anodized silver-aluminum surface |
| **Recessed Well** | `#B4BBC5` | Inset button tracks, grouped surfaces |
| **Machined Seam Lines** | `#9AA2AE` / `#737B87` | Crisp `1 px` hairlines, borders, subtle panel divisions |
| **Engraved Primary Ink** | `#1E2228` | Headlines, body text, logo geometry, wordmark |
| **Muted Label Ink** | `#464E59` | Secondary labels, captions, subtle nav links |
| **Surgical Signal Accent** | `#D94E28` | Vermilion-orange — reserved strictly for primary CTAs, active indicators, and key focal details |
| **Recessed OLED Screen** | `#0C0F13` | Black-glass display window inside hardware/iPad mockups |
| **OLED Primary Readout** | `#EEF2F6` | Crisp off-white curves, parameter values, active arcs |
| **Secondary Functional Roles** | `#1F6E56` (sync) · `#2E6F9E` (mod) | Restrained status/parameter indicators only |

### Typography Voice
- **Display & Wordmark:** Tight neo-grotesk industrial sans (`PATCHSCREEN`, all-caps, slightly tight/balanced tracking).
- **Technical Specs & Readouts:** Crisp monospace with `font-variant-numeric: tabular-nums` for MIDI/patch values, versions, and checksums.

### Hard Physical Cabling Rule (All Art, Photos & Diagrams)
Never depict a MIDI cable, USB dongle, or wire plugged into the iPad:
- **Vintage hardware synth rear panel:** Two black 5-pin DIN MIDI cables plug into MIDI IN/OUT on the **rear** of the synth and route cleanly off-frame toward the studio computer / MIDI interface running `patchscreen-hub`.
- **Audio path:** Direct ¼" analog audio from the synth straight to the audio interface → DAW.
- **Old iPad / spare screen:** **100% wireless local browser** resting cleanly on a minimalist aluminum stand with visible open space around all four edges (zero cables, zero dongles).

---

## 2. Logo Handoff Brief — Refining Primary Base `B6` (Runner-Up: `B2`)

### Primary Base (`B6` — "Continuous Unbroken Monoline: Frame-Into-Wave")
- **Why `B6` leads:** One continuous, unbroken, uniform-weight stroke forms the rounded screen frame and flows seamlessly inward into the resonant filter curve — clever, iconic, effortless SVG `stroke-dashoffset` draw-on animation on scroll, and rock-solid at `16 px` favicon size.
- **Secondary Runner-Up (`B2` — "Open Borderless Reticle"):** Four Braun L-shaped corner registration brackets framing an open borderless filter wave — keep on hand for comparison or alternate badge usage.

### Default Fix: Remove the Floating Dot Above the Wave
> *"actually B6 for logo is nice but still don't understand the dot."*

The detached vermilion dot was just an invented prompt accent meant to suggest a filter cutoff marker. In practice, hovering disconnected above the curve apex makes the mark read visually like a lowercase **`"i"`** instead of pure synthesizer/screen geometry.

**Start the logo session by deleting the floating dot entirely.** Dotless `B6` stands cleanly on its single-stroke frame-into-wave geometry. Only test vermilion (`#D94E28`) where it has real structural meaning — never floating in mid-air:
1. **Default — Pure Dotless `B6`:** Clean single-stroke graphite (`#1E2228`) mark (or monochrome white on dark), optionally paired with a single crisp vermilion **top-right corner tick**, OR a subtle two-tone stroke transitioning to vermilion inside the wave segment.
2. **Runner-Up Test — Seated Handle *On* the Curve:** If testing a cutoff indicator at all, seat a crisp hollow/solid node *directly intersecting* the curve crest (so it unmistakably reads as a draggable filter handle from `ui/components/curves.js`), never floating detached above it.
3. **Alternate Baseline Comparison — Dotless `B2`:** Compare dotless `B6` side-by-side against dotless `B2` (open corner brackets + wave) at both hero (`256 px+`) and `16×16` / `32×32` favicon scale.
4. **Wordmark & Corner Weight Tuning:** Balance stroke width vs. rounded corner radius and uppercase `PATCHSCREEN` tracking.

### Deliverables Needed From the Logo Session
- `logo-mark.svg` (icon-only, clean minimal SVG paths, integer `viewBox`, no embedded rasters)
- `logo-lockup-light.svg` (graphite/vermilion on `#D2D7DE` or transparent light ground)
- `logo-lockup-dark.svg` (white/vermilion on `#0C0F13` or transparent dark ground)
- `favicon.svg` (optically thickened stroke weights for `16×16` & `32×32` legibility)
- Optional scroll-animated hero variant (bracket snap-in + curve sweep) for the landing page

---

## 3. Name & Domain Context
- **Verified available on 2026-12-22** (via Verisign/PIR/NIC WHOIS & RDAP): `patchscreen.com`, `patchscreen.app`, `patchscreen.org`, `patchscreen.dev`, `patchscreen.io`, `patchscreen.net`, `patchscreen.audio`.
- No competing synthesizer, MIDI, or DAW app currently uses **PatchScreen** (closest neighbor is *Patch Base* by Coffeeshopped — keep visual identity unmistakably distinct).

---

## 4. Saved Visual Reference Files

Stored in conversation `558d84b6-f83b-42e4-bd65-5e404fbed507`'s artifact exploration directory:
- **World B Honest-Cabling Hero Comp:** `.../558d84b6-f83b-42e4-bd65-5e404fbed507/exploration/world-b-honest-cabling.jpg`
- **Primary Logo Base (`B6`):** `.../558d84b6-f83b-42e4-bd65-5e404fbed507/exploration/logo-b6-single-stroke.jpg`
- **Runner-Up Logo Base (`B2`):** `.../558d84b6-f83b-42e4-bd65-5e404fbed507/exploration/logo-b2-open-corners.jpg`
- **Sibling Logo B References (`B1`, `B3`–`B5`, `B7`–`B10`):** `.../558d84b6-f83b-42e4-bd65-5e404fbed507/exploration/logo-b*.jpg`
