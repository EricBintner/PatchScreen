# PatchScreen — Marketing Website Plan, Animation Shot List & Logistics

> **Status:** Planning Complete — Parked until **Gates `R0 → R1 → R2`** (live XL-7 MIDI cable + live Logic/Reason recall) pass  
> **Date:** December 2026  
> **Visual & Logo Handoff:** [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) (**World B**, dotless **`B6`** primary logo base; **`B2`** runner-up)  
> **Template Reference:** `MagneticAnomaly/Applivation` → `web/marketing` (inspected scratch clone; lift scroll/stage engine, replace identity & mockups)  
> **Companion Docs:** [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) · [oss-ecosystem-and-universal-screen-research.md](research/oss-ecosystem-and-universal-screen-research.md)

---

## 1. Simplified Site Architecture & Locked Positioning

Keep the website simple and truthful: **free and open source on GitHub (`EricBintner/PatchScreen`, in early alpha), with signed, auto-updating Mac and Windows installers coming soon — `$19`, no subscription**.

| Route | Purpose | Notes |
| :--- | :--- | :--- |
| **`/`** | Single scroll-choreographed landing page | 5-stop pinned stage (`hero`, `screen`, `edit`, `recall`, `close`) showing how PatchScreen connects a classic synth over a MIDI cable, runs on a studio computer or spare laptop (or wirelessly on an iPad), edits patches visually, offers optional DAW recall, and links to GitHub with `$19` installers coming soon. |

- **Header (`64 px`):** `[B6 mark] PATCHSCREEN` left · desktop `Request a Synth` (`REQUEST_URL`) + `[GitHub]` (`https://github.com/EricBintner/PatchScreen`) right; mobile shows only `[B6 mark] PATCHSCREEN` and `[GitHub]`.
- **Footer:** Compact single-row bar: `PatchScreen` left · `Synth Profiles` · `Request a Synth` · `GitHub` right.
- **Copy rule:** Plain sentences explaining how PatchScreen works, keeping `early alpha` only in the closing block and omitting spec jargon from customer copy.

---

## 2. Rough Screen Animation Shot List (Applivation `Story`/`Stage` Handoff)

Built later by lifting Applivation's `src/story/Story.jsx`, `Stage.jsx`, `stageEngine.js`, `useStory.js`, and `useSmoothScroll.js` (`STAGE_MAX_W = 1440` desktop + `PORTRAIT_STACK` mobile/tablet `<744 px`). Actors can reuse real SVG math directly from `ui/components/curves.js` and `ui/components/knob.js`.

| Beat | Title / Hook Draft | What the Animated Screen *Shows* |
| :-: | :--- | :--- |
| **0 · `hero`** | *"A modern UI for your classic synth."*<br>Sub: *"Connect your synth to your computer with a MIDI cable and control the whole instrument on screen—no more paging through a tiny display."* | Split asymmetric layout: left-aligned headline, body, CTAs (`View on GitHub` · `Request a Synth`), and note (`Free and open source on GitHub. Mac and Windows installers coming soon — $19, no subscription.`) beside a photographic studio plate (`hero-setup.jpg`) on the right (hardware synth with **rear MIDI cables** routed off-frame + **100% cable-free iPad** on an aluminum stand). BrandMark stays in the Header. |
| **1 · `screen`** | *"Run it on your desk—or right on the synth."*<br>Sub: *"Use PatchScreen on your studio computer or a spare laptop. Want a hands-on display sitting on the keyboard? Open the same screen wirelessly on an iPad."* | Physical **Knob A** on the hardware synth rotates → the **optional wireless** iPad display (`#0C0F13`) responds at `60 fps`: crisp off-white/vermilion **filter curve** bends live while visual level bars track the turn. |
| **2 · `edit`** | *"See the whole sound at once."*<br>Sub: *"Shape filters, envelopes, and modulation visually, and browse all your patches in one place. Turn a knob on the hardware or drag on screen—both stay in sync."* | Stage zooms into the control screen (`metal` skin): switches cleanly between `Controls` and `Envelope` cards with `Patch Library` / `Synced with Synth` footer. |
| **3 · `recall`** | *"Save patches with your song."*<br>Sub: *"Drop the optional plugin onto a track in your DAW. Next time you open the project, your hardware synth jumps right back to the sound you used."* | Minimal DAW track strip (`Optional Plugin` / `PatchScreen`) docks beside the control screen; opening the project restores the patch automatically. |
| **4 · `close`** | *"Free from source. $19 installer soon."*<br>Sub: *"PatchScreen is open source and in early alpha on GitHub. Build it yourself anytime, or pick up the auto-updating Mac and Windows installer when it ships — $19, no subscription."* | Synth + wireless iPad pair settle right-of-center beside simple CTAs (`View on GitHub` · `Request a Synth`) and compact metadata (`New synth profiles are being added · Request yours on GitHub`). |

### Physical Cabling Rule (Applies to All Animation Beats)
- **Synth rear panel:** Two black MIDI cables leave the rear of the synth toward the USB-MIDI interface / local computer.
- **Audio path:** Direct ¼" analog from synth → audio interface → DAW.
- **iPad:** **Zero cables, zero dongles, zero wires** touching any edge or stand.

---

## 3. Logistics: Domain, Paid Viability & Timing

### 3.1 Domain & Name Availability *(Verified 2026-12-22 via WHOIS & RDAP)*

| Domain | Registry Status (2026-12-22) | Recommendation |
| :--- | :---: | :--- |
| **`patchscreen.com`** | **Available** (`No match` — Verisign) | **Primary pick — register now** (~`$10–$12/yr` at Cloudflare Registrar or Porkbun; avoid speculative search sites that front-run queries). |
| `patchscreen.app` | Available (`RDAP 404`) | Optional later |
| `patchscreen.org` | Available (`Domain not found` — PIR) | Optional later |
| `patchscreen.dev` | Available (`RDAP 404`) | Optional later |
| `patchscreen.io` | Available (`Domain not found` — NIC.IO) | Skip unless desired (pricier renewal) |
| `patchscreen.net` | Available (`No match` — Verisign) | Skip |
| `patchscreen.audio` | Available (`DOMAIN NOT FOUND` — NIC.AUDIO) | Skip unless desired |

- **Name collision check:** Zero existing synth, MIDI, or DAW product named **PatchScreen** (closest neighbor is *Patch Base* by Coffeeshopped; World B + dotless `B6` visual identity stays clearly distinct).

### 3.2 Is a Paid Convenience Version of the Open-Source App Viable?

- **License cleanliness:** **100% viable.** Specs/schemas are `CC0-1.0`, code & profiles are `MIT OR Apache-2.0`, `nih-plug` (CLAP-only) is `ISC`, `clap-wrapper`/VST3 SDK 3.8+ are `MIT`, Apple AudioUnitSDK is `Apache-2.0`, and `cargo-deny` blocks GPL/AGPL — **zero CLAs needed**, zero App Store DRM conflict.
- **Market reality:** Hardware MIDI synth + DAW users are a focused niche, and an *Ardour / UTM*-style **Paid Convenience Binary** fits well because >90% of musicians prefer a signed installer over a manual build of the desktop app and AU / VST3 / CLAP plugins from source:

| Distribution Path | Price Anchor | Viability & Technical Constraint |
| :--- | :---: | :--- |
| **1. Direct Signed & Notarized `.pkg` / `.msi` + Auto-Updater** *(Coming Soon)* | **`$19`** *(no subscription)* | **Confirmed target.** Installs `PatchScreen.app` + `.component`/`.vst3`/`.clap` into `/Library/Audio/Plug-Ins/` (and Windows equivalents). Zero sandbox limits, no 15–30% store cut. Look at **Azure Trusted Signing** (~`$10/mo` = `$120/yr`) for Windows code signing instead of `$300–$450/yr` EV tokens (or ship notarized macOS Universal first). |
| **2. Optional iPadOS App Store Fullscreen Kiosk (`WKWebView`)** | `~$4.99–$9.99` | **Great secondary fit later.** Free Safari continues working forever for older iPads. Native wrapper adds fullscreen (no URL bar), mDNS 1-tap discovery, and wake-lock. |
| **3. Mac App Store (`MAS`)** | — | **Poor fit — skip.** Mandatory MAS App Sandbox forbids installs of AU / VST3 / CLAP bundles to `/Library/Audio/Plug-Ins/`. |

### 3.3 Carrying Cost & Operational Risk
- **Fixed annual cost is tiny (`~$110/yr`):**
  - Domain (`patchscreen.com`): `~$10–$12/yr`
  - Static website host (Cloudflare Pages / GitHub Pages): **`$0/mo`**
  - Apple Developer ID (needed anyway for notarized macOS plugin binaries without Gatekeeper malware popups): `$99/yr` *(breaks even at ~5–6 paid installers/yr)*.
- **Main risk to manage:** **Hardware/USB-MIDI support burden** (cheap Amazon USB-MIDI cables dropping long MIDI dumps, router AP isolation blocking iPad LAN access). Keep source free on GitHub and frame paid installers clearly as *"1-Click Signed Installer & Project Support"* with a curated tested-interface note.

### 3.4 Recommended Execution Order
1. **Now:** Register **`patchscreen.com`** (~`$10–$12/yr`) directly on Cloudflare Registrar or Porkbun.
2. **Park website build** until **`Gate R0 → R1 → R2`** (live E-MU XL-7 MIDI cable + live Logic Pro / Reason Total Recall) pass on real hardware.
3. **In parallel or after `R2`:** Run the dedicated logo session to finalize dotless **`B6`** (plus compare against dotless `B2`) into clean SVG assets.
4. **Ship the lean site (`/`):** Static landing page built with Vite and hosted free on Cloudflare Pages or GitHub Pages.
