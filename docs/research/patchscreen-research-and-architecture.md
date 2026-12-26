# PatchScreen — Research, Latency Analysis & Reference Architecture

> **Date:** December 2026 | **Context:** Companion report to [xl7-original-question-and-guide.md](xl7-original-question-and-guide.md)  
> **Current Master Plan & Open Standard:** See [PLAN.md](../PLAN.md) (locked-in open-source vision & roadmap) and [SPEC.md](../SPEC.md) (normative v0.1 spec for `patchscreen.profile/v0.1`, `patchscreen.wire/v0.1`, and `patchscreen.ui/v0.1`).  
> **Hardware Anchor (Profile #1):** E-MU XL-7 Command Station (Proteus 2000 engine; 5-pin DIN MIDI + analog audio; USB 1.0 port ignored)  
> **Primary Workstation:** Modern macOS running **Logic Pro** and **Reason** ("Sequencer / Processor / Recorder Workstation")  
> **Secondary CPU ("2nd CPU"):** Repurposed Intel iMac running a minimal Linux kiosk (dedicated synth screen/GUI)

---

## Executive Summary

**Yes — PatchScreen is both technically straightforward and strategically compelling.**

1. **Will adding a 2nd CPU add lag?** **No — not on the right topology.** When the 2nd CPU runs as an **out-of-band dedicated screen** over wired Gigabit Ethernet (**Topology A**), it adds **+0.00 ms of latency and ±0.00 ms of jitter** to notes and audio — and if the iMac crashes or sleeps, Logic/Reason and the XL-7 keep playing uninterrupted. Routing DAW tracks through `patchscreen-hub`'s **virtual MIDI port (`"PatchScreen XL-7"`)** adds only **`<0.2 ms`** so 100% of `Q0–Q3` traverse the single-owner MUX. Even if the XL-7 sits across the room plugged directly into the Linux iMac (**Topology B**, wired GbE + Network MIDI 2.0), the extra hop is only **+0.5–1.8 ms** total. The **real** timing culprit is **SysEx contention on the 31.25 kbps 5-pin DIN MIDI cable**, which a **MIDI Priority Multiplexer (`Q0–Q3`)** solves completely.
2. **What modern protocols make the synth behave like a native studio instrument?** Split responsibilities across **four decoupled planes**:
   - **Audio:** Direct analog ¼" → Workstation audio interface (Logic `External Instrument` / Reason `Audio Track` PDC — **$0 extra**, no AoIP switch/clock complexity).
   - **Notes & Clock:** DAW tracks → **`patchscreen-hub` virtual MIDI port (`"PatchScreen XL-7"`)** → single-owner USB-MIDI → 5-pin DIN (Topology A; raw physical port disabled in DAW prefs), or **Network MIDI 2.0 (`M2-124-UM` v1.0.1)** over wired GbE (Topology B; **RTP-MIDI RFC 6295** fallback). On Windows (where `midir` lacks `VirtualInput`/`VirtualOutput`), bind a **Windows MIDI Services** loopback endpoint or **`loopMIDI`**.
   - **UI & State Sync:** **WebSockets (RFC 6455)** over wired GbE (`<0.5–1 ms` RTT; universal browser/kiosk support; optional **OSCQuery** facade).
   - **DAW Recall & Automation:** Thin **AUv2 (`aufx`, primary Logic target)** + **VST3** (Reason) + **CLAP** companion plugin communicating over `ws://127.0.0.1:48100` (w/ `~/.patchscreen/hub.token` `0600`) with the single-owner Core MIDI Hub daemon — **zero raw hardware MIDI ports inside the plugin** and **no SysEx through the DAW MIDI bus**. *(AUv3 is optional future only — requires App Sandbox/App Group token flow per `SPEC.md` §3.1.)* Expose **MIDI-CI Property Exchange (`M2-103-UM`)** additively as a future gateway (OS plumbing is ready in 2026, but DAW-native PE total-recall UX is still incomplete).
3. **Is this a real opportunity?** **Strong Go** as a **personal studio build** (beats $400–$650+ hardware/software alternatives while giving a far larger screen) and as an **open-source community platform** (highest leverage via declarative profiles). **Cautious Go** as **open-core indie software** (comparable to Patch Base ~$80/yr or AURA $40–$70/synth). **No-Go** as a v1 **commercial hardware appliance** (BOM/margins squeezed by Electra One Mk III and Roto-Control).

---

## 1. The Four-Plane Modern Protocol Stack (2025/2026)

Trying to cram audio, real-time notes, patch dumps, and GUI state onto one protocol creates unnecessary latency and breakage. Modernizing a vintage synth cleanly requires separating traffic into four planes:

| Plane | Recommended Protocol | Why It Wins | Alternative / Future Option |
| :--- | :--- | :--- | :--- |
| **Audio Path** | **Direct Analog → Workstation Audio Interface** (Logic `External Instrument` / Reason monitored `Audio Track`) | **$0 extra**, no PTP/gPTP clock-domain complexity, native DAW latency compensation (PDC / I/O `Ping`), zero network audio dropouts. | **AVB/Milan** (native macOS CoreAudio, sub-ms, $$$$ switches) or **AES67/RAVENNA** only for multi-room pro racks. |
| **Real-Time Notes & Clock** | **DAW → Virtual MIDI Port (`"PatchScreen XL-7"`) → Single-Owner USB-MIDI → 5-pin DIN** (Topology A) or **Network MIDI 2.0 `M2-124-UM` v1.0.1 UDP** over wired GbE (Topology B) | `<0.2 ms` virtual hop ensures 100% of `Q0–Q3` pass through the MUX (raw physical port disabled in DAW prefs); `<1 ms` wired GbE for `M2-124-UM`. Win fallback: Windows MIDI Services loopback / `loopMIDI`. | **RTP-MIDI (RFC 6295 / clean-room fallback)** for older macOS/Linux hosts. |
| **UI & State Sync (Hub ↔ 2nd CPU)** | **WebSockets (RFC 6455)** over wired GbE (+ mDNS `_patchscreen._tcp`) | Universal native browser/kiosk/Tauri support, full-duplex `<0.5–1 ms` RTT, zero proxy overhead (unlike gRPC-Web), bidirectional (unlike SSE). | **OSCQuery** (`_oscjson._tcp` + WS/HTTP) for TouchOSC / external controller interop. |
| **DAW Recall & Automation** | **Thin AUv2 (`aufx`) + VST3 + CLAP Bridge Plugin** ↔ Hub via **`ws://127.0.0.1:48100`** (`hub.token` `0600`) | Covers both **Logic Pro** (AU-only; AUv2 primary — AUv3 needs App Sandbox/App Group token flow) and **Reason** (VST3; Rack Extensions are sandboxed DSP with no raw Hub sockets). Avoids host SysEx-output bugs & `/tmp` sandbox blocks. | **MIDI-CI Property Exchange (`M2-103-UM` v1.1)** virtual gateway terminated at the Hub as DAW PE adoption matures. |

### Key Protocol Realities Worth Knowing
- **macOS CoreMIDI Multi-Client Paradox (vs. Windows WinMM):** Unlike legacy Windows WinMM (which strictly locked ports exclusively — now fixed by *Windows MIDI Services*), macOS CoreMIDI is **multi-client by design**. That creates a subtle **MUX bypass trap**: if Logic Pro / Reason writes notes and clock straight to the physical USB-MIDI port while `patchscreen-hub` writes SysEx to the same physical port, CoreMIDI merges both streams **above the wire with zero priority awareness**, completely bypassing `Q0`/`Q1` — breaking `Q2` token-bucket pacing (falsely relaxing to `40%` during playback), `K=1`/`K=8` idle switching, and `Q3` pause-on-playback. **Fix:** `patchscreen-hub` exposes a dedicated **bidirectional virtual MIDI port (`"PatchScreen XL-7"`)** via `midir` (`VirtualInput`/`VirtualOutput` on macOS CoreMIDI & Linux ALSA; `<0.2 ms` hop vs. `1–3 ms` for IAC Driver), users **disable the raw physical port inside DAW MIDI prefs**, and 100% of `Q0+Q1+Q2+Q3` flow through the single-owner MUX. On the inbound path (`XL-7 DIN Out -> Hub RX -> Virtual MIDI Out -> DAW`), the Hub **strips E-MU `F0 18 0F ... F7` SysEx** so junk dumps/echoes never record onto DAW tracks, and applies configurable **`soft_thru: "auto" | "on" | "off"`** (`"auto"` echoes physical DIN In Notes/CCs back to `Q1` only when no DAW Bridge / DAW MIDI activity is active — avoiding both silent pads when DAW is closed and double-notes when DAW monitoring is armed). *(On Windows, `midir` virtual ports are Unix-only; bind a **Windows MIDI Services** native loopback endpoint on Win11 25H2+ or **`loopMIDI`** — noting early-2026 `midisrv` boot-timing quirks.)*
- **MIDI 2.0 / MIDI-CI Status (`M2-101-UM` v1.2, `M2-103-UM` PE v1.1, `M2-104-UM` UMP v1.1.1):** OS-level plumbing is ready across macOS, Linux (ALSA UMP / PipeWire 1.4+), and Windows 11, and hardware like Korg Keystage and Yamaha MONTAGE M lead adoption. However, Logic Pro, Reason, Ableton Live, and REAPER do **not** yet offer turnkey third-party PE patch-recall UIs. Run MIDI-CI PE **terminated at the Hub** (never as JSON-over-SysEx on the 31.25 kbps DIN cable) as an additive standards facade using `cmidi2` / `libremidi` / `midicci` / JUCE `juce_midi_ci`.
- **Why Skip Audio-over-IP (AoIP) for v1:**
  - **AVB / Milan:** Native macOS driver & sub-ms determinism, but requires expensive Milan/TSN switches (e.g., Netgear M4250) and AVB interfaces.
  - **AES67 / RAVENNA:** Merging VAD costs **~$800–$990** standalone and demands PTPv2 clock-master discipline.
  - **Dante:** DVS costs **~$99.99** perpetual (or Pro sub), adds **4–10 ms** fixed buffers, has no official Linux DVS, and lacks native AES67 without DDM.
  - **PipeWire + `roc-vad` / NetJack2:** Free, but adds **5–40+ ms** buffering, clock drift, and XRUN risk — fine for casual listening, poor for live DAW tracking.

---

## 2. Quantitative Latency, Jitter & Throughput Analysis

### 2.1 Physical & Protocol Baselines

**5-Pin DIN MIDI (31,250 baud, 8N1 = 10 bits/byte):** `320 µs/byte` (`0.320 ms/byte`) → **`3,125 bytes/sec` max sustained throughput**.

| Message Type | Size | Wire Time | Practical Impact |
| :--- | ---: | ---: | :--- |
| MIDI Clock / Real-Time (`0xF8`–`0xFF`) | 1 B | **0.32 ms** | Can legally interleave mid-SysEx only on raw UART TX |
| Note On / Off (Running Status / Full) | 2 / 3 B | **0.64 / 0.96 ms** | Tight musical performance baseline |
| Control Change (CC, Full) | 3 B | **0.96 ms** | **4× cheaper** than NRPN or E-MU SysEx |
| NRPN (4 CCs, Full / RS) | 12 / 9 B | **3.84 / 2.88 ms** | Same wire cost as single-param E-MU SysEx |
| **E-MU Single-Param SysEx Edit** (`K=1`) | **12 B** | **3.84 ms** | `F0 18 0F dd 55 01 02 xx xx yy yy F7` |
| E-MU Batched SysEx Edit (`8 + 4K`) | 16 / 24 / 40 / 72 / 172 B | **5.12 / 7.68 / 12.80 / 23.04 / 55.04 ms** | `K=2 / 4 / 8 / 16 / 41` — cuts overhead, raises HOL blocking |
| E-MU Preset Dump Packet (max) | **255 B** | **81.60 ms** | ≤244 B payload; stalls Notes & Clock ~4–6 ticks! |
| E-MU Setup Dump | ~800 B | **256.0 ms** | ~736–773 B payload (framed) |
| E-MU 4-Layer Preset Dump *(verified, `EmuProteus2000.java`)* | **`1,494–1,502 B` payload** → **9 msgs** (`36 B` hdr + `7` data pkts + `12 B` unlock footer = **`1,619–1,627 B` wire**) | **`518–521 ms`** wire only | **Plus mandatory `8 × 150 ms = 1,200 ms` empirical upload pause** (`100 ms` overflows HW even when `Packet Delay = 0 ms`, Edisyn `L2925`) → **`~1.72 s/ch` (`~27.5 s` / 16 cold ch)** @ 0 ms delay |
| Full 512-Preset Flash Bank *(est.)* | ~512 KB | **~2.7 min** | Background/offline operation only |
| 16-ch × 4-voice chord burst (64 notes) | 144 B (RS) / 192 B (Full) | **46.1 / 61.4 ms** | Worst-case simultaneous downbeat on 1 DIN cable |

**Baseline live note-to-monitor chain (no 2nd CPU):**
- CoreMIDI custom virtual port hop (`DAW → "PatchScreen XL-7" → Hub`): **`<0.2 ms`** (`~0.05–0.2 ms`; *vs.* `1–3 ms` for IAC Driver; `0.00 ms` on standalone non-DAW playback)
- USB-MIDI frame/polling (class-compliant): **`~1.5 ms`** (`1.0–3.0 ms`, ±0.3 ms jitter)
- 5-pin DIN 3-byte Note On: **`0.96 ms`**
- Vintage ROMpler voice-trigger latency: Korg M1 `3.2 ms`, Roland JV-1080 `4.4 ms` (*SOS* benchmarks); E-MU XL-7 est. **`~2.0–4.5 ms`** (midpoint `3.5 ms`)
- Workstation audio interface RTL @ 48 kHz / 64 samples (incl. ~0.25–0.75 ms ADC/DAC): RME Babyface `1.7–2.2 ms`, MOTU M2/M4 `2.4–3.2 ms` (mid `2.8 ms`), Focusrite Clarett+ `3.2–4.5 ms`, Scarlett 4G `5.5–7.8 ms`
- **Baseline live total:** **`~8.8 ms`** (direct) / **`~8.9–9.0 ms`** (via `"PatchScreen XL-7"` virtual port — still comfortably under the **`<10 ms` tight-live threshold**; DAW playback aligns tighter via PDC/auto-compensate).

**Perceptual thresholds:** `<10 ms` tight & connected | `10–20 ms` flamming between stacked layers | **`>±1–2 ms` random jitter ruins groove** (far worse than fixed delay) | `<15–25 ms` snappy knob-to-sound | `60 / 120 fps` = `16.67 / 8.33 ms`.

### 2.2 Side-by-Side Topology Comparison (What the 2nd CPU Adds)

| Topology | Added Note Latency | Added Jitter | Total Live RTL | 2nd-CPU Crash Impact | Verdict |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **A: Out-of-Band Screen** *(DAW → Virtual Port → Hub → AIF; Audio direct; iMac = GbE WS UI)* | **+0.00 ms** *(2nd CPU)* / **`<0.2 ms`** *(MUX virtual port)* | **±0.00 ms** *(2nd CPU)* | **~8.9–9.0 ms** | **None** (DAW & synth keep playing) | **Default (95% of rigs)** |
| **A-WiFi** *(Same as A; UI over Wi-Fi)* | +0.00 ms *(2nd CPU)* / `<0.2 ms` *(MUX)* | ±0.00 ms (notes) | ~8.9–9.0 ms | None (UI may stutter) | Fallback if no Ethernet |
| **B: Synth-Side Linux MIDI Appliance** *(ALSA rawmidi + wired GbE `M2-124-UM` / RTP-MIDI; Audio direct)* | **+0.5–1.8 ms** *(+ `<0.2 ms` DAW virtual hop)* | **±0.1–0.8 ms** (`<±0.2` w/ `PREEMPT_RT`) | **~9.5–10.8 ms** | Total MIDI outage | Optional far-rack mode (`>10 m`) |
| **C1: Inline Wi-Fi MIDI** | **+5–30+ ms** | **±5–30+ ms** (102.4 ms beacons, CSMA/CA) | ~14–40+ ms | Outage + glitches | **Reject** |
| **C2: Non-AVB SW Network Audio** *(PipeWire RTP / NetJack)* | **+3–25+ ms** (default `20–100+ ms`) | XRUNs / drift | ~12–35+ ms | Audio dropouts | **Reject** |

> **Galvanic bonus:** Wired Cat5e/Cat6 Ethernet electrically isolates the 2nd CPU from the Workstation/synth ground plane, preventing USB ground-loop hum.

### 2.3 Solving the Real Bottleneck: SysEx Contention & the `Q0–Q3` Priority MUX

Naive 60 fps UI knob sweeps destroy 5-pin DIN timing:
- **1 knob → E-MU SysEx (12 B):** `720 B/s` (**23.0%** of entire cable) | @ 120 fps: `1,440 B/s` (**46.1%**)
- **4 knobs → separate SysEx:** `2,880 B/s` (**92.2%**) | @ 120 fps: **`5,760 B/s` (184.3% — cable overflow!)**
- **1 knob → CC fast-path (3 B):** `180 B/s` (**5.8%**) — **4× cheaper** than SysEx!
- **Head-of-line (HOL) blocking** (because Notes/CC cannot legally interrupt mid-SysEx, and USB-MIDI drivers rarely interleave `0xF8`):
  - `K=1` (12 B) = **`3.84 ms`** (18–28% of a 120–180 BPM clock tick)
  - `K=4` (24 B) = **`7.68 ms`** (37–55% of a clock tick)
  - `K=16` (72 B) = **`23.04 ms`** (>1 lost tick!)
  - `255 B` bulk dump pkt = **`81.60 ms`** (**4–6 clock ticks bunched!**)

**Required `Q0–Q3` Priority Multiplexer (sole physical-port owner, receiving 100% of DAW MIDI via virtual port `"PatchScreen <name>"`):**
- **`Q0` (Real-Time `0xF8–0xFF`, 1 B):** Always dispatched first (byte-interleaved on raw UART). **Transport-state rule:** Only **DAW Bridge `transport_state`** (highest authority) or MIDI **`0xFA` Start / `0xFB` Continue / `0xFC` Stop** toggle `playing`. Never treat free-running **`0xF8` clock** (often sent while stopped) or **`0xFE` Active Sensing** (~300 ms idle keepalive) as `playing = true` or `Q1` note traffic!
- **`Q1` (Notes / Pitch Bend / Sustain / Expr CCs, 2–3 B):** FIFO with Running Status; drains fully before `Q2`/`Q3`. (`0xFE` MUST NOT reset the `Q1 idle > 100 ms` timer; fallback `notes_active` holdoff of `2,000 ms` protects free-play.)
- **`Q2` (Live Parameter Edits):**
  - **Dirty-map coalescing:** Keyed by `(device, part, param_id)` — latest value overwrites stale positions (zero catch-up tail!), round-robin dispatch across active knobs, guaranteed final-value flush.
  - **CC fast-path:** Prefer 3 B CC (`0.96 ms`) over 12 B SysEx (`3.84 ms`) whenever mapped and 7-bit suffices.
  - **Token-bucket cap:** **`625 B/s` (20% wire ≈ 52 SysEx/s, `19.2 ms` spacing)** during playback; relaxes to **`1,250 B/s` (40%)** when `Q1` idle `>100 ms`.
  - **Atomic context-prefixed `Q2` serialization:** `tx_context` lives **inside the `Q2` wire serializer** and atomically prepends only changed context pairs (`01 01` ch, `01 07` preset, `02 07` layer) inside the **same** `param_edit` SysEx packet — preventing round-robin races across channels/layers. Steady-state = **`K=1` (`12 B = 3.84 ms` max HOL)**; context switch = **`K=2..4` (`16–24 B = 5.12–7.68 ms` max HOL)**; switch to **`K=8` batching (40 B, `12.80 ms` HOL / `1.60 ms/param` — 2.4× faster recall)** only when transport is stopped and idle `>150 ms`.
- **`Q3` (Bulk Dumps):** **Paused during playback**; honors profile `packet_delay_ms` (0–300 ms).
- **2nd-CPU UI decoupling:** **60/120 fps optimistic local rendering** + **`150–250 ms` per-parameter echo suppression** while actively dragging to prevent snap-back jitter.

---

## 3. Market Landscape, Prior Art & Whitespace Verdict (2025/2026)

> **Expanded Deep Dive:** See [competitor-research.md](competitor-research.md) for the full 30+ product competitive teardown across 7 segments, profile-format comparison, emulation-resistance matrix, and strategic takeaways.

### 3.1 Prior-Art Comparison Matrix

| Category / Tool | Pricing / Status | Display / Form Factor | E-MU P2K / XL-7 Support | DAW Recall & Port Arbitration |
| :--- | :--- | :--- | :--- | :--- |
| **Electra One Mk III** *(Mk II discontinued)* | Pre-order €599 excl. VAT (Mini €359); ships Feb 2027 | 8" 1280×800 touch, 12 encoders, Ethernet (RTP-MIDI/OSC/MIDI 2.0) | Community Lua presets (partial) | No AU/VST3 total-recall bridge; small screen vs iMac |
| **Melbourne Roto-Control** | ~$399–$499 (active) | 8 motorized haptic knobs, 9 LCDs | Generic CC/NRPN only | Native DAW/CC control; **not** a SysEx editor |
| **Stereoping Synth Controller** | ~€190 DIY / $450–$585 built | Dedicated 1-synth faceplate | None | Fixed to 1 synth ($500 × N synths); no DAW plugin |
| **Novation SL MkIII** | $599–$799 new (~$330–$400 used) | 5 tiny LCDs, keyboard/seq | Generic CC templates | No SysEx patch editor or recall bridge |
| **TouchOSC / Open Stage Control** | $10–$20 / Free OSS | BYO tablet/browser | DIY scripts only | No declarative profile engine, DB, or MIDI mux |
| **Zynthian (Pi 5)** | DIY kit (Vangelis OS) | Small Pi screen + 4 encoders | PoC `.syx` sender only | Standalone synth/groovebox focus |
| **Patch Base** (Coffeeshopped) | $49.99 + $24.99/ea or ~$79.99/yr | macOS / iPadOS **standalone** | 107+ editors (v4 Sept 2026 added P2K; XL-7 seq pending) | **No AU/VST3**; fights DAW ports |
| **Edisyn** (`eclab/edisyn`) | Free OSS (Java) | Cross-platform **standalone** | ~70 families incl. **full P2K + XL-7/MP-7/PX-7** | **No AU/VST3**; manual IAC/loopMIDI; Swing UI |
| **Ctrlr / CtrlrX** | Free OSS (JUCE) | VST3/AU/AAX + Standalone | Scattered community panels | Panels own raw ports (contention/bitrot) |
| **Midi Quest 13** | $249 / $349 / $479 | VST3/AU/AAX + Standalone | 1,000+ devices incl. P2K | Recall exists, notorious for port locks, SysEx choke & sleeping-plugin bugs |
| **AURA Plugins** | $39.95–$69.95/synth | VST3/AU/AAX + Standalone | **None** | Strong recall UX; closed, single floating window |
| **Elektron Overbridge** (v2.26.10) | Free w/ Elektron HW | VST/AU/AAX + USB audio | Elektron HW only | Gold standard UX (unreplicable w/o USB audio) |
| **OsTIrus / DSP56300** | Free (user supplies ROM) | VST3/AU/CLAP/LV2 | Virus TI emu (strategic signal) | Shows DSP-based synths face emulation risk; custom-ASIC (P2K/XL-7) & analog/hybrid racks stay durable |
| **Prodatum / Proteusific / Pistol Instruments / `haxloader` / `emu.tools`** | Free / OSS / WebMIDI | Standalone / Browser | Rich P2K & XL-7 tools | Proves active E-MU community; **zero DAW recall or Priority MUX** |

### 3.2 The Whitespace & Viability Verdict
Every existing tool forces a trade-off between *port-fighting standalone editors*, *cramped floating DAW windows*, and *$400–$650+ single-box controllers*. **Nothing in 2025/2026 combines:**
1. Exclusive-ownership MIDI hub with priority muxing,
2. Declarative multi-synth profiles (2-way + 1-way legacy + golden SysEx tests),
3. Zero-cost BYO large 2nd screen (iMac Linux kiosk = iPad = Pi), and
4. Thin AUv2 (`aufx`) + VST3 + CLAP total-recall bridge holding zero raw MIDI ports.

**Key Risk Guardrails:**
- **No bundled ROMs/firmware:** Ship only clean-room parameter maps, UI metadata, and user-dumped patch storage.
- **Target durable hardware first:** Custom-ASIC ROMplers (E-MU P2K/XL-7, Morpheus), analog/hybrid racks (Matrix-1000, Microwave, ESQ-M), and beloved physical workstations — harder to displace than DSP56300 synths.
- **Design for 1-way "deaf" synths from Day 1:** Older gear (e.g., Matrix-1000, TX81Z) lacks live knob echo or fast dump handshakes.

---

## 4. Reference Architecture PatchScreen

### 4.1 Recommended System Topologies

**Topology A (Default — +0.00 ms 2nd-CPU latency, `<0.2 ms` virtual-port MUX hop, zero 2nd-CPU crash impact):**
```mermaid
flowchart LR
    subgraph WS["Primary Workstation (macOS)"]
        DAW["Logic Pro / Reason<br/>(External Instrument + Audio Return)<br/>RAW AIF MIDI Port DISABLED in Prefs"]
        VPORT["Virtual MIDI Port<br/>'PatchScreen XL-7' (midir, &lt;0.2 ms)<br/>(Win: Win11 MIDI Svc / loopMIDI)"]
        BRG["PatchScreen Bridge<br/>(AUv2 / VST3 / CLAP)<br/>NO raw MIDI port"]
        HUB["patchscreen-hub Daemon (Rust)<br/>SOLE Physical Port Owner<br/>Q0–Q3 MUX · Shadow State<br/>SQLite FTS5 · WS :48100"]
        AIF["Audio Interface<br/>(Analog I/O + Physical USB-MIDI)"]
        DAW <-->|"100% of Q0/Q1 Notes, Clock &amp; CCs<br/>(Echoed XL-7 In back to DAW)"| VPORT
        VPORT <-->|"Enters Q0/Q1/Q2"| HUB
        DAW <-->|"Analog Audio Return &amp; PDC"| AIF
        BRG <-->|"ws://127.0.0.1:48100<br/>State, Transport &amp; Recall"| HUB
        DAW -.->|"Host Automation<br/>&amp; Project Chunk"| BRG
        HUB <-->|"CoreMIDI (Single Owner)<br/>Q0+Q1+Q2+Q3 Serialized"| AIF
    end

    subgraph HW["Vintage Synth Hardware"]
        XL7["E-MU XL-7 Command Station<br/>(1× MIDI In · 2× Out A/B · Skip USB 1.0)<br/>Multi · Rechan=Never · Local=Off<br/>1 Shared Edit Buffer · 512 Flash User Slots"]
    end

    subgraph KIOSK["2nd CPU (Intel iMac · Linux Kiosk)"]
        UI["Cage Wayland + Chromium Kiosk<br/>60/120 fps Optimistic Web UI<br/>16-Knob / 16-Track Faceplate"]
    end

    AIF <-->|"5-pin DIN MIDI (31.25 kbps)<br/>All Q0–Q3 arbitrated"| XL7
    XL7 -->|"Analog ¼\" Audio (L/R + Aux)"| AIF
    HUB <-->|"Wired GbE · WebSocket RFC 6455<br/>(&lt;0.5–1 ms RTT, UI State Only)"| UI
```

**Topology B (Optional Far-Rack Mode, >10 m runs — +0.5–1.8 ms):** Workstation `patchscreen-hub` still exposes the `"PatchScreen XL-7"` virtual port to the DAW (so raw physical ports stay unshared) and bridges `Q0+Q1+Q2+Q3` over wired GbE via **Network MIDI 2.0 (`M2-124-UM`, RTP-MIDI fallback)** to the headless **`patchscreen-agent` (`SCHED_FIFO`)** on the Linux 2nd CPU. The **`Q0–Q3` Priority MUX performs final UART-adjacent arbitration on `patchscreen-agent`**; analog audio still runs directly over balanced TRS into the Workstation interface.

### 4.2 E-MU XL-7 Edit-Buffer Physics, Port Asymmetry & Two-Tier Total Recall

Verified against the *E-MU Proteus 2000 Family MIDI SysEx Specification v2.2* and Command Station hardware architecture:

1. **Literally ONE Shared 4-Layer Preset Edit Buffer:** The XL-7 does **not** have 16 independent per-channel edit buffers. It has **one shared Edit Buffer** addressed via remote context selectors independent of the physical front panel:
   - `MULTIMODE_CHANNEL_SELECT`: ID **`129`** (`01 01` LE), range `0..15` on XL-7 single DIN In (`0..31` on dual-input P2K rack).
   - `PRESET_SELECT`: ID **`897`** (`01 07` LE), range `-1..255` — **`-1` (`7F 7F`) targets the single Edit Buffer** (`F0 18 0F 00 55 01 02 01 07 7F 7F F7`, 12 B).
   - `LAYER_SELECT`: ID **`898`** (`02 07` LE), range `-1..3` — **`-1` = All Layers**, `0..3` = Layers 1–4 (`F0 18 0F 00 55 01 02 02 07 02 00 F7`, 12 B = Layer 3).
   - The Hub tracks a **3-tuple stateful context `(multimode_channel, preset_select, layer_select)`** for both encoding and decoding.
2. **User Presets Are Non-Volatile Flash (NO Battery):** All 512 User slots (`User Bank 0..3`, 128 each = global `0..511`; `CC0=0, CC32=0..3`) live in **onboard Flash memory** (`E28F640J3A`-class, no CR2032 coin cell). Flash has finite erase/write endurance (~100K cycles typical) and triggers periodic **"Compact Flash ROM"** pauses under heavy writes. **Never** auto-write User Flash during live knob tweaks, scrubbing, or patch auditions.
3. **Physical Port A/B Asymmetry (XL-7 vs. P2K Rack):** Unlike the Proteus 2000 rack (**2× physical `MIDI In A/B`** = 32 incoming channels), the **XL-7 Command Station has ONLY 1× physical `MIDI IN`** (16 incoming channels) + **2× physical outputs (`Out A/B`)** for its internal sequencer. Thus `emu.xl7_command_station` declares **`multitimbral_parts: 16`**. (Dual-input rack profiles declare `32` mapped across two distinct physical DIN endpoints — never multiplexing 32 channels onto one DIN cable.)
4. **Device ID `0x7F` Broadcast Policy:** Allow `0x7F` **only** for initial Universal Identity Inquiry (`F0 7E 7F 06 01 F7`) discovery. Once discovered, pin a unicast `device_id` (`0x00..0x7E`, default `0x00`) and **refuse `0x7F`** on all parameter writes and dump requests (`0x11`/`0x1D`/`0x61`) to avoid silently overwriting sibling Proteus units or causing simultaneous reply collisions on shared MIDI Thru chains.

**Two-Tier Total-Recall Strategy:**

| Tier | When Used | Flash Writes | Wire Commands & Exact Time (Stopped, 16 Ch) |
| :--- | :--- | :---: | :--- |
| **Tier 1: Fast Setup + Quick-Edit Macros** *(Default, ~95% of songs)* | Unedited or macro-tweaked ROM/User patches (Bank/PC, Vol `CC7`, Pan `CC10`, Ch Enable `07 01`, Arp, **Quick-Edit knobs `A–P` default CCs**: `74, 71, 25, 26, 73, 75, 85, 72, 78, 77, 27, 28, 1, 3, 82, 83`). | **0** | `14 B/ch` minimal (`224 B` = **`71.7 ms`**); `62 B/ch` w/ all 16 full CCs (`992 B` = **`317.4 ms`**, `240.6 ms` w/ RS). Diff-on-recall = **`0 B`**. **`<0.5 s` SLA applies here.** |
| **Tier 2A: Single-Channel Deep Edit** *(Zero Flash Wear)* | **1 channel** has unsaved deep 4-layer edits (Z-Plane, DAHDSR, LFO, 24 PatchCords). | **0** | Tier 1 + `PRESET_SELECT = -1` + sparse diff-only **`K=8`** batched SysEx (`40 B` = `12.80 ms` = `1.60 ms/param`; e.g. 24 params = `120 B` = **`38.4 ms`**). |
| **Tier 2B: Multi-Channel Deep Edits** *(Opt-In Scratch Slots)* | **2–16 channels** carry distinct unsaved deep 4-layer edits simultaneously. | **Cache-miss only** *(SHA-256 Lease)* | Explicit user-opted-in scratch range (e.g., **`User Bank 3`, slots `112..127` = `User 496..511`**, `Memory Protect = Off`). Hub caches `slot → SHA-256`; **cache hit = `Bank+PC` only (`0` writes, `<0.5 s`)**. **Cold `Q3` dump (`1,494–1,502 B` payload → 9 msgs = `1,619–1,627 B` wire + `8 × 150 ms` empirical upload pause + ROM-ID-preserving `0A 01` unlock footer):** **`~1.72 s/ch` (`27.49–27.53 s` ≈ `~27.5 s`/16 cold ch)** @ 0/50 ms (`max(150, pkt_delay_ms)`) · **`~2.92 s/ch` (`46.7 s`/16 ch)** @ 300 ms *(cancelable progress UI; never claim `<0.5 s` for cold 16-ch Flash dumps)*. |

> **Safe Unlock Footer (`ID 138` / `0A 01`):** Edisyn (`EmuProteus2000.java:2915–2918`) hardcodes `F0 18 0F 00 55 01 02 0A 01 00 00 F7` after working-memory uploads, which **hardcodes `dev = 0x00`** and writes **`00 00` (`ROM ID 0 = User`)** to channel-scoped `MULTIMODE_PRESET_ROM_ID` (ID `138`, verified via `Proteus+CurrentSetupDump.swift:483`) — clobbering any channel playing a ROM preset (e.g., XL-7 ROM ID `14` = `0E 00`). Our Hub **substitutes `$device_id` and restores the target channel's true ROM/User bank ID** (or `00 00` when targeting User/scratch slots).

### 4.3 The Four Modular Layers

1. **Layer 1 — Declarative Synth Profile Engine (`patchscreen.profile/v0.1`):**
   - YAML profiles declare `meta`, `capabilities` (`two_way`, `max_pairs_playing/idle`, `packet_delay_ms`, `max_sysex_bps`), `setup_checklist`, `addressing` (`stateful_context_select` vs. `hierarchical_4byte_addr` vs. `single_part`), `dumps` (`open_loop` / `closed_loop_ack` / `manual_receive_only`), `parameters[]`, semantic `ui.blocks[]`, and CI **`golden_tests[]`**.
   - Built-in pure byte-transform & checksum hooks (`u7`, `i7_offset64`, `u14_le`, `i14_twos_comp_le`, `nibblize_le/be`, `emu_ones_comp_7f_skip` = 1's complement of the **arithmetic sum** `(~(sum & 0x7F)) & 0x7F` — **NOT XOR**; `roland_mod128_checksum`, `yamaha_twos_comp_7bit`) handle manufacturer dialects with zero app rewrites.
   - Verified byte-exact examples in the architecture blueprint (sourced from `EmuProteus2000.java`):
     - **Profile #1 — E-MU XL-7:** `layer1filtfreq=1538` (`02 0C`, `0..255`), `layer1filtq=1539` (`03 0C`, `0..127`), `arp.note=1028` (`04 08`), `arp.velocity=1029` (`05 08`) — Layers 1–4 share wire IDs expanded via CSV `layer_context` (`0..3`) into distinct `parameters[]` indices; `F0 18 0F 00 55 01 02 04 08 05 00 F7` (12 B `K=1` `PRESET_ARP_NOTE=5`), `F0 18 0F 00 55 01 04 01 01 09 00 07 01 00 00 F7` (16 B `K=2` Ch10 Select + Disable), atomic context-prefixed `F0 18 0F 00 55 01 06 01 07 7F 7F 02 07 01 00 02 0C 54 00 F7` (20 B `K=3` `PRESET_SELECT=-1` + `LAYER_SELECT=1` + Filter Freq `1538=84`), checksum packet `F0 18 0F 00 55 10 04 01 00 41 42 43 44 75 F7`, and safe unlock footer `F0 18 0F 00 55 01 02 0A 01 0E 00 F7` (restoring XL-7 ROM ID `14`).
     - **Profile #2 — Roland JV-1080:** `F0 41 10 6A 12 01 00 10 00 00 6F F7` (4-byte addr + mod-128 checksum `0x6F`).
     - **1-Way Legacy Mode (Matrix-1000 / TX81Z):** `two_way: false`, write-only optimistic shadow state with explicit *"Push Full Snapshot"* action.

2. **Layer 2 — Core MIDI Hub & State Shadow Daemon (Simplified Acyclic 4-Crate Rust Workspace):**
   - Single codebase compiles to **macOS `patchscreen-hub`** (Topology A) and **deferred Phase 3 `patchscreen-agent`** (Topology B) with zero GC pauses:
     1. **`crates/patchscreen-core`** — profile engine + shared `0x53`/JSON wire types + pure byte/checksum hooks (zero async/HTTP/MIDI-IO deps; shared cleanly by Hub AND Bridge).
     2. **`crates/patchscreen-engine`** — unified `Q0–Q3` MUX + atomic context-prefixed `Q2` serializer + separate TX/RX shadow state + `soft_thru`/SysEx strip filter + `rusqlite` FTS5/`slot_leases` DB (100% headlessly testable).
     3. **`crates/patchscreen-hub`** — `midir` CoreMIDI/ALSA virtual+physical ports + `axum`/`tokio-tungstenite` `:48100` server (`Host`/`Origin` + `hub.token` `0600` + `#token=`) + `mdns-sd` + unified CLI (`patchscreen hub`, `patchscreen profile test`, `patchscreen dump`).
     4. **`plugins/patchscreen-bridge`** — standalone DAW Bridge plugin crate (see Layer 3 below).

3. **Layer 3 — Workstation DAW Integration Layer (`plugins/patchscreen-bridge`, Rust `nih-plug` CLAP-only + `clap-wrapper-rs`):**
   - Thin **0-latency stereo pass-through Audio FX** plugin (**AUv2 `aufx`** primary for Logic Pro + **VST3** for Reason + **CLAP**), built using **`nih-plug` CLAP-only (`default-features = false`, `ISC`, maintenance mode; `nice-plug`/`clack` backups)** + **`clap-wrapper-rs` `0.18.0` (`MIT OR Apache-2.0`, max 4 AUv2/binary, pinning `free-audio/clap-wrapper` Issue #490 Logic pre-init `RestoreState` fix)** + **Steinberg MIT VST3 SDK 3.8.0+** + **Apple `AudioUnitSDK` (`Apache-2.0`)**. Fallbacks: direct CMake `clap-wrapper`, or thin native C++ CLAP/VST3/AUv2 bridge (~400–800 LOC). *(Avoids legacy GPLv3 `vst3-sys` & JUCE 8 licensing.)* Holds **zero raw MIDI ports** and **never emits raw SysEx into the DAW MIDI bus**.
   - **Strict real-time safety:** Audio `process()` performs **zero heap allocations, zero mutex locks, and zero socket/async calls** — 1 dedicated `std::thread::spawn` runs plain synchronous **`tungstenite`** (NO `tokio` runtime inside Logic `AUHostingService` or Reason!; authenticates via `~/.patchscreen/hub.token` `0600`) communicating over lock-free SPSC **`rtrb v0.4.1` (`MIT OR Apache-2.0`)** ring buffers + atomics, passing audio through cleanly if the Hub is offline/restarting.
   - **Logic Pro:** Load Logic's built-in `External Instrument` + insert **Bridge (AUv2 `aufx`)** on the *same* single track — notes, audio return, PDC, Logic FX, total recall, and automation all live in one place.
   - **Reason:** Pair `External MIDI Instrument` with a monitored `Audio Track` + insert **Bridge (VST3)** on that Audio Track.
   - Stores sparse JSON chunk (`patchscreen.chunk/v1`) inside the DAW project, exposes **128 static automation slots** (**32 fixed canonical macros + 96 `User Macro 1..96`** — no broken dynamic host-lane rename promises; Logic Smart Controls / Reason Combinator handle aliasing), recommends **1 active Master Multi-Bridge (`mode: "multi"`) carrying a shared `project_key`** to resolve uninstantiated Logic dormant tracks (manual `:48100` recall fallback if 0 instances run), and connects over `ws://127.0.0.1:48100`.

4. **Layer 4 — 2nd-CPU Dedicated Synth Screen (Linux iMac Kiosk):**
   - Hub-served web SPA running inside minimal Linux **`Cage` Wayland + Chromium `--kiosk`** (~250–450 MB RAM, ~8 s boot, GPU-accelerated Mesa rendering).
   - **Zero-deploy updates:** Hub sends `ui_bundle_hash` on WS connect; kiosk silently reloads when idle after an update. Same URL works instantaneously on an **iPad, Pi touchscreen, or backup Mac browser** if the iMac is offline.
   - **XL-7 Ergonomic Faceplate:** Persistent 16-Track channel strip (matching the 16 physical Track buttons + Bridge ownership dots + **single Edit-Buffer focus badge**), 4×4 physical knob mirror switching cleanly between **Quick Edit** and **Mixer** modes, **non-motorized pickup/divergence ghost rings**, full-size Z-Plane filter / 3× DAHDSR / 2× LFO / 24-PatchCord views, and a live first-run setup checklist (`Multi`, `Rechannelize = Never`, `Local Control = Off`, `Packet Delay = 0 ms`, **raw physical MIDI port disabled in DAW prefs**, and optional `Memory Protect = Off` only for Tier 2B scratch slots).

---

## 5. Pragmatic Phased MVP Roadmap

| Phase | Timeline | Deliverables | Exit Criteria |
| :--- | :---: | :--- | :--- |
| **M0.5: AUv2/VST3 Toolchain Smoke Spike** | **Day 2–3** | ~50-line dummy 0-latency pass-through `plugins/patchscreen-bridge` (`.clap`, `.component` `aufx`, `.vst3`) via `nih-plug` + `clap-wrapper-rs 0.18.0` **before** building engine/recall logic. | Passes `auval -v aufx` + loads cleanly in Logic Pro & Reason. |
| **Phase 1A: Core Hub + XL-7 Profile + Zero-Node Shell** | **Weeks 1–3** | 4-crate Rust workspace (`patchscreen-core`, `patchscreen-engine`, `patchscreen-hub`, `plugins/patchscreen-bridge`); virtual port `"PatchScreen XL-7"` w/ SysEx strip & `soft_thru: "auto"`; `Q0–Q3` MUX + atomic context-prefixed `Q2`; separate TX/RX shadow state; SQLite+FTS5; WS `:48100` w/ `Host`/`Origin` + `hub.token` `0600`; `emu_xl7.synth.yaml` + CSV (`layer_context`) + `golden_tests[]`; zero-Node plain `ES2017` Shell skeleton. | `+0.00 ms` 2nd-CPU / `<0.2 ms` virtual-port live RTL; 4-knob sweep + MIDI Clock HOL `≤3.84 ms` steady-state (`≤7.68 ms` ctx switch); `0xFE`/free-running `0xF8` ignored by `playing` logic; 100% golden SysEx & arithmetic-sum checksum pass on live XL-7. |
| **Phase 1B: Zero-Port DAW Recall Bridge (Variant A Flagship)** | **Weeks 4–7** | `plugins/patchscreen-bridge` (`nih-plug` `default-features = false` + `clap-wrapper-rs 0.18.0` + 1 `std::thread` sync `tungstenite` — no `tokio`!; `rtrb v0.4.1` RT safety; `Info.auv2.plist` `resourceUsage` for `network.client` + `~/.patchscreen/hub.token`); **Two-Tier Recall** (Tier 1 + 2A + opt-in SHA-256 cached Tier 2B `User 496..511` w/ ROM-ID-preserving `0A 01` footer); **128 static slots** + Master Multi-Bridge `project_key`. | **Tier 1 / 2A / cache-hit** recall restores XL-7 in **`<0.5 s`** (`0 B` / `0` Flash writes unchanged); **cold 16-ch Tier 2B** completes cleanly w/ cancelable progress (**`~27.5 s`** @ `150 ms` pause); passes `auval` + Logic/Reason reload w/ zero raw-port conflicts. |
| **Phase 2: Universal 2-Screen Web UI & Linux iMac Kiosk (Variant B Layer)** | **Post-v0.1** | Razor-thin 2-screen Universal UI (`Preact v10` / Vanilla TS compiled to **`ES2017/ES2018`, `target: safari12`**) + optional XL-7 16-knob/16-track faceplate inside minimal Linux **`Cage` + Chromium kiosk** (also works on iPad iOS 12–15 Safari). | 60 fps zero-rubber-band drags on old iPads & Linux iMac kiosk; Pin/Follow never hijacked by DAW playback. |
| **Phase 3: Profile SDK, Multi-Synth & Standards (Variant C Layer)** | **Later** | Public JSON Schema + user-local importers; **Profile #2** (Roland JV-1080) + **Profile #3** (Matrix-1000 or TX81Z 1-way mode); optional **Topology B** Linux `patchscreen-agent` (`zmidi-net` MIT alpha `M2-124-UM` + clean-room RTP-MIDI fallback); additive **MIDI-CI PE v1.1** gateway & **OSCQuery**. | Adding JV-1080 requires **0 lines** of core app code; Topology B adds `≤1.8 ms` / `<±0.8 ms` jitter over wired GbE; zero bundled ROMs. |

---

## 6. Detailed Swarm Research Artifacts

Full deep-dive notes, calculations, YAML snippets, SQL schemas, and source citations are summarized from the original Phase 0 research scratch notes:
- `protocols.md` — MIDI 2.0 / MIDI-CI, Network MIDI 2.0 vs RTP-MIDI vs WS/OSCQuery/gRPC, AoIP comparison, and AU/VST3/CLAP/RE IPC details.
- `latency.md` — Byte-level 31.25 kbps wire math, E-MU `MIDI SysEx Packet Delay` impact, audio interface RTL tables, Topology A/B/C budgets, and exact `Q0–Q3` MUX spec.
- `market.md` — Verified 2025/2026 prior-art matrix (hardware controllers, editors, DAW bridges, E-MU community tools), whitespace analysis, and commercial/OSS verdict.
- `architecture.md` — Draft `patchscreen.profile/v1` YAML examples (normative schema is now `patchscreen.profile/v0.1` in `SPEC.md`), Rust workspace layout, MUX pseudocode, SQLite schema, DAW chunk format, kiosk ergonomics, and failure-mode matrix.
- `redteam-hw-midi.md` — Adversarial red-team audit resolving the CoreMIDI virtual-port MUX bypass, `midir` Windows fallback, XL-7 single Edit Buffer / Flash Two-Tier Recall physics, `0xF8`/`0xFE` transport precedence, Port A/B asymmetry, and `0x7F` broadcast pitfalls.

## 7. Next Immediate Decisions to Kick Off Phase 1A
1. Confirm your **audio/MIDI interface model** (to verify live RTL @ 64 samples & USB-MIDI SysEx reliability).
2. Confirm your **old Intel iMac year/GPU** and whether wired **Gigabit Ethernet** can link it to your main Mac.
3. Verify your XL-7 baseline settings (`MIDI Mode = Multi`, `Rechannelize MIDI In = Never`, `Local Control = Off` if MIDI Out connected back, **raw physical USB-MIDI port disabled inside Logic/Reason MIDI prefs**, unicast SysEx `Device ID = 0x00`, and `Memory Protect = Off` *only* if opting into Tier 2B scratch slots `User 496..511`).
4. Start Phase 1A by initializing the `patchscreen` Rust workspace and validating `emu_xl7.synth.yaml` golden SysEx vectors against your XL-7.
