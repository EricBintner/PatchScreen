# PatchScreen Development & CLI Reference

Technical reference for building, testing, running, and packaging PatchScreen from source. For an overview of the project, see the main [README.md](../README.md). For contributor rules and declarative faceplate authoring, see [AGENTS.md](../AGENTS.md).

## Repository Structure

```text
.
├── AGENTS.md         Authoritative AI-agent guide (rules, Design System cheat sheet, 5-step PR recipe)
├── CLAUDE.md         Short entrypoint forwarding coding agents to AGENTS.md
├── TODO.md           Master engineering checklist, architecture invariants & release gates
├── SYNTHS.md         Public synth compatibility matrix, Two-Axis badges & request board
├── .github/          Issue templates, PR validator CI (validate-synth-pr.yml) & release matrix (release-builds.yml)
├── docs/             Specs, setup/contribution guides, brand & release handoffs, plans, UX reviews, research, assets/ & appcast.xml
├── schemas/          4 closed JSON Schema contracts (patchscreen.{panel,overlay,controller,controller_map}.v1.schema.json)
├── panels/           Declarative front-panel & controller companion blueprints (*.panel.yaml — zero MIDI bytes, zero JS/CSS)
├── profiles/         Clean-room synth profiles (*.synth.yaml + CSV tables + overlays/*.overlay.yaml + templates/)
├── controllers/      Clean-room MIDI controller hardware definitions (*.controller.yaml) & synth maps (*.map.yaml)
├── crates/
│   ├── patchscreen-core/    Profile, overlay, panel & controller loaders/validators, CSV resolver, codecs/checksums, wire types
│   ├── patchscreen-engine/  Q0–Q3 MUX, Q2 serializer, ShadowState, Recall, ControllerRouter, 512-step History, SHA-256 .syx Vault, SQLite+FTS5 DB
│   └── patchscreen-hub/     axum/WS :48100 Hub daemon, MidiPortPool (32-ch Port A+B + ControllerPort), LiveDinTransport, mDNS, auth, unified CLI
├── plugins/
│   └── patchscreen-bridge/  CLAP/AUv2 (aumf)/VST3 DAW bridge (rtrb + sync tungstenite; no tokio)
├── packaging/
│   └── macos/               Info.plist.template, entitlements, native Objective-C launcher & .pkg distribution/resources/scripts
├── scripts/          Bridge bundling, Universal 2 builder, PatchScreen.app builder, .dmg/.pkg installer builder, Sparkle 2.9.6 fetcher & signing guides
├── ui/               Zero-Node ES2017 Safari-12-safe shell, Design System controls, panel renderer/editor, QR pairing, /showcase/ sandbox & jsc smoke tests
├── site/             Marketing site & interactive 3-scenario WebGL /setup/ wiring guide (Vite MPA)
└── reference-repos/  Local-only read-only research clones (gitignored)
```

## Build, Test & Local Run

```zsh
# 1. Run all Rust workspace tests & license/advisory gate
cargo test --workspace
cargo deny check licenses bans advisories

# 2. Verify DAW bridge plugin stays free of tokio/axum/rusqlite/midir/vst3-sys
cargo tree -p patchscreen-bridge

# 3. Validate synth profiles, expansion overlays & golden SysEx vectors
cargo run -p patchscreen-hub -- profile test --all
cargo run -p patchscreen-hub -- overlay test --all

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

On Linux without `jsc`, run `node --check` on `ui/**/*.js` and rely on GitHub Actions PR CI for full cross-checks.

## Unified `patchscreen` CLI Reference

```text
patchscreen hub [--port 48100] [--host 127.0.0.1] [--lan-host <host>] [--db <path>] [--token-file <path>] [--profile <yaml>] [--inst-id xl7] [--ui-dir ui] [--no-midi] [--no-mdns]
patchscreen profile test [<path/to/profile.synth.yaml> | --all]
patchscreen profile sim [<path/to/profile.synth.yaml> | --all]
patchscreen overlay test [<path/to/overlay.yaml> | --all]
patchscreen panel test [<path/to/panel.panel.yaml> [--profile <yaml>] | --all] [--markdown-summary]
patchscreen controller test [<path/to/controller_or_map.yaml> [--controller <yaml>] [--profile <yaml>] | --all]
patchscreen token [--token-file <path>] [--url [--inst xl7] [--host 127.0.0.1] [--port 48100]] [--verify-hub] [--rotate]
patchscreen dump [--list-ports | --inspect <file.syx>]
patchscreen midi list
```

### Hub token handling

- **Logs never contain the token.** `patchscreen hub` prints the `#token=` pairing URLs only when stderr is an interactive terminal. Under the macOS launcher (stderr → `~/Library/Logs/PatchScreen/hub.log`) it prints a one-line notice instead; use `patchscreen token --url` to get a pairing URL.
- **Rotation.** `patchscreen token --rotate` replaces `~/.patchscreen/hub.token`. Restart the Hub and re-pair every screen afterwards. Do this if a token was ever exposed (for example in a `hub.log` written by a build that still logged pairing URLs).
- **Hub identity proof.** `GET /v1/hub/proof?nonce=<32..128 hex>` (public) returns `HMAC-SHA256(token, "patchscreen-hub-proof-v1:" + nonce)`. The launcher (`patchscreen token --url --verify-hub`) and the DAW bridge challenge the listener on the Hub port with a random nonce and only open the pairing URL / send `hello.token` after a correct answer, so a program that merely occupies port `48100` never receives the token. A bridge therefore needs a Hub that serves this endpoint.
- **Bridge and remote Hubs.** The bridge sends `~/.patchscreen/hub.token` only to a loopback Hub. When a project's `hub_url` names another machine, the bridge reads that Hub's token from `~/.patchscreen/hubs/<host>.token` (host lower-cased, characters outside `[a-z0-9.-]` replaced by `_`, e.g. `hubs/192.168.1.50.token`); copy the remote Hub's token there once (`0600`). Without that file the bridge stays disconnected rather than send the local token to an address taken from a project file.
- **Flash writes.** `allow_flash_writes` in a `recall_snapshot` message is a request, not a grant: the Hub also requires Tier 2B to be enabled for that instrument in its own settings (`PUT /v1/instruments/{id}/settings` `tier2b_enabled`, or the bridge-config `allow_flash_writes` switch in the UI). Otherwise the recall fails with `FLASH_WRITE_DENIED`.
- **`?ws=` / `?hub=` links.** The UI honours these overrides only when the target is the page's own host, or both the page and the target are loopback. Other targets are ignored; use Setup → Connect to a Different Hub.

## Building DAW Plugins, `PatchScreen.app` & macOS Installers

```zsh
./scripts/bundle-bridge.sh                     # Native host DAW plugin bundles (.clap, .vst3, .component aumf)
./scripts/build-universal-macos.sh --check     # Verify rustup targets & MACOSX_DEPLOYMENT_TARGET=10.15
./scripts/build-universal-macos.sh             # Full x86_64 + arm64 Universal 2 Hub + Bridge build & lipo/otool check
./scripts/fetch-sparkle.sh                     # Download & SHA256-verify Sparkle 2.9.6 (pinned for macOS 10.15+)
./scripts/build-macos-app.sh --check           # Verify zero-Electron PatchScreen.app launcher prerequisites
./scripts/build-macos-app.sh --universal       # Assemble Universal 2 PatchScreen.app (with ui/, profiles/, panels/, controllers/)
./scripts/build-macos-installers.sh --check    # Preflight macOS .dmg and .pkg installer prerequisites
./scripts/build-macos-installers.sh --native   # Build native dev .dmg and .pkg installers (ad-hoc signed)
./scripts/build-macos-installers.sh --universal # Build Universal 2 .dmg and .pkg installers
./scripts/build-macos-installers.sh --release  # Signed, notarized & stapled Universal 2 release + Sparkle appcast item
```

For signing credentials, notarization, and auto-updater setup, see:

- [Code Signing Guide](../scripts/CODE_SIGNING.md)
- [Sparkle Setup Guide](../scripts/SPARKLE_SETUP.md)
- [macOS Installers & Auto-Updater Handoff](MACOS-INSTALLERS-AND-AUTOUPDATER-HANDOFF.md)
