# Synth Modernizer — Competitor Research & Strategic Landscape (2025/2026)

> **Date:** December 2026 | **Scope:** Expanded competitive intelligence covering **30+ competing, adjacent, and substitute products across 7 market segments**  
> **Companion Docs:** [PLAN.md](../PLAN.md) · [SPEC.md](../SPEC.md) · [synth-modernizer-research-and-architecture.md](synth-modernizer-research-and-architecture.md) · [xl7-original-question-and-guide.md](xl7-original-question-and-guide.md)  
> **Hardware Anchor (Profile #1):** E-MU XL-7 Command Station (Proteus 2000 engine; 5-pin DIN MIDI + analog ¼" audio)

---

## 1. Executive Summary & Competitive Positioning

Across **30+ competing and adjacent products analyzed across 7 segments**, the 2025/2026 vintage hardware-synth control market remains sharply split into **three incompatible silos**:

1. **Standalone & WebMIDI Editors** (*Patch Base 4*, *Edisyn*, *Pistol Instruments*, *Prodatum*, *f0f7.net*) — strong patch editing and browsing, **but zero native DAW total recall, zero host automation, active MIDI port contention**, and (for WebMIDI) **no iOS/iPadOS Safari support**.
2. **Commercial DAW Plugin Editors** (*Midi Quest 13*, *AURA Plugins*, *SoundTower PlugSE*, *Sigabort*, *Momo Müller*) — DAW automation and recall exist, **but** they trap deep editors inside cramped floating DAW windows, frequently fight DAW MIDI port locks or crash during SysEx dumps, charge \$40–\$479 for closed catalogs, and offer no always-on 2nd screen.
3. **Dedicated Hardware Controllers & Vintage Programmers** (*Electra One Mk III*, *Melbourne Roto-Control*, *Retroaktiv*, *Dtronics*, *Stereoping*) — great physical tactility, **but** cost **\$290–\$1,400 per unit**, rely on small screens/paging (or fixed single-synth faceplates that scale linearly as \$N × synths), and ship **no AU/VST3/CLAP DAW total-recall bridge**.

**Nothing in 2025/2026 unifies all four pillars** that **Synth Modernizer** targets:
1. Single-owner MIDI Hub with **`Q0–Q3` priority muxing** (eliminating port fights and SysEx clock/note stalls),
2. **Thin, zero-port AUv2/VST3/CLAP DAW recall bridge** (talking locally via `ws://127.0.0.1:48100`),
3. **Zero-cost BYO large 2nd screen** (`synthmod.ui/v0.1` running on repurposed iMac Linux kiosks, old iPads on Safari, laptops, or Pis with zero WebMIDI dependency), and
4. **Decoupled, declarative open profile standard** (`synthmod.profile/v0.1` with pure byte codecs and CI-verifiable `golden_tests[]`).

```mermaid
flowchart LR
    subgraph SILOS["Existing 2025/2026 Market Silos (Forced Trade-Offs)"]
        S1["Standalone & WebMIDI Editors<br/>(Patch Base · Edisyn · Pistol)<br/>+ Great editing<br/>- No DAW recall · Port fights · No iPad WebMIDI"]
        S2["Commercial DAW Plugin Editors<br/>(Midi Quest 13 · AURA · SoundTower)<br/>+ Total recall & automation<br/>- Floating window · Port locks · Crashes · Closed"]
        S3["Hardware Controllers & Programmers<br/>(Electra One Mk3 · Roto · Retroaktiv)<br/>+ Great tactility<br/>- Small screen / 1-synth lock · \$300-\$1,400 · No DAW recall"]
    end

    subgraph SM["Synth Modernizer (Decoupled 4-Layer Architecture)"]
        P["synthmod.profile/v0.1<br/>Declarative YAML + Golden Tests"]
        H["synthmod-hub (Rust)<br/>Sole Port Owner · Q0-Q3 MUX<br/>Shadow State · SQLite FTS5"]
        U["synthmod.ui/v0.1 (BYO Screen)<br/>iMac Kiosk · Old iPad Safari · Laptop<br/>Zero WebMIDI / Zero SysEx"]
        B["Thin DAW Bridge (AUv2/VST3/CLAP)<br/>Zero Raw MIDI Ports<br/>ws://127.0.0.1:48100"]
        P --> H
        H <-->|"RFC 6455 WS<br/>+ 12B binary"| U
        H <-->|"State & Diff-on-Recall"| B
    end

    S1 -.->|"Adds DAW recall<br/>& eliminates port fights"| SM
    S2 -.->|"Replaces floating window<br/>& raw-port plugin crashes"| SM
    S3 -.->|"Replaces small/pricey box<br/>with \$0 large BYO screen"| SM
```

> **Cultural Positioning Opportunity — "The Modern Open-Source Successor to Emagic SoundDiver":**  
> Across Reddit (`r/synthesizers`, `r/WeAreTheMusicMakers`) and Gearspace, Logic Pro and multi-hardware studio owners still search for a true successor to **Emagic SoundDiver** (discontinued in the 32-bit era). No current tool combines *SoundDiver*-class multi-synth management, deep Logic/Reason integration, modern reliability, and open community extensibility. Positioning Synth Modernizer explicitly around **"the zero-port-fight, open-source SoundDiver successor + dedicated screen"** resonates immediately with its core audience.

---

## 2. Segment-by-Segment Competitive Deep Dives

### 2.1 Universal Multi-Synth Software Editors & Librarians (Direct Software Rivals)

| Product | Status & 2025/2026 Pricing | Platform / Format | E-MU P2K / XL-7 Support | Port & DAW Recall Architecture | Strengths & Documented User Complaints |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Midi Quest 13** *(Sound Quest)* | Active (v13.1.1 / v13.1.2 patched in 2025–2026 for Apple Silicon M4). **~\$249** Essentials, **~\$349** Std, **~\$479** Pro; upgrades ~\$179 (v12 Pro→13 Pro) | Win, macOS (**VST2, VST3, AU, AAX, MFX** + Standalone) | 1,000+ devices incl. classic Proteus & P2K series (limited Command Station seq editing) | Generates per-synth DAW wrapper plugins (Pro tier) for Total Recall + automation | **Strengths:** Broadest catalog alive; closest *SoundDiver* breadth. **Complaints:** High cost; dated/utilitarian UI; steep SysEx/ID setup; **notorious plugin instability/crashes** during heavy dumps (veterans often revert to standalone); exclusive port locks; inconsistent depth (many devices are librarian-only); single-developer bus-factor anxiety. |
| **Patch Base 4** *(Coffeeshopped)* | Active (v4 launched Sept 2026). **\$49.99** (app + 1st editor), **\$24.99**/extra, **\$19.99** v4 upgrade, or **~\$7.99–\$8.99/mo (~\$79.99/yr)** All Access; 7-day trial | macOS, iPadOS (**Standalone only**; iCloud sync) | **107+ editors** incl. full **Proteus 2000 family** (P1000/2000, Orbit-3, Virtuoso 2000, Mo'Phatt, Planet Earth, XL-1) — 4-layer Voice, 32-step Arp, Tuning Table, Preset Map/Setup/Bank. *(XL-7 seq still requested)* | **No AU/VST3 DAW plugin.** Routes external controllers in-app; fights DAW if sharing raw ports | **Strengths:** Cleanest modern UI on Mac/iPad; responsive dev; smooth Apple Silicon + touch experience. **Gaps:** No DAW total recall/automation; no Windows or Linux kiosk mode; **no public user profile SDK** (all editors coded in-house); subscription fatigue for some users. |
| **Edisyn** *(`eclab/edisyn`, Sean Luke)* | Active, **Free / Open Source** (Java) | macOS, Win, Linux (**Standalone only**) | **~70+ synth families** incl. **full P2K + XL-7, MP-7, PX-7, PK-6** | **No VST/AU plugin.** Requires manual **IAC Driver / loopMIDI** virtual port routing | **Strengths:** Gold-standard OSS SysEx reference + **standout patch exploration** (morph, mutate, recombine, evolutionary hill-climbing). **Gaps:** No DAW recall; utilitarian Java Swing UI; Java runtime friction; single-dev hardware-acquisition bottleneck; **UI tightly coupled to SysEx Java classes**. |
| **Ctrlr / CtrlrX** *(`damiensellier/CtrlrX`)* | Active community fork of Roman Kubiak's CTRLR. **Free / Open Source** (JUCE + LuaJIT) | macOS, Win, Linux (**VST3, AU, AAX** + Standalone) | Scattered community P2K/Proteus panels (uneven upkeep) | Plugin formats exist, **but** panels open raw MIDI ports directly | **Strengths:** Updated fork w/ LuaJIT + improved IDE; proves cross-platform JUCE plugin demand. **Gaps:** Direct raw-port access triggers DAW conflicts; heavy Lua+UI coupling leads to panel bitrot; no Hub/MUX or 2nd-screen appliance model. |
| **JSynthLib** *(legacy OSS)* | **Archival / sparse commits** (`Xycl/JSynthLib` mirror). Free OSS (Java) | Cross-platform (**Standalone only**) | Legacy Java synth drivers | None (standalone manual routing) | Historical reference for universal Java librarian architecture; effectively superseded by Edisyn and modern tools. |
| **Emagic SoundDiver** *(discontinued)* | **Dead (32-bit era)**; incompatible with modern macOS/Windows | Legacy macOS / Win | Classic Proteus / P2K adaptations existed | Deep legacy Logic Environment integration | Cultural benchmark Logic Pro users still mourn on Reddit/Gearspace; defines the exact emotional/workflow slot Synth Modernizer can claim. |

**Segment Takeaway:** Even the best universal editors either lack DAW recall (*Patch Base 4*, *Edisyn*) or collapse under brittle raw-port plugins and high prices (*Midi Quest 13*, *CtrlrX*). None decouple profiles from UI code or run a dedicated priority-muxed Hub.

---

### 2.2 Commercial Per-Synth DAW Plugin Editors (Direct DAW-Recall Rivals)

| Product | Status & 2025/2026 Pricing | Platform / Format | E-MU P2K / XL-7 Support | Port & DAW Recall Architecture | Strengths & Documented User Complaints |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AURA Plugins** *(formerly Mystery Islands)* | Active. **\$39.95–\$49.95**/synth (flagships up to ~\$69.95); multi-product bundle discounts | macOS (Apple Silicon), Win (**VST, VST3, AU, AAX** + Standalone) | **None** (Virus TI/KC, Waldorf Q/Blofeld/Pulse 2, Korg MS2000, Supernova, JP-80x0, Nord 2) | Total Recall + 16-part multitimbral inside plugin; **requires disabling synth port in DAW prefs** (or `loopMIDI` + `MIDI-OX` on Windows) | **Strengths:** Polished plugin UX benchmark, strong multitimbral recall, built-in librarians/randomizers. **Gaps:** Floating window only; port conflicts/timeouts if DAW grabs MIDI first; dense UI / heavier CPU on some systems; **heavily exposed to DSP56300 emulation** (*OsTIrus*, *Vavra*, *JE8086*). |
| **SoundTower (PlugSE)** | Active. **\$69.95–\$79.95** standalone *or* PlugSE; **\$99.95–\$119.95** bundle | macOS, Win (**VST/AU** PlugSE + Standalone) | **None** (licensed Sequential/DSI, Moog, Waldorf editors) | Plugin recall/automation; requires closing MIDI monitors & strict NRPN/SysEx global setup before launch | **Strengths:** Often the only official/licensed editor for flagship analog/hybrid polysynths. **Complaints:** Polarizing forum reputation for dated UI, occasional stability glitches, and finicky MIDI/NRPN configuration. |
| **Sigabort (MIDISynth)** | Active. **£49–£59 (~\$59–\$70 USD)** per synth (occasional sales) | macOS, Win (**VST2, VST3, AU** + Standalone) | **None** (ASM Hydrasynth, Novation Peak/Summit) | DAW plugin automation/recall; port isolation required | **Strengths:** **Best-in-class visual UX** — puts huge mod matrices (16–32 slots), macro bars, wavetable/harmonic drawing, and Scala tuning on one screen. **Gaps:** Closed, single-synth apps; no audio pass-through (confuses beginners); no 2nd-screen kiosk model. |
| **Momo Müller** | Active. **~€6.90 (~\$7 USD)** per editor + Universal Synth Editor/Controller bridge | macOS (Intel/AS), Win (**VST2, VST3, AU** + Standalone) | **None** (huge catalog of Behringer, Roland Boutique, Elektron, Moog, Korg) | Direct MIDI CC/NRPN parameter automation + MIDI Learn bridge | **Strengths:** Unbeatable impulse-buy pricing; instant fix for tiny-screen modern gear; fast releases for new hardware. **Gaps:** Utilitarian skinned UIs; primarily a CC/NRPN bridge rather than a deep SysEx librarian, total-recall hub, or multi-synth standard. |
| **Elektron Overbridge** *(v2.26.10)* | Active. **Free** (bundled w/ Elektron hardware) | macOS 11+ (AS), Win 10/11 (**VST/AU/AAX** + multitrack USB audio) | N/A (Digitakt I/II, Digitone I/II, Syntakt, A4/AR, Heat, Tonverk) | **Local daemon architecture:** `Overbridge Engine` owns USB hardware and talks to thin DAW plugins via **local ports `46000+`** | **Critical Architectural Validation:** Proves the **Hub daemon ↔ thin plugin** model works at scale in Logic/Ableton/Reason! *(Only drawback: local port/firewall collisions on `46000+`, and locked strictly to modern USB-audio Elektron hardware.)* |

**Segment Takeaway:** Notice how **Elektron Overbridge** *independently validates* Synth Modernizer's core architectural choice (`synthmod-hub` daemon on `ws://127.0.0.1:48100` ↔ thin DAW Bridge plugins with zero raw hardware ports). Per-synth plugin vendors without a hub continue to generate steady support threads about port seizure and `loopMIDI`/preference hacks.

---

### 2.3 Dedicated Hardware Controllers & Vintage Synth Programmers (Hardware Rivals)

| Product | Status & 2025/2026 Pricing | Controls & Display | E-MU P2K / XL-7 Support | DAW Recall / Format | Strengths & Gaps |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Electra One Mk III** *(Mk II discontinued)* | **Pre-order: €599 excl. VAT** (*Mini: €359 excl. VAT*). Ships **Feb 2027** | Dual-core 1 GHz Renesas RA8D2 (dedicated MIDI core), 64 MB RAM, **8" 1280×800 touch (~5 ms)**, 12 push touch encoders, 6 buttons, USB Host (8 devs), 5-pin DIN, **Ethernet (RTP-MIDI, OSC, MIDI 2.0)**, <1 ms routing | Community JSON + Lua presets (partial P2K; requires custom Lua for packed 14-bit E-MU SysEx) | Standalone hardware router/controller; **no AU/VST3 DAW recall bridge** | **Closest philosophical rival!** Supports JSON v2/v3 + `main.lua`/`router.lua` (up to 432 controls, 1 MB JSON pool) and **AI-assisted Lua authoring**. **Gaps:** €599+VAT cost; 8" screen still requires paging vs 21–27" iMac; Lua couples logic & UI; no DAW project total recall. |
| **Melbourne Instruments Roto-Control** | Active (FW v2.0–v4.0 expanded DAWs). **\$379–\$420 street** *(Bitwig Ed. \$499)* | **8 motorized touch-sensitive haptic knobs** (dynamic detents/steps/end-stops), **9 IPS LCDs**, 16 RGB buttons, 2× USB-C, 5-pin DIN I/O/T | Generic CC/NRPN only (64 MIDI setups, 64 assignments/setup; **no SysEx editor**) | Native Mix/Plugin modes (Ableton, Bitwig, Logic, Cubase, FL, Max) + 16–64 step Motion Recorder | **Strengths:** Futuristic motorized snap & haptic feel; zero parameter jumping. **Gaps:** **Not** a SysEx patch editor/librarian/recall bridge; 8-knob paging. **Huge synergy:** Ideal tactile companion mapped to Synth Modernizer's 128 DAW automation slots! |
| **Retroaktiv** | Active (boutique). **\$339–\$1,399 per synth** *(MPG-8 \$339, PG-2 \$464, MPG-7/50 \$625–\$635, DW-8P \$659, PG-2K \$725, MPG-8X \$1,195, DSS-P \$1,249, MPG-7X \$1,399)* | Dedicated 1:1 hardware knobs/sliders/switches per Roland/Korg vintage synth | None (Roland JX/MKS/Juno, Korg DW/DSS-1 specialists) | Pure MIDI box; no DAW plugin/recall | Unbeatable 1:1 muscle memory and bonus patch generators/banks; **brutal \$600–\$1,400 × N linear cost scaling** and zero DAW project recall. |
| **Dtronics** | Active (NL, retail via Thomann/Perfect Circuit). **€299–€489+ / \$270–\$600+ per synth** *(DT-200 €299, DT-300 €339, DT-800 €369, DT-81Z ~€300, DT-1000 €489, DT-7 \$450–\$600+)* | Dedicated desktop programmer per synth | None (Roland JX/MKS/D-50, Yamaha TX81Z/DX7) | Pure MIDI box; no DAW plugin/recall | Well-distributed turnkey hardware feel; same **1-box-per-synth cost scaling** and zero total recall. |
| **Stereoping CE-1** | Active (small-batch, DE). **€190 DIY / €270 (~\$290–\$320) assembled**; **€15** faceplates | Compact pot/button matrix + swappable overlay faceplate & firmware per synth | None (Matrix-1000, Microwave, ESQ-1/SQ-80, Alpha Juno, MKS-80, TX81Z) | Pure 5-pin DIN MIDI box; no DAW plugin/recall | Clever swappable-overlay economics; still 1 synth at a time, tiny/no screen, no patch librarian, no DAW recall. |
| **KiwiTechnics** | Active (NZ; +~20% regional DDP fees). **\$99–\$400+** hardware upgrade boards | Internal CPU/firmware replacement PCBs + Patch Editor | None (Polysix, JX-3P/8P, Juno-106, MKS-50) | Hardware mod (adds modern MIDI/Sysex to vintage synths) | Complementary rather than rival — *improves* vintage synth MIDI reliability (intrusive hardware install). |
| **Novation SL MkIII** | Active. **\$599–\$799 new** (used ~\$330–\$400) | 49/61 keys, 5 tiny LCDs, 8 encoders, 8 faders, 8-track sequencer | Generic CC/NRPN templates only | DAW transport/control only; no SysEx recall | Great master keyboard/hub; poor deep patch-editing interface. |

**Segment Takeaway:** Hardware programmers validate how much musicians *hate* menu-diving (willing to spend \$300–\$1,400 **per synth** to escape a 2×16 LCD). That also proves why a **commercial v1 hardware appliance** from Synth Modernizer would get crushed on margins by *Electra One Mk III* and *Roto-Control* — whereas **\$0 BYO large-screen software** dominates on screen real estate, cost, and DAW recall.

---

### 2.4 BYO Screen / Tablet Control Surfaces & WebMIDI Browser Editors (Form-Factor Rivals)

| Product | Status & 2025/2026 Pricing | Platform / Transport | E-MU P2K / XL-7 Support | DAW Recall / Port Architecture | Strengths & Structural Gaps |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TouchOSC** *(hexler.net)* | Active ("Next Generation"). **\$9.99–\$19.99** mobile + **€18–€22.99 (~\$18–\$23)** desktop (one-time, separate licenses) | iOS, Android, macOS, Win, Linux (GPU editor + Lua scripting) | DIY templates only | Virtual MIDI / OSC bridge; **no DAW recall plugin** or Hub MUX | Ultra-affordable, smooth GPU rendering, zero subscriptions. **Gaps:** No declarative synth profile engine, no patch librarian DB, no `Q0–Q3` SysEx throttling, no DAW total recall. |
| **MIDI Designer Pro X (MDPx)** *(Confusion Studios)* | Active (late 2026 moved UI coloring out of paywall). Free core + **~\$124.99 lifetime** (sales ~\$84.99) or subs | **Apple-only** (iPad / Mac) | DIY layouts only | Direct CoreMIDI / virtual ports; **no DAW recall plugin** | Mature Apple touch builder w/ strong community layout sharing; expensive lifetime unlock vs BYO web UI; no Linux/Android/Windows or DAW recall. |
| **Lemur** *(MIDI Kinetics)* | Active (revived w/ lifetime option). **\$99.99 lifetime**, **\$99.99/yr**, or **\$12.99/mo** | iOS / Android + editor | DIY scripted templates only | OSC / MIDI; **no DAW recall plugin** | Legendary physics/touch widgets; legacy transition friction and high cost vs free web stack. |
| **Open Stage Control** | Active, **Free / Open Source** (donation-ware) | macOS, Win, Linux (Electron server + **browser client**) | DIY JS modules only | OSC / MIDI server; **no DAW recall plugin** or priority MUX | **Closest FOSS web-serving precedent.** Proves browser clients work great over LAN on old tablets! **Gaps:** Per-synth JS coding (no declarative profile standard), no librarian DB, no DIN `Q0–Q3` MUX, no AU/VST3 bridge. |
| **WebMIDI Browser Tools** *(`f0f7.net` / LASER Mammoth, `synth-explorer.com`, `knob.monster`, `MIDIWeb Hub`)* | Active community wave, mostly **Free** | Chromium browsers only (Chrome, Edge, Opera, Brave) via **W3C Web MIDI API** | `f0f7.net` (Virus, CZ, Blofeld, Prophet); `synth-explorer.com` (Prophet-6, OB-6, TEO-5); `knob.monster` / D-110 tools (DX7, Juno-106, M1, D-110) | Browser tab holds raw WebMIDI port directly; **no DAW recall** | Zero-install friction & strong proof of demand for web-native synth editors. **Critical structural weakness:** **WebMIDI is unsupported on iOS/iPadOS Safari**, locking out repurposed iPads! Also fights DAW MIDI ports and lacks `Q0–Q3` scheduling. |

**Segment Takeaway:** Synth Modernizer's decision in [SPEC.md](../SPEC.md) to **forbid client-side WebMIDI** and serve **`ES2017/ES2018` (`target: safari12`) + Canvas 2D/SVG** over RFC 6455 WebSockets gives it **every zero-install benefit of WebMIDI *plus* full compatibility with 10-year-old iPads on iOS 12–15 Safari** — a massive real-world advantage over `f0f7.net`, `synth-explorer.com`, and *Pistol Instruments*.

---

### 2.5 E-MU Proteus 2000 / XL-7 Specific Ecosystem (Anchor Hardware Rivals & Community Proof)

| Tool | Model & Pricing | Format / Stack | XL-7 / P2K Coverage | DAW Recall / MUX | Role in Synth Modernizer Strategy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Pistol Instruments** *(`pistolinstruments.com`)* | **Free** (no install/account) | Browser tab (**WebMIDI** — Chrome/Edge/Brave only) | Dedicated **P2K / XL-7** editor, Z-Plane filters, patch cords, built-in ROM preset tables | **None** | Best modern P2K web UX reference. **Cannot** run on iPad Safari, share ports cleanly with Logic/Reason, mirror the XL-7's 16 physical knobs/tracks, or recall DAW projects. |
| **Prodatum** *(`haxorhax/prodatum`, v2.1.2)* | **Free / Open Source** | Standalone desktop (C++ / FLTK) | Dedicated P2K ("PXK") family, 300+ arps, bulk import/export | **None** | Essential clean-room P2K SysEx/arp reference; dated UI and zero DAW integration. |
| **Proteusific** *(`adamjansch/Proteusific`)* | **Free / MIT** | macOS / iOS (SwiftUI, build in Xcode) | P2K family SysEx editor | **None** | Dev-only distribution (no prebuilt app store binary); Apple-only; no DAW recall. |
| **`haxloader` / `emu.tools`** *(`haxorhax`)* | **Free** community utilities | CLI / WebMIDI browser | Command Station **presets, arps, patterns, songs**, FW updates, custom flash ROMs (*Shock Treatment*) | **None** | **Strongest community signal:** Proves an active, skilled, passionate 2025/2026 E-MU P2K/Command Station community still investing in custom hardware ROMs and tools. |

---

### 2.6 Adjacent Infrastructure: Hardware MIDI Hubs, DAW-Native Tools & Open Metadata

These products are primarily **complementary infrastructure or partial substitutes** rather than direct full-stack rivals:

| Category / Tool | Pricing & Key Specs | What It Solves | What It Leaves Unsolved (Synth Modernizer's Layer) |
| :--- | :--- | :--- | :--- |
| **iConnectivity mioXL** | **~\$399.99** (MSRP \$499.99); 8×12 5-pin DIN, 10 USB Host ports, Ethernet RTP/Network MIDI, Auracle config | High-capacity physical routing & bulk SysEx pipe across large studio racks | No 2nd-screen GUI, no synth parameter profiles, no patch librarian DB, no DAW total-recall bridge. *(Plugs right underneath `synthmod-hub`!)* |
| **Conductive Labs MRCC** | **~\$399–\$449**; desktop DIN/TRS/USB routing matrix | Tactile hardware-first DAWless routing matrix w/ clean SysEx passthrough | Same — pure routing matrix, no editor/librarian/DAW recall. |
| **BomeBox / BomeBox 2** | **€225 / ~\$244** (v1); v2 projected late 2026/2027 (more RAM, 2× DIN I/O, 2× USB Host, USB-C); + *Bome MIDI-CI Initiator/Responder* tools | Deep on-the-fly MIDI/SysEx scripting (*MIDI Translator Pro* engine), Ethernet/Wi-Fi bridging | Requires manual translation rules; no ready-made visual faceplate, librarian, or AU/VST3 total-recall bridge. |
| **Blokas Midihub** | **€99** Mini (TRS) / **€165 (~\$149)** Classic (4×4 DIN) | Standalone algorithmic "pipe" MIDI processor/router (LFOs, arps, filters) | Not a deep patch editor, bulk-dump state manager, or DAW recall bridge. |
| **Ableton Max for Live (M4L)** | Included w/ Live Suite (third-party devices free–\$40+) | Strong project recall & SysEx/CC editors *inside* Ableton Live | Locked exclusively to Ableton Live (no Logic/Reason), no standalone always-on 2nd-screen kiosk, no cross-DAW open profile standard. |
| **Logic External Instrument / Cubase MIDI Device Manager / Bitwig HW Instrument** | Built into DAWs | Audio/MIDI routing, PDC, basic patch names/bank selects | No deep SysEx patch editors, no graphic envelopes/Z-Plane filters, no live 2nd-screen faceplate, brittle custom Environment/XML hacking. |
| **`pencilresearch/midi` (`midi.guide`)** | **Free / Open Source** (GitHub CSV/JSON API) | Crowdsourced **MIDI CC, NRPN, and drum-note charts** for hundreds of synths (powers Hapax, OXI One, Deluge) | **Missing:** SysEx framing, checksums, addressing strategies, dump state machines, semantic UI blocks, and `golden_tests[]`. **Great seed source** for Synth Modernizer `fast_path_cc`/`fast_path_nrpn` fields! |
| **MIDI-CI Property Exchange (`M2-103-UM`)** | Open MMA standard; OS UMP/PE ready (macOS, Linux kernel, Win11 MIDI Services, JUCE 8) | Auto-discovery of parameter names/banks via JSON for *new* MIDI 2.0 gear | **Turnkey DAW-native PE recall for vintage DIN synths does not exist in 2026.** Still needs a Hub-terminated virtual PE gateway (`synthmod-hub` Phase 3). |

---

### 2.7 Indirect Substitutes: Cycle-Accurate Emulation Threat Landscape

Software emulation is the single largest **strategic substitution risk** for hardware editors — but it impacts different vintage architectures *very unevenly*.

- **The Usual Suspects / DSP56300 (`gearmulator`)** — Free open-source, instruction-level chip emulators running user-supplied original firmware ROMs (VST3, AU, CLAP, LV2):
  - **Osirus** (Access Virus A/B/C), **OsTIrus** (Access Virus TI / Snow), **Vavra** (Waldorf microQ), **Xenia** (Waldorf Microwave II/XT), **Nodal Red 2x** (Clavia Nord Lead 2X / Rack 2X), **JE8086** *(Roland JP-8000/8080 — critically expanding beyond Motorola DSP56300 into Hitachi/Toshiba MCUs!)*, plus *Jade* (Roland JD-990) and *88EmuPlayer* (Sound Canvas/MT-32).
- **Official Commercial Softsynths:** Roland Cloud (JV-1080, D-50, JD-800), Korg Collection (Wavestation, M1, Triton), Arturia V Collection, Yamaha MONTAGE M ESP.

#### Emulation-Resistance & Profile Priority Matrix

| Hardware Target Class | Representative Synths | Emulation Risk (2026) | Priority for Synth Modernizer Profiles | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **Custom-ASIC ROMplers & Grooveboxes** | **E-MU XL-7 / MP-7 / PX-7 / Proteus 2000**, Morpheus, UltraProteus | **Low** | **Tier 1 (Anchor)** | Proprietary E-MU G-chip/ASIC + physical Command Station workflow (16 tracks, 16 knobs, Z-Plane filters, custom ROMs like *Shock Treatment*); no bit-exact softsynth substitute. |
| **Analog & Hybrid Rack/Desktop Synths** | **Oberheim Matrix-1000**, Roland **MKS-50/70/80**, Waldorf **Microwave I**, Ensoniq **ESQ-M** | **Low** | **Tier 1–2 (Core Expansion)** | Real analog filters/VCOs/VCAs and tiny/no front-panel UIs — highest pain-to-reward ratio for a dedicated modern screen + DAW recall. |
| **Complex Classic FM & Exotic Digital** | Yamaha **TX81Z / TG77 / FS1R** | **Low–Medium** | **Tier 2** | Deep operator/formant menu-diving nightmares; hardware DAC/conversion character & physical racks remain prized despite DX7 softsynth clones. |
| **Officially Emulated ROMplers** | Roland **JV-1080 / XV-5080**, Korg **M1R / Triton Rack** | **Medium** | **Tier 2 (Validation)** | Great Profile #2 engineering target (checksummed 4-byte Roland addressing proves engine generality!), even though Roland Cloud reduces pure software-substitution urgency. |
| **DSP56300 / MCU-Emulated VA Synths** | Access **Virus A/B/C/TI**, Waldorf **microQ / Microwave II**, **Nord Lead 2X**, **JP-8000/8080** | **High** | **Tier 3 (Low Priority)** | Free bit-exact VST3/AU/CLAP emulators (*OsTIrus*, *Vavra*, *Xenia*, *Nodal Red 2x*, *JE8086*) actively cannibalize editor demand — directly threatening *AURA Plugins*' core catalog. |

---

## 3. Feature-by-Feature Capability Matrix (Top 10 Benchmarks)

| Capability | **Synth Modernizer** *(Target)* | **Midi Quest 13 Pro** | **Patch Base 4** | **Edisyn** | **CtrlrX** | **AURA Plugins** | **Electra One Mk III** | **Roto-Control** | **Pistol Instr.** | **Open Stage Ctrl** | **Overbridge** *(Ref.)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Single-Owner MIDI Hub + Priority MUX (`Q0–Q3`)** | **Yes** | No (locks) | No | No | No | No | Hardware router (no DAW mux) | No | No | No | Yes (USB proprietary) |
| **Zero-Port DAW Recall Bridge (AU/VST3/CLAP)** | **Yes** | Partial (buggy) | **No** | **No** | Partial (raw port) | Yes (port setup) | **No** | No (CC only) | **No** | **No** | Yes (Elektron only) |
| **BYO Large 2nd Screen (Kiosk / Laptop)** | **Yes** | No (floating) | iPad / Mac | Window only | Floating | Floating | Fixed 8" HW | 9 tiny LCDs | Browser tab | **Yes** | No (floating) |
| **Works on Old iPad Safari (No WebMIDI)** | **Yes** (WS) | No | iPadOS 15+ app | No | No | No | N/A | N/A | **No** (WebMIDI) | **Yes** (WS) | No |
| **Decoupled Declarative Profile + Golden Tests** | **Yes** (YAML) | No (proprietary) | No (closed) | No (Java) | No (Lua+UI) | No (closed) | Partial (JSON+Lua) | No | No (closed) | No (JS) | No |
| **Open Source / Permissive License** | **Yes** (CC0/MIT/Apache) | No | No | Yes (Apache 2) | Yes (GPL) | No | Partial (Lua/JSON) | No | No | Yes (GPL3) | No |
| **E-MU XL-7 / P2K Deep Support** | **Yes (Anchor)** | Partial (P2K) | Yes (P2K; no XL-7 seq) | **Yes (Full)** | Scattered | **No** | Partial (Lua) | Generic CC | **Yes (P2K/XL-7)** | DIY | N/A |
| **Patch Exploration (Morph / Mutate / Breed)** | *Recommended* | Partial | Randomize | **Best-in-class** | DIY Lua | Randomize | Lua DIY | No | No | DIY | No |
| **Cost to User (Base + Multi-Synth)** | **\$0** (BYO screen) | **\$249–\$479** | **\$50 + \$25/ea** or ~\$80/yr | **\$0** | **\$0** | **\$40–\$70/ea** | **€599** + VAT | **\$379–\$420** | **\$0** | **\$0** | **\$0** (w/ HW) |

---

## 4. Profile & Extension Format Comparison

| Format | Language / Model | UI Coupling | Sandbox / Safety | Automated Byte Verification | AI-Authorability | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`synthmod.profile/v0.1`** | Declarative **YAML** + CSV + pure built-in codecs | **Zero** (`semantic_blocks` only) | **Complete** (no arbitrary code) | **Built-in `golden_tests[]`** | **Highest** (structured schema + byte-exact CI check) | **Best foundation for community scale** |
| **Electra One (v2/v3)** | JSON layout + `main.lua` / `router.lua` | Coupled (screen grid + Lua) | Embedded Lua VM (1 MB pool) | Manual on hardware | Good (officially promoted w/ Claude/Codex!) | Strong inspiration for AI-assisted authoring workflow |
| **CtrlrX Panels** | XML UI + embedded LuaJIT | Tightly coupled | Un-sandboxed / host runtime | None | Low–Medium (verbose, brittle callbacks) | Primary cause of historical panel bitrot |
| **Edisyn Drivers** | Java subclasses + Swing | Tightly coupled | JVM code | Ad-hoc manual testing | Low–Medium (requires compiling Java) | High code quality, high contributor friction |
| **Patch Base** | Proprietary (Coffeeshopped) | Closed | Vendor-only | Internal | None (no public SDK) | Polished, zero community leverage |
| **`pencilresearch/midi`** | CSV / JSON (`midi.guide`) | Zero | Pure data | Schema validation | Very High | **Incomplete** (CC/NRPN only; zero SysEx/dumps) — use as seed importer |
| **MIDI-CI PE (`M2-103-UM`)** | Runtime JSON over UMP | Zero | Protocol-level | Conformance suites | N/A (runtime protocol) | Emit as additive **Hub gateway** in Phase 3 |

> **Why AI-Authorability Matters in 2026:** Electra One Mk III already highlights AI-assisted Lua scripting as a major feature for building presets from plain-language prompts. Because **`synthmod.profile/v0.1`** is **pure declarative YAML + deterministic `golden_tests[]`**, a contributor (or coding agent) can translate a vintage PDF MIDI implementation chart into a verified profile **without writing a single line of imperative Lua/Java/C++ or risking host crashes**.

---

## 5. User Pain-Point Synthesis (Voice of the Studio Musician)

Across Reddit (`r/synthesizers`, `r/WeAreTheMusicMakers`), Gearspace, VI-Control, and Elektronauts, six complaints dominate every hardware-editor discussion — and every single one maps directly to a locked-in Synth Modernizer design decision:

| # | Recurring Community Complaint | Affected Competitors | How Synth Modernizer Neutralizes It |
| :-: | :--- | :--- | :--- |
| **1** | **"My DAW grabbed the MIDI port / timeouts / loopMIDI hell"** | AURA, SoundTower, Midi Quest, Edisyn, Patch Base, WebMIDI | **`synthmod-hub` is the sole permanent owner** of the DIN port and exposes a **`"SynthMod XL-7"`** virtual CoreMIDI/ALSA port (disable raw physical port in DAW prefs; Windows uses `loopMIDI`/`winmidi2`). DAW Bridge plugins hold **zero raw MIDI ports**. |
| **2** | **"Plugin crashes my DAW or chokes clock during SysEx dumps"** | Midi Quest 13 Pro, CtrlrX, naive WebMIDI tools | **`Q0–Q3` Priority MUX** (`K=1` / 20% wire cap playing, `Q3` dumps paused during playback) + **strict lock-free RT `process()` (`rtrb`) & process isolation** (a Hub restart never glitches or crashes Logic/Reason). |
| **3** | **"Floating windows clutter my DAW, or tiny HW screens make me page forever"** | Midi Quest, AURA, Sigabort, Electra One (8"), Roto-Control (8 knobs) | **\$0 BYO large 2nd screen** (`synthmod.ui/v0.1` on 21–27" iMac kiosk, spare laptop, or tablet) always visible outside the DAW arrangement. |
| **4** | **"Too expensive per synth (\$400–\$1,400) or steep \$479 universal paywall"** | Retroaktiv, Dtronics, Electra One, Midi Quest Pro, Patch Base subs | **100% open-source** (`CC0-1.0` spec, `MIT/Apache-2.0` code) running on idle hardware users already own. |
| **5** | **"Won't run on my old iPad because Safari blocks WebMIDI"** | Pistol Instruments, `f0f7.net`, `synth-explorer.com`, `knob.monster` | **Zero client-side WebMIDI** — **`ES2017/ES2018` (`target: safari12`) + Canvas 2D/SVG** over **RFC 6455 WebSockets** works natively on iOS 12–15 Safari. |
| **6** | **"Single-dev abandonware / bus-factor anxiety / closed bitrot"** | SoundDiver (dead), Midi Quest (small team), Edisyn (1 dev), Ctrlr panels | **Open `CC0-1.0` spec**, decoupled YAML profiles independent of UI frameworks, automated `golden_tests[]`, permissive Rust stack. |

---

## 6. Actionable Strategic Recommendations & Feature Takeaways

### A. Adopt / "Steal" the Best Proven Ideas from Competitors
1. **From *Edisyn* — Profile-Agnostic Patch Exploration:** Add **Morph, Mutate, Recombine, and Hill-Climb** directly inside `synthmod-hub` / Default Auto-UI. Because every parameter in `synthmod.profile/v0.1` already declares normalized bounds (`range`) and `value_type`, patch breeding works **automatically for every synth profile** with zero extra profile code.
2. **From *Sigabort* — First-Class Visual Mod-Matrix & Curve Polish:** Prioritize clean single-screen visualization for `mod_matrix` (XL-7's 24 PatchCords), `filter` (Z-Plane response), and `envelope_dahdsr` inside the **Phase 2 Universal UI / XL-7 faceplate** — that is what separates beloved modern editors from "spreadsheet" UIs.
3. **From *Electra One Mk III* — AI-Assisted Profile Authoring Kit:** Publish a concise prompt/reference template + `synthmod profile test` golden-vector CLI harness so community members can draft new YAML profiles from vintage MIDI manuals using AI agents safely and validate them byte-for-byte before opening a PR.
4. **From *`pencilresearch/midi` (`midi.guide`)* — Seed CC/NRPN Importer:** In Phase 3, build a tiny CLI importer that converts `midi.guide` CSV/JSON files into draft `synthmod.profile/v0.1` skeletons (populating `fast_path_cc`, `fast_path_nrpn`, and semantic labels) — cutting profile creation time dramatically while adding SysEx codecs and golden tests on top.
5. **From *Elektron Overbridge* — Frame the Architecture in Familiar Terms:** Explain `synthmod-hub` (`ws://127.0.0.1:48100`) to musicians as **"an open-source Overbridge Engine for vintage 5-pin DIN synths"** — producers instantly grasp why it eliminates port conflicts without needing a systems engineering lecture.

### B. Position as Complementary (Not Adversarial) to Adjacent Gear
- Explicitly document plug-and-play compatibility with **`iConnectivity mioXL`**, **`Conductive Labs MRCC`**, **`Blokas Midihub`**, and **`BomeBox`** as upstream/downstream MIDI routers sitting cleanly behind `synthmod-hub`.
- Explicitly document pairing **`Melbourne Instruments Roto-Control`** with Synth Modernizer's **128 static DAW automation slots** (32 canonical synth macros + 96 `User Macro 1..96` slots — safe across reloads, mapped in the Hub UI and optionally aliased via Logic Smart Controls / Reason Combinator rotaries) — motorized haptic knobs + a 27" dedicated iMac faceplate + total DAW recall delivers a studio workflow superior to any standalone €600+ box.

### C. Go-To-Market & Community Sequencing
1. **Wave 1 (Variant A Wedge — `M0.5` Smoke + Hub First, Then Decoupled `M1B` / `M2`):** Run **`M0.5`** (Day 2–3 dummy AUv2/VST3 `auval` + Logic/Reason smoke spike), then ship **`M1A`** (4-crate workspace, `"SynthMod XL-7"` virtual port w/ `soft_thru: "auto"` & E-MU SysEx strip, XL-7 profile w/ arithmetic-sum `emu_ones_comp_7f_skip` & `layer_context`, zero-Node plain `ES2017` Shell). Post-1A, **`M1B`** (zero-port AUv2/VST3/CLAP Bridge using `rtrb` + 1 `std::thread` sync `tungstenite` — zero `tokio`, `slot_leases` Tier 2B `~27.5 s` cold @ `150 ms` pause w/ ROM-ID-preserving `0A 01` unlock footer) ships first by default, while **`M2`** (7-primitive Wireframe Stage + `"XL-7 4×4 Twin"`) is a 100% independent `:48100` client (*"Zero-cost dedicated 2nd screen for your XL-7 + no WebMIDI lockout on old iPads"*).
2. **Wave 2 (Emulation-Resistant Classics):** Follow Profile #2 (Roland **JV-1080**, proving 4-byte checksummed addressing) with high-pain, emulation-resistant hardware: **Oberheim Matrix-1000** (1-way legacy validation), **Roland MKS-50/70**, **Yamaha TX81Z/TG77**, **Ensoniq ESQ-M**, and **Waldorf Microwave I**.
3. **Avoid Competing Head-On in Saturated Emulation Lanes:** Deprioritize DSP56300 virtual-analog synths (Virus, microQ, Nord 2X, JP-8080) for official core profiles — let community PRs cover them while core effort stays focused on durable hardware.
