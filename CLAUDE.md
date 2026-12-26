# CLAUDE.md

Read **[AGENTS.md](AGENTS.md)** first — it is the single authoritative guide for this repository (architecture, inviolable file/legal boundaries, the complete `patchscreen.panel/v1` Hardware Control Component Cheat Sheet, 5-step synth+panel PR recipe, and self-healing validator error guide).

## Quick Validation Commands

```zsh
# Validate a synth profile (+ CSV & golden SysEx vectors)
cargo run -p patchscreen-hub -- profile test profiles/<mfr>_<model>.synth.yaml

# Validate a hardware panel blueprint against its profile
cargo run -p patchscreen-hub -- panel test panels/<mfr>_<model>.panel.yaml --profile profiles/<mfr>_<model>.synth.yaml

# Validate all profiles & panels in the repository
cargo run -p patchscreen-hub -- profile test --all
cargo run -p patchscreen-hub -- panel test --all

# Run Safari-12 ES2017 UI smoke suite (macOS JavaScriptCore)
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js
```

> For synth contribution PRs: **only** touch `profiles/`, `panels/`, and optionally one row in `SYNTHS.md`. Never edit `ui/`, `crates/`, `plugins/`, or `schemas/`. Never commit ROMs, firmware, factory presets, PDF manuals, or faceplate scans.
