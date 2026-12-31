# PatchScreen — Marketing Website Plan, Animation Shot List & Logistics

> **Status:** Planning Complete — Parked until **Gates `R0 → R1 → R2`** (live XL-7 MIDI cable + live Logic/Reason recall) pass  
> **Date:** December 2026  
> **Visual & Logo Handoff:** [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) (**World B**, dotless **`B6`** primary logo base; **`B2`** runner-up)  
> **Template Reference:** `MagneticAnomaly/Applivation` → `web/marketing` (inspected scratch clone; lift scroll/stage engine, replace identity & mockups)  
> **Companion Docs:** [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md) · [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) · [oss-ecosystem-and-universal-screen-research.md](research/oss-ecosystem-and-universal-screen-research.md)

---

## 1. Simplified Site Architecture & Locked Positioning

Keep the website simple and truthful: **free and open source (early alpha), with a Mac download available today and Windows and Linux installers coming soon (no subscription, no cloud)**. The site names no price and links to no app store: the optional tablet companion apps (§4) are found in the stores, not advertised here. Browser mode on a tablet is a limited subset of the app and is not advertised either.

| Route | Purpose | Notes |
| :--- | :--- | :--- |
| **`/`** | Single scroll-choreographed landing page | 5-stop pinned stage (`hero`, `screen`, `edit`, `recall`, `close`) showing how PatchScreen connects a classic synth over a MIDI cable, runs on a studio computer or spare laptop (or wirelessly on an iPad or tablet), edits patches visually, offers optional DAW recall, and ends on three CTAs: `Download` · `How it connects` · `Synth List`. |

- **Header (`64 px`):** `[B6 mark] PATCHSCREEN` left · `Set Up` · desktop `Synth List` (`SYNTHS_URL`) · desktop `GitHub` · `[Download]` (`DOWNLOAD_URL`, the latest GitHub release) right; mobile shows only `[B6 mark] PATCHSCREEN`, `Set Up`, and `[Download]`.
- **Footer:** Compact single-row bar: `PatchScreen` left · `Set Up` · `Synth List` · `Download` · `GitHub` right.
- **CTAs:** `Download` (primary) · `How it connects` · `Synth List`. `Download` goes to the latest GitHub release until an on-site download page that detects the visitor's platform exists. `Synth List` goes to `SYNTHS.md` until an on-site page explaining how synth support works exists.
- **Copy rule:** Plain sentences explaining how PatchScreen works, keeping `early alpha` only in the closing block and omitting spec jargon from customer copy.

---

## 2. Rough Screen Animation Shot List (Applivation `Story`/`Stage` Handoff)

Built later by lifting Applivation's `src/story/Story.jsx`, `Stage.jsx`, `stageEngine.js`, `useStory.js`, and `useSmoothScroll.js` (`STAGE_MAX_W = 1440` desktop + `PORTRAIT_STACK` mobile/tablet `<744 px`). Actors can reuse real SVG math directly from `ui/components/curves.js` and `ui/components/knob.js`.

| Beat | Title / Hook Draft | What the Animated Screen *Shows* |
| :-: | :--- | :--- |
| **0 · `hero`** | *"A modern UI for your classic synth."*<br>Sub: *"Connect your synth to your computer with a MIDI cable and control the whole instrument on screen—no more paging through a tiny display."* | Split asymmetric layout: left-aligned headline, body, CTAs (`Download` · `How it connects` · `Synth List`), and note (`Free and open source. Available for Mac today; Windows and Linux installers are on the way.`) beside a photographic studio plate (`hero-setup.jpg`) on the right (hardware synth with **rear MIDI cables** routed off-frame + **100% cable-free iPad** on an aluminum stand). BrandMark stays in the Header. |
| **1 · `screen`** | *"Run it on your desk—or right on the synth."*<br>Sub: *"Use PatchScreen on your studio computer or a spare laptop. Want a hands-on display sitting on the keyboard? Open the same screen wirelessly on an iPad or tablet."* | Physical **Knob A** on the hardware synth rotates → the **optional wireless** iPad display (`#0C0F13`) responds at `60 fps`: crisp off-white/vermilion **filter curve** bends live while visual level bars track the turn. |
| **2 · `edit`** | *"See the whole sound at once."*<br>Sub: *"Shape filters, envelopes, and modulation visually, and browse all your patches in one place. Turn a knob on the hardware or drag on screen—both stay in sync."* | Stage zooms into the control screen (`metal` skin): switches cleanly between `Controls` and `Envelope` cards with `Patch Library` / `Synced with Synth` footer. |
| **3 · `recall`** | *"Save patches with your song."*<br>Sub: *"Drop the optional plugin onto a track in your DAW. Next time you open the project, your hardware synth jumps right back to the sound you used."* | Minimal DAW track strip (`Optional Plugin` / `PatchScreen`) docks beside the control screen; opening the project restores the patch automatically. |
| **4 · `close`** | *"Free and open source."*<br>Sub: *"PatchScreen is in early alpha. Download it for Mac today—Windows and Linux installers are on the way. No subscription, no cloud."* | Synth + wireless iPad pair settle right-of-center beside simple CTAs (`Download` · `How it connects` · `Synth List`) and compact metadata (`New synth profiles are being added · See the synth list for yours`). |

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

### 3.2 Distribution & Monetization Strategy (Free Desktop + Paid Native Tablet Companion)

- **License cleanliness:** **100% viable.** Specs/schemas are `CC0-1.0`, code & profiles are `MIT OR Apache-2.0`, `nih-plug` (CLAP-only) is `ISC`, `clap-wrapper`/VST3 SDK 3.8+ are `MIT`, Apple AudioUnitSDK is `Apache-2.0`, and `cargo-deny` blocks GPL/AGPL — **zero CLAs needed**, zero App Store DRM conflict.
- **Brand & trademark:** The **PatchScreen** name and final logo remain trademark-protected (explicitly excluded from `MIT OR Apache-2.0` per Apache-2.0 §6) to prevent App Store / Google Play impersonation while keeping all code and synth profiles permissively open.
- **Why free desktop + paid native tablet companion:** Hardware MIDI synth + DAW users are a focused niche, and the ecosystem grows fastest when the desktop Hub + DAW Bridge are **completely free** with zero checkout, license keys, or paywall friction — while musicians who want a dedicated studio tablet screen can optionally buy a polished native companion app through the App Store or Google Play (one-time purchase, no subscription).

| Distribution Path | Price Anchor | Viability & Technical Constraint |
| :--- | :---: | :--- |
| **1. Desktop Hub + DAW Bridge (`macOS Universal 2`, `Windows`, `Linux / Pi`)** | **Free** *(OSS + GitHub Releases)* | **Primary launch path.** Free prebuilt archives/installers ship on GitHub Releases after `H1`/`H2` (no checkout, no license keys, no desktop paywall). Apple Developer ID codesigning + `xcrun notarytool` stapling for macOS `.pkg`/`.dmg` (`P1`) removes Gatekeeper warnings and installs `PatchScreen.app` + `.component`/`.vst3`/`.clap` into `/Library/Audio/Plug-Ins/`. Zero friction accelerates adoption and community synth profiles; add an optional, non-intrusive GitHub Sponsors link for desktop-only users. |
| **2. Browser Screen (`Safari 12+`, Chrome, Firefox, vintage `iOS 12–14` iPads)** | **Free forever** | Served locally by the Hub over Wi-Fi/Ethernet with zero install, zero WebMIDI, and zero cloud. Honors the "old synth + old iPad" mission permanently, including older iPads that modern Xcode/App Store SDKs no longer target. |
| **3. Optional Native Tablet Apps (`iPadOS` first, then `Android`)** | **`$9.99`** *one-time each* *(no subscription)* | **Primary monetization path (Dual-Mode V1).** App Store / Google Play handle global billing, VAT/sales tax, refunds, and updates (15% Small Business cut). To satisfy **Apple App Review Guideline 4.2**, overcome Apple's iPadOS Safari WebMIDI lockout, and eliminate Safari cannibalization, **V1 ships both modes**: **(a) Wi-Fi Studio Companion** — 1-tap Bonjour/mDNS (`NWBrowser` / Android `NsdManager`) Hub discovery, true edge-to-edge fullscreen, screen wake-lock, Keychain/Keystore-backed persistent pairing token, and subtle haptic detents (CoreHaptics on iPadOS); **(b) Direct USB-to-5-Pin-DIN Standalone** — plug a class-compliant USB-to-5-pin-DIN MIDI interface (e.g., Roland `UM-ONE mk2`, CME `U2MIDI Pro`, iConnectivity `mio`) straight into the tablet with **zero computer required**, implemented by embedding pure-Rust `patchscreen-core` + `patchscreen-engine` (with bundled SQLite) as a static library behind native `CoreMIDI` (iPadOS) / `android.media.midi` (Android) and serving the exact same `ui/` over in-app loopback (zero duplicated UI code). **Phase Android second** after iPadOS + real user community exists so Google Play's **14-day / 12-tester closed-beta** requirement for new personal developer accounts is fulfilled organically without slowing v1 launch. |
| **4. Mac App Store (`MAS`)** | — | **Poor fit — skip.** Mandatory MAS App Sandbox forbids installs of AU / VST3 / CLAP bundles to `/Library/Audio/Plug-Ins/`. |

### 3.3 Carrying Cost & Operational Risk
- **Fixed annual cost is tiny (`~$110/yr` recurring):**
  - Domain (`patchscreen.com`): `~$10–$12/yr`
  - Static website host (Cloudflare Pages / GitHub Pages): **`$0/mo`**
  - Apple Developer Program (`$99/yr`): covers **both** macOS Developer ID notarization (gatekeeper-free `.pkg`/`.dmg` + DAW plugins) **and** publishing the **`$9.99` iPadOS App Store companion app** *(breaks even at ~12–13 iPad app sales/yr after Apple's 15% Small Business cut)*.
  - Google Play Developer registration: **`$25` one-time** *(paid only when the Android companion app starts its closed beta)*.
- **Main risk to manage:** **Hardware/USB-MIDI support burden** (cheap Amazon USB-MIDI cables dropping long MIDI dumps, router AP isolation blocking tablet LAN access). Keep desktop and browser mode 100% free and open source, frame the optional `$9.99` tablet apps honestly as *"1-Tap Native Studio Companion & Project Support"*, and publish a curated tested-interface note.

### 3.4 Recommended Execution Order
1. **Now:** Register **`patchscreen.com`** (~`$10–$12/yr`) directly on Cloudflare Registrar or Porkbun.
2. **Complete `H1` / `H2` & ship free Desktop GitHub Releases ASAP:** Verify E-MU XL-7 live MIDI (`H1`) and Logic Pro / Reason Total Recall (`H2`), then publish free Universal Binary macOS, Windows, and Linux/Pi builds on GitHub Releases.
3. **Finalize logo & deploy lean site (`/` + `/setup/`):** Refine dotless **`B6`** (compared against `B2`) into clean SVG assets and deploy the static Vite site free on GitHub Pages or Cloudflare Pages.
4. **Ship macOS notarization (`P1`) → Dual-Mode V1 `$9.99` iPadOS app (`P4a`) → Dual-Mode V1 `$9.99` Android app (`P4b`):** Enroll in Apple Developer Program (`$99/yr`) to notarize free `PatchScreen.app` + DAW plugins and ship the dual-mode V1 iPadOS app (Wi-Fi Hub companion + direct USB-to-5-pin-DIN `CoreMIDI` standalone) under the same membership; follow with the dual-mode V1 Android app once the community can organically fill Google Play's 14-day / 12-tester closed beta.
