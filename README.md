# PatchScreen

Status: **v0.1 Full-Stack Alpha Implemented** (`M0`, `M0.5`, `M1A`, `M1B.1–M1B.2`, and `U1/U2` static ES2017 UI). Pending live hardware XL-7 / Logic Pro / Reason Studio validation (`M1B.3`).

PatchScreen is an open-source, open-standard studio hub, AUv2/VST3/CLAP DAW total-recall bridge, and lightweight web UI for vintage 5-pin DIN MIDI synthesizers, starting with the E-MU XL-7 Command Station as Reference Synth #1. Early planning and specification documents in `docs/` still use the working codename "Synth Modernizer" (`synthmod`).

## Repository Structure

```text
.
├── docs/             Specifications, plans, ADRs, and research
├── crates/
│   ├── synthmod-core/    Profile loader, CSV resolver, pure codecs/checksums, 0x53/JSON wire types
│   ├── synthmod-engine/  Q0–Q3 Priority MUX, atomic Q2 serializer, ShadowState, Recall, SQLite+FTS5 DB
│   └── synthmod-hub/     axum/WS :48100 Hub daemon, midir virtual port, mDNS, auth, unified CLI
├── plugins/
│   └── synthmod-bridge/  CLAP/AUv2/VST3 DAW bridge (rtrb + 1 std::thread sync tungstenite, no tokio)
├── profiles/         Clean-room synth profiles (emu_xl7.synth.yaml + emu_xl7_params.csv)
├── scripts/          Plugin bundling & ad-hoc signing helper (bundle-bridge.sh)
├── ui/               Zero-Node ES2017 Safari-12-safe utility shell, stages, showcase, and jsc tests
└── reference-repos/  Local-only read-only research clones (gitignored)
```

## Quick Start (Build, Test & Run)

```zsh
# 1. Run all Rust workspace tests & license/advisory gate
cargo test --workspace
cargo deny check licenses bans advisories

# 2. Verify DAW bridge plugin stays free of tokio/axum/rusqlite/midir/vst3-sys
cargo tree -p synthmod-bridge

# 3. Validate the E-MU XL-7 profile & all golden SysEx byte vectors
cargo run -p synthmod-hub -- profile test profiles/emu_xl7.synth.yaml

# 4. Run Safari-12 ES2017 UI + mocked WebSocket wire smoke suite (macOS JavaScriptCore)
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js

# 5. Start the Hub daemon (add --no-midi --no-mdns for offline/mock testing)
cargo run -p synthmod-hub -- hub --no-midi --no-mdns

# 6. Pair a browser/kiosk via #token= URL fragment (never ?token=!)
TOKEN=$(cargo run -q -p synthmod-hub -- token)
open "http://127.0.0.1:48100/screen/xl7#token=${TOKEN}"
```

### Unified `synthmod` CLI

- `synthmod hub [--port 48100] [--host 127.0.0.1] [--lan-host <host>] [--db <path>] [--token-file <path>] [--profile <yaml>] [--inst-id xl7] [--ui-dir ui] [--no-midi] [--no-mdns]`
- `synthmod profile test <path/to/profile.synth.yaml>`
- `synthmod token [--token-file <path>]`
- `synthmod dump [--list-ports | --inspect <file.syx>]`

### Building DAW Bridge Bundles (`.clap`, `.vst3`, `.component`)

```zsh
./scripts/bundle-bridge.sh
```

## Documentation

- [docs/PLAN.md](docs/PLAN.md) - Master vision, locked-in decisions, and phased roadmap
- [docs/SPEC.md](docs/SPEC.md) - Open Standard Specification v0.1 (Draft)
- [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) - Implementation blueprint and dependency matrix
- [docs/ui-architecture-and-concepts-plan.md](docs/ui-architecture-and-concepts-plan.md) - Phase 2 UI architecture and view model
- [docs/ui-component-plan.md](docs/ui-component-plan.md) - UI component plan, `window.SynthMod.*` contracts, themes, and Safari 12 scaffold checklist
- [docs/decisions/product-variants-and-decision.md](docs/decisions/product-variants-and-decision.md) - Product variant comparison and decision record
- [docs/research/synth-modernizer-research-and-architecture.md](docs/research/synth-modernizer-research-and-architecture.md) - Technical research and 4-plane protocol analysis
- [docs/research/competitor-research.md](docs/research/competitor-research.md) - Competitive landscape research
- [docs/research/oss-ecosystem-and-universal-screen-research.md](docs/research/oss-ecosystem-and-universal-screen-research.md) - OSS reuse audit and universal screen research
- [docs/research/xl7-original-question-and-guide.md](docs/research/xl7-original-question-and-guide.md) - E-MU XL-7 hardware context and DAW setup notes

## License

- Specifications and schemas (`docs/SPEC.md` and future JSON Schemas): `CC0-1.0`
- Code and profiles: dual-licensed under `MIT OR Apache-2.0` ([LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE))

This repository follows strict clean-room hygiene: no factory ROM waveforms, firmware binaries, or copyrighted preset banks are bundled or redistributed.
