# PatchScreen Documentation Index

Categorized guide to PatchScreen's user docs, specifications, packaging references, design reviews, and research notes. Return to the main [README.md](../README.md).

## Getting Started & Contributing

- [Customer Entry & Setup](CUSTOMER-ENTRY-AND-SETUP.md) — Studio connection topologies, USB-to-MIDI guidance, and old-computer/tablet setup
- [Development & CLI Reference](DEVELOPMENT.md) — Repository layout, build/test commands, unified `patchscreen` CLI, and macOS packaging scripts
- [Build My Synth Prompt](BUILD-MY-SYNTH-PROMPT.md) — Copy-paste browser AI prompt and zero-Git submission guide for musicians
- [Contributing Profiles](CONTRIBUTING_PROFILES.md) — Clean-room synth profile authoring guide, storage templates, and golden tests
- [AGENTS.md](../AGENTS.md) — Authoritative AI-agent guide (Design System cheat sheet, 5-step synth+panel PR recipe, self-healing error guide)
- [CLAUDE.md](../CLAUDE.md) — Short entrypoint forwarding coding agents to `AGENTS.md`
- [SYNTHS.md](../SYNTHS.md) — Public synthesizer compatibility matrix, Two-Axis verification badges, and request board
- [TODO.md](../TODO.md) — Master internal engineering checklist, architecture invariants, and release sign-off queue

## Specifications & Architecture

- [SPEC.md](SPEC.md) — Open Standard Specification v0.1 (Draft)
- [PLAN.md](PLAN.md) — Master vision, locked-in decisions, and phased roadmap
- [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) — Implementation blueprint, dependency matrix, and hardening delta
- [Hardware Design System & AI Editor Roadmap](HARDWARE-DESIGN-SYSTEM-AND-AI-EDITOR-ROADMAP.md) — `patchscreen.panel/v1` blueprint engine, AI-authoring pipeline, and inline visual panel editor
- [UI Architecture & Concepts Plan](ui-architecture-and-concepts-plan.md) — Phase 2 UI architecture and view model
- [UI Component Plan](ui-component-plan.md) — `window.PatchScreen.*` contracts, visual skins, and Safari 12 scaffold checklist

## Packaging, Branding & Website Handoffs

- [macOS Installers & Auto-Updater Handoff](MACOS-INSTALLERS-AND-AUTOUPDATER-HANDOFF.md) — `.dmg` / `.pkg` installers, Sparkle 2.9.6 integration, and release checklist
- [Code Signing Guide](../scripts/CODE_SIGNING.md) — Apple Developer ID signing, notarization, and CI secrets
- [Sparkle Setup Guide](../scripts/SPARKLE_SETUP.md) — Ed25519 key generation and GitHub Pages appcast hosting
- [Brand & Logo Handoff](BRAND-AND-LOGO-HANDOFF.md) — Locked **World B** aesthetic, color tokens, cabling rules, and dotless **`B6`** logo brief
- [Marketing Site Plan](marketing-site-plan.md) — Site positioning, distribution strategy, monetization, and rollout order
- [Setup & How-To WebGL Plan](SETUP-AND-HOWTO-WEBGL-PLAN.md) — Interactive 3-scenario WebGL `/setup/` guide and wiring tutorial plan
- [Setup Page Handoff](SETUP-PAGE-HANDOFF.md) — Implementation handoff for the `/setup/` page
- [Case Study Page Handoff](CASE-STUDY-PAGE-HANDOFF.md) — Implementation handoff for the case study page

## Reviews, Curation & Design Investigations

- [Adversarial Review](ADVERSARIAL-REVIEW.md) — Code-verified adversarial review and `R0 → R4` hardening gates
- [Security & Architecture Audit](SECURITY-AND-ARCHITECTURE-AUDIT.md) — Pass 3 defensive security audit, applied fixes, and open architectural review items
- [Feature Roadmap & UX Curation](feature-roadmap-and-ux-curation.md) — 9-feature wire-math triage, 6 Anti-Clutter UX Laws, and placement wireframes
- [UX Review](ux-review/README.md) — Categorized UX, terminology, declutter, workflow, bug, and layout-type review of `ui/`
- [Dedicated Controller Programmer Investigation](DEDICATED-CONTROLLER-PROGRAMMER-INVESTIGATION.md) — Using any MIDI knob/fader box with PatchScreen as a portable synth programmer
- [Product Variants & Decision](decisions/product-variants-and-decision.md) — Product variant comparison and decision record

## Research Archive

- [PatchScreen Research & Architecture](research/patchscreen-research-and-architecture.md) — Technical research and 4-plane protocol analysis
- [Patch Storage & Beta Roster](research/patch-storage-and-beta-roster.md) — Declarative storage tier taxonomy (`S0`–`S3`, `S2-Bank`) and beta synth roster
- [OSS Ecosystem & Universal Screen Research](research/oss-ecosystem-and-universal-screen-research.md) — Open-source reuse audit and universal screen research
- [Competitor Research](research/competitor-research.md) — Competitive landscape analysis
- [XL-7 Original Question & Guide](research/xl7-original-question-and-guide.md) — E-MU XL-7 hardware context and DAW setup notes
