# PatchScreen — Reference-Grounded Implementation Plan

> **Status:** `v0.1` Feature-Complete & Pass-2 Adversarially Hardened (**Waves 1–4 + Remediation Waves A+B**: `120+` Rust tests, `14/14` profiles + `3/3` overlays, `4/4` panels, `5/5` controller specs, `4/4` JSON Schemas, `1,825` `smoke-jsc.js` assertions, `auval -strict` `aumf` PASS, Cocoa `PatchScreen.app` + Cross-OS CI) · Remaining Sign-Off Queue: **`H1` (Physical XL-7/P2K DIN) → `H2` (Live Logic/Reason Session) → `P1..P3`**  
> **Date:** December 2026  
> **Strategy:** **Variant A ("The Open Studio Hub")** first, **4-crate acyclic Cargo workspace**, **permanently Zero-Node plain `ES2017` UI** (`3 CSS + 21 JS` scripts), and zero-`tokio` DAW Bridge (`1 std::thread` + synchronous `tungstenite`).  
> **Companion Docs:** [PLAN.md](PLAN.md) · [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) · [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) · [HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) · [feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md) · [ux-review/README.md](ux-review/README.md) · [SPEC.md](SPEC.md) · [MANIFEST.md](../reference-repos/MANIFEST.md)

---

## §1. Workstation Baseline & Day-0 Toolchain Setup

### 1.1 Verified macOS Workstation State
| Tool | Status | Verified Version / Path | Notes |
| :--- | :---: | :--- | :--- |
| **Apple Command Line Tools (`clang`)** | ✅ Installed | `Apple clang 21.0.0` (`arm64-apple-darwin25.6.0`) | Ready for native C/C++ builds (`rusqlite` bundled, `clap-wrapper` via `cc`). |
| **Git** | ✅ Installed | `/usr/bin/git` `2.50.1` | Ready for monorepo init & git deps. |
| **Rust (`rustc` / `cargo` / `rustup`)** | ✅ Installed | `rustc 1.100.1` | Workspace builds & passes **`120+`** Rust tests (`clap-wrapper-rs 0.18.0` uses `edition = "2024"`, `resolver = "3"`). |
| **`cargo-deny`** | ✅ Installed | Passing (`cargo deny check`) | Advisories, bans, licenses & sources clean (minor dup warning: `windows_x86_64_msvc`). |
| **Node.js / `npm` / `esbuild`** | ➖ Not Required (Retired) | — | **Zero-Node plain `ES2017` is permanently locked for core `ui/`.** Earlier `M2.1` Node/`esbuild`/Preact rewrite plan is retired; macOS `jsc` runs local UI smoke tests. |
| **CMake** | ⬜ Optional | Not installed | **Only** needed if falling back from `clap-wrapper-rs` (`cc` crate) to direct `free-audio/clap-wrapper` CMake builds. |

### 1.2 Exact Day-0 Install Commands (Run on Green Light)
```zsh
# 1. Rust stable (>=1.88) via rustup (no Homebrew required)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
source "$HOME/.cargo/env"
rustc --version && cargo --version

# 2. License, ban & advisory gate (required for M0)
cargo install --locked cargo-deny

# 3. Deferred until M2.1 (NOT needed for M0–M1B!): Homebrew + Node/esbuild
# /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
# brew install node        # installs node + npm; then inside ui/: npm install --save-dev esbuild typescript
# brew install cmake       # ONLY if needed for direct CMake clap-wrapper fallback
```

### 1.3 Repository Hygiene: `.gitignore` & `THIRD_PARTY_NOTICES.md` Workflow
- **Required `.gitignore` entries** (created in `M0`):
  ```gitignore
  reference-repos/
  target/
  node_modules/
  ui/dist/
  *.syx
  *.db
  *.db-wal
  *.db-shm
  .DS_Store
  ```
  `reference-repos/` holds the 18 cloned permissive research repos and **MUST** remain untracked so vendored upstream trees never enter git history or trip license scanners.
- **`THIRD_PARTY_NOTICES.md` workflow:**
  1. Before committing any verbatim or adapted snippet from `reference-repos/`, append an entry recording: **Upstream URL**, **Short `HEAD` SHA**, **SPDX ID**, **Copyright holder/year**, **Full license text** (for `MIT`, `ISC`, `BSD-3-Clause`, `Apache-2.0`), and **exact destination file(s)** in our repo.
  2. For **`Apache-2.0`** sources (`edisyn`, `audiocontrol`, Apple `AudioUnitSDK`): preserve original copyright & non-affiliation disclaimers and add a short header comment `"Adapted from <repo> (<sha>), Apache-2.0 — Modified by PatchScreen."`
  3. For **`BSD-3-Clause`** (`MIDIApps`): retain the no-endorsement clause verbatim.
  4. For **`CC0-1.0`** (`hapax-instruments`, specs): attribution optional, recorded for provenance.
  5. **Strict Clean-Room Boundary:** Never copy code, CSVs, or patch tables from quarantined repos listed in [MANIFEST.md](../reference-repos/MANIFEST.md#L83-L103) (`prodatum`, `haxloader`, `open-stage-control`, `KnobKraft-orm`, `NexusUI2`, `pencilresearch/midi`, `rtpmidi`, `JSynthLib`, `synth-is`, `sicmind/sysx`, `DrivenByMoss`, Electra One CLI/FW, Ardour `share/patchfiles/`, `f0f7.net`).

---

## §2. Monorepo & Clean Acyclic 4-Crate Cargo Workspace

Consolidating the initial 9-crate sketch into **4 clean, acyclic crates** eliminates premature cross-crate trait boilerplate, cuts build times, and enforces hard dependency isolation so **zero async runtime, HTTP server, SQLite, or MIDI I/O dependencies ever leak into the DAW Bridge plugin**. *(The optional Linux far-rack `patchscreen-agent` crate is deferred to Phase 3 rather than shipping empty Phase 1 stubs.)*

```mermaid
flowchart TD
    CORE["crates/patchscreen-core<br/>Profiles + CSV + pure byte/checksum hooks<br/>+ shared 0x53 / JSON wire types<br/>(ZERO async / HTTP / MIDI-IO / SQLite deps)"]
    ENGINE["crates/patchscreen-engine<br/>Q0–Q3 MUX + atomic ctx-prefixed Q2<br/>+ TX/RX shadow-state + soft_thru/strip<br/>+ rusqlite 6-table DB (virtual-clock testable)"]
    HUB["crates/patchscreen-hub<br/>midir CoreMIDI/ALSA + axum/tokio-tungstenite :48100<br/>+ mdns-sd + unified CLI (hub / profile test / dump)"]
    BRIDGE["plugins/patchscreen-bridge<br/>nih-plug (default-features=false) + clap-wrapper-rs 0.18.0<br/>+ rtrb v0.4.1 + sync tungstenite (1 std::thread)<br/>(ZERO tokio runtime in Logic/Reason!)"]

    CORE --> ENGINE
    ENGINE --> HUB
    CORE --> BRIDGE
```

### 2.1 Directory Tree (Implemented On Disk — Dec 25 Waves 1–4)
```text
.                                  # Monorepo root
├── AGENTS.md / CLAUDE.md          # Authoritative AI-agent authoring guide & PR recipe
├── .github/workflows/             # validate-synth-pr.yml (profile/overlay/panel/controller CI) + release-builds.yml (macOS/Linux/RPi/Win)
├── .gitignore                     # Excludes reference-repos/, target/, node_modules/, *.syx, *.db
├── Cargo.toml                     # Workspace root (resolver = "3" for clap-wrapper-rs 0.18.0)
├── deny.toml                      # cargo-deny license, ban & RUSTSEC advisory gate
├── THIRD_PARTY_NOTICES.md         # Verbatim attributions + license texts
├── LICENSE-MIT / LICENSE-APACHE   # Dual-licensed core (specs & schemas CC0-1.0)
├── docs/                          # SPEC (v0.1 + v0.2 overlays), PLAN, IMPLEMENTATION-PLAN, ADVERSARIAL-REVIEW, UX review, Controller blueprint
├── schemas/
│   └── patchscreen.{panel,overlay,controller,controller_map}.v1.schema.json  # 4 Closed Draft 2020-12 JSON Schemas
├── panels/
│   ├── emu_xl7.panel.yaml                  # Flagship XL-7 hardware blueprint (50/736 params)
│   ├── emu_proteus2000.panel.yaml          # Proteus 2000 1U rack hardware blueprint (53/736 params)
│   ├── korg_ms2000.panel.yaml              # Korg MS2000 dogfood blueprint (81/81 params, 100%)
│   └── emu_xl7_twister_companion.panel.yaml # Pure patchscreen.panel/v1 4-page Twister scribble-strip companion (64/736 params)
├── profiles/
│   ├── emu_xl7.synth.yaml         # Profile #1 (`full`): 736 params (16 CC + 720 SysEx), 12/12 golden + 1/1 storage golden
│   ├── emu_proteus2000.synth.yaml # Profile #2 (`full`): 736 params via emu_xl7_params.csv, 32-part dual-DIN, 14/14 golden + 1/1 storage golden
│   ├── emu_xl7_params.csv         # Shared RFC 4180 param table w/ mandatory layer_context (-1 | 0..3)
│   ├── korg_ms2000.synth.yaml     # 81 params (37 cc_fast / 44 draft nrpn_fast; `storage_stub`)
│   ├── {roland_jv1080,oberheim_matrix1000,waldorf_blofeld,
│   │    sequential_prophet_rev2,yamaha_tx81z,generic_cc_synth}.synth.yaml  # JV-1080 DT1, Matrix-1000 12/12 sedit, TX81Z 11/11 vced_edit, Rev2 NRPN, Blofeld 22/22 CC
│   ├── overlays/                  # patchscreen.overlay/v1 (`emu_rom_composer`, `roland_sr_jv80_vintage`, `oberheim_matrix1000_v120`)
│   └── templates/                 # Profile starter templates
├── controllers/                   # patchscreen.controller/v1 (`djtechtools_midi_fighter_twister`, `arturia_beatstep`, `novation_launch_control_xl`)
│                                  # + patchscreen.controller_map/v1 (`twister_emu_xl7.map.yaml`, `twister_korg_ms2000.map.yaml`)
├── scripts/
│   ├── bundle-bridge.sh           # Native .clap / .vst3 / .component (aumf) bundler into target/bridge-build
│   ├── build-universal-macos.sh   # Universal 2 (x86_64 + arm64) Hub + Bridge builder, lipo/otool verifier (MACOSX_DEPLOYMENT_TARGET=10.15)
│   └── build-macos-app.sh         # Zero-Electron native/Universal 2 PatchScreen.app assembler & verifier
├── crates/
│   ├── patchscreen-core/             # [Crate 1] Profile, overlay, panel & controller loaders/validators, storage, codecs/checksums, wire
│   │   └── src/{profile,overlay,panel,controller,csv_table,hooks,golden,storage,wire}.rs
│   ├── patchscreen-engine/           # [Crate 2] Unified headless engine (100% virtual-clock testable)
│   │   └── src/{clock,error,mux,q2_serializer,sysex_asm,shadow_state,soft_thru,
│   │            recall,librarian,storage_sim,history,vault,controller_router,db}.rs  # 9 relational + 1 FTS5 = 10 DDL tables!
│   └── patchscreen-hub/              # [Crate 3] Daemon + MidiPortPool + LiveDinTransport + CLI (`hub`, `profile test/sim`, `panel test`, `controller test`, `token`, `dump`, `midi list`)
│       └── src/{main,lib,midi_io,server,auth,mdns,cli}.rs
├── plugins/
│   └── patchscreen-bridge/           # [Crate 4] CLAP -> AUv2 (aumf, auval -strict PASS) + VST3 (clap-wrapper-rs 0.18.0)
│       ├── Cargo.toml             # nih_plug default-features = false! NO tokio dep!
│       ├── Info.auv2.plist        # type=aumf, LSMinimumSystemVersion=10.15, sandboxSafe=true, network.client + hub.token read
│       └── src/{lib,params,state,rt_queue,ws_thread}.rs  # 1 std::thread sync tungstenite + rtrb + GestureBegin/End + WsToAudioEvent + hub_url
├── ui/                            # Permanently Zero-Node plain ES2017 (3 CSS + 21 JS; Safari 12 safe; PatchScreen brand)
│   ├── shell/                     # index.html (3 CSS + 21 JS), tokens/shell.css, synths/transport/store/app.js
│   ├── components/                # components.css, dom, curves, knob, controls-basic, controls-display, part-strip, mod-matrix, midi-learn, broadcast-bar, qr-code, patch-bar, utility-tabs
│   ├── stages/                    # custom-grid.js, xl7-hardware-map.js, panel-editor.js (.panel.yaml + .map.yaml), panel-renderer.js, multi-mixer.js (live Port A+B 1..32)
│   ├── showcase/                  # Component workbench & Panel Sandbox (/showcase/)
│   └── tests/smoke-jsc.js         # macOS JavaScriptCore smoke suite (`PASS: 1825 assertions passed, 0 failed.`)
├── site/                          # Marketing site & Phase 7 interactive 3-scenario WebGL /setup/ guide (Vite MPA)
└── reference-repos/               # GITIGNORED local read-only harvest (18 permissive repos)
```
*(Deferred to Phase 3: `crates/patchscreen-agent/` for optional Linux far-rack Topology B via `zmidi-net`.)*

### 2.2 Crate & Frontend Dependency Matrix (Verified Against Cloned Repos)

| Layer / Crate | Version / Pin (Verified) | License | Scope / Critical Repo-Grounded Config |
| :--- | :--- | :---: | :--- |
| **`yaml_serde`** *(alt: `serde-saphyr`)* | Latest crates.io | `MIT OR Apache-2.0` | `patchscreen-core`. Replaces archived `serde_yaml` & deprecated `serde_yml` (`RUSTSEC-2025-0068`). |
| **`midly`** / **`wmidi`** | Latest crates.io | `Unlicense` / `MIT` | `patchscreen-core`/`engine`. Zero-copy `.syx`/SMF parsing (`midly`) & zero-alloc RT MIDI 1.0 (`wmidi`). |
| **`rusqlite`** | `bundled` + `fts5` | `MIT` | **`patchscreen-engine` only.** Canonical **8-table DDL** (**7 relational tables:** `presets`, `instrument_prefs`, `saved_configs`, `slot_leases`, `ui_views`, `hw_slots`, `hw_slot_backups` **+ 1 FTS5 virtual table:** `presets_fts`). |
| **`midir`** | **`v0.11.2`** (`be0ece3`) | `MIT` | **`patchscreen-hub` only.** Virtual CoreMIDI/ALSA ports (`#[cfg(unix)]`). Optional `winmidi2` for Win11 25H2+. **MUST call `input.ignore(Ignore::None)`** so SysEx isn't dropped. |
| **`axum`** + **`tokio-tungstenite`** | Latest compatible | `MIT` | **`patchscreen-hub` only.** HTTP `/v1/*`, static Shell hosting, RFC 6455 WS `:48100`. |
| **`mdns-sd`** | **`v0.23.0`** | `MIT OR Apache-2.0` | **`patchscreen-hub` only.** Pure Rust, async-runtime-free `_patchscreen._tcp.local` (`v=0.1`) advertisement. |
| **`tungstenite`** *(sync, no `tokio`)* | Latest compatible | `MIT OR Apache-2.0` | **`patchscreen-bridge` only.** Plain synchronous RFC 6455 client on **1 dedicated `std::thread::spawn`** — **NO `tokio` runtime/thread-pool inside Logic Pro `AUHostingService` or Reason!** |
| **`rtrb`** | **`v0.4.1`** | `MIT OR Apache-2.0` | **`patchscreen-bridge` only.** Mandatory wait-free SPSC ring buffer between audio `process()` and sync WS thread. |
| **`nih-plug`** | Git rev **`de42101`** | `ISC` | **`patchscreen-bridge` only.** Maintenance mode. `Cargo.toml:50` enables `default = ["vst3"]` (`vst3-sys` GPLv3 risk) — **MUST set `default-features = false`!** Add `assert_process_allocs` in dev builds. Backups: `nice-plug` or `prokopyl/clack`. |
| **`clap-wrapper-rs`** | **`0.18.0`** (`1fc456c`, **`blepfx/clap-wrapper-rs`**) | `MIT OR Apache-2.0` | **`patchscreen-bridge` only.** **NOT `0.20+`!** Uses `edition = "2024"`, `resolver = "3"`; pins `free-audio/clap-wrapper` **`c3a2531`** (`v0.18.0`), embeds MIT VST3 SDK 3.8.0+ & Apache-2.0 `AudioUnitSDK 1.1.0` (`C++17`, `-fno-char8_t`, `build.rs:145–146`) via `cc` (**max 4 AUv2/binary**). Override hook: `CLAP_WRAPPER_CPP_DIR`. |
| **`free-audio/clap-wrapper`** *(audit)* | Tag `v0.18.0` (`c3a2531`) | `MIT` | **Issue #490 exact source status:** `wrapasauv2.cpp` accepts pre-init `RestoreState` (`L169–170`, `L2457`) and queues pre-init `SetParameter` (`L834–848`, `L1747–1761`), **but** `RestoreState` (`L2509`/`L2526`) does **not** call `setupParameters()`. Emit **`Task::RescanParamValues`** (`nih-plug/src/wrapper/clap/wrapper.rs:415–421`) to trigger `param_rescan()` (`wrapasauv2.cpp:679–718`). |
| **`preact`** + **`@preact/signals`** *(Retired)* | *N/A for core `ui/`* | `MIT` | **Retired for Core UI.** Core `ui/` is permanently Zero-Node plain `ES2017` (Safari 12 safe, `jsc` tested). Preact/esbuild remains optional only for third-party custom `StageHost` cartridges. |
| **`zmidi-net`** + **`zmidi-ci-pe`** *(Ph3)* | `0.1.0-alpha.1` (`4a7c33f`, MSRV `1.88`) | `MIT` | Phase 3 feature-gated only (`M2-124-UM` Network MIDI 2.0 & `M2-103-UM` MIDI-CI PE). |

### 2.3 `AUHostingService` Sandbox & `Info.auv2.plist` `resourceUsage` (Verified From Source)

Logic Pro on Apple Silicon runs third-party AUv2 plugins inside the sandboxed out-of-process **`AUHostingService`** XPC host. Exact keys verified in [Info.auv2.plist:50–58](../reference-repos/daw-bridge/clap-wrapper-rs/examples/example-nih-plug/Info.auv2.plist#L50-L58):

```xml
<key>sandboxSafe</key>
<true/>
<key>resourceUsage</key>
<dict>
   <key>network.client</key>
   <true/>
   <!-- Example template grants broad read-write; prefer scoped home-relative read-only for ~/.patchscreen/hub.token! -->
   <key>temporary-exception.files.home-relative-path.read-only</key>
   <array>
      <string>/.patchscreen/hub.token</string>
   </array>
</dict>
```

**Verified `clap-wrapper-rs` / `clap-wrapper` signing & plist caveats:**
1. **`bundler/src/bundle.rs:273–279` omits `<key>sandboxSafe</key>`!** It emits `resourceUsage` (`network.client` + broad `temporary-exception.files.all.read-write = true`), so maintain our **own explicit `Info.auv2.plist`** with `sandboxSafe = true` + `network.client = true` + filesystem read exception for `~/.patchscreen/hub.token` (do **not** let `AUHostingService` silently block token reads!).
2. **Test scoped vs. broad exception in `M0.5`:** Prefer least-privilege `temporary-exception.files.home-relative-path.read-only` = `["/.patchscreen/hub.token"]`; fall back to `temporary-exception.files.all.read-write` (matching `Info.auv2.plist:56–57`) **only** if `AUHostingService` rejects the scoped key on current macOS.
3. **Zero AUv2 `resourceUsage` entitlement docs upstream:** Neither `clap-wrapper-rs` nor `free-audio/clap-wrapper` documents macOS signing/entitlement caveats for AUv2 `resourceUsage` (`clap-wrapper/docs/ios.md` and `wrap_auv3.cmake` cover AUv3/iOS only). AUv2 bundles carry `Info.plist` `resourceUsage` declarations evaluated by `AUHostingService`, not `.appex` entitlements.
4. **`bundler/src/util.rs:157–174` ad-hoc `codesign` quirk:** `sign_adhoc` invokes `codesign --force --timestamp --deep -s - <bundle>`; passing `--timestamp` with an ad-hoc `-` identity can warn/error on some macOS releases. Our `M0.5` smoke script should run `codesign --force --deep -s - <bundle>` explicitly (no `--timestamp` for local ad-hoc dev signing; reserve `--timestamp` + hardened runtime for Developer ID notarization).
5. **Stereo bus & `auval`:** [example-clack/src/synth/mod.rs:193](../reference-repos/daw-bridge/clap-wrapper-rs/examples/example-clack/src/synth/mod.rs#L193) flags a mono-output `auval` failure — our **stereo (2-ch) 0-latency pass-through** avoids it naturally.
6. **ObjC class collision guard:** [build.rs:163–171](../reference-repos/daw-bridge/clap-wrapper-rs/build.rs#L163-L171) stamps `wrapAsAUV2_cocoaUI_<nanos>` + `DICTIONARY_STREAM_FORMAT_WRAPPER=1`, preventing duplicate-class crashes if other `clap-wrapper` AUs are loaded in the same host.

### 2.4 `deny.toml` Policy (Created in `M0`, Run on Every Commit)
```toml
[advisories]
db-path = "~/.cargo/advisory-db"
vulnerability = "deny"
unmaintained = "deny"
yanked = "deny"

[licenses]
allow = [
    "CC0-1.0",
    "Unlicense",
    "ISC",
    "MIT",
    "Apache-2.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
]
copyleft = "deny"
confidence-threshold = 0.8

[bans]
multiple-versions = "warn"
deny = [
    { name = "serde_yaml", reason = "Archived upstream; use yaml_serde or serde-saphyr" },
    { name = "serde_yml",  reason = "Deprecated + RUSTSEC-2025-0068; use yaml_serde or serde-saphyr" },
    { name = "rtpmidi",    reason = "GPL-3.0-or-later; use zmidi-net (MIT) or clean-room UDP in Phase 3" },
    { name = "vst3-sys",   reason = "Legacy GPLv3 exposure; set nih-plug default-features = false" },
]
```
**CI/local plugin isolation check (in addition to `cargo deny check`):**
```zsh
cargo tree -p patchscreen-bridge | grep -E "tokio|axum|rusqlite|midir|vst3-sys" && exit 1 || echo "OK: bridge clean"
```

---

## §3. Source-Grounded Lift & Adaptation Map

Every link below points to a **verified file on disk** under local gitignored `reference-repos/`.

| Target Crate / Module | Reference Source (Verified Path & Lines) | License | Disposition | Exact Usage / Pass 2 Verification Notes |
| :--- | :--- | :---: | :---: | :--- |
| **`profiles/emu_xl7.synth.yaml` & `emu_xl7_params.csv`** | [EmuProteus2000.java](../reference-repos/emu-profiles/edisyn/edisyn/synth/emuproteus2000/EmuProteus2000.java) (`L48–119`, `L145–205`, `L1437`, `L2599–2603`, `L2713`, `L2875–2929`, `L4331–4376`) | `Apache-2.0` | **Clean-Room Translate / Adapt** | XL-7 ROM ID `14` (`4` banks), 51 Z-Plane filters, 24-cord Layer PatchCords, **shared wire IDs w/ mandatory `layer_context` (`-1` \| `0..3`)** (`arp.note=1028` `04 08` wire `1..19`, `arp.vel=1029` `05 08`, `layer{1..4}filtfreq=1538` `02 0C` **range `0..255`**, `layer{1..4}filtq=1539` `03 0C` `0..127`, `PRESET_SELECT=897` `01 07`, `LAYER_SELECT=898` `02 07`, `MULTIMODE_PRESET_ROM_ID=138` `0A 01`), **arithmetic-sum** `emu_ones_comp_7f_skip` (`~(sum & 0x7F) & 0x7F`), `1,494 B` P2K / `1,502 B` P2500 9-msg dump + **`150 ms`** empirical upload pause (`L2925`) + **ROM-ID-preserving unlock footer** `F0 18 0F <$dev> 55 01 02 0A 01 <rom_lo> <rom_hi> F7` (`0E 00` for XL-7 ROM `14`; `00 00` only for User/Tier 2B scratch slots). **Fix L128 bug!** |
| **`crates/patchscreen-core` (Dump recognizer, checksum & filter Hz math)** | [EmuProteus2000Rec.java](../reference-repos/emu-profiles/edisyn/edisyn/synth/emuproteus2000/EmuProteus2000Rec.java) (`L39–99`) · [FilterGainConvert.c](../reference-repos/emu-profiles/edisyn/edisyn/synth/emuproteus2000/FilterGainConvert.c) (`L6–24`) | `Apache-2.0` | **Clean-Room Translate / Adapt** | Dump header recognition (`0x0B`, `0x09`, `0x10` subcommands `0x01/0x02` vs `0x03/0x04`), arithmetic-sum `emu_ones_comp_7f_skip` RX rule (`(rx<=0x7F) && (rx==0x7F \|\| rx==(~(sum&0x7F)&0x7F))`), `fil_freq()`/`cnv_morph_gain()` math. |
| **`crates/patchscreen-engine` (`0x1C` Current Setup Dump for Tier 1)** | [Proteus+CurrentSetupDump.swift](../reference-repos/emu-profiles/Proteusific/Proteusific/Proteus/Shared/Proteus+CurrentSetupDump.swift) (`L1–498`, multimode table `L443–497`, ID `138` `L483`) · [Proteus+SysExMessage.swift](../reference-repos/emu-profiles/Proteusific/Proteusific/Proteus/Shared/Proteus+SysExMessage.swift) (`L214–227`) | `MIT` | **Clean-Room Translate / Adapt** | Parse Global + Master MIDI/FX + per-ch multimode table (`presetID`, `volume`, `pan`, `mixOutput`, `channelEnable`, `romID`). **Ignore buggy L67 `0x02` closed-loop opcode & swapped `MIDIWord+Utilities.swift:40–57`!** |
| **`crates/patchscreen-hub` (Virtual ports)** | [coremidi/mod.rs](../reference-repos/midi-core/midir/src/backend/coremidi/mod.rs) (`L230–258`, `L376–393`, `L413–429`) · [alsa/mod.rs](../reference-repos/midi-core/midir/src/backend/alsa/mod.rs) (`L388–420`, `L659–690`) | `MIT` | **Reuse Crate** (`midir v0.11.2`) | Create `"PatchScreen XL-7"` virtual CoreMIDI/ALSA port pair; set `Ignore::None`; strip E-MU `F0 18 0F ... F7` SysEx from DAW-facing Virtual MIDI Out. |
| **`crates/patchscreen-engine` (USB-MIDI 3B rounding & pacing)** | [SysExSendRequest.swift](../reference-repos/midi-core/MIDIApps/Frameworks/SnoizeMIDI/SysExSendRequest.swift) (`L73–93`, `L112–132`) · [SysExSpeedController.swift](../reference-repos/midi-core/MIDIApps/Applications/SysExLibrarian/SysExSpeedController.swift) (`L77–81`) | `BSD-3-Clause` | **Clean-Room Translate / Adapt** | Round chunked SysEx sends **down to multiples of 3 bytes** (`size / 3 * 3`) for buggy USB-MIDI class drivers; `perBufferDelay = B / maxSysExSpeed`; idempotent cancel guard; refresh `kMIDIPropertyMaxSysExSpeed`. |
| **`crates/patchscreen-engine` (`SysexAssembler` & single-in-flight TX)** | [p12-midi/src/lib.rs](../reference-repos/midi-core/P12-Librarian/crates/p12-midi/src/lib.rs) (`L101–140`, `L153`, `L201–223`, `L238–278`) | `MIT` | **Lift Verbatim (w/ notice)** / **Adapt** | Pure-Rust workspace (NOT Tauri/Svelte). `SysexAssembler` ignores interleaved `0xF8..=0xFF` & aborts on `0x80..=0xF7`; `request<T>()` drains stale RX + single-in-flight timeout + 1× retry; `is_user()` Flash write guard. |
| **`crates/patchscreen-engine` (`Q0–Q3` MUX, atomic `Q2`, `soft_thru`, 6-table DB)** | *(No existing permissive crate — spec-driven per [SPEC.md](SPEC.md) & [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) §7.2)* | — | **Build Custom** | `Q0 > Q1 > Q2 > Q3`, `625 B/s` play / `1,250 B/s` idle, atomic context-prefixed `Q2` serializer (`K=1..4` `12–24 B`, `3.84–7.68 ms`), `Q3` pause during play, `soft_thru: "auto"\|"on"\|"off"`, separate TX/RX contexts (`null` fail-safe), `0x7F` unicast guard, echo window, Tier 1/2A/2B diff-on-recall, unified **6-table SQLite+FTS5 DB** (`presets`, `presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`, `ui_views`). |
| **`crates/patchscreen-hub` (`:48100` server, auth, `0x53`, CLI)** | *(Spec-driven per [SPEC.md](SPEC.md) §3)* | — | **Build Custom** | `axum` + `tokio-tungstenite`, `mdns-sd v0.23.0`, `Host`/`Origin` + `hub.token` (`0600`, `4401`) + `#token=` pairing, 12B `0x53` binary frames, unified CLI (`patchscreen hub`, `patchscreen profile test`, `patchscreen dump`). |
| **`plugins/patchscreen-bridge` (CLAP export & AUv2/VST3 wrap)** | [nih-plug/Cargo.toml](../reference-repos/daw-bridge/nih-plug/Cargo.toml) (`L49–65`) · [clap.rs](../reference-repos/daw-bridge/nih-plug/src/wrapper/clap.rs) (`L20–143`) · [clap/wrapper.rs](../reference-repos/daw-bridge/nih-plug/src/wrapper/clap/wrapper.rs) (`L415–421`) · [clap-wrapper-rs/src/lib.rs](../reference-repos/daw-bridge/clap-wrapper-rs/src/lib.rs) (`L8–63`) · [Info.auv2.plist](../reference-repos/daw-bridge/clap-wrapper-rs/examples/example-nih-plug/Info.auv2.plist) (`L33–60`) · [wrapasauv2.cpp](../reference-repos/daw-bridge/clap-wrapper/src/wrapasauv2.cpp) (`L169–170`, `L655–718`, `L834–848`, `L2164–2186`, `L2453–2530`) | `ISC` / `MIT OR Apache-2.0` / `MIT` | **Reuse Crate** + **Build Custom** Bridge | Reuse `nih_export_clap!` (`default-features = false`!) + `export_auv2!()`/`export_vst3!()` + custom `Info.auv2.plist` (`aufx`, `sandboxSafe`, `network.client`, `~/.patchscreen/hub.token` read). Custom 0-latency stereo pass-through, `rtrb v0.4.1`, **1 `std::thread` sync `tungstenite` (no `tokio`)**, 128 static slots, Master Multi-Bridge `project_key`, `Task::RescanParamValues`. |
| **`ui/wireframe` → 7 primitives (M2)** | [knob.ts](../reference-repos/ui-wireframe/Knobs/src/knob.ts) · [svg-knob/src/index.js](../reference-repos/ui-wireframe/svg-knob/src/index.js) · [slider.ts](../reference-repos/ui-wireframe/Knobs/src/slider.ts) · [svg-slider/src/index.js](../reference-repos/ui-wireframe/svg-slider/src/index.js) · [dsssp/src/math.ts](../reference-repos/ui-wireframe/dsssp/src/math.ts) · [svg-envelope/src/index.js](../reference-repos/ui-wireframe/svg-envelope/src/index.js) | `MIT` | **Adapt / Lift Math** | `knob_grid` (`0x03`/`0x04` arcs + `touchcancel` + fine detent; drop `feDropShadow`), `fader_bank` (relative drag + fix `svg-slider` L575 typo + `touchcancel`), `filter_curve` (`dsssp` pure RBJ biquad math only), `env_graph` (6-stage DAHDSR + handles), `part_strip`, `mod_list`, `control_row`. |
| **`ui/shell` (M1A plain ES2017 → M2.1 Preact)** | [preact/package.json](../reference-repos/ui-wireframe/preact/package.json) · [signals/packages/preact/src/index.ts](../reference-repos/ui-wireframe/signals/packages/preact/src/index.ts) (`L604–605`) | `MIT` | **Plain ES2017 (M1A)** / **Reuse (M2.1)** | M1A is **zero-Node** plain ES2017 JS/HTML/CSS keeping the exact `StageHost`/`Int32Array` store seam. M2.1 adds `preact@^10.26.6` + `@preact/signals` + 3-line `queueMicrotask` polyfill + `esbuild --target=safari12`. |
| **Phase 3 Profile #2: Roland JV-1080** | [jv1080-messages.ts](../reference-repos/ui-wireframe/audiocontrol/modules/sampler-devices/src/devices/jv1080/jv1080-messages.ts) (`L17–94`) · [jv-1010_melody.txt](../reference-repos/emu-profiles/hapax-instruments/roland/jv-1010_melody.txt) | `Apache-2.0` / `CC0-1.0` | **Clean-Room Translate / Adapt** | DT1/RQ1 4-byte addressing, `roland_mod128_checksum`, 40 FX types, `CC0` bank/program bootstrap (`open-synth-descriptors` is **HTTP 404**). **Drop client WebMIDI!** |
| **Phase 3 Topology B & MIDI-CI PE** | [zmidi-net/src/lib.rs](../reference-repos/midi-core/zetaohm-midi/crates/zmidi-net/src/lib.rs) · [zmidi-ci-pe/Cargo.toml](../reference-repos/midi-core/zetaohm-midi/crates/zmidi-ci-pe/Cargo.toml) | `MIT` | **Reuse Crate** (Feature-gated) | Deferred `patchscreen-agent` (`M2-124-UM` Network MIDI 2.0) & MIDI-CI PE (`M2-103-UM`), `0.1.0-alpha.1`. |

### 3.1 Verified Upstream Bugs & Quirks — **Do NOT Copy Blindly**
1. **`edisyn/EmuProteus2000.java:128`:** `PATCHCORD_SOURCE_INDICES` duplicates `45` (`44, 45, 45, 47`) instead of `44, 45, 46, 47` (compare `L196`).
2. **`edisyn/EmuProteus2000.java:2917`:** Hardcodes device ID `0x00` and ROM ID `0x00 0x00` in the `0A 01` unlock footer — substitute `$device_id` AND the target channel's true ROM/User bank ID (`0E 00` for XL-7 ROM `14`)!
3. **`Proteusific/Proteus+SysExMessage.swift:67`:** `presetDumpClosedLoop` sends subcommand `0x02` instead of `0x01` (contradicts `L97`).
4. **`Proteusific/MIDIWord+Utilities.swift:40–57`:** `init(processedMIDIBytes:)` and `init(unprocessedMIDIBytes:)` swap raw 16-bit LE vs 7-bit decode.
5. **`clap-wrapper-rs/examples/example-nih-plug/Cargo.toml:15`:** Omits `default-features = false` on `nih_plug`, silently pulling in `vst3-sys`.
6. **`clap-wrapper-rs/bundler/src/bundle.rs:273–279` & `src/lib.rs:3–24` & `util.rs:164`:** Bundler omits `sandboxSafe = true`, `lib.rs` swaps doc comments on `export_vst3!`/`export_auv2!` (macros themselves are right), and `util.rs` passes `--timestamp` on ad-hoc `-s -` signing.
7. **`svg-slider/src/index.js:575`:** Typo `position + (2 *  + config.track_radius)` (unary `+`); both `svg-knob` & `svg-slider` omit `touchcancel`.

---

## §4. Second-Pass Milestone Sequencing (`M0` → `M0.5` → `M1A` → `M1B` / `M2` → `M3`)

```mermaid
flowchart LR
    M0["M0 (Day 0–1)<br/>4-crate workspace<br/>+ deny.toml"] --> M05["M0.5 (Day 2–3)<br/>~50 LOC dummy AUv2/VST3<br/>auval + Logic/Reason smoke"]
    M05 --> M1A["M1A (Weeks 1–3)<br/>Zero-Node Hub + XL-7<br/>+ plain ES2017 Shell"]
    M1A --> M1B["M1B (~3–4 wks, default 1st)<br/>DAW Recall Bridge logic<br/>+ Tier 1/2A/2B slot_leases"]
    M1A -.->|"100% independent :48100 client<br/>(parallelizable via /swarm)"| M2["M2 (~2–3 wks)<br/>esbuild + 7-primitive Wireframe<br/>+ XL-7 4x4 Twin"]
    M1B --> M3["M3 (Later)<br/>JV-1080 + Matrix-1000<br/>+ patchscreen-agent + PE"]
    M2 --> M3
```

### `M0` — 4-Crate Workspace Skeleton, License Gate & Hygiene *(Day 0–1)*
- **Create:** `.gitignore`, `Cargo.toml` (`resolver = "3"`, 4 workspace members), `deny.toml`, `THIRD_PARTY_NOTICES.md`, `LICENSE-MIT`, `LICENSE-APACHE`, empty stubs for `patchscreen-core`, `patchscreen-engine`, `patchscreen-hub`, `plugins/patchscreen-bridge`.
- **Verify:** `cargo check --workspace` (zero warnings), `cargo deny check` (0 copyleft / 0 advisories / banned crates absent), `git status` confirms `reference-repos/` is ignored.

### `M0.5` — Toolchain & AUv2/VST3 Smoke Spike *(Day 2–3 — Retires Plugin Risk BEFORE Engine Code!)*
- **Create:** Minimal ~50-LOC dummy 0-latency **stereo** pass-through in `plugins/patchscreen-bridge` (`.clap`, `.component` `aufx`, `.vst3`) + explicit `Info.auv2.plist` (`sandboxSafe = true`, `network.client = true`, scoped `~/.patchscreen/hub.token` read-only exception) + local ad-hoc sign script (`codesign --force --deep -s -`, no `--timestamp`).
- **Gate:**
  1. `cargo tree -p patchscreen-bridge` shows **zero** `vst3-sys`, `tokio`, `axum`, `rusqlite`, or `midir` crates.
  2. `auval -strict -v aufx <subt> <manu>` passes cleanly.
  3. Logic Pro loads the AUv2 `aufx` inside **`AUHostingService`** and confirms a test read of `~/.patchscreen/hub.token` + localhost TCP connect succeeds (switch to `temporary-exception.files.all.read-write` *only* if scoped home-relative read-only is denied).
  4. Reason loads the VST3 cleanly on an audio track.
  5. **Retires `clap-wrapper-rs 0.18.0`, `edition = "2024"`, and `AUHostingService` sandbox risk on Day 3** — before writing 1,500 lines of engine/recall code!

### `M1A` — Zero-Node Core Hub + XL-7 Profile + Plain ES2017 Shell *(Weeks 1–3)*
- **`M1A.1` — `crates/patchscreen-core` + `profiles/emu_xl7.*`:**
  - YAML loader (`yaml_serde` or `serde-saphyr`), RFC 4180 CSV `param_id_ref` resolver (reject `..`/abs paths) w/ mandatory **`layer_context` (`-1` \| `0..3`)** expanding shared wire IDs into unique `parameters[].index` slots (`layer1filtfreq=1538` `0..255`, `arp.note=1028` wire `1..19`, `arp.vel=1029`), all pure hooks incl. **arithmetic-sum `emu_ones_comp_7f_skip`**, `golden_tests[]` runner, and shared `0x53`/JSON wire structs.
  - **Gate:** Passes 100% of `SPEC.md` §2.6 golden vectors (`[41 42 43 44] -> 0x75`, `[40 40] -> 0x7F`, `[7F] -> 0x00`; atomic context-prefixed `Q2` `K=1..4` `12–24 B`; `roland_mod128_checksum` `0x6F`); rejects `..` CSV paths.
- **`M1A.2` — `crates/patchscreen-engine` (Headless, Virtual-Clock Testable):**
  - `SysexAssembler` (ignores interleaved `0xF8..=0xFF`), `Q0 > Q1 > Q2 > Q3` scheduler, **atomic context-prefixed `Q2` serializer** (`tx_context` lives inside `Q2`, prepending changed `01 01`/`01 07`/`02 07` in the same `param_edit`: `K=1` `12 B` / `3.84 ms`, `K=2` `16 B` / `5.12 ms`, `K=3` `20 B` / `6.40 ms`, `K=4` `24 B` / `7.68 ms` max HOL on ctx switch), token bucket (`625 B/s` play / `1,250 B/s` idle `Q1 >100 ms`), `Q3` pause on play + **3-byte USB-MIDI rounding** + **`150 ms` empirical upload pause** (`max(150, pkt_delay_ms)`) + **ROM-ID-preserving `0A 01` unlock footer** (`$device_id` + target `rom_id`), `soft_thru: "auto" | "on" | "off"` + E-MU `F0 18 0F ... F7` strip filter, separate TX/RX contexts (`null` fail-safe), `0x7F` unicast refusal, `hw_echo_window_ms` (`150–250 ms`), `0x1C` Current Setup Dump parser, and **canonical 6-table SQLite+FTS5 DB** (`presets`, `presets_fts`, `instrument_prefs`, `saved_configs`, `slot_leases`, `ui_views` per [ui-architecture-and-concepts-plan.md](ui-architecture-and-concepts-plan.md) §7.2).
  - **Gate (zero hardware needed):** Deterministic virtual-clock tests verify 4-knob 60 fps sweep + 120 BPM clock (`Q2 ≤ 625 B/s`, `K=1`, zero dropped `Q0`/`Q1`), ctx switch `K=2` emits `16 B` atomically, bare `0xF8`/`0xFE` ignored while stopped, `soft_thru: "auto"` echoes notes when DAW inactive & suppresses when DAW active, `0x7F` refused, echoed Hub write suppresses `hw_activity`, 6-table DDL CHECK/FTS5 triggers pass `<5 ms` on 1,000 synthetic presets.
- **`M1A.3` — `crates/patchscreen-hub` (`midir` + `:48100` Server + Unified CLI):**
  - `midir v0.11.2` physical DIN + `"PatchScreen XL-7"` virtual CoreMIDI/ALSA port (`Ignore::None`), `axum` + `tokio-tungstenite`, `mdns-sd v0.23.0` (`_patchscreen._tcp.local`, `v=0.1`), `Host`/`Origin` allowlist (`Origin: null` rejected), `~/.patchscreen/hub.token` (`0600`, `4401`), `#token=` pairing URL (reject `?token=`), `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, 12B `0x53` binary frames, unified CLI subcommands (`patchscreen hub`, `patchscreen profile test`, `patchscreen dump`).
  - **Gate:** Integration suite verifies `403`/`421` bad `Host`/`Origin`, `4401` missing/wrong token (incl. loopback), signed `-1` / unsigned `50000` `0x53` round-trips, `BINARY_UNSUPPORTED_TYPE` on `str`, E-MU SysEx stripped from virtual MIDI Out.
- **`M1A.4` — Zero-Node Plain `ES2017` Shell Skeleton *(≤2–3 d, ~500–700 LOC)* + Live XL-7 Gate:**
  - Plain `ES2017` JS/HTML/CSS (NO Node/npm/build step!) preserving exact `StageHost`/`Int32Array` store seam: 1-line `42 px` 4-noun header, 3 tabs (`Patches`, `Synths` incl. `soft_thru` & SysEx-strip indicator, `Hub & DAW`), `~150 LOC` flat `<input type="range">` stub in `#sm-stage-root`.
  - **Hardware Gate (`M1A` Exit):** Live XL-7 over 5-pin DIN (`Multi`, `Rechannelize = Never`, `Local = Off`, `Pkt Delay = 0 ms`, raw physical port disabled in DAW prefs): `<0.2 ms` virtual-port hop (`~8.9–9.0 ms` live RTL, `+0.00 ms` from 2nd CPU), 100% golden SysEx pass on live hardware, RAM-only audition triggers zero Flash writes, ROM-ID-preserving `0A 01` unlock footer restores LCD/edit responsiveness after working-memory dump upload.

### Decoupled Post-1A Execution (`M1B` and `M2` Are 100% Independent `:48100` Clients)
Once `M0.5` retires AUv2/VST3 toolchain/sandbox risk on Day 3 and `M1A` freezes the `:48100` wire + 6-table DB, **`M1B`** (DAW Recall Bridge logic) and **`M2`** (Wireframe Stage + `"XL-7 4×4 Twin"`) share **zero code** outside the `:48100` protocol. By default **Variant A runs `M1B` first**, or the two tracks can run in parallel (e.g., via `/swarm`).

### `M1B` — DAW Total-Recall Bridge Logic *(~3–4 Weeks Post-1A — Narrowed After `M0.5`!)*
- **`M1B.1` — Lock-Free `rtrb` + Single-Thread Sync `tungstenite` WS Client:**
  - Expand `M0.5` dummy plugin with 128 static slots (32 canonical macros + 96 `User Macro 1..96`), sparse `patchscreen.chunk/v1` (`project_key`), `rtrb v0.4.1` SPSC queues, and **1 dedicated `std::thread::spawn` running plain synchronous `tungstenite`** (`ws://127.0.0.1:48100/v1/ws`, reading `~/.patchscreen/hub.token` `0600`). Emit **`Task::RescanParamValues`** on every state load; maintain 1 active Master Multi-Bridge (`mode: "multi"`) sending `part_claim` + `project_key` + `transport_state`.
  - **Gate:** `cargo tree -p patchscreen-bridge` still zero `tokio`/`vst3-sys`; `assert_process_allocs` sees **0 allocations** over 10,000 buffers; kill/restart `patchscreen-hub` mid-playback → zero dropouts, auto-reclaim works.
- **`M1B.2` — Two-Tier XL-7 Total Recall & `slot_leases` / `saved_configs` Integration:**
  - Wire Tier 1 (Setup/`0x1C` + Bank/PC + A–P Quick-Edit CCs, `0` Flash writes, `<0.5 s`), Tier 2A (1 focused ch deep unsaved edit via `PRESET_SELECT = -1`, `0` Flash writes, `<0.5 s`), and opt-in Tier 2B (`User Bank 3`, `User 496..511`, `allow_flash_writes: true`, `slot_leases` SHA-256 cache, `is_user()` guard, cancelable `recall_progress`/`recall_cancel`, `saved_configs` `kind = 'daw_recall'`, `readonly = 1`).
  - **Gate:** Diff-on-recall emits **`0 B`** unchanged; Tier 1/2A/cache-hit restores **`<0.5 s`** (`flash_writes_count = 0`); cold 16-ch Tier 2B (9-msg `1,494 B` P2K / `1,502 B` P2500 + `8 × 150 ms` pause + ROM-ID-preserving `0A 01` unlock footer) runs **`~1.72 s/ch` ≈ `~27.5 s` / 16 cold ch** (`~2.92 s/ch` / `46.7 s` @ `300 ms`) with live cancelable progress.
- **`M1B.3` — Live Logic Pro & Reason Validation Gate (`M1B` Exit):**
  - Logic Pro single-track `External Instrument` + AUv2 `aufx` (pre-init `RestoreState` + all 128 AU param cache sync via `Task::RescanParamValues`, Touch/Latch automation, Master Multi-Bridge dormant-track fix, `AUHostingService` token read).
  - Reason `External MIDI Instrument` + monitored `Audio Track` + VST3 Bridge (save/reopen recall, automation, zero port locks).
  - *(Defer Apple Developer ID notarization & optional Sparkle `.dmg` until public release.)*

### `M2` (Now Gate `R3`) — Schema-Driven Zero-Node Stage & 5 Essential Features *(~1–2 Weeks, Post-`R2`)*
> **Reconciled Update:** Earlier `M2.1` Node/`esbuild` + `preact@^10.26.6` rewrite is **retired**. Core `ui/` stays Zero-Node plain `ES2017`.
- **`R3.1` — Break the 16-Slot Ceiling (`ui/shell/store.js`):** Replace `uiSlotToWireIndex = new Array(16)` with schema-driven rendering over `/v1/instruments/{id}/schema` so all 736 XL-7 parameters (Z-Plane filters, 6-stage DAHDSRs, LFOs, 24 PatchCords) are accessible.
- **`R3.2` — Declarative `patchscreen.view/v0.1` (7 Frozen Primitives) + 4 Named Views + `StageHost` Loader:** Plug straight into `#sm-stage-root` under the **6 Anti-Clutter Laws** ([feature-roadmap-and-ux-curation.md](feature-roadmap-and-ux-curation.md)).
- **`R3.3` — 5 Verified `ESSENTIAL` Features Only:** `1A` Hub 512-step Undo/`A|B`/Init (`history.rs`), `2A` Vault Insurance (`vault.rs` + 3 content-addressed tables), `2B` Read-Only Visual Diff (`diff.rs`), `3A` Scoped Smart Mutate (`mutate.rs`), `5` Collapsible 1-Tap `Q1` Audition Strip + 3-Layer Panic (`audition.rs`).

### §4.1 Reality-Hardening Delta (`Gates R0 → R4` + Pass 2 Cold-Eye Remediation `Waves A + B`)

Exact code tickets grounded in [ADVERSARIAL-REVIEW.md](ADVERSARIAL-REVIEW.md) (§3 Pass 1 + §7 Pass 2 4-Layer Audit) and verified across the workspace (`120+` Rust tests, `14/14` profiles + `3/3` overlays, `4/4` panels, `5/5` controller specs, `4/4` JSON Schemas, `1,825` `smoke-jsc.js` assertions):

| Gate | Status | Ticket | Exact File(s) | Verified Implementation / Remaining Sign-Off |
| :--- | :---: | :--- | :--- | :--- |
| **`R0`** | **DONE** | `R0.1` Update `smoke-jsc.js` for 3 locked skins | `ui/tests/smoke-jsc.js` | Passes **`1,825`** assertions across `hardware`, `metal`, `vector` + live 32-part `multi-mixer.js` + Patch Drawer + `2-tab Setup \| Diagnostics` + `qr-code.js` + live `hw/*` & `.syx` Vault + `.map.yaml` hot-load. |
| **`R0`** | **DONE** | `R0.2` Fix N× DAW MIDI note duplication | `crates/patchscreen-hub/src/server.rs` (`c923a00`) | `handle_daw_virtual_in` delegates to `handle_daw_virtual_in_for` targeting strictly `target_inst_id` or primary slot `0`. |
| **`R1`** | **DONE** | `R1.0` Live MIDI port discovery, hot-rebind & pairing | `crates/patchscreen-hub/src/{midi_io.rs, server.rs}` | `GET /v1/midi/ports`, hot-rebind on `PUT /v1/instruments/{id}/settings` (including `midi_out_port_b` & explicit `""` unbind), `GET /v1/hub/pairing`. |
| **`R1`** | **DONE (SW)** | `R1.1` Non-blocking `LiveDinTransport` + `/ping` & `/audition` | `crates/patchscreen-hub/src/{midi_io.rs, server.rs}` | Dedicated per-port DIN transaction gate (never holding `HubInner` across blocking SysEx I/O), `select_bank`, multi-block `RQ1`, `503 HARDWARE_OFFLINE` when unbound, `/ping` & `/audition`. |
| **`R1`** | **DONE** | `R1.2` Enforce `packet_delay_ms` on `Q2` & transactional batching | `crates/patchscreen-engine/src/{mux.rs, q2_serializer.rs}`, `server.rs` | `PriorityMux::set_q2_packet_delay_ms` floor + `Q2Serializer::serialize_first_batch_frame` (no spilled-batch `tx_context` poisoning) + `reset_tx_context` on port/PC/recall/write. |
| **`R1`** | **SW DONE → `H1` HW** | `R1.3` Multi-vendor SysEx strip + E-MU `0x10 0x03` header + P2K 736-param & 1U panel + Overlays | `sysex_asm.rs`, `soft_thru.rs`, `storage.rs`, `overlay.rs`, `emu_{xl7,proteus2000}.{synth,panel}.yaml` | `is_sysex_frame` strips all vendor SysEx; E-MU 36-byte `0x10 0x03` `write_header_frame` (`1,615 B`); `emu_proteus2000` **736 params** + `53/736` 1U panel; `patchscreen.overlay/v1` (`4/4` JSON Schemas) + live `/overlays` **DONE**. **Physical XL-7/P2K DIN sign-off queued as `H1`.** |
| **`R2`** | **DONE (SW)** | `R2.1` Fix Tier 2B recall hydration, per-part slots, `0xF0..0xF7` `Q3`, deferred `slot_leases` & async progress | `crates/patchscreen-hub/src/server.rs`, `patchscreen-engine/src/{recall.rs, mux.rs}` | Per-part `slot_start + (part - 1)`, `0xF0..0xF7` frame-safe `Q3` (`q3_sysex_open`), atomic `16 B` `K=2` `01 01`+`0A 01` unlock footer, trailing Bank/PC, bipolar CC `+64`, incremental `RecallProgress`, and deferred `commit_pending_leases` on `Q3` drain completion. |
| **`R2`** | **SW + UI DONE → `H2` HOST** | `R2.2` Real CLAP `out_events` write-back, gestures, macros, `hub_url` & UI card | `plugins/patchscreen-bridge/src/*`, `server.rs`, `utility-tabs.js`, `scripts/build-{universal-macos,macos-app}.sh` | Zero-alloc `#[repr(C)] BridgeClapInstance` (`KeepAlive`) flushing `FloatParam` + live `CLAP_EVENT_PARAM_*` `out_events`, 96 XL-7 User Macros + `CLAP_PARAM_RESCAN_INFO`, Windows `USERPROFILE` token path, `/bridge-config` UI card, and Cocoa `posix_spawn` `PatchScreen.app` **DONE**. **Live Logic `AUHostingService` & Reason `.vst3` session queued as `H2`.** |
| **`R2`** | **DONE** | `R2.3` Resolve `auval` `aufx` vs `aumf` warning | `plugins/patchscreen-bridge/Info.auv2.plist`, `scripts/bundle-bridge.sh`, `release-builds.yml` | Component `type = aumf` + `MACOSX_DEPLOYMENT_TARGET=10.15` + `plutil -lint`; `/usr/bin/auval -v aumf psbr PScr -strict` verified clean locally and in macOS release CI. |
| **`R3`** | **DONE** | `R3.1` 5 Essentials (Client + Hub) + `ShadowState` / `readiness()` + 32-part Mixer | `shadow_state.rs`, `history.rs`, `vault.rs`, `profile.rs`, `server.rs`, `ui/**` | Crossed-interval pickup, Priority 2 DAW automation subordination, honest `Profile::readiness()`, live 32-part `/mixer` (`Port A+B`), Hub `/history[/undo|/redo]`, live UI↔Hub `.syx` `/vault*`, `PanelEditor` wipe guard, signed `Int16` `0x53`, and `GHOST_NONE = -32768` **DONE**. |
| **`R4`** | **ENGINE DONE → `P2` TABLES** | `R4.1` Lock-free `MidiPortPool`, all `Q2Serializer` TX/RX codecs & QR pairing | `midi_io.rs`, `q2_serializer.rs`, `shadow_state.rs`, `profiles/*.synth.yaml`, `qr-code.js` | Lock-free RT `MidiPortPool` (`Port A+B` + `ControllerPort`), `MidiNrpn` (no `# UNVERIFIED` fabrication), Roland multi-block `RQ1`/`DT1`, Matrix-1000 `select_bank` + `12/12` `sedit`, TX81Z `11/11` `vced_edit`, Blofeld `22/22` CCs, `0x1C` DIN RX, and SVG pairing QR **DONE**. **Full non-E-MU parameter dictionaries queued as `P2`.** |

### §4.1.1 Remaining Post-Wave-4 Sign-Off & Expansion Queue (`H1 → H2 → P1 → P2 → P3`)

See **[TODO.md §6](../TODO.md)** for full exit criteria:
1. **`H1`** — Physical E-MU XL-7 / Proteus 2000 5-pin DIN sign-off (`Gate R1` exit).
2. **`H2`** — Live Logic Pro (`AUHostingService`) & Reason VST3 interactive host session sign-off (`Gate R2` exit).
3. **`P1`** — Apple Developer ID codesigning, `notarytool` `.pkg`/`.dmg` notarization, and `/download` activation on `site/`.
4. **`P2`** — Full parameter dictionaries & `.panel.yaml` faceplates for non-E-MU profiles (`JV-1080`, `Matrix-1000`, `Blofeld`, `Rev2`, `TX81Z`, plus verified `MS2000` NRPN table).
5. **`P3`** — `/how-to/` interactive WebGL studio wiring tutorials (`site/` Phase 8, `1` pooled WebGL canvas + `H1`–`H7` recipes).

### §4.2 Dedicated Controller Programmer Blueprint (`C1.1`–`C3.3` — **SHIPPED in Waves 3–4**)

Full 10-point adversarial stress-test, wire-math budgets, and YAML schema contracts live in [DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md). All software prerequisites (`R1.2`, `R2.2`, `R3.1`, `R4.1`) and `C1.1`–`C3.3` deliverables are **implemented and verified**:

| Phase | Ticket | Status | Shipped Module / Artifact |
| :---: | :--- | :---: | :--- |
| **`C1`** | `C1.1` | **DONE** | `crates/patchscreen-core/src/controller.rs` + `schemas/patchscreen.controller{,_map}.v1.schema.json` |
| **`C1`** | `C1.2` | **DONE** | `crates/patchscreen-engine/src/controller_router.rs` (7/14-bit CC, NRPN, 3 relative modes, `Pickup`/`Scaled`/`Jump`, center snap, `1×..8×` accel, `ticks_per_step=6`, `ctrl:<id>` `250 ms` lease) |
| **`C1`** | `C1.3` | **DONE** | `crates/patchscreen-hub/src/{midi_io.rs, server.rs}` (`MidiPortPool` `ControllerPort`, ALSA/WinMM normalization, live translation + `controller_activity` WS Learn broadcast) |
| **`C2`** | `C2.1` | **DONE** | `ControllerRouter::poll_led_feedback` (`150 ms` active-turn TX suppression lease + `last_sent_ring_val` diff cache) |
| **`C2`** | `C2.2` | **DONE** | `panels/emu_xl7_twister_companion.panel.yaml` (`64/736` params across Pages `A–D`, zero MIDI bytes) |
| **`C3`** | `C3.1` | **DONE** | `ui/components/midi-learn.js` (Controller Map Builder) + `ui/stages/panel-editor.js` (`Learn Knob`, deterministic `.map.yaml` export, & live `PUT /v1/instruments/{id}/controller-maps/{map_id}` `Apply to Hub`) |
| **`C3`** | `C3.2` | **DONE** | `patchscreen controller test [<path> \| --all]` (`crates/patchscreen-hub/src/cli.rs`) + `.github/workflows/validate-synth-pr.yml` CI |
| **`C3`** | `C3.3` | **DONE** | `controllers/{djtechtools_midi_fighter_twister,arturia_beatstep,novation_launch_control_xl}.controller.yaml` + `controllers/{twister_emu_xl7,twister_korg_ms2000}.map.yaml` |

### `M3` — Multi-Synth Ecosystem, Importers & Standards *(Later)*
- Profile #2 (**Roland JV-1080**, `audiocontrol` `Apache-2.0` + `hapax-instruments` `CC0-1.0`, **0 lines** of Hub/UI code!) + Profile #3 (**Matrix-1000 / TX81Z** 1-way mode); user-local CLI importers (`midi.guide` `CC-BY-SA-4.0`, `.epr`, `.midnam`, `.reabank`); deferred **`crates/patchscreen-agent`** (`zmidi-net` `0.1.0-alpha.1` `MIT` `M2-124-UM` feature-gated); additive **MIDI-CI PE v1.1** (`zmidi-ci-pe` `0.1.0-alpha.1` `MIT`, tested w/ `MIDI2.0Workbench`) & `rosc` OSCQuery facade.

---

## §5. Top Engineering Risks & Concrete Mitigations

| # | Risk (Exact Source Evidence) | Severity | Concrete Mitigation |
| :---: | :--- | :---: | :--- |
| **1** | **`nih-plug` enables GPLv3-risk `vst3-sys` by default** ([nih-plug/Cargo.toml:50](../reference-repos/daw-bridge/nih-plug/Cargo.toml#L50)) — and `clap-wrapper-rs`'s [example-nih-plug/Cargo.toml:15](../reference-repos/daw-bridge/clap-wrapper-rs/examples/example-nih-plug/Cargo.toml#L15) *forgets* to disable it! | **High (Legal)** | Always set `default-features = false`, ban `vst3-sys` in `deny.toml`, and run `cargo tree -p patchscreen-bridge` gate from **`M0.5`**. |
| **2** | **`AUHostingService` silently blocks `~/.patchscreen/hub.token` reads or loopback WS** ([Info.auv2.plist:50–58](../reference-repos/daw-bridge/clap-wrapper-rs/examples/example-nih-plug/Info.auv2.plist#L50-L58); `bundler/src/bundle.rs:273–279` omits `sandboxSafe`). | **High (Host)** | Maintain explicit `Info.auv2.plist` (`sandboxSafe = true`, `network.client = true`, scoped `home-relative-path.read-only` = `["/.patchscreen/hub.token"]`, fallback `files.all.read-write`). Verify live in Logic Pro during **`M0.5` (Day 2–3)**! |
| **3** | **Logic Pro pre-init `RestoreState` cache sync nuance** ([wrapasauv2.cpp:2509–2526](../reference-repos/daw-bridge/clap-wrapper/src/wrapasauv2.cpp#L2509-L2526)) + plugin bloat from `tokio`. | **High (Recall)** | Emit `Task::RescanParamValues` on every chunk load; use **1 `std::thread` + sync `tungstenite`** (zero `tokio` runtime in DAW process!). Fallback: `CLAP_WRAPPER_CPP_DIR`. |
| **4** | **XL-7 locks up LCD / clobbers ROM ID after working-memory dump upload** ([EmuProteus2000.java:2911–2925](../reference-repos/emu-profiles/edisyn/edisyn/synth/emuproteus2000/EmuProteus2000.java#L2911-L2925)). | **High (HW)** | Always use `max(150, pkt_delay_ms)` pause (`~1.72 s/ch` ≈ `~27.5 s` / 16 cold ch) AND emit **ROM-ID-preserving `0A 01` unlock footer** (`$device_id` + target `rom_id`, e.g., `0E 00` for XL-7 ROM `14`). |
| **5** | **Buggy USB-MIDI drivers drop 1–2 B trailing SysEx chunks** + `midir` drops SysEx without `Ignore::None` + **E-MU SysEx leaking to DAW Virtual Out**. | **High (MIDI)** | Round chunks down to multiples of 3 bytes (`size / 3 * 3`), call `Ignore::None`, use `SysexAssembler`, strip `F0 18 0F ... F7` from Virtual Out, and default `soft_thru: "auto"`. |
| **6** | **iOS 12.0–12.1 Safari `queueMicrotask` crash + `preact` v11 mangling mismatch** + upstream repo bugs (`edisyn` L128, `Proteusific` L67, `svg-slider` L575, `open-synth-descriptors` 404). | **Medium (UI/Data)** | Core `ui/` is permanently Zero-Node plain `ES2017` (`jsc` `1,825` assertions PASS). Verify every XL-7 & Proteus 2000 vector via `golden_tests[]`. |
| **7** | **Bidirectional LED-ring / motorized feedback loops & USB burst storms** (`C2`). | **High (Controller)** | Apply `150 ms` active-turn TX suppression lease, `last_sent_ring_val` diff cache, and separate DIN vs. USB outbound pacing inside `ControllerRouter`. |
| **8** | **Per-controller bank-paged pickup overwrite & exact-equality crossing bug** (`shadow_state.rs:77,86,297`). | **High (Controller)** | Key raw pot state by `(controller_id, physical_control_id)` inside `ControllerRouter`, project active-page `0x03` ghosts, and replace `== Some(&value)` with crossed-interval detection. |
| **9** | **Vintage 6809/UART SysEx flood & missing `Q2` `packet_delay_ms`** (`mux.rs:511–531`; Matrix-1000 `50 ms`, JV-1080 `20 ms`, TX81Z `20 ms`). | **High (HW Safety)** | Enforce `interval_ms = (len * 1000 / bps).max(wire_ms + pkt_delay_ms)` in Gate `R1.2` before enabling rapid knob-box or NRPN/SysEx sweeps. |
| **10** | **OS USB-MIDI port re-enumeration, identical-device collisions & non-E-MU SysEx leak** (`sysex_asm.rs:98–100`). | **Medium (Multi-Synth)** | Normalize ALSA `client:port` / Windows `MIDIIN2` names, add optional `F0 7E 7F 06 01 F7` Device Inquiry matching, handle unplug gracefully, and strip non-E-MU SysEx (`F0 41`, `F0 43`, `F0 10`) from DAW Virtual Out. |

---

## §6. Pass 1 & Pass 2 Corrections Synced From Cloned Source Code

1. **Workspace consolidated 9 crates → clean acyclic 4 crates** (`patchscreen-core`, `patchscreen-engine`, `patchscreen-hub`, `plugins/patchscreen-bridge`; `patchscreen-agent` deferred to Phase 3).
2. **`patchscreen-bridge` drops `tokio` completely:** 1 `std::thread::spawn` + plain synchronous `tungstenite` + `rtrb v0.4.1`; `M0.5` smoke spike runs Day 2–3 before engine coding.
3. **`AUHostingService` `Info.auv2.plist`:** Verified `Info.auv2.plist:50–58`, noted `bundler/src/bundle.rs:273` omits `sandboxSafe = true`, `util.rs:164` passes `--timestamp` on ad-hoc signing, and scoped `/.patchscreen/hub.token` read-only exception.
4. **Checksum (`emu_ones_comp_7f_skip`):** **1's complement of 7-bit arithmetic sum** `(~(sum & 0x7F)) & 0x7F` (NOT XOR; `[41 42 43 44] -> 0x75`).
5. **XL-7 layer IDs, timing & unlock footer:** Shared wire IDs + mandatory `layer_context` (`1538` `0..255`, `arp.note=1028` wire `1..19`); atomic context-prefixed `Q2` (`K=1..4` `12–24 B`); 9-msg `1,494 B` / `1,502 B` dump + `150 ms` pause = **`~1.72 s/ch` (`~27.5 s` / 16 cold ch)**; ROM-ID-preserving `0A 01` unlock footer (ID `138`).
6. **`clap-wrapper-rs` `0.18.0`** (not `v0.20+`), **`audiocontrol` `Apache-2.0`** (not `MIT`), **`preact@^10.26.6`** (HEAD `11.3.0`), **`P12-Librarian` pure Rust** (not Tauri/Svelte), **`open-synth-descriptors` HTTP 404 / removed**.
