# PatchScreen — Design Case Study Page Handoff Brief

> **Status:** Handoff Brief — Proposed Second Marketing Page (`site/`) for Consideration & Design Review  
> **Date:** December 2026  
> **Companion Docs:** [marketing-site-plan.md](marketing-site-plan.md) · [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) · [CUSTOMER-ENTRY-AND-SETUP.md](CUSTOMER-ENTRY-AND-SETUP.md) · [../site/README.md](../site/README.md) · [../TODO.md](../TODO.md)

---

## 1. Opportunity & Proposed Page Concept

- **Working Title:** *"Giving Old Gear a Second Life: The Standalone Synth Station"*  
  *(Case Study: E-MU XL-7 Command Station + MOTU 828mkII + 2011 Intel iMac)*
- **Proposed Route Options to Evaluate:**
  - `/case-study` (static `case-study.html` or `case-study/index.html`)
  - `/setups/imac-xl7` (if the site expects multiple setup guides later)
- **Navigation Decision:** Evaluate whether this page belongs in **Footer-only** (`Case Study` / `Setup Story`) or both **Footer + desktop Header**, keeping the `/` landing header minimal and the mobile header restricted to `[B6 mark] PATCHSCREEN` and `[GitHub]`.

### Why This Story Resonates With Hardware Musicians
Real studios do not just have vintage synths with tiny LCDs—they also have "obsolete" computers and FireWire audio/MIDI interfaces sitting in closets:
- A **2011 Intel iMac** (capped at macOS 10.13 High Sierra, still great display and speakers).
- A **MOTU 828mkII FireWire 400** interface (whose legacy FireWire driver no longer runs on modern Apple Silicon / USB4 workstations).
- An **E-MU XL-7 Command Station** (deep synth engine hidden behind a tiny screen and confusing sequencer-heavy front panel).

Pairing those three pieces turns discarded studio hardware into a dedicated, zero-latency, turn-it-on-and-play synth front panel—**no always-on studio workstation, no cloud, no subscription, and no Electron bloat**.

---

## 2. Core Product Architecture Narrative ("Synth-First, Not Server-First")

The marketing page should explain the simplest mental model for PatchScreen—avoiding overbuilt "primary vs. secondary hub" hierarchies:

- **Hub (MIDI Owner):** Any computer physically wired to one or more synths via MIDI (FireWire or class-compliant USB-MIDI). It owns the 5-pin DIN loop and serves PatchScreen locally *and* to any browser on the LAN.
- **Screen Client (Browser Only):** Any display—including the Hub's own built-in screen, or a cable-free iPad over Wi-Fi/Ethernet—that opens the UI in a regular browser (Safari 12+ baseline) with zero installs and zero MIDI cables.

> **Golden Rule:** *One Synth = One Hub (whichever computer holds its physical MIDI cable).* No competing hubs, no sync hierarchy, and no re-wiring when you turn your main DAW workstation on or off.

---

## 3. The 3-Stage Rig Progression (Suggested Editorial & SVG Diagram Beats)

Translate the three reference diagrams below into crisp **World B** technical schematic plates (SVG) paired with plain, concise copy.

### Stage 1 — Standalone Synth Station *(Main Workstation OFF)*
Turn on the synth, speakers, and iMac → it works immediately. The 828mkII also provides instant CueMix headphone/monitor output with zero extra mixer, and macOS 10.13 High Sierra runs both MOTU's legacy FireWire driver and Safari 13.1 (above PatchScreen's Safari 12 floor).

```text
[ E-MU XL-7 ] ◄──(2× 5-pin DIN: IN ↔ OUT)──► [ MOTU 828mkII ] ──(FW400→FW800)──► [ 2011 iMac ]
      │                                             │                               ├── Hub (owns MIDI)
 (1/4" Audio) ──────────────────────────────► (Line In → Monitors/Phones)           └── Local Safari Screen
```

*Note for hardware copy:* Mention the passive 6-pin FW400 → 9-pin FW800 cable, power-off rule before plugging/unplugging FireWire, and High Sierra's Security & Privacy "Allow" click for MOTU's kernel extension only if writing a practical sidebar.

### Stage 2 — Scaling Up *(2nd Synth + Wireless iPad Screen Client)*
Add a second vintage synth to the **same** 2011 iMac using a class-compliant USB-MIDI cable (e.g., Roland UM-ONE mk2, iConnectivity mioXC, CME U2MIDI Pro). Open Safari on an old iPad over Wi-Fi—**zero cables or dongles touching the iPad**—to switch between synths or park a secondary view (like the 16-channel mixer) while the iMac holds the main editor.

```text
[ E-MU XL-7 ] ◄──(DIN IN/OUT)──► [ MOTU 828mkII ] ──(FW)──► [ 2011 iMac (Hub + Local Screen) ]
[ 2nd Synth ] ◄──(DIN IN/OUT)──► [ USB-MIDI ] ─────────────►        │
                                                                    │ Wi-Fi / Ethernet (WebSocket)
                                                                    ▼
                                                             [ iPad (Safari — Zero Cables) ]
```

### Stage 3 — Bringing in the Modern USB4 Workstation *(Mac or Linux)* to Record
No re-plugging and no competing Hub: the **2011 iMac stays the XL-7's Hub**. When the modern workstation is powered on, DAW MIDI notes flow over LAN via standard **Network MIDI (RTP-MIDI)** (macOS Audio MIDI Setup or Linux `rtpmidid`) into the iMac Hub, optional DAW patch recall talks to the iMac Hub over LAN WebSocket, and analog audio routes to the workstation's audio interface. Turn the workstation back off → the standalone synth station keeps working uninterrupted.

```text
[ E-MU XL-7 ] ◄──(DIN IN/OUT)──► [ 828mkII ] ──(FW)──► [ 2011 iMac (Hub + Local Screen) ]
      │                                                       ▲         ▲
 (1/4" Audio)                                                 │         │ (Optional LAN WS recall)
      ▼                                             (LAN RTP-MIDI notes)│
[ Workstation Audio I/F ] ◄────────────────────────── [ Modern USB4 Mac / Linux Workstation ]
```

---

## 4. Visual, Brand & Truthfulness Guardrails (Non-Negotiable)

### World B Aesthetic
Match [BRAND-AND-LOGO-HANDOFF.md](BRAND-AND-LOGO-HANDOFF.md) and [`site/src/tokens.css`](../site/src/tokens.css) 1:1:
- **Ground:** Machined anodized aluminum (`#D2D7DE` / `#C6CCD4`), hairline seams (`#9AA2AE` / `#737B87`).
- **Ink:** Engraved graphite (`#1E2228`), muted label ink (`#464E59`).
- **Signal Accent:** Vermilion-orange (`#D94E28`) reserved strictly for CTAs, active indicators, and key signal-path focal points.
- **Displays:** Recessed black-glass OLED (`#0C0F13`) with crisp off-white readouts (`#EEF2F6`).
- **Typography:** Tight neo-grotesk display/wordmark + tabular monospace for technical labels and cable specs.
- **Anti-References:** Zero SaaS card grids, zero neon/purple glows, zero glassmorphism, zero hype copy.

### Hard Physical Cabling Rule
In every diagram, illustration, or photo on the page:
- **Synth rear panel:** Depict **two** 5-pin DIN MIDI cables (IN ↔ OUT) leaving the rear of the synth into the MIDI interface / Hub.
- **Audio path:** Keep ¼" analog audio clearly separate from MIDI and PatchScreen.
- **iPad / secondary browser screen:** **Zero cables, zero dongles, zero wires** touching any edge or stand.

### Honesty & `v0.1 Alpha` Status Rule *(Critical)*
Per [`site/README.md`](../site/README.md) and [`marketing-site-plan.md`](marketing-site-plan.md), copy must never overpromise features that are not yet verified in hardware. Explicitly frame this page as a **Design Case Study & Reference Architecture**, and keep a clear "Current Alpha Status" callout distinguishing:

| Status | What Is True Today (`v0.1 Alpha`) |
| :--- | :--- |
| **Implemented Today** | Native Rust Hub daemon (`patchscreen-hub`) with CoreMIDI/ALSA `midir` (`Ignore::None`), Safari-12-safe ES2017 UI (`ui/`), golden-verified E-MU XL-7 profile, virtual DAW port, and mDNS advertisement (`_patchscreen._tcp.local.`). |
| **Active Gates / Packaging (`R1`–`R4`)** | Live 5-pin DIN Librarian transport (`R1` — currently `VirtualSynthSim` for scan/pull/write/restore), High Sierra `x86_64` Universal Binary `.app` installer, multi-port `MidiPortPool` for simultaneous multi-synth on one Hub (`R4`), in-UI live MIDI port dropdowns & QR/LAN pairing, inbound Network MIDI (RTP-MIDI) listener, and configurable remote LAN Hub selection in `patchscreen-bridge`. |

---

## 5. Technical Integration Notes for `site/`

The marketing site uses **Vite 8, React 19, Tailwind CSS v4**, and build-time SSR prerendering (`site/scripts/prerender.mjs`).

- **Layout recommendation:** Use a clean, fast **editorial / schematic scroll layout** for this second page rather than adding a heavy pinned GSAP chapter (so `CHAPTER_PAGES` in `site/scripts/prerender.mjs` stays focused on the `/` landing story unless the agent decides otherwise).
- **Files to inspect and update if building the page:**
  - `site/vite.config.js` — add the second HTML entry point under `build.rollupOptions.input` alongside `index.html`.
  - `site/src/prerender/pages.jsx` — register the new page tree in `PAGES`.
  - `site/scripts/prerender.mjs` — confirm the new page prerenders cleanly (header, main, footer, asset checks) without being added to `CHAPTER_PAGES`.
  - `site/src/components/Header.jsx`, `site/src/components/Footer.jsx`, and `site/src/components/links.js` — wire navigation links cleanly.
  - `site/src/tokens.css` and `site/src/index.css` — reuse exact World B tokens.
- **Verification commands:**
  ```zsh
  cd site
  npm run lint
  npm test
  npm run build
  ```

---

## 6. Open Questions for the Marketing Site Agent

1. **Timing / Release Gate:** Should `/case-study` ship now alongside the early-alpha landing page, or stay parked behind the same `R0 → R2` hardware gate noted in [marketing-site-plan.md](marketing-site-plan.md)?
2. **Navigation Placement:** Footer-only (`Case Study`) to keep `/` ultra-minimal, or add a compact `Case Study` link in the desktop `Header.jsx`?
3. **Visual Media:** Illustrate Stages 1–3 with custom World B SVG technical schematics (fast, razor-sharp, zero raster bloat), or hold for real studio photography of the 2011 iMac + MOTU 828mkII + E-MU XL-7 desk rig?
4. **URL Slug:** `/case-study` (single flagship story) vs. `/setups/imac-xl7` (extensible library of real-world rigs).
