# PatchScreen

Status: **v0.1 Feature-Complete (Waves 1–4 Shipped)** — featuring 736-parameter **E-MU XL-7 & Proteus 2000** parity (with declarative `patchscreen.panel/v1` faceplates), declarative **`patchscreen.overlay/v1`** ROM/board/firmware overlays, **`C1 → C3` Dedicated Hardware MIDI Controller Programmer Mode** (`.controller.yaml` + `.map.yaml` + companion scribble-strip panels), the inline **`Edit Layout` Visual Panel Editor**, `auval -strict`-verified **AUv2 (`aumf`)/VST3/CLAP DAW Total-Recall Bridge**, zero-Electron **`PatchScreen.app`** packaging, and an **AI-first synth-authoring pipeline** (`AGENTS.md` + Browser Panel Sandbox). See **[TODO.md](TODO.md)** for the master engineering checklist and remaining hardware/host sign-off queue (`H1–H2`, `P1–P3`), **[SYNTHS.md](SYNTHS.md)** for supported synths & Two-Axis verification badges, and **[docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md)** for connecting vintage MIDI hardware.

> **Don't see your synth yet? Let your AI build its faceplate with PatchScreen's real hardware controls.**
> 1. **Grab the prompt** — Browser-only (zero Terminal/Git): **[docs/BUILD-MY-SYNTH-PROMPT.md](docs/BUILD-MY-SYNTH-PROMPT.md)**. Coding agents (Claude Code, Codex, Cursor, Gemini CLI, Antigravity): **[AGENTS.md](AGENTS.md)** ([`CLAUDE.md`](CLAUDE.md)).
> 2. **Drop your synth's public MIDI chart** — The AI outputs declarative `.synth.yaml` + `.panel.yaml` using our official knobs, faders, switches, LED selectors, displays, wheels/XY pads, and patch bays (zero custom JS/CSS).
> 3. **Preview, tweak, validate & share** — Preview live in the Browser Panel Sandbox ([`ui/showcase/index.html`](ui/showcase/index.html)) or polish layouts visually via inline **`Edit Layout`** (`ui/stages/panel-editor.js`, copy-on-edit persistence, deterministic `.panel.yaml` export, local volatile Trace Photo overlay), run `patchscreen panel test`, and submit via PR or our **[Panel Submission Issue Form](.github/ISSUE_TEMPLATE/panel_submission.yml)**.

PatchScreen is an open-source, open-standard studio hub, AUv2/VST3/CLAP DAW total-recall bridge, and lightweight web UI for vintage 5-pin DIN MIDI synthesizers, starting with the E-MU XL-7 Command Station, E-MU Proteus 2000, and Korg MS2000.

## Platforms & Distribution

Core desktop apps, DAW plugins, and browser control remain **free and open source** with no subscription and no cloud; optional native tablet companion apps fund ongoing development and store/notarization costs.

| Platform | Price | Status & Details |
| :--- | :---: | :--- |
| **Desktop Hub + DAW Bridge** (`macOS Universal 2`, `Windows`, `Linux / Raspberry Pi`) | **Free & Open Source** (`MIT OR Apache-2.0`) | Build from source today; free prebuilt installers & GitHub Releases (`PatchScreen.app` + AUv2/VST3/CLAP) coming soon after hardware/DAW sign-off (`H1`/`H2`). |
| **Browser Control Surface** (`Safari 12+`, Chrome, Firefox, vintage `iOS 12+` iPads) | **Free Forever** | Served locally by the Hub over Wi-Fi/Ethernet. Zero install, zero WebMIDI, zero cloud. |
| **Native Tablet Apps** (`iPadOS` first, then `Android`) | **Optional `$9.99` one-time** *(no subscription)* | Coming soon (**Dual-Mode V1**) — works **wirelessly** with your Desktop Hub (1-tap Bonjour/mDNS discovery, fullscreen, wake-lock, persistent pairing, haptics) **or standalone** via a class-compliant USB-to-5-pin-DIN MIDI cable directly into your vintage synth (no computer required). |

## Repository Structure

```text
.
├── AGENTS.md         Authoritative AI-agent guide (rules, Design System cheat sheet, 5-step PR recipe)
├── CLAUDE.md         Short entrypoint forwarding Claude Code / coding agents to AGENTS.md
├── TODO.md           Master internal engineering checklist, non-cap rules & packaging gates
├── SYNTHS.md         Public synth compatibility matrix, Two-Axis badges & request board
├── .github/          Issue templates + PR validator CI (validate-synth-pr.yml) & cross-OS release matrix (release-builds.yml)
├── docs/             Specifications (SPEC.md v0.1 + v0.2 overlays), Build-My-Synth prompt, customer setup, plans, and ADRs
├── schemas/          Closed JSON Schema contracts (patchscreen.{panel,controller,controller_map}.v1.schema.json)
├── panels/           Declarative front-panel & controller companion blueprints (*.panel.yaml — zero MIDI bytes, zero JS/CSS)
├── profiles/         Clean-room synth profiles (*.synth.yaml + CSV tables + overlays/*.overlay.yaml + templates/)
├── controllers/      Clean-room MIDI controller hardware definitions (*.controller.yaml) & synth maps (*.map.yaml)
├── crates/
│   ├── patchscreen-core/    Profile, overlay, panel & controller loaders/validators, CSV resolver, codecs/checksums, wire types
│   ├── patchscreen-engine/  Q0–Q3 MUX, Q2 serializer, ShadowState, Recall, ControllerRouter, 512-step History, SHA-256 .syx Vault, SQLite+FTS5 DB
│   └── patchscreen-hub/     axum/WS :48100 Hub daemon, MidiPortPool (32-ch Port A+B + ControllerPort), LiveDinTransport, mDNS, auth, unified CLI
├── plugins/
│   └── patchscreen-bridge/  CLAP/AUv2 (aumf)/VST3 DAW bridge (rtrb + 1 std::thread sync tungstenite, no tokio)
├── scripts/          Plugin bundling, Universal 2 builder & zero-Electron PatchScreen.app packager (bundle-bridge.sh, build-universal-macos.sh, build-macos-app.sh)
├── ui/               Zero-Node ES2017 Safari-12-safe shell (3 CSS + 21 JS scripts), Design System controls, panel renderer/editor, QR pairing, showcase & jsc tests
├── site/             Marketing site & interactive 3-scenario WebGL /setup/ wiring guide (Vite MPA)
└── reference-repos/  Local-only read-only research clones (gitignored)
```

## Quick Start (Build, Test & Run)

```zsh
# 1. Run all Rust workspace tests & license/advisory gate
cargo test --workspace
cargo deny check licenses bans advisories

# 2. Verify DAW bridge plugin stays free of tokio/axum/rusqlite/midir/vst3-sys
cargo tree -p patchscreen-bridge

# 3. Validate synth profiles, expansion overlays (profiles/overlays/*.overlay.yaml) & golden SysEx vectors
cargo run -p patchscreen-hub -- profile test --all

# 4. Validate declarative hardware panels & MIDI controller packs
cargo run -p patchscreen-hub -- panel test --all
cargo run -p patchscreen-hub -- controller test --all

# 5. Run Safari-12 ES2017 UI + mocked WebSocket wire smoke suite (macOS JavaScriptCore)
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js

# 6. Start the Hub daemon (add --no-midi --no-mdns for offline/mock testing)
cargo run -p patchscreen-hub -- hub --no-midi --no-mdns

# 7. Pair a browser/kiosk via #token= URL fragment (never ?token=!)
TOKEN=$(cargo run -q -p patchscreen-hub -- token)
open "http://127.0.0.1:48100/screen/xl7#token=${TOKEN}"
```

### Unified `patchscreen` CLI

- `patchscreen hub [--port 48100] [--host 127.0.0.1] [--lan-host <host>] [--db <path>] [--token-file <path>] [--profile <yaml>] [--inst-id xl7] [--ui-dir ui] [--no-midi] [--no-mdns]`
- `patchscreen profile test [<path/to/profile.synth.yaml> | --all]` *(also validates `profiles/overlays/*.overlay.yaml`)*
- `patchscreen profile sim [<path/to/profile.synth.yaml> | --all]`
- `patchscreen panel test [<path/to/panel.panel.yaml> [--profile <yaml>] | --all] [--markdown-summary]`
- `patchscreen controller test [<path/to/controller_or_map.yaml> | --all]`
- `patchscreen token [--token-file <path>]`
- `patchscreen dump [--list-ports | --inspect <file.syx>]`
- `patchscreen midi list`

### Building `PatchScreen.app`, DAW Bridge & Universal 2 macOS Bundles

```zsh
./scripts/bundle-bridge.sh                     # Native host DAW plugin bundles (.clap, .vst3, .component aumf)
./scripts/build-universal-macos.sh --check     # Verify rustup targets & MACOSX_DEPLOYMENT_TARGET=10.15
./scripts/build-universal-macos.sh             # Full x86_64 + arm64 Universal 2 Hub + Bridge build & lipo/otool check
./scripts/build-macos-app.sh --check           # Verify zero-Electron PatchScreen.app launcher prerequisites
./scripts/build-macos-app.sh --universal       # Assemble Universal 2 PatchScreen.app (with bundled ui/, profiles/, panels/, controllers/)
```

## Documentation

- [AGENTS.md](AGENTS.md) - Authoritative AI-agent guide (Design System cheat sheet, 5-step synth+panel PR recipe, self-healing error guide)
- [CLAUDE.md](CLAUDE.md) - Short entrypoint forwarding coding agents to `AGENTS.md`
- [docs/BUILD-MY-SYNTH-PROMPT.md](docs/BUILD-MY-SYNTH-PROMPT.md) - Copy-paste browser AI prompt & zero-Git submission guide for musicians
- [TODO.md](TODO.md) - Master internal engineering TODO (`R0 → R4`, `P0 → P5`, zero-cap modular hardware overlays, Universal Binary packaging)
- [SYNTHS.md](SYNTHS.md) - Public synthesizer compatibility matrix, Two-Axis verification badges & community request queue
- [docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md) - Customer entry point, USB-to-MIDI connection topologies, and old-computer/tablet setup spec
- [docs/marketing-site-plan.md](docs/marketing-site-plan.md) - Marketing site plan, distribution & monetization strategy, and rollout order
- [docs/SETUP-AND-HOWTO-WEBGL-PLAN.md](docs/SETUP-AND-HOWTO-WEBGL-PLAN.md) - Interactive 3-scenario WebGL `/setup/` guide & upcoming `/how-to/` wiring tutorial plan (`Q8`)
- [docs/PLAN.md](docs/PLAN.md) - Master vision, locked-in decisions, and phased roadmap
- [docs/ADVERSARIAL-REVIEW.md](docs/ADVERSARIAL-REVIEW.md) - Code-verified adversarial review (`dff88c2`) and active `R0 → R4` hardening gates
- [docs/ux-review/README.md](docs/ux-review/README.md) - Categorized adversarial UX, linguistics, declutter, workflow, bug, and UI-type review of ui/
- [docs/feature-roadmap-and-ux-curation.md](docs/feature-roadmap-and-ux-curation.md) - Verified 9-feature wire-math triage, 6 Anti-Clutter UX Laws, and placement wireframes
- [docs/SPEC.md](docs/SPEC.md) - Open Standard Specification v0.1 (Draft)
- [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) - Implementation blueprint, dependency matrix, and `R0–R4` delta
- [docs/CONTRIBUTING_PROFILES.md](docs/CONTRIBUTING_PROFILES.md) - Contributor guide for clean-room synth profiles and golden tests
- [docs/ui-architecture-and-concepts-plan.md](docs/ui-architecture-and-concepts-plan.md) - Phase 2 UI architecture and view model
- [docs/ui-component-plan.md](docs/ui-component-plan.md) - UI component plan, `window.PatchScreen.*` contracts, themes, and Safari 12 scaffold checklist
- [docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md](docs/HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) - Hardware Control Design System, `patchscreen.panel/v1` blueprint engine, `AGENTS.md` AI-authoring pipeline, and Part 2 inline visual panel editor roadmap
- [docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md](docs/DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) - Post-MVP investigation: using any MIDI knob/fader box + PatchScreen as a portable, DAW-independent synth programmer
- [docs/decisions/product-variants-and-decision.md](docs/decisions/product-variants-and-decision.md) - Product variant comparison and decision record
- [docs/research/patchscreen-research-and-architecture.md](docs/research/patchscreen-research-and-architecture.md) - Technical research and 4-plane protocol analysis
- [docs/research/competitor-research.md](docs/research/competitor-research.md) - Competitive landscape research
- [docs/research/oss-ecosystem-and-universal-screen-research.md](docs/research/oss-ecosystem-and-universal-screen-research.md) - OSS reuse audit and universal screen research
- [docs/research/patch-storage-and-beta-roster.md](docs/research/patch-storage-and-beta-roster.md) - Declarative storage tier taxonomy (`S0`–`S3`, `S2-Bank`) and beta synth roster
- [docs/research/xl7-original-question-and-guide.md](docs/research/xl7-original-question-and-guide.md) - E-MU XL-7 hardware context and DAW setup notes

## License

- Specifications and schemas (`docs/SPEC.md` and future JSON Schemas): `CC0-1.0`
- Code and profiles: dual-licensed under `MIT OR Apache-2.0` ([LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE))

This repository follows strict clean-room hygiene: no factory ROM waveforms, firmware binaries, or copyrighted preset banks are bundled or redistributed.
