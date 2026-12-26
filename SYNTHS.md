# Supported Synthesizers & Public Request Board

PatchScreen uses **clean-room, declarative YAML profiles** (`CC0-1.0` open specification, `MIT OR Apache-2.0` profiles) to unlock touchscreen editing, fast patch browsing, safe hardware backups, and DAW total recall for vintage and modern **5-pin DIN MIDI** hardware—without custom C++/Java/Lua driver code per synth.

> **Don't see your synth yet? Let your AI build its faceplate with PatchScreen's real hardware controls.**  
> - **Browser-only (zero Terminal/Git):** Grab the copy-paste prompt in **[docs/BUILD-MY-SYNTH-PROMPT.md](docs/BUILD-MY-SYNTH-PROMPT.md)**, preview/validate in the **Browser Panel Sandbox** ([`ui/showcase/index.html`](ui/showcase/index.html)), and submit via our **[Panel Submission Issue Form](.github/ISSUE_TEMPLATE/panel_submission.yml)**.  
> - **AI Coding Apps (Claude Code, Codex, Cursor, Gemini CLI, Antigravity):** Point straight at **[AGENTS.md](AGENTS.md)** ([`CLAUDE.md`](CLAUDE.md)) for the complete `patchscreen.panel/v1` Component Cheat Sheet and 5-step PR recipe.  
> - **Just want to request a synth?** **[Open a Synth Request Issue](../../issues/new?template=synth_request.yml)** (or 👍 an existing issue), or see **[docs/CONTRIBUTING_PROFILES.md](docs/CONTRIBUTING_PROFILES.md)**.

---

## 1. Two-Axis Verification Badges (`Protocol Readiness` × `Panel Fidelity`)

We label MIDI protocol accuracy and visual faceplate accuracy **independently** so musicians always know what works today and never mistake a pretty AI draft for a hardware-tested driver:

### Axis 1 — Protocol Readiness (`profiles/*.synth.yaml`)

| Badge | Meaning |
| :--- | :--- |
| **`hardware_verified`** | Deep parameter profile + hardware bank pull/backup/write verified end-to-end on physical hardware over 5-pin DIN MIDI (model + firmware logged). |
| **`official_beta (full)`** | Full parameter dictionary & golden SysEx byte vectors passing in simulator/CI; queued for physical hardware sign-off (`Gate R1`/`R3`). |
| **`community_beta`** | Community-contributed profile passing `patchscreen profile test` & `profile sim` with clean-room golden tests; awaiting maintainer hardware check. |
| **`storage_stub`** | Architecture proof (6–22 starter parameters + validated `.syx` dump/checksum round-trip in `profiles/`, or ≥25 live CC/NRPN parameters awaiting verified `storage:`); needs full parameter/storage completion before `full` promotion. |
| **`draft`** | Work-in-progress or AI-drafted profile; passes basic load checks, unverified offsets marked `# UNVERIFIED`. |
| **`requested`** | Prioritized for upcoming core or community profile authoring. |

### Axis 2 — Panel Fidelity (`panels/*.panel.yaml`)

| Badge | Meaning |
| :--- | :--- |
| **`hardware_matched`** | Front-panel layout, control types, and live behavior matched control-by-control on a physical unit. |
| **`visual_verified`** | Declarative `patchscreen.panel/v1` blueprint passes `patchscreen panel test` and was visually inspected by a human against the real synth. |
| **`ai_draft`** | AI-generated starting point passing schema, param-reference, hygiene, and grid-collision checks; awaiting visual/hardware inspection. |
| **`—`** | No declarative `panels/*.panel.yaml` yet (uses the universal schema-driven Standard view). |

---

## 2. Current In-Repository Profiles (`profiles/`) & Panels (`panels/`)

| Manufacturer & Model | Profile / Panel Files | Axis 1: Protocol Readiness | Axis 2: Panel Fidelity | Mapped Params | Storage Tier | Modular / Expansion & Variant Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **E-MU XL-7 Command Station** *(Reference Synth #1)* | [`emu_xl7.synth.yaml`](profiles/emu_xl7.synth.yaml) + [`emu_xl7_params.csv`](profiles/emu_xl7_params.csv)<br>[`emu_xl7.panel.yaml`](panels/emu_xl7.panel.yaml) · [`emu_xl7_twister_companion.panel.yaml`](panels/emu_xl7_twister_companion.panel.yaml)<br>Overlay: [`emu_rom_composer.overlay.yaml`](profiles/overlays/emu_rom_composer.overlay.yaml) | **`official_beta (full)`** *(`LiveDinTransport` wired; `H1` physical DIN sign-off next)* | **`visual_verified`** | **736** *(50 / 736 on panel; 64 / 736 on Twister companion)* | `S3` (Slot R/W + Fast Name Scan) | Supports **1–4 internal SIMM ROM slots** (`patchscreen.overlay/v1` live `/overlays` runtime + `emu.rom.composer` shipped; physical `0x0A/0x09` DIN capture in `H1`). |
| **E-MU Proteus 2000** *(+ P2K Rack Family: Audity 2000, Orbit-3, Virtuoso 2000, B-3)* | [`emu_proteus2000.synth.yaml`](profiles/emu_proteus2000.synth.yaml) + [`emu_xl7_params.csv`](profiles/emu_xl7_params.csv)<br>[`emu_proteus2000.panel.yaml`](panels/emu_proteus2000.panel.yaml)<br>Overlay: [`emu_rom_composer.overlay.yaml`](profiles/overlays/emu_rom_composer.overlay.yaml) | **`official_beta (full)`** *(1:1 736-param parity; `14/14` golden + `SIM PASS`; `H1` DIN next)* | **`visual_verified`** | **736** *(53 / 736 on 1U panel)* | `S3` (Slot R/W + Fast Name Scan) | **1–4 SIMM ROM slots** + **dual MIDI IN `A/B` (32-part multitimbral)** (`1..32` UI Multi Mixer, `MidiPortPool` `Port A+B` routing, live `/mixer` wire emit, and 1U rack faceplate all shipped). |
| **Korg MS2000** *(MS2000 / MS2000R VA Dogfood)* | [`korg_ms2000.synth.yaml`](profiles/korg_ms2000.synth.yaml)<br>[`korg_ms2000.panel.yaml`](panels/korg_ms2000.panel.yaml) | **`draft`** *(42 live CCs + 13 `0x58` `CC 6`-scaled NRPNs + `297 B` `0x40` `$korg_3n` `packed_7to8_lsb` `SIM PASS`; `54/54` stored `field_map`)* | **`ai_draft`** | **55** *(55 / 55 on panel)* | `S1` (Edit-Buffer R/W + Live CC/NRPN) | Schematic-matched 35-pot all-rotary `KLM-2181/2182` faceplate (`0` fake linear faders), `bool_threshold64`/`bucket_128`/`linear_127` CC & NRPN scaling, live `mod_matrix` (`VP 1–4`), `led_cycle` wave/mod selectors, and `64/64` live Twister bindings ([`twister_korg_ms2000.map.yaml`](controllers/twister_korg_ms2000.map.yaml)). |
| **Waldorf Q** *(Q / Q+ / Q Rack VA & Wavetable)* | [`waldorf_q.synth.yaml`](profiles/waldorf_q.synth.yaml)<br>[`waldorf_q.panel.yaml`](panels/waldorf_q.panel.yaml) | **`draft`** *(99 live CCs w/ `16..112` octave tables + 12 `10 B` `u14_be` `SNDP` `0x20` `$channel` Fast Mod `1F–4F` params; `2/2` golden)* | **`ai_draft`** | **111** *(111 / 111 on panel)* | `S0` (Software Library + Live CC/`SNDP`) | 16-part `channel_indexed` German VA/Wavetable/Comb/PPG engine (`F0 3E 0F`); 100% `encoder` faceplate maps Osc 1–3 (`0=Off` + `Alt 1/2` WT), `5×2` Level & `F1..F2` Balance Mixer, Dual Filters (`8=Notch 12dB`, Comb±, PPG LP, FM & Pan), `ADS1DS2R` Envs 1–4, LFOs 1–3, Fast Mod `1F–4F`, and Dual FX. |
| **Moog Subsequent 37** *(+ Sub 37 Paraphonic Analog)* | [`moog_sub37.synth.yaml`](profiles/moog_sub37.synth.yaml)<br>[`moog_sub37.panel.yaml`](panels/moog_sub37.panel.yaml) | **`draft`** *(71 verified Moog MIDI CCs + 5 12-byte 14-bit `u14_be` NRPN Mixer Source Mutes; `3/3` golden)* | **`ai_draft`** | **76** *(76 / 76 on panel)* | `S0` (Software Library + Live CC/NRPN) | Zero-tab paraphonic analog faceplate exposing `mod_wheel`, Glide/Arp, Dual Mod Busses (bipolar depths + `rotary_detent` Source/Dest + `led_cycle` Range/Target), Duo Osc 1/2 (`CC 74/75` octaves, Sync), 5-ch CP3 Mixer w/ illuminated `ON` mutes, `6–24 dB` Ladder Filter + Post-Ladder Multidrive, and **6-stage DAHDSR** Envelopes. |
| **Yamaha DX7** *(Flagship #1 · + TX7 / TX802 6-Op FM)* | [`yamaha_dx7.synth.yaml`](profiles/yamaha_dx7.synth.yaml)<br>[`yamaha_dx7.panel.yaml`](panels/yamaha_dx7.panel.yaml) | **`draft` / `community_beta` storage** *(Complete `145/145` `VCED` Grp `0/1` + `163 B` Edit Buffer + `4,104 B` `VMEM` `SIM PASS`; `4/4` golden)* | **`ai_draft`** | **145** *(145 / 145 on panel)* | `S2-Bank` + `VCED` (`VMEM` 32-Voice + `163 B` Edit Buffer) | Complete `145/145` FM voice editor: all **32 authentic 6-Op DX7 algorithms** (`fm_algo`), `01–32` `seven_seg` LED, Quick Mixer/Ratio bank, tabbed `OP 1–6` + `Pitch EG` with **inverted-rate 4-rate/4-level `curve_env`**, `163 B` `VCED` audition, and 32-slot `VMEM` indexing. |
| **Access Virus C** *(Flagship #2 · + Virus B / TI Overlay)* | [`access_virus.synth.yaml`](profiles/access_virus.synth.yaml)<br>[`access_virus.panel.yaml`](panels/access_virus.panel.yaml)<br>Overlay: [`access_virus_ti_banks.overlay.yaml`](profiles/overlays/access_virus_ti_banks.overlay.yaml) | **`official_beta (full)`** *(`134/134` Page A CC/`0x70` + Page B `0x71` `$virus_part` + `267 B` Single Dump `SIM PASS`; `3/3` golden)* | **`ai_draft`** | **134** *(134 / 134 on panel)* | `S2` (Single-Packet R/W + Edit Buffer) | 16-part VA flagship covering Osc 1–3, 16-voice Unison, 6-ch Mixer, Dual Filters + all 15 Saturation curves (`0..14` + Env Polarity), **5-stage ADSTR** `curve_env`, LFOs 1–3 + Clocks, live 9-route **`Assign 1–6` `mod_matrix`**, 32-pattern Arp, 3-Band EQ, Distortion, 6-stage Phaser, Chorus, 27-mode Delay/Reverb, `RAM A–B` / `ROM C–H`, and Virus TI `30`-bank (`3,840`-patch) overlay. |
| **Clavia Nord Lead 2X** *(Flagship #3 · + Nord Lead 2 / Rack 2X)* | [`clavia_nord_lead_2x.synth.yaml`](profiles/clavia_nord_lead_2x.synth.yaml)<br>[`clavia_nord_lead_2x.panel.yaml`](panels/clavia_nord_lead_2x.panel.yaml) | **`draft`** *(43 `channel_indexed` CCs + `139 B` `NibblizeLe` `SIM PASS`; `42/42` stored `field_map`; `2/2` storage golden)* | **`ai_draft`** | **43** *(43 / 43 on panel)* | `S2` (`139 B` `NibblizeLe` Slot R/W) | 4-Slot (`Slot A–D`) Swedish VA faceplate with `3-digit` `seven_seg` LED, `mod_wheel`, Poly/Legato/Mono, Unison, 9-state LFO 2/Arp, bipolar AD Mod Env, 10 tactile `led_cycle` selectors, `[-60, 60]` `value_offset: -60` Osc 2 Pitch, and `139 B` `F0 33` Single Patch R/W preserving all 25 signed Wheel/Velocity Morph deltas bit-for-bit. |
| **Roland JV-1080** *(+ JV-2080 / XP-50/60/80 family foundation)* | [`roland_jv1080.synth.yaml`](profiles/roland_jv1080.synth.yaml)<br>Overlay: [`roland_sr_jv80_vintage.overlay.yaml`](profiles/overlays/roland_sr_jv80_vintage.overlay.yaml) | **`storage_stub`** *(`dt1_write` 4-byte SysEx TX/RX ready + `SR-JV80-04` overlay)* | `—` | **6** *(+2 w/ `SR-JV80-04`)* | `S3` (4-byte `RQ1`/`DT1` + Name Scan) | `Q2Serializer` `$addr_4b` (`dt1_write`) TX + `decode_live_edit_sysex` RX + **`SR-JV80-04` Vintage Synth** expansion overlay active; full parameter table queued in `P2`. |
| **Oberheim Matrix-1000** *(+ Matrix-6 / 6R family)* | [`oberheim_matrix1000.synth.yaml`](profiles/oberheim_matrix1000.synth.yaml)<br>Overlay: [`oberheim_matrix1000_v120.overlay.yaml`](profiles/overlays/oberheim_matrix1000_v120.overlay.yaml) | **`storage_stub`** *(`12 / 12` `sedit` `F0 10 06 06` SysEx TX/RX ready + `v1.20` overlay)* | `—` | **12** *(+3 w/ `v1.20`)* | `S2` (Nibblized Slot R/W) | Stock **`v1.11` EPROM** (`50 ms` `Q2` pacing) + **`v1.20` firmware overlay** (`30 ms` `Q2` pacing + extra DCO controls) active; full parameter table queued in `P2`. |
| **Waldorf Blofeld** | [`waldorf_blofeld.synth.yaml`](profiles/waldorf_blofeld.synth.yaml) | **`storage_stub`** *(`22 / 22` MIDI CCs live-edit ready)* | `—` | **22** | `S2` (Single-Packet R/W) | All `22 / 22` starter CCs serialize live in `Q2`; full parameter dictionary + **License SL Sample Option** / user wavetable overlays queued in `P2`. |
| **Sequential / DSI Prophet Rev2** | [`sequential_prophet_rev2.synth.yaml`](profiles/sequential_prophet_rev2.synth.yaml) | **`storage_stub`** *(NRPN + CC live-edit ready)* | `—` | **17** | `S2` (`7→8` Packed R/W) | `Q2Serializer` 7/14-bit `MidiNrpn` (+ CC fallback) live control active; covers **8-voice and 16-voice expanded** units (bi-timbral Layers A/B; deep expansion in `P2`). |
| **Yamaha TX81Z** *(4-Op FM Rack)* | [`yamaha_tx81z.synth.yaml`](profiles/yamaha_tx81z.synth.yaml) | **`storage_stub`** *(`11 / 11` `vced_edit` `F0 43 1n 12` SysEx TX/RX ready)* | `—` | **11** | `S2-Bank` (`VMEM` 32-Voice Splice-Write) | Whole-bank `VMEM` splice-writing + real-time `VCED` parameter-change SysEx TX/RX active; full 4-op FM parameter map queued in `P2`. |
| **Generic MIDI CC Hardware** | [`generic_cc_synth.synth.yaml`](profiles/generic_cc_synth.synth.yaml) | **`draft`** *(Universal `S0` CC template)* | `—` | **8** *(Configurable)* | `S0` (Software Library + Live CC) | Universal CC starter fallback (`ProfileReadiness::Draft` at `<25` params) for any CC-capable hardware synth or pedal before a full SysEx profile exists. |

### 2.1 Shipped Hardware Overlays (`profiles/overlays/`) & Controller Packs (`controllers/`)

- **Declarative Expansion & Firmware Overlays (`patchscreen.overlay/v1`):**
  - [`emu_rom_composer.overlay.yaml`](profiles/overlays/emu_rom_composer.overlay.yaml) — E-MU Composer SIMM ROM ID `4` (`rom_composer` B0/B1 banks for XL-7 & Proteus 2000)
  - [`roland_sr_jv80_vintage.overlay.yaml`](profiles/overlays/roland_sr_jv80_vintage.overlay.yaml) — Roland `SR-JV80-04` Vintage Synth board (`EXP-A` 255-patch banks, filter enum extension, Tone 1 Wave Group `dt1_write` params)
  - [`oberheim_matrix1000_v120.overlay.yaml`](profiles/overlays/oberheim_matrix1000_v120.overlay.yaml) — Oberheim Matrix-1000 Firmware `v1.20` (`30 ms` `Q2` UART pacing override + extra `sedit` DCO controls)
  - [`access_virus_ti_banks.overlay.yaml`](profiles/overlays/access_virus_ti_banks.overlay.yaml) — Access Virus TI / TI2 bank upgrade (`4` writable `TI RAM A–D` + `26` `TI ROM A–Z` = `30` banks / `3,840` patches)
- **Dedicated MIDI Controller Definitions & Synth Maps (`patchscreen.controller/v1` & `patchscreen.controller_map/v1`):**
  - Controllers: [`djtechtools_midi_fighter_twister.controller.yaml`](controllers/djtechtools_midi_fighter_twister.controller.yaml) (`4×4` encoders + RGB/ring feedback) · [`arturia_beatstep.controller.yaml`](controllers/arturia_beatstep.controller.yaml) (`8×2` relative encoders + master) · [`novation_launch_control_xl.controller.yaml`](controllers/novation_launch_control_xl.controller.yaml) (`8×3` pots + `8` faders)
  - Maps & Companion Panel: [`twister_emu_xl7.map.yaml`](controllers/twister_emu_xl7.map.yaml) + [`emu_xl7_twister_companion.panel.yaml`](panels/emu_xl7_twister_companion.panel.yaml) (`64` params across Pages `A–D`) · [`twister_korg_ms2000.map.yaml`](controllers/twister_korg_ms2000.map.yaml)

---

## 3. Built for Expanded, Upgraded & Non-Standard Hardware ("Zero Hard Caps")

Many classic synthesizers in working studios are **not** in stock factory configuration. PatchScreen is architected with **zero hardcoded limits** on parameter counts, bank counts, waveform lists, or multitimbral channels so profiles can adapt cleanly to variable hardware:

1. **Expansion ROMs, Wave Cards & Sample Boards:**
   - *Examples:* E-MU Proteus/Command Station **SIMM ROMs** (up to 4 installed ROMs adding 512–1,024 presets + new waveforms each), Roland **`SR-JV80` / `SRX`** boards, Korg **PCM + Program cards**, Alesis **PCMCIA QCards**, Kurzweil **ROM blocks**.
   - *How PatchScreen handles it:* Profiles declare base factory banks while **Hardware Overlays** (populated automatically via SysEx hardware-config discovery where supported, or toggled manually in `Utility → Synths`) dynamically add extra banks and oscillator waveform names.
2. **Synthesis Plug-In Boards & Third-Party / Updated Firmwares:**
   - *Examples:* Yamaha **`PLG150`** boards (`PLG150-DX`, `PLG150-AN`, `PLG150-VL`) adding entire synthesis engines to a host rack; **Oberheim Matrix-1000 `v1.20`**, **Yamaha DX7 E! / SuperMAX**, or official OS updates that unlock faster MIDI pacing, extra banks, or new filter/modulation parameters.
   - *How PatchScreen handles it:* Profiles can layer firmware/board capability overrides (`packet_delay_ms`, extra semantic blocks, extended parameter ranges) on top of a base model without duplicating 95% of the YAML.
3. **Multi-Port & Multi-Unit Rigs:**
   - *Examples:* Single-cable `16`-channel XL-7 vs. dual-cable `32`-channel Proteus 2000 / Roland XV-5080, or multiple rack units chained with distinct `sysex_device_id` (`0..126`).

---

## 4. Public Request Queue — Next Synth Families Under Consideration

Vote on existing issues with 👍 or **[request a synth here](../../issues/new?template=synth_request.yml)** to help prioritize which families graduate to full profiles next. We prioritize **menu-diving hardware without accurate free VST emulations**:

| Family / Architecture | High-Leverage Candidate Models | Why One Profile Unlocks a Whole Family |
| :--- | :--- | :--- |
| **E-MU Proteus 2000 Expansions & Siblings** | MP-7, PK-6, XK-6, MK-6, Mo' Phatt, Planet Earth, Vintage Pro, Orbit-3, Virtuoso 2000, Audity 2000 | Same `F0 18 0F <dd> 55` 14-bit engine; primarily ROM ID + waveform/bank overlay tables. |
| **Roland 90s/00s PCM & LA Racks** | JV-2080, XV-3080, XV-5080, XV-5050, JD-990 *(+ Vintage Synth card)*, D-50 / D-550, MKS-50 / MKS-70 / MKS-80 | Shared Roland `RQ1`/`DT1` addressed checksum model + `SR-JV80` / `SRX` board overlays. |
| **Yamaha FM, AWM & TG/SY Vector Racks** | DX7 / DX7II / TX802, TX816, TG77 / SY77 / SY99, TG55, TG33 / SY22, FS1R, Motif Rack (+ `PLG150` boards) | Reuses `bank_container` (`VMEM`) and Yamaha parameter-change / block dump primitives. |
| **Korg AI / AI² / HI Workstations & Racks** | M1 / M1R, Wavestation (EX / A/D / SR), 01/W, X5DR, Trinity / TR-Rack, Triton Rack,DW-8000 / EX-8000 | High-value menu-diving classics with PCM/Program card slots and packed 7-to-8 bit SysEx dumps. |
| **Ensoniq, Kawai, Alesis & Kurzweil** | Ensoniq ESQ-1 / ESQ-M / SQ-80 / VFX / MR-Rack, Kawai K1 / K4 / K5000R, Alesis QS6/7/8/R (+ QCards) / Andromeda, Kurzweil K2000R / K2500R | Iconic hardware engines with cramped 2-line displays and loyal hardware communities. |
| **Modern Desktop / Compact Analog & Hybrid** | Sequential Prophet-6 / OB-6 / Take 5 / Mopho / Tetra, Elektron Analog Four / Keys (DIN), Novation Peak / Summit, Waldorf Pulse 2 / M / Kyra | NRPN + packed `7→8` SysEx templates already proven in `patchscreen-core`. |

---

## 5. How to Request a Synth, Expansion Overlay, or Feature

1. **Request or Upvote a Synth:**
   - Check **[Issues (`synth-request`)](../../issues?q=is%3Aissue+label%3Asynth-request)** first and click 👍 on the top post if your synth is already listed.
   - Otherwise, open a **[New Synth / Expansion Request](../../issues/new?template=synth_request.yml)**—include any **expansion ROMs/boards or custom firmware** installed in your unit, a link to the public MIDI Implementation / SysEx PDF if you have one, and whether you own the hardware to test beta builds.
2. **Request a General App or Workflow Feature:**
   - Open a **[Feature Request](../../issues/new?template=feature_request.yml)**. Note that PatchScreen follows strict **Anti-Clutter & Old-Computer Performance Rules** (must run smoothly on a 10-year-old iPad / Intel Mac and respect 31.25 kbps 5-pin MIDI physics—see [docs/feature-roadmap-and-ux-curation.md](docs/feature-roadmap-and-ux-curation.md)).
3. **Draft a Profile & Hardware Faceplate Yourself (Zero Rust/JS Coding Needed):**
   - **Browser-only (no Terminal/Git):** Follow **[docs/BUILD-MY-SYNTH-PROMPT.md](docs/BUILD-MY-SYNTH-PROMPT.md)**, preview live in [`ui/showcase/index.html`](ui/showcase/index.html), and drop your validated YAML into the **[Panel Submission Issue Form](.github/ISSUE_TEMPLATE/panel_submission.yml)**.
   - **AI Coding App (Claude Code / Cursor / Codex / Antigravity):** Point it at **[AGENTS.md](AGENTS.md)** ([`CLAUDE.md`](CLAUDE.md)) — includes the full `patchscreen.panel/v1` Component Cheat Sheet, 5-step PR recipe, and self-healing error guide.
   - **Deep Profile / Storage Tier Guide:** Follow **[docs/CONTRIBUTING_PROFILES.md](docs/CONTRIBUTING_PROFILES.md)** for starter YAML templates (`S0`–`S3`, `S2-Bank`) and offline simulator commands (`patchscreen profile test`, `patchscreen profile sim`, `patchscreen panel test`).
