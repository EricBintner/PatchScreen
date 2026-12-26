# Customer Entry Point, Connection Loop & Packaging Spec

> **Status:** Active Product & Packaging Specification  
> **Companion Docs:** [../README.md](../README.md) · [../TODO.md](../TODO.md) · [../SYNTHS.md](../SYNTHS.md) · [PLAN.md](PLAN.md) · [SPEC.md](SPEC.md)

---

## 1. Core Customer Promise

**PatchScreen** connects a **vintage 5-pin DIN MIDI synthesizer** to an **old (or modern) computer or tablet** using any standard **USB-to-MIDI interface**—turning a regular web browser into the fast touchscreen editor and patch librarian the synth never had, with optional zero-conflict DAW patch recall.

### What It Actually Is Under the Hood (Why No Tauri or Electron)

PatchScreen deliberately **does not** wrap itself in Electron or Tauri:

1. **PatchScreen Hub (`patchscreen`):** A tiny, standalone **native Rust background binary** (a few megabytes, zero bundled Chromium/WebView runtime). It owns the USB-to-MIDI port directly via OS MIDI (`CoreMIDI` on macOS, `ALSA` on Linux, Windows MIDI) and serves a local HTTP + WebSocket endpoint on port `48100`.
2. **Browser Control Surface (`ui/`):** Zero-build, zero-dependency **HTML / CSS / ES2017 JavaScript** served directly by the Hub. Because it avoids modern framework bloat and avoids browser `WebMIDI` (which Apple blocks in iPad/macOS Safari), **any browser as old as Safari 12** (10-year-old iPads, 2012 Intel Macs, Linux kiosks) runs the interface at 60 fps.
3. **Lightweight Native Launcher (`.app` / Menu-Bar Helper — Customer Packaging Target):** Non-technical musicians never open Terminal. On macOS, a tiny Universal Binary `.app` wrapper starts the Hub daemon in the background, auto-detects the USB-to-MIDI port, and opens the paired browser window (or displays a QR code for a secondary tablet/laptop).
4. **Optional DAW Bridge (`PatchScreenBridge.component` / `.vst3` / `.clap`):** Standard audio plugin bundles that talk to the Hub over localhost WebSockets (`127.0.0.1:48100`) so Logic Pro, Reason, Ableton, or REAPER can save and recall hardware patches with the song project—without opening or fighting over MIDI ports.

---

## 2. The Two Supported Customer Topologies

### Core Mental Model: Hub vs. Screen Client
PatchScreen keeps studio roles intentionally simple—no "primary vs. secondary hub" hierarchy:
- **Hub (MIDI Owner):** Any computer physically wired to one or more synths via MIDI (USB-MIDI or a legacy FireWire audio/MIDI interface). It owns the 5-pin DIN loop and serves PatchScreen locally *and* over the LAN.
- **Screen Client (Browser Only):** Any browser—including the Hub computer's own screen, or a cable-free iPad/laptop on Wi-Fi—with zero installs and zero MIDI cables.
- **Golden Rule:** *One Synth = One Hub (whichever computer holds its physical MIDI cable).* Avoid competing hubs managing the same physical synth.

Customers arrive with one of two studio setups (plus the natural hybrid bridge between them). The exact same binary and UI serve **all of them**:

### Topology 1 — Standalone ("Old Synth + USB-MIDI/FireWire + Old Computer", DAWless)
*No modern studio computer required.*

```text
[ Vintage 5-Pin Synth ] ◄──(DIN IN/OUT)──► [ USB-to-MIDI / FW I/F ] ──► [ Old Intel Mac / PC / Pi ]
         │                                                                 ├── PatchScreen Hub (:48100)
   (1/4" Analog Audio)                                                     └── Fullscreen Local Browser
         ▼
[ Mixer / Speakers / Amp ]
```

- **Who it's for:** Musicians pairing a spare 2011–2016 Intel iMac, MacBook, ThinkPad, or Raspberry Pi directly with a hardware synth on a desk or stand—including legacy FireWire setups whose drivers no longer run on modern USB4 Macs (for example, **2011 Intel iMac on macOS 10.13 High Sierra + MOTU 828mkII via passive FW400→FW800 cable + E-MU XL-7**).
- **Why it works on old machines:** The macOS **Universal Binary (`x86_64` + `arm64`)** (or Linux/Windows binary) uses negligible CPU/RAM, and the local browser talks to `http://127.0.0.1:48100`. Turn on the synth, speakers, and computer—it works immediately with the main workstation turned off.

### Topology 1B — Standalone Synth Station + Optional Wireless iPad + Optional Modern Workstation
*Scale without re-wiring or adding competing Hubs.*

```text
[ E-MU XL-7 ] ◄──(DIN IN/OUT)──► [ MOTU 828mkII ] ──(FW)──► [ 2011 iMac (Hub + Local Screen) ]
[ 2nd Synth ] ◄──(DIN IN/OUT)──► [ USB-MIDI ] ─────────────►        │         ▲         ▲
      │                                                             │ (Wi-Fi) │         │ (Optional LAN WS recall)
 (1/4" Audio)                                                       ▼         │         │
      ▼                                                   [ iPad (Browser) ]  │ (LAN RTP-MIDI notes)
[ Workstation Audio I/F ] ◄──────────────────────────────────────── [ Modern USB4 Mac / Linux Workstation ]
```

- **Adding a 2nd synth:** Plug a second synth into the *same* Hub via class-compliant USB-MIDI—both synths appear on the Hub's local screen and on any wireless iPad over Wi-Fi.
- **Recording on a modern USB4 Mac or Linux workstation:** Keep the standalone Hub owning the synth's MIDI cable so turning the workstation off never breaks your synth UI. When recording, DAW notes flow over the LAN via standard **Network MIDI (RTP-MIDI)** (macOS Audio MIDI Setup / Linux `rtpmidid`), optional DAW patch recall connects to the Hub over LAN WebSocket, and analog audio routes directly to the workstation's audio interface.

### Topology 2 — Studio Sidecar ("Old Synth + Main DAW Computer + Wireless Old Screen")
*Zero cables or dongles attached to the screen sitting on the synth.*

```text
[ Vintage 5-Pin Synth ] ◄──(DIN IN/OUT)──► [ USB-to-MIDI ] ──(USB)──► [ Main Studio Computer ]
         │                                                               ├── PatchScreen Hub (:48100)
   (1/4" Analog Audio)                                                   ├── Virtual Port ("PatchScreen <Synth>")
         ▼                                                               └── DAW + PatchScreen Bridge Plugin
[ Audio Interface ──► DAW ]                                                       ▲
                                                                                  │ (Local Wi-Fi / Ethernet WS)
                                                                                  ▼
                                                                   [ Old iPad or Old Laptop on Synth ]
                                                                     (Browser only — ZERO install!)
```

- **Who it's for:** Hybrid DAW producers who keep their synth plugged into their main studio interface, and prop an old iPad (even iOS 12) or spare old laptop on top of the synth as a dedicated hardware screen.
- **Why it works on *very* old screens:** The second device installs **nothing** and needs **no USB drivers or dongles**—it simply opens `http://<studio-computer>.local:48100/screen/<synth>#token=...` over local Wi-Fi or Ethernet. If the tablet sleeps or reboots, MIDI notes and DAW playback take `+0.00 ms` hit.

---

## 3. Physical Cabling & First-Run Customer Onboarding

### 3.1 Physical Connection Rules
1. **Two 5-pin DIN MIDI connections (Crossover Rule):**
   - Synth **`MIDI OUT`** → USB-MIDI Interface **`MIDI IN`** *(required for 2-way patch pulls, hardware discovery, and physical knob feedback; 1-way `OUT → IN` still works in degraded write-only mode on 1-way synths)*.
   - Synth **`MIDI IN`** ← USB-MIDI Interface **`MIDI OUT`**.
2. **Use a SysEx-capable USB-to-MIDI interface:**
   - **Recommended:** Name-brand class-compliant interfaces with proper SysEx ring buffers (e.g., Roland `UM-ONE mk2`, MOTU `FastLane` / `micro lite` / `M2`–`M6`, iConnectivity `mio` / `mioXM`, CME `U2MIDI Pro`, Focusrite/RME built-in DIN ports).
   - **Avoid:** Unbranded \$5 "music-note" USB-MIDI cables, which drop bytes on multi-packet SysEx dumps (`>32` bytes) due to missing microcontroller buffers.
3. **Audio stays 100% outside PatchScreen:**
   - Synth ¼" analog outputs go straight to your mixer, amp, or audio interface. PatchScreen never digitizes, routes, or adds latency to audio.

### 3.2 Target 60-Second Customer Onboarding Flow (No Terminal)
1. **Install & Launch:** Customer runs the signed `.pkg` / `.dmg` (or Windows/Linux installer) and double-clicks **PatchScreen.app**.
2. **Auto-Port & Synth Detection:**
   - PatchScreen scans OS MIDI ports, automatically skipping loopback buses (`IAC Driver`, `Midi Through`) and selecting the physical USB-to-MIDI interface (editable in one click under `Utility → Synths`).
   - Where supported by the synth family, the Hub runs a non-destructive **Hardware Configuration Inquiry** (e.g., Universal Device Inquiry `F0 7E <dev> 06 01 F7` or vendor config opcodes like E-MU `0x0A → 0x09`) to detect **firmware revision, device ID, and any installed expansion boards/ROMs/cards** beyond the factory default.
3. **Front-Panel Checklist:** On first connect, the UI displays a short, model-specific 3–5 item front-panel checklist (e.g., *"MIDI Mode = Multi"*, *"Memory Protect = On"*).
4. **Open Locally or Pair a Second Screen:**
   - Clicking **Open Screen** launches the default browser already authenticated via a `#token=` URL fragment (stripped immediately from the URL bar into browser storage).
   - Clicking **Pair Tablet / Old Laptop** displays a local LAN link and QR code (`http://<host>.local:48100/screen/follow#token=...`) when LAN mode is enabled.
5. **Optional DAW Routing:** If using a DAW on the Hub computer, the customer disables the raw USB-MIDI input in DAW preferences (preventing MIDI loops) and sends DAW MIDI tracks to the Hub's **`"PatchScreen <Synth>"`** virtual MIDI port, where the `Q0–Q3` priority traffic cop guarantees notes and clock always preempt SysEx knob sweeps and bulk dumps.

---

## 4. Universal Binary & Legacy OS Packaging Requirements

To honor the **"old synth + old computer"** mission, release builds must never assume a brand-new Apple Silicon Mac:

| Platform | Target Artifact | Architecture & Minimum Baseline | Notes |
| :--- | :--- | :--- | :--- |
| **macOS Hub + Launcher** | `PatchScreen.app` inside signed/notarized `.pkg` / `.dmg` | **Universal 2 Binary (`x86_64` + `arm64`)** via `lipo`; target **`MACOSX_DEPLOYMENT_TARGET=10.13`** (High Sierra) or **`10.15`** (Catalina — verify lowest floor supported by `rustc` std + `CoreMIDI` crates) | Lets 2011–2019 Intel Macs run the native Hub directly alongside Apple Silicon (`M1`–`M4+`). |
| **macOS DAW Plugins** | `PatchScreenBridge.component` (AUv2), `.vst3`, `.clap` | **Universal 2 Binary (`x86_64` + `arm64`)** via `lipo` | Required so both Intel DAW hosts, Rosetta 2 hosts, and native Apple Silicon `AUHostingService` load the same bundle. |
| **Linux (Old PCs & Pi)** | `patchscreen` tarball / `.deb` + `systemd --user` unit | `x86_64-unknown-linux-gnu` + `aarch64-unknown-linux-gnu` (Raspberry Pi 3/4/5) | Ideal for repurposing 10–15-year-old laptops or headless Pi MIDI appliances. |
| **Windows** | `PatchScreen-Setup.exe` / `.msi` | `x86_64-pc-windows-msvc` (Win 10+) | Uses `midir` WinMM (+ `loopMIDI` or Windows MIDI Services `winmidi2` for virtual DAW ports). |
| **Any Browser Screen** | Served by Hub (`ui/`) | **ES2017 / Safari 12+ baseline** (zero Node/bundler required; no WebMIDI, no ResizeObserver, no Flexbox `gap`) | Covers iOS 12–15 vintage iPads, old macOS Safari/Chrome/Firefox, and lightweight Linux kiosk browsers. |

---

## 5. Generalized Dynamic Hardware Rule ("More Than Factory Default")

Vintage and modern hardware synthesizers are frequently **modular or field-upgraded**. Neither the customer onboarding flow, the Rust engine, nor the browser UI may hard-cap parameter counts, bank counts, waveform lists, or multitimbral parts to a fixed factory assumption:

- **Expansion ROMs, Wave Cards & Sample Boards** *(e.g., E-MU Proteus 2000/XL-7 `1..4` SIMM ROM slots, Roland `SR-JV80` / `SRX` boards, Alesis `QCards`, Korg PCM/Program cards, Kurzweil ROM blocks)* dynamically add extra banks, bank `rom_id` / `CC0/CC32` addresses, and oscillator waveform enums.
- **Synthesis Plug-In Boards & Alternate Firmwares** *(e.g., Yamaha `PLG150` synthesis boards adding FM/AN parameter pages to a host synth, Oberheim Matrix-1000 `v1.20` Tauntek firmware changing SysEx pacing/CC behavior, Waldorf/Sequential OS upgrades adding filter types or mod destinations)* dynamically alter capabilities, timing rules, or available parameter blocks.
- **Multi-Port, Polychain & Multi-Unit Rigs** *(e.g., `16`-channel 1-port XL-7 vs `32`-channel 2-port Proteus 2000 / XV-5080, or two rack units on distinct `sysex_device_id`s)* scale parts and MIDI ports from profile + runtime configuration rather than global constants.
