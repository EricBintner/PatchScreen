<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-header-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-header-light.svg" />
  <img alt="PatchScreen — A modern UI for your classic synth" src="docs/assets/readme-header-light.svg" width="100%" />
</picture>

<p align="center">
  <a href="SYNTHS.md">Supported Synths</a> ·
  <a href="docs/CUSTOMER-ENTRY-AND-SETUP.md">Setup Guide</a> ·
  <a href="docs/BUILD-MY-SYNTH-PROMPT.md">Build Your Synth</a> ·
  <a href="docs/DEVELOPMENT.md">Development &amp; CLI</a> ·
  <a href="docs/README.md">All Docs</a>
</p>

## A modern UI for your classic synth.

Classic hardware synths pack deep engines behind a tiny two-line LCD—turning patch browsing and sound design into endless menu diving. PatchScreen gives your 5-pin DIN MIDI synth a **full control surface and patch browser** built specifically for that instrument: browse and search every bank at a glance, shape filters, envelopes, and modulation visually from your computer or wirelessly on an iPad, back up hardware banks safely, and recall patches automatically with your DAW projects.

**Status:** Early alpha (`v0.1.0`) — desktop hub, AUv2/VST3/CLAP DAW bridge, declarative faceplates, hardware expansion overlays, MIDI controller mode, and macOS installer pipeline are built; physical hardware and DAW host sign-off (`H1`/`H2`) is underway ahead of the first prebuilt public release. Track progress in **[TODO.md](TODO.md)**.

<p align="center">
  <img src="docs/assets/setup-overview.jpg" alt="PatchScreen studio setup — DAW, MIDI Hub, 2-port MIDI interface, main synth, rack synth, and wireless tablet control surface" width="820" />
</p>

## Built for Hardware Studios

- **See the whole sound at once** — Tactile knobs, faders, live filter and envelope curves, and instant patch search. Turn a knob on the hardware or drag on screen; both stay in sync.
- **Run it on your desk—or right on the synth** — Runs on your studio computer or a spare laptop, and serves the same touch-friendly screen wirelessly to an iPad or tablet (including vintage `Safari 12+` / `iOS 12+` iPads—zero install, zero cloud, zero WebMIDI).
- **Save patches with your song** — Drop the optional AUv2, VST3, or CLAP bridge plugin onto a DAW track so your hardware jumps straight back to the right sound when you reopen the session.
- **Open standard, zero hard caps** — Clean-room YAML synth profiles, expansion ROM/board/firmware overlays, and dedicated MIDI knob-box maps (MIDI Fighter Twister, BeatStep, Launch Control XL) without custom C++ or JavaScript driver code per synth.

## Supported Synths

PatchScreen ships **14 clean-room synth profiles**, **8 hardware synth faceplates** (plus a MIDI Fighter Twister companion panel), **4 expansion/firmware overlays**, and **3 MIDI controller packs**.

- **With declarative faceplates:** E-MU XL-7, E-MU Proteus 2000, Access Virus C, Yamaha DX7, Waldorf Q, Moog Subsequent 37, Korg MS2000, and Clavia Nord Lead 2X.
- **Starter profiles:** Roland JV-1080, Oberheim Matrix-1000, Waldorf Blofeld, Sequential Prophet Rev2, Yamaha TX81Z, and a universal Generic MIDI CC fallback.

See **[SYNTHS.md](SYNTHS.md)** for full parameter counts, expansion overlays, and independent **Two-Axis Verification Badges** (`Protocol Readiness` × `Panel Fidelity`).

## Don't See Your Synth Yet?

1. **Grab the prompt** — Browser-only (zero Terminal/Git): **[docs/BUILD-MY-SYNTH-PROMPT.md](docs/BUILD-MY-SYNTH-PROMPT.md)**. Coding agents (Claude Code, Codex, Cursor, Gemini CLI, Antigravity): **[AGENTS.md](AGENTS.md)** ([`CLAUDE.md`](CLAUDE.md)).
2. **Provide a public MIDI chart** — The AI generates declarative `.synth.yaml` and `.panel.yaml` files using PatchScreen's built-in hardware controls (knobs, faders, switches, LED selectors, live displays, wheels/XY pads, and patch bays—zero custom JS/CSS).
3. **Preview, tweak & share** — Preview live in the Browser Panel Sandbox ([`ui/showcase/index.html`](ui/showcase/index.html)), refine visually with inline **`Edit Layout`**, validate with `patchscreen panel test`, and open a PR or **[submit your files](https://github.com/EricBintner/PatchScreen/issues/new?template=panel_submission.yml)**. Just want it supported? **[Request a synth](https://github.com/EricBintner/PatchScreen/issues/new?template=synth_request.yml)**.

## Platforms & Pricing

Core desktop software, DAW plugins, and browser control remain **free and open source**—no subscription, no cloud. Optional native tablet apps fund ongoing development and store/notarization costs.

| Platform | Price | Status & Details |
| :--- | :---: | :--- |
| **Desktop Hub + DAW Bridge** (`macOS Universal 2`, `Windows`, `Linux / Raspberry Pi`) | **Free & Open Source** (`MIT OR Apache-2.0`) | Build from source today. Free prebuilt installers (`PatchScreen.app` + AUv2/VST3/CLAP) ship on GitHub Releases after hardware/DAW sign-off (`H1`/`H2`). |
| **Browser Control Surface** (`Safari 12+`, Chrome, Firefox, vintage `iOS 12+` iPads) | **Free Forever** | Served locally by the Hub over Wi-Fi/Ethernet. Zero install, zero WebMIDI, zero cloud. |
| **Native Tablet Apps** (`iPadOS` first, then `Android`) | **Optional `$9.99` one-time** *(no subscription)* | Coming soon (**Dual-Mode V1**) — works **wirelessly** with your Desktop Hub (1-tap discovery, fullscreen, wake-lock, haptics) **or standalone** via a class-compliant USB-to-5-pin-DIN MIDI cable directly into your synth. |

## Quick Start

Run PatchScreen locally in offline demo mode (no synth or MIDI interface required):

```zsh
# 1. Start the Hub daemon without MIDI or mDNS
cargo run -p patchscreen-hub -- hub --no-midi --no-mdns

# 2. Pair a local browser via #token= URL fragment (never ?token=!)
TOKEN=$(cargo run -q -p patchscreen-hub -- token)
open "http://127.0.0.1:48100/screen/xl7#token=${TOKEN}"
```

See **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** for full test suites, profile/overlay/panel/controller validators, the unified `patchscreen` CLI, repository structure, and macOS `.app` / `.dmg` / `.pkg` / DAW plugin builds.

## Documentation

- **[SYNTHS.md](SYNTHS.md)** — Supported synths, expansion overlays, Two-Axis verification badges & request board
- **[docs/CUSTOMER-ENTRY-AND-SETUP.md](docs/CUSTOMER-ENTRY-AND-SETUP.md)** — Hardware wiring, USB-to-MIDI guidance & tablet setup
- **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** — Repo layout, build/test commands, CLI reference & macOS packaging
- **[docs/BUILD-MY-SYNTH-PROMPT.md](docs/BUILD-MY-SYNTH-PROMPT.md)** & **[AGENTS.md](AGENTS.md)** — AI-assisted synth profile & faceplate authoring
- **[TODO.md](TODO.md)** — Active engineering checklist & hardware/DAW sign-off queue
- **[docs/README.md](docs/README.md)** — Full categorized documentation index (specs, plans, handoffs & research)

## License

- Specifications and JSON Schemas (`docs/SPEC.md`, `schemas/`): `CC0-1.0`
- Code, profiles, overlays, panels, and controller packs: dual-licensed under `MIT OR Apache-2.0` ([LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE))

Strict clean-room policy: no factory ROM waveforms, firmware binaries, or copyrighted preset banks are bundled or redistributed.
