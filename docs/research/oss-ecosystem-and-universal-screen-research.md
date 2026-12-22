# Synth Modernizer — Universal Synth Screen, GitHub OSS Audit & Distribution Strategy

> **Date:** December 2026 | **Status:** Verified Swarm Research + Licensing & Distribution Analysis  
> **Companion Docs:** [PLAN.md](../PLAN.md) · [SPEC.md](../SPEC.md) · [competitor-research.md](competitor-research.md) · [synth-modernizer-research-and-architecture.md](synth-modernizer-research-and-architecture.md)  
> **Scope Note:** Part 1 validates the "universal screen for any synth" niche. Part 2 maps reusable GitHub/OSS building blocks (the 80/20 split) and flags license/compatibility landmines. Part 3 preserves a **deferred future reference concept** for a razor-thin 2-screen UI (UI design is intentionally parked while focusing on core). Part 4 documents the optional **OSS + paid convenience distribution** analysis.

---

## Part 1 — Universal Synth Screen Market Validation ("Is There a Screen for Any Synth?")

### 1.1 Direct Verdict

**Yes — a razor-thin, BYO-screen universal interface for arbitrary hardware synths is a genuine unoccupied corner of the market**, with an important reality check on *why* it stayed empty:

- **Commercial hardware/SaaS margin traps killed prior attempts.** Custom high-res screen hardware retails at €599–€990+ and still struggles on volume (*Sensel Morph* pivoted away, *Joué Music* went defunct, *Faderfox EC4* discontinued). Corporate universal software (*Emagic SoundDiver*, *Novation Automap*, *Akai VIP*, *NI Kore*) died under plugin-wrapping maintenance or closed-ecosystem economics.
- **That makes it a weak VC/hardware play and an ideal \$0-BOM open-source BYO-screen platform**, where declarative YAML profiles + golden SysEx tests flip the maintenance economics.

### 1.2 The 5 Root Reasons Previous Attempts Stalled

1. **Per-synth layout sprawl vs. rigid generic grids:** Hand-coding pixel UIs for 100+ synths demands full-time commercial paywalls (*Patch Base 4*, *Midi Quest*) or rots (*Ctrlr*, *TouchOSC*, *MDPx*). Forcing every synth onto a generic numbered grid (*Electra One*, *BCR32*, *Kontrol Mk3*) hides envelopes, filter curves, and mod matrices.
2. **SysEx & bulk-dump complexity:** Incompatible checksums, nibble packing, multi-bank dumps, and fragile **31.25 kbps** DIN bandwidth explain why *Electra One* has no native universal Patch Finder, *MDPx* caps SysEx at 4 bytes, and *TouchOSC*/*Open Stage Control* choke on bulk bank dumps.
3. **Hardware BOM & niche unit economics:** Dedicated screen + encoder boxes cost **€599–€990+** retail.
4. **iPad Safari WebMIDI lockout & OS fragmentation:** The 2024–2026 wave of browser editors (`f0f7.net`, *Pistol Instruments*, `synth-explorer.com`) relies on W3C WebMIDI — **which Apple Safari refuses to ship on iPadOS/iOS**, locking out millions of idle iPads. Native alternatives splinter into Apple-only (*Patch Base*, *MDPx*) or desktop-only (*Virtual Electra One*, *Edisyn*, *KnobKraft Orm*).
5. **MIDI port contention & missing DAW total recall:** Standalone screen controllers fight DAWs for exclusive MIDI ports and leave projects unable to restore hardware patches automatically.

### 1.3 Prior-Art Landscape Summary (DIY, Tablet/Web & Dynamic-Screen Hardware)

| Segment | Project / Product | Key Capability & Stack | Why It Leaves This Niche Open |
| :--- | :--- | :--- | :--- |
| **DIY / Pi / MCU** | **OpenDeck** *(Shantea Controls)* | STM32/AVR + Zephyr RTOS DIY MIDI controller FW; LCD/OLED/Nextion | Built for physical DIY pots sending CCs; no SysEx profile engine or Patch Finder. |
| **DIY / Pi / MCU** | **MIDIbox NG** *(uCapps)* | STM32F4/LPC17 MIOS32, `.NGC` scripts, multi-OLED/GLCD, SysEx | Requires soldering custom HW + complex `.NGC` scripts per rig; not BYO-screen. |
| **DIY / Pi / MCU** | **Zynthian** | Pi 3/4/5 + HAT + touchscreen + 4 encoders (Debian) | Softsynth/FX appliance first; external MIDI is secondary (CC + raw `.syx` sender). |
| **DIY / Pi / MCU** | **Monome Norns** | Pi + 128×64 OLED + 3 encoders (Lua + SuperCollider) | Tiny screen; bespoke Lua script per external synth; no universal librarian. |
| **DIY / Pi / MCU** | **Patchbox OS** *(Blokas)* | Real-time Pi Linux base OS (JACK, Pisound, Pd) | OS infrastructure only *(could host `synthmod-agent` or kiosk browser)*. |
| **DIY / Pi / MCU** | **Dirtywave M8 Headless** (`m8c` / `m8.run`) | Teensy 4.1 engine mirrored to any cheap BYO screen/browser | **Single-synth only** — validates headless HW → BYO screen UX brilliantly. |
| **DIY / Pi / MCU** | **ESP32 CYD / Teensy TFTs / Pi Bridges** (`SequencerPi`, `FB01-CC2Sysex`, `mt32-pi`) | 2.8–3.5" TFTs, Node/Python/PyQt one-off tools | Fragmented single-synth hacks or softsynth modules; no universal Composer + Finder. |
| **Tablet / Web** | **Patch Base 4** *(Coffeeshopped)* | macOS / iPadOS; \$49.99 + \$24.99/ea or ~\$79.99/yr; 107+ synths | Apple-only, closed vendor-coded catalog, no DAW recall, fights raw MIDI ports. |
| **Tablet / Web** | **Open Stage Control** *(GPL-3.0)* | Electron server → any LAN browser (zero WebMIDI!) | Blank DIY JS canvas; chokes on SysEx bulk dumps; no profiles/Finder/DAW recall. |
| **Tablet / Web** | **TouchOSC / MDPx / Lemur** | \$10–\$23 (`TouchOSC`), ~\$124.99 (`MDPx`), \$99.99 (`Lemur`) | DIY surface builders; limited native SysEx (MDPx 4-byte cap); no Patch Finder/recall. |
| **Tablet / Web** | **WebMIDI Tools** (`f0f7.net`, *Pistol*, `synth-explorer.com`, `knob.monster`) | Free Chromium WebMIDI editors | Blocked on **iOS/iPadOS Safari**; raw-port contention; siloed per site; no DAW recall. |
| **Tablet / Web** | **KnobKraft Orm** *(`AGPL-3.0`)* | Cross-platform Python + JUCE SysEx Patch Librarian | **Closest OSS "Finder" half** (tagging/search/diff); desktop utility only, no live Composer or web/kiosk UI. |
| **HW Surface** | **Electra One Mk II/III + Virtual Suite** | 8" 1280×800 touch + 12 encoders (**€599+VAT**, ships Feb 2027); Mini €359; Virtual €49 (Win/Mac) | No universal Patch Finder (Snapshots only); fixed 12-encoder paging; Lua couples UI/protocol; no iPad/Pi kiosk or DAW recall. |
| **HW Surface** | **Velours Devices KARL** | HD display directly under 24 magnetic encoders + 44 keys (**~€990+VAT**) | CC/NRPN/OSC/DMX focused; no SysEx dump engine or Patch Finder; ~€990+ BOM. |
| **HW Surface** | **MP MIDI Controller** *(Model 1A / 1A+ / 2A)* | **15.6" 1080p** IPS touchscreen + 32 encoders (**€650+ / \$700–\$900+**) *(21.5" was 2020 prototype only)* | **VST3/AU/AAX softsynth plugins only** (`MP Host` wrapper); zero hardware DIN/SysEx support. |
| **HW Surface** | **Melbourne Roto-Control** | 8 motorized haptic knobs + 9 LCDs + DIN MIDI (**\$379–\$420**; Bitwig Ed. \$499) | CC/NRPN only (no SysEx editor/Finder). *Great tactile companion to Synth Modernizer!* |
| **HW Surface** | **NI Kontrol Mk3 / NKS** | High-res screen + 8 encoders (**\$749–\$1,299**) | NKS auto-map & browser work for **plugins only**; external HW gets static CC templates. |
| **HW Surface** | **Korg Keystage** | 8 parameter OLEDs via MIDI-CI PE (**\$599–\$699**) | Works on new MIDI 2.0 PE gear only; vintage DIN synths stay dark without a Hub. |
| **HW Surface** | **Ableton Push 3 / Move** | Push 3 (\$999–\$1,999), Move (\$449) | Locked to Ableton Live; no universal SysEx librarian/editor or BYO screen. |
| **HW Surface** | **Hapax / Deluge / MPC / BCR32 / Stereoping** | Sequencers (\$699–\$2,299); **BCR32** (pre-orders Aug 2026, shipping late 2026, `AGPL-3.0` OSS FW Oct 2026); **Stereoping** (€190–€270) | Named CC/PC sequencing or 1-synth/no-screen control; zero visual Patch Finder/DAW recall. |

### 1.4 Top 5 Closest "Universal Screen" Comparables

1. **Electra One Mk III + Virtual Suite** (€599+VAT HW / €49 Win/Mac) — closest bidirectional SysEx universal screen controller, *missing* universal Patch Finder, large-screen layout cards, iPad/Pi kiosk, and DAW recall.
2. **Patch Base 4** (\$49.99 + \$24.99/ea or ~\$79.99/yr) — closest Composer + Patch Browser tablet UX, *missing* cross-platform kiosk support, open profile SDK, DAW recall, and zero-port arbitration.
3. **Open Stage Control** (`GPL-3.0`) — closest FOSS LAN browser-kiosk transport (zero WebMIDI, works on old iPads), *missing* declarative synth profiles, bulk-dump scheduling, Patch Finder DB, and DAW recall.
4. **Velours Devices KARL** (~€990+VAT) — closest dynamic per-knob hardware faceplate, *missing* SysEx patch engine, Patch Finder, and \$0 BYO-screen economics.
5. **MP MIDI Controller** (15.6" 1080p, \$700–\$900+) — closest large-screen faceplate form factor, *missing* all native 5-pin DIN hardware synth / SysEx support.

*Honorable single-half cousins:* **Dirtywave M8 Headless** (headless engine → cheap BYO screen UX) and **KnobKraft Orm** (`AGPL-3.0` cross-synth Patch Finder/librarian).

### 1.5 Ergonomic Guardrail ("Glass vs. Knobs")

Dragging glass knobs does **not** replace physical pots during live performance. Position a universal screen honestly as an **always-on visual faceplate + universal Patch Finder/Settings brain** that reflects the synth's *own* physical knobs in real time (e.g., XL-7's 16 knobs) or pairs effortlessly with an affordable physical CC box (*Melbourne Roto-Control*, *Behringer BCR32*, *Intech Grid*).

---

## Part 2 — GitHub & Open-Source Ecosystem Audit (80/20 Reuse vs. Build)

Target permissive license envelope: **Specs/Schemas `CC0-1.0`** · **Hub & Agent (Rust) `MIT OR Apache-2.0`** · **DAW Bridge (Rust) `ISC / MIT / Apache-2.0`** · **Web UI `MIT OR Apache-2.0`** (zero client WebMIDI).

### 2.1 Five Critical License & Compatibility Landmines Caught

| # | Landmine | Impact | Mitigation |
| :---: | :--- | :--- | :--- |
| **1** | **`rtpmidi` crate is `GPL-3.0-or-later`** | Linking it violates `MIT OR Apache-2.0` and blocks permissive commercial/App Store builds. | Use **`Zetaohm/zetaohm-midi`** (`zmidi-net` + `zmidi-ump`, **`MIT`**) for Network MIDI 2.0 (`M2-124-UM` UDP). Write clean-room ~500 LOC `tokio` UDP only if RFC 6295 fallback is ever needed. |
| **2** | **`nih-plug` legacy `vst3-sys` + maintenance mode + AUv2 `RestoreState`** | Direct VST3 export via old `vst3-sys` carried GPLv3 risk. *(Steinberg relicensed **VST3 SDK v3.8.0 under MIT on Oct 20, 2025**.)* `nih-plug` is now in **maintenance mode**; upstream `free-audio/clap-wrapper` `v0.18.0` `RestoreState()` does not call `setupParameters()` itself (Issue #490 nuance). | Export **CLAP-only** from `nih-plug` (`ISC`, **`default-features = false`**, pinned `de42101`; backups: **`nice-plug`** / **`prokopyl/clack`** `MIT OR Apache-2.0`) and wrap to **VST3 + AUv2** via **`blepfx/clap-wrapper-rs` `0.18.0` (`MIT OR Apache-2.0`, embeds SDKs, max 4 AUv2/binary)** emitting **`Task::RescanParamValues`** on state load *(fallback: `CLAP_WRAPPER_CPP_DIR` patch or direct CMake)*. Use **plain sync `tungstenite` on 1 `std::thread`** (zero `tokio` in plugin!) and explicit `Info.auv2.plist` `sandboxSafe = true` + `network.client = true` + `~/.synthmod/hub.token` read exception. Enforce **`cargo-deny`** from Day 1. |
| **3** | **`pencilresearch/midi` (`midi.guide`) is `CC-BY-SA-4.0`** | ShareAlike prevents copying `midi.guide` CSVs directly into `CC0-1.0` / `MIT OR Apache-2.0` official profiles. | Bootstrap official clean-room profiles from **`CC0-1.0`** sources (`endlesscoil/hapax-instruments`; *note: `roomi-fields/open-synth-descriptors` confirmed HTTP 404 / removed*) and manuals; ship an optional **user-run local CLI importer** (`synthmod import midi-guide`). |
| **4** | **Strong-copyleft, unlicensed & closed editors** | `open-stage-control` (Framagit, `GPL-3.0`), `KnobKraft-orm` (`AGPL-3.0`), `prodatum` (`GPL-3.0`), `JSynthLib` (`GPL-2.0`), `synth-is` (`AGPL-3.0`), `NexusUI2` fork (`AGPL-3.0`), `CtrlrX` (JUCE copyleft/commercial drag), `haxloader` (**no license = All Rights Reserved**), `sicmind/sysx` (**no license = All Rights Reserved**), `f0f7.net` (**closed**). | **Strict clean-room boundary:** UX/architecture reference only — **do not copy code or lookup tables**. *(Apache-2.0 `eclab/edisyn` and MIT `adamjansch/Proteusific` are legally compatible for algorithm/workflow inspiration; anchor P2K byte maps to the official E-MU SysEx Spec v2.2.)* |
| **5** | **iOS 12 Safari breaks ES2020 & Svelte 5** | iOS 12.5 Safari lacks `?.`/`??` (Safari 13.4+), `PointerEvent` (13.0+), `ResizeObserver` (13.4+), Flexbox `gap` (14.5+), CSS `:where()` (14.0+), `#private` class fields, and ES2019 runtime APIs (`Object.fromEntries`). **Svelte 5 requires Safari 15.2+.** | Author in TypeScript and compile **`Preact v10` (`MIT`)** or **Vanilla TS + Canvas 2D/SVG** to **`ES2017/ES2018` + `target: safari12`** with Touch+Mouse fallback (avoiding unpolyfilled ES2019+ runtime APIs). |

### 2.2 Verified Reusable Repos & Crates Inventory

#### Rust Hub, Agent & DAW Bridge Crates

| Need | Repo / Crate | License | Role |
| :--- | :--- | :---: | :--- |
| Cross-platform MIDI I/O | `Boddlnagg/midir` (`v0.11.2`) | `MIT` | CoreMIDI / ALSA / JACK virtual ports (`#[cfg(unix)]`). **No WinMM `create_virtual`** — Windows needs `loopMIDI` or Windows MIDI Services (`winmidi2`, Win11 25H2+). |
| Zero-copy SMF / `.syx` | `kovaxis/midly` | `Unlicense` | `no_std` MIDI byte parsing |
| Zero-alloc RT MIDI 1.0 | `RustAudio/wmidi` | `MIT` | `Q0` Clock / `Q1` Notes hot path |
| Wait-free RT ring buffer | `rtrb` (`v0.4.1`) | `MIT OR Apache-2.0` | Mandatory lock-free SPSC bridge between RT `process()` & WS worker thread |
| Network MIDI 2.0 (`M2-124-UM`) | `Zetaohm/zetaohm-midi` (`zmidi-net`, `zmidi-ump`) | `MIT` | Pure-Rust sans-IO UDP transport (`0.1.0-alpha.1` — **alpha maturity**, Phase 3 Topology B) |
| MIDI 2.0 UMP types | `midi2-dev/bl-midi2-rs` (`midi2`) | `MIT OR Apache-2.0` | Strongly typed UMP builders/parsers (MIDI 2.0 v1.1 revision, `#![no_std]`) |
| mDNS / Bonjour | `mdns-sd` (`v0.23.0`) | `MIT OR Apache-2.0` | `_synthmod._tcp.local` (`v=0.1`), pure Rust, no async runtime |
| HTTP + WebSocket server | `tokio-rs/axum` + `snapview/tokio-tungstenite` | `MIT` | REST `/v1/*`, static UIs, RFC 6455 WS `:48100` |
| Librarian DB + FTS5 | `rusqlite/rusqlite` (`bundled`, `fts5`) | `MIT` | Zero-dependency full-text patch search |
| YAML profile parser | `yaml_serde` (`yaml/yaml-serde`) *(alt: `serde-saphyr`)* | `MIT OR Apache-2.0` | Active official fork of archived `serde_yaml` (`unsafe-libyaml`). *Pure-Rust `#![forbid(unsafe_code)]` alt: `serde-saphyr`.* **Ban `serde_yaml` & deprecated `serde_yml` (`RUSTSEC-2025-0068`) via `cargo-deny`.** |
| DAW Bridge plugin | `robbert-vdh/nih-plug` (**CLAP-only**, *maintenance mode*) | `ISC` | Git dep (exclude GPLv3 `vst3-sys`). Active backups: `nice-plug` fork / `prokopyl/clack` (`MIT OR Apache-2.0`). |
| CLAP → VST3 / AUv2 | `blepfx/clap-wrapper-rs` (`0.18.0`) / `free-audio/clap-wrapper` (`c3a2531`) | `MIT OR Apache-2.0` / `MIT` | `0.18.0` embeds MIT VST3 SDK 3.8.0+ & Apache-2.0 `AudioUnitSDK 1.1.0` via `cc` (**max 4 AUv2/binary**; `edition = "2024"`, `resolver = "3"`; emit `Task::RescanParamValues` on state load + explicit `Info.auv2.plist` `sandboxSafe`/`resourceUsage`). Fallback: `CLAP_WRAPPER_CPP_DIR` or CMake. |
| Optional OSC / OSCQuery | `klingtnet/rosc` | `MIT OR Apache-2.0` | Phase 3 optional OSC bridge |

#### Open Synth Definitions, References & Test Harnesses

| Repo / Ecosystem | License | Status / Notes | Strategy |
| :--- | :---: | :--- | :--- |
| `endlesscoil/hapax-instruments` | `CC0-1.0` | Active CC/NRPN/drum/bank defs | **Direct bootstrap** into `CC0`/`MIT` profiles |
| ~~`roomi-fields/open-synth-descriptors`~~ | *(expected `CC0-1.0`)* | **HTTP 404 / removed** (not cloned) | Do not rely on — use `hapax-instruments` + official specs + `edisyn`/`Proteusific` |
| `midi2-dev/MIDI2.0Workbench` (+ `atsushieno/cmidi2`, `atsushieno/midicci`, `celtera/libremidi` `BSD-2-Clause`) | `MIT` / `BSD-2-Clause` | Active MIDI 2.0 / PE tools | **Phase 3 CI compliance harness** for MIDI-CI PE gateway |
| `pencilresearch/midi` (`midi.guide`) | `CC-BY-SA-4.0` | Largest CC/NRPN CSV DB | **User-local CLI importer only** (never bundle) |
| Electra One `.epr` JSON (`app.electra.one`; official CLI/FW `GPL-3.0`) | Spec public / tools `GPL-3.0` | Rich multi-synth JSON maps | **Clean-room user-local `.epr` importer** |
| Ardour `share/patchfiles/*.midnam` / `.reabank` | `GPL-2.0-or-later` / mixed | Massive bank/patch name tables | **Clean-room runtime importer** (never bundle GPL tree) |
| `eclab/edisyn` | `Apache-2.0` | 70+ synths incl. P2K/XL-7 (Java) | Compatible UX/algorithm reference (e.g., morph/mutate) |
| `adamjansch/Proteusific` | `MIT` | SwiftUI P2K editor | Compatible P2K SysEx flow reference |
| `audiocontrol-org/audiocontrol` | **`Apache-2.0`** | TS vintage Roland/Akai editors | Adapt Roland codec patterns (drop client WebMIDI) |
| `krevis/MIDIApps` (Snoize) | `BSD-3-Clause` | macOS SysEx Librarian/Monitor | CoreMIDI pacing & 3-byte USB-MIDI rounding reference |
| `QutritLogic/P12-Librarian` | `MIT` | **Pure-Rust workspace** (NOT Tauri 2 / Svelte 5) | Cleanest blueprint for `SysexAssembler`, single-in-flight `request<T>()`, and `is_user()` Flash guard |
| `davidferlay/micromonsta2-patch-tools` (Go), `spatie/prophet-6-patch-librarian` (JS/TS), `shorepine/amy` (C/Py) | `MIT` | Niche 2024–2026 tools | Schema/codec reference only |
| `francoisgeorgy/svg-knob` *(archived/read-only)* & `HowdyMoto/Knobs` | `MIT` | Pure SVG/TS rotary controls | **Fork/adapt** baseline for `0x03` ghost arc + echo suppression |

### 2.3 Master Build-vs-Reuse Matrix (The 80/20 Split)

| Disposition | Approx. Share | Components |
| :--- | :---: | :--- |
| **Reuse Directly** | **~55%** | `midir v0.11.2`, `midly`, `wmidi`, `rtrb v0.4.1`, `zmidi-net` + `zmidi-ump` (alpha), `midi2`, `mdns-sd v0.23.0`, `rosc`, `axum`, `tokio-tungstenite` (Hub only), `tungstenite` (sync in Bridge), `rusqlite`/FTS5, `yaml_serde` (or `serde-saphyr`), `nih-plug` (CLAP-only, `default-features = false`) + `clap-wrapper-rs 0.18.0` / `clap-wrapper`, `Preact ^10.26.6`, `MIDI2.0Workbench`. |
| **Fork or Adapt** | **~10%** | `francoisgeorgy/svg-knob` (archived, MIT) or `HowdyMoto/Knobs` (MIT) for ghost arcs; `audiocontrol-org/audiocontrol` (**Apache-2.0**) Roland patterns; `krevis/MIDIApps` (BSD-3) pacing & 3B rounding lessons; `QutritLogic/P12-Librarian` (MIT, pure Rust) safe SysEx transaction patterns. |
| **Import Data From** | **~15%** | Repo bootstrap: `hapax-instruments` (`CC0-1.0`) (*`open-synth-descriptors` confirmed HTTP 404*). User-local CLI importers only: `midi.guide` (`CC-BY-SA-4.0`), `.epr`, `.midnam`, `.reabank`. |
| **Reference Only / Banned** | — | Do **not** copy code/tables from `GPL`/`AGPL`/unlicensed/closed repos (`rtpmidi`, `open-stage-control`, `KnobKraft-orm`, `prodatum`, `JSynthLib`, `synth-is`, `NexusUI2` fork, `electraone-cli`, `haxloader`, `sicmind/sysx`, `f0f7.net`, `DrivenByMoss` `LGPL-3.0`, legacy `vst3-sys`). **Also ban via `cargo-deny`:** archived `serde_yaml` & deprecated `serde_yml` (`RUSTSEC-2025-0068`). |
| **Must Build Custom (Secret Sauce)** | **~20%** | 1. **`Q0–Q3` 31.25 kbps Priority MUX + Virtual Port** (`"SynthMod XL-7"` CoreMIDI/ALSA; coalescing, `625 B/s` play cap, `K=1`/`K=8`, `Q3` pause)<br>2. **Declarative YAML Profile Engine** (`synthmod.profile/v0.1` + pure hooks + `golden_tests[]`)<br>3. **Shadow State + Two-Tier Recall + 12-byte Binary WS Wire** (`0x53`, `Host`/`Origin` + `hub.token` `0600` + `#token=` fragment)<br>4. **Thin DAW Bridge Plugin Logic** (0-latency pass-through, lock-free `rtrb` RT thread, 128 static canonical + `User Macro 1..96` slots, active Master Multi-Bridge `project_key` over `ws://127.0.0.1:48100`)<br>5. **Razor-Thin Web UI & Custom Hardware Widgets** (6-stage DAHDSR, Z-Plane curve, `0x03` ghost arc)<br>6. **Phase 3 MIDI-CI PE v1.1 Virtual Gateway** |

---

## Part 3 — Future Reference Starting Point: Razor-Thin 2-Screen Universal UI *(Deferred)*

> [!NOTE]
> **Deferred Scope — Reference Only:** UI design and implementation are **intentionally parked** while focusing on core (`synthmod-hub` + `emu_xl7.synth.yaml`). This section preserves the verified starting blueprint for future discussions (full ASCII wireframes remain in the swarm scratch file `ux-architect.md`).

### 3.1 Core Concept & Adaptive Complexity Collapsing

- **Persistent `44 px` micro-chrome** (`38 px` on 5–7" Pi): `[🔒 XL-7 ▾] | Ch 01 · Acid Bass 04 • [A|B] | [● COMPOSER | FINDER & SETTINGS] | ● HUB DAW`
- **Screen 1 — Composer:** Progressive complexity collapsing hides unneeded chrome automatically:
  - *Tier 1 (1-part Matrix-1000):* Part ribbon & layer pills vanish; auto-synthesizes an 8-knob macro deck + 2 visual cards; displays `[Unverified · Push]` pill for 1-way state.
  - *Tier 3 (16-part E-MU XL-7):* 16-part ribbon w/ DAW ownership dots, 4×4 physical knob mirror w/ `0x03` amber ghost pickup arcs, active-only sparse PatchCords, Z-Plane / DAHDSR curves, collapsible Edisyn-style Mutate/Morph bar.
- **Screen 2 — Finder & Settings:** Three uniform tabs across every synth — **`Patch Finder`** (FTS5 search, bank/tag/setlist facets, RAM-only audition, Set as B), **`Banks & Dumps`** (`Q3` transfer progress), and **`Hardware & Hub`** (interactive `setup_checklist`, `Q0–Q3` wire meter, DAW Bridge ownership, QR pairing).
- **Responsive targets:** 21–27" iMac kiosk (zero-scroll 2-col Composer / 3-col Finder) · 9.7–12.9" old iPad (8-knob paged, touch fine-detent drag, `≥44 px`) · 5–7" Pi (OP-XY/Elektron 4-control page model, `≥48 px`).

### 3.2 Candidate Frontend Runtime Stack (When UI Phase Begins)

- **Recommended:** TypeScript + **`Preact v10` + `@preact/signals` + Direct Canvas 2D/SVG** (`~42 KB` gzipped total, zero CDN/font requests, compiled to `ES2017/ES2018` + `target: safari12` with Touch+Mouse fallback).
- **Zero-GC state store (spec-verified):** Build `indexToSlot = new Uint16Array(maxParamIndex + 1)` (`0xFFFF` sentinel) for sparse `parameters[].index` maps; allocate **`Int32Array`** buffers sized to `(multitimbral_parts + 1) * denseParamCount` (covers `part = 0` global **and** unsigned `u16_le` values `>32767` per [SPEC.md](../SPEC.md) §3.4); dirty-flag `rAF` paint loop (≈0% idle CPU) + `150–250 ms` per-parameter echo suppression.

### 3.3 Candidate Future `SPEC.md` Refinements *(Not Applied Yet — Parked for v0.1.1 / v0.2)*

Only the **§4.3 `safari12` bug fix** has been applied to [SPEC.md](../SPEC.md). These 9 small backward-compatible additions are parked cleanly for when the Universal UI is scoped:

| ID | Layer | Proposed Minimal Addition |
| :--- | :--- | :--- |
| **P1** | Profile | Add `oscillator`, `operator` (FM), and `amp_voice` semantic block types to §2.4. |
| **P2** | Profile | Optional `composer_slot?: u8` (`1..16`) for default macro-deck curation on synths without `knob_bank`. |
| **P3** | Profile | Optional `scope?: "global"\|"part"\|"layer"`, `layers?: u8`, `grid?: [cols, rows]`, `layer`, `instance`, `slot`, `mode` (logical grouping, zero pixel coords). |
| **P4** | Profile | Optional `center?: int` (bipolar arc center) and `mutate?: "timbre"\|"mod"\|"pitch"\|"env"\|"exclude"`. |
| **P5** | Profile | Optional `library: { categories?, banks? }` metadata + `setup_checklist` `menu_path` / `verify_param_id` / `verify_value`. |
| **W1** | Wire | Extended `preset_search` filters (`bank`, `tags`, `setlist_id`, `favorite`, `offset`), `GET /v1/instruments/{inst_id}/facets`, `preset_meta_update`, `snapshot_save`. |
| **W2** | Wire | `Q3` transfer control: `dump_start`, `dump_cancel`, `dump_progress`. |
| **W3** | Wire | `hub_telemetry` message + `PATCH /v1/instruments/{inst_id}/settings` (**must enforce `SPEC.md` §3.1 auth:** `Host`/`Origin` allowlist, `~/.synthmod/hub.token` `0600` for loopback `daw_bridge`/CLI — *no unauthenticated loopback writes!* — and `#token=` URL fragment pairing for LAN clients, never `?token=` query strings). |
| **W4** | Wire | Optional Hub-side `edit_undo`, `edit_redo`, `patch_mutate`, `patch_morph`. |

---

## Part 4 — Open-Source Licensing & Optional Paid Convenience Distribution

### 4.1 Licensing Verdict: 100% Clean for Optional Paid Builds

- **Why GPL projects get blocked on Apple's App Store:** App Store DRM terms conflict with `GPLv2`/`GPLv3` unless one entity owns 100% of copyrights or requires contributor CLAs.
- **Why Synth Modernizer stays completely free of that trap:** Because the stack is strictly permissive — **`CC0-1.0`** (specs/schemas), **`MIT OR Apache-2.0`** (Rust Hub, Agent, Web UI), **`ISC`** (`nih-plug` CLAP-only), **`MIT`** (`clap-wrapper` + Steinberg VST3 SDK 3.8+), and **`Apache-2.0`** (Apple AudioUnitSDK) — anyone (including the project maintainer) can legally distribute signed, notarized, or App Store paid convenience builds **with zero CLAs and zero license conflict**, provided `cargo-deny` blocks GPL/AGPL crates in CI.

### 4.2 Community Goodwill Rule: "Paid Convenience," Never Paywalled Code

| Precedent | Model | Community Reception | Lesson |
| :--- | :--- | :--- | :--- |
| **UTM** (Mac App Store), **Krita** (App Store / Steam), **Ardour** (paid prebuilt installers) | 100% open, uncrippled source & free self-builds; paying buys signed, notarized 1-click installer + auto-updates and funds Apple Dev/CI costs | **Overwhelmingly positive** ("pay to skip compiling & support the dev") | **Model to follow** if a paid tier is ever offered. |
| **Aseprite** (source-available binary restriction) | Forbids free redistribution of compiled binaries | Triggered hostile fork (*LibreSprite*) | **Avoid** — never restrict `MIT OR Apache-2.0` binary rights or paywall core features. |

### 4.3 Apple Distribution Paths Compared

| Path | Fit w/ Synth Modernizer Core | Technical & Economic Trade-Offs |
| :--- | :---: | :--- |
| **1. Direct Signed & Notarized Installer** (`.dmg`/`.pkg` + **Sparkle** auto-updater) | **Best Fit (Zero Friction)** | Installs `synthmod-hub` daemon + **AUv2** (Logic) + **VST3** (Reason) + **CLAP** cleanly into `/Library/Audio/Plug-Ins/`. Zero sandbox restrictions, no 15–30% Apple cut, no App Store review delays. |
| **2. Mac App Store (`MAS`)** | **Poor Fit for DAW Plugins** | Mandatory **App Sandbox** **forbids** installing AUv2/VST3/CLAP bundles into `/Library/Audio/Plug-Ins/`. MAS only permits sandboxed **AUv3** extensions (extra wrapper burden, and Reason does not load AUv3). |
| **3. Optional iPadOS / iOS App Store Thin Kiosk Companion** *(e.g., \$4.99–\$9.99)* | **Great Fit Later** | Free Safari keeps working on old iPads; a tiny fullscreen `WKWebView` wrapper with mDNS auto-discovery + wake-lock + zero Safari chrome has **no sandbox or MIDI issues** and doubles as an effortless tip-jar/kiosk app. |

> **Current Decision Status:** **Parked / Optional.** No paid tier, installer pipeline, or App Store listing needs to be built now. Simply keeping the core repo strictly permissive (`CC0-1.0` / `MIT OR Apache-2.0` + `cargo-deny`) leaves every option open cleanly while staying laser-focused on Phase 1 core.
