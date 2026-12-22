# PatchScreen

Status: Pre-alpha. Architecture and specification are complete; implementation has not started.

PatchScreen is an open-source, open-standard studio hub, AUv2/VST3/CLAP DAW total-recall bridge, and lightweight web UI for vintage 5-pin DIN MIDI synthesizers, starting with the E-MU XL-7 Command Station as Reference Synth #1. Early planning and specification documents in `docs/` still use the working codename "Synth Modernizer" (`synthmod`).

## Repository Structure

```text
.
├── docs/          Specifications, plans, ADRs, and research
├── crates/        Future Rust workspace crates (synthmod-core, synthmod-engine, synthmod-hub)
├── plugins/       Future DAW bridge plugin (synthmod-bridge)
├── profiles/      Future synth profiles and clean-room golden fixtures
├── ui/            Future static ES2017 utility shell and wireframe views
└── reference-repos/  Local-only read-only research clones (gitignored)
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
