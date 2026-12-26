# PatchScreen — Product Variant Pitches & Strategy Decision

> **Decision Date:** December 2026 | **Selected Current Plan:** **Variant A — "The Open Studio Hub"** *(DAW-First Headless Engine + Zero-Port Total-Recall Bridge)*  
> **Companion Docs:** [PLAN.md](../PLAN.md) · [SPEC.md](../SPEC.md) · [competitor-research.md](../research/competitor-research.md) · [oss-ecosystem-and-universal-screen-research.md](../research/oss-ecosystem-and-universal-screen-research.md) · [patchscreen-research-and-architecture.md](../research/patchscreen-research-and-architecture.md)

---

## 1. Decision Summary

> [!IMPORTANT]
> **Locked Strategy:** **Variant A ("The Open Studio Hub")** is the current active plan for `v0.1`.  
> We build the **core engine + zero-port AUv2/VST3/CLAP DAW Total-Recall Bridge** first—with a **bare diagnostic/librarian web page** and the early `CC0-1.0` `patchscreen profile test` CLI—while keeping the `:48100` wire protocol and `patchscreen.profile/v0.1` strictly decoupled so **Variant B's 2-screen Universal Synth Screen UI** (Phase 2) and **Variant C's multi-synth/standards layer** (Phase 3) bolt on later with **zero engine rewrites**.

All three variants share the exact same ~15–20% Rust core (`patchscreen-hub`: `Q0–Q3` 31.25 kbps Priority MUX, `patchscreen.profile/v0.1` + `golden_tests[]`, Authoritative Shadow State, SQLite FTS5, and `:48100` WS). The choice is purely **which Day-1 wedge ships first**.

---

## 2. The Three Product Variants Evaluated

### Variant A — "The Open Studio Hub" *(Selected Current Plan)*
- **Tagline:** *"Overbridge reliability for 1985–2005 5-pin DIN synths—without the crashes, port locks, or \$479 paywall."*
- **Positioning:** An open-source Elektron Overbridge Engine + modern *SoundDiver* backend for vintage 5-pin DIN synths.
- **Target Wedge:** Hybrid Logic Pro / Reason producers with vintage hardware (anchored on E-MU XL-7) tired of *Midi Quest 13* (\$479) plugin crashes/port locks and *Patch Base 4*'s lack of DAW total recall.
- **v0.1 IN Scope:**
  - `patchscreen-hub` + `patchscreen-engine` + `patchscreen-core` 4-crate acyclic Rust workspace (`midir v0.11.2`, `midly`, `wmidi`, `yaml_serde` [or pure-Rust `serde-saphyr`], `axum`, `tokio-tungstenite`, `rusqlite`/FTS5 unified 6-table DB incl. `slot_leases`, `mdns-sd v0.23.0`, `cargo-deny` CI guard banning GPL/AGPL + archived `serde_yaml` & deprecated `serde_yml` `RUSTSEC-2025-0068`) owning the physical DIN port + exposing **`"PatchScreen XL-7"`** virtual CoreMIDI/ALSA port (`<0.2 ms` hop, E-MU SysEx stripped, `soft_thru: "auto"`; Windows uses `loopMIDI`/`winmidi2`), `Q0–Q3` Priority MUX w/ atomic context-prefixed `Q2`, Shadow State, `Host`/`Origin` + `~/.patchscreen/hub.token` (`0600`) + `#token=` pairing, and **two-tier XL-7 recall** (Tier 1 / 2A / cache-hit `<0.5 s`, `0 B` diff; opt-in Tier 2B cold 16-ch Flash dump **`~1.72 s/ch` ≈ `~27.5 s` @ `150 ms` empirical upload pause** w/ ROM-ID-preserving `0A 01` unlock footer & cancelable progress UI).
  - Clean-room `emu_xl7.synth.yaml` (16-ch single-DIN-In, shared wire IDs w/ `layer_context`, `1538` `0..255`, `arp.note=1028` wire `1..19`, arithmetic-sum `emu_ones_comp_7f_skip`, Flash-safe, no `0x7F` writes) + P2K CSV + `golden_tests[]` + `patchscreen profile test` CLI (borrowed early from Variant C).
  - **Zero-port DAW Bridge Plugin** (`nih-plug` CLAP-only `ISC`, `default-features = false`, *maintenance mode*; `nice-plug`/`clack` backups + `clap-wrapper-rs` **`0.18.0`** `MIT OR Apache-2.0` pinning `free-audio/clap-wrapper` `c3a2531`, emitting `Task::RescanParamValues` on state load — explicit `Info.auv2.plist` `sandboxSafe = true`, `network.client = true`, `~/.patchscreen/hub.token` read exception) → **AUv2 (`aufx`)** (Logic Pro), **VST3** (Reason), **CLAP**; 0-latency stereo pass-through; **zero-alloc/lock-free `process()` via `rtrb v0.4.1`** + **1 `std::thread::spawn` plain sync `tungstenite`** (NO `tokio` in plugin!); **128 static slots** (32 canonical macros + 96 `User Macro 1..96`); **1 active Master Multi-Bridge** carrying `project_key` (resolves Logic dormant-track trap).
  - Zero-Node plain `ES2017` static Utility Shell skeleton served on `:48100` (health, `setup_checklist`, `soft_thru`, `Q0–Q3` wire meter, FTS5 search + RAM-only audition, 128-slot mapper).
- **Explicitly CUT from v0.1:** Bespoke visual faceplates & 2-screen UI polish, iOS 12–15 Safari tuning, multi-synth catalog & CLI importers, Topology B far-rack Linux agent (`zmidi-net`), MIDI-CI PE / OSCQuery, and patch breeding UI.
- **Realistic Solo Timeline:** **2 weeks** to first hardware-verified MUX win; **10–13 weeks solo** to full v0.1 incl. `clap-wrapper`/CMake, `auval`, and Logic/Reason host validation *(original pitch estimated 7–9 wks; stress-test adjusted to 10–13 wks)*.
- **Optional Paid-Convenience Path:** Direct signed/notarized `.dmg`/`.pkg` + **Sparkle** auto-updater (~ \$19–\$29 one-time or optional support, *Ardour*/*UTM* model — never paywalling code, avoiding Mac App Store App Sandbox blocks on `/Library/Audio/Plug-Ins/`).
- **Honest Top 3 Risks:** (1) Weak Day-1 visual "Aha!" / invisible plumbing; (2) `nih-plug` maintenance mode + `clap-wrapper` Issue #490 Logic pre-init `RestoreState`, `auval`, and Gatekeeper quicksand (+3–4 wks slippage risk; mitigated by CMake/C++ fallbacks); (3) narrow XL-7 + Logic/Reason cold-start audience slowing community profile PRs.

### Variant B — "The Universal Synth Screen" *(Deferred to Phase 2)*
- **Tagline:** *"A dedicated screen for every vintage synth. \$0 hardware. Zero menu-diving."*
- **Positioning:** Turn any idle screen (old Intel iMac, 10-year-old iOS 12–15 iPad, laptop, or Pi) into a razor-thin 2-screen faceplate & Patch Finder — DAWless or alongside a DAW (`+0.00 ms` note lag).
- **Target Wedge:** Vintage rack/groovebox owners, DAWless performers, and multi-synth studios frustrated by 2×16 LCDs, €599–€990+ hardware screens (*Electra One*, *KARL*), *Patch Base*'s Apple-only lock-in, and **iPad Safari WebMIDI lockouts**.
- **v0.1 IN Scope:** Pure Rust `patchscreen-hub` (exposing **`"PatchScreen XL-7"`** CoreMIDI/ALSA virtual MIDI port so DAW Clock/Notes still enter `Q0`/`Q1`; Windows uses `loopMIDI`/`winmidi2`), `emu_xl7.synth.yaml` + Profile #2 (Matrix-1000 or JV-1080), and a lean `ES2017/ES2018` (`safari12`) Auto-UI (`/screen/<inst_id>` & `/screen/follow`). Strictly stays within `SPEC.md` v0.1 (`preset_search` + `patchscreen dump` CLI + read-only `setup_checklist`).
- **Explicitly CUT from v0.1:** AUv2/VST3/CLAP DAW Bridge (Phase 2), `P1–P5`/`W1–W4` refinements, Topology B, MIDI-CI PE / OSCQuery.
- **Realistic Solo Timeline:** **~2 weeks** to live XL-7 iPad Safari win; **6–8 weeks solo** if UI stays ruthlessly disciplined (risks 10+ weeks if over-polishing custom Canvas widgets on iOS 12 Safari).
- **Optional Paid-Convenience Path:** **\$4.99–\$9.99 iPadOS `WKWebView` Kiosk Companion** on the App Store (free Safari continues working!) + direct signed/Sparkle desktop Hub installer.
- **Honest Top 3 Risks:** (1) "Auto-UI uncanny valley" (5 custom Canvas widgets on iOS 12 Safari eat 3–4 weeks); (2) glass-vs-knobs skepticism & "one more computer" friction for DAWless purists; (3) delayed DAW Total Recall for Logic/Reason *SoundDiver* seekers.

### Variant C — "The Vintage MIDI 2.0 Translator & Open Profile Protocol" *(Deferred to Phase 3)*
- **Tagline:** *"The `CC0` `midi.guide` for SysEx — making every 1985–2005 DIN synth speak MIDI 2.0 Property Exchange & OSCQuery."*
- **Positioning:** Standard-first ecosystem infrastructure + headless translation layer unlocking modern controllers (*Korg Keystage*, *Electra One Mk III*, *TouchOSC*, *Roto-Control*) without maintaining a massive UI.
- **Target Wedge:** Open-source synth hackers, controller owners, and vintage synth communities tired of reinventing SysEx parsers per repo.
- **v0.1 IN Scope:** `CC0-1.0` `patchscreen.profile/v0.1` spec + `patchscreen profile test` CLI + AI PDF-to-YAML authoring kit + `CC0`/user-local importers (`hapax-instruments`, `midi.guide`, `.epr`, `.midnam`, `.reabank`; *note: `open-synth-descriptors` confirmed HTTP 404 / removed*) + 3 generality-proof profiles (XL-7, JV-1080, Matrix-1000/TX81Z) + headless bridge exposing OSCQuery, WS `:48100`, and a `MIDI2.0Workbench`-verified MIDI-CI PE responder *(over MIDI 1.0 Universal SysEx `F0 7E ... 0D ... F7` virtual ports via `midir` — since `midir` lacks native OS UMP endpoints)*.
- **Explicitly CUT from v0.1:** Polished web faceplates/kiosk UI, AUv2/VST3/CLAP DAW plugins, FTS5 librarian UI, Topology B, and native OS UMP endpoint bindings.
- **Realistic Solo Timeline:** **2–3 weeks** to CLI/profile win; **7–9 weeks solo** including custom pure-Rust MIDI-CI PE responder logic.
- **Optional Sustainability:** Pure open infrastructure (`CC0-1.0` / `MIT OR Apache-2.0`), GitHub Sponsors, or hardware-vendor sponsorships.
- **Honest Top 3 Risks:** (1) **2026 DAW MIDI-CI PE adoption lag** (zero turnkey Logic/Reason/Ableton/REAPER PE recall today; *Electra One Mk III* ships Feb 2027); (2) "empty airport" trap (standards without a killer first-party app rarely spark flywheels); (3) 3-protocol maintenance bloat in v0.1.

---

## 3. Side-by-Side Comparative Scorecard

*(Verified stress-test scorecard from swarm `verifier`; 1 = Weak / High Friction · 5 = Best-in-Class / High Leverage)*

| Criterion | Variant A: Open Studio Hub *(Selected)* | Variant B: Universal Synth Screen | Variant C: Open Protocol / MIDI 2.0 |
| :--- | :---: | :---: | :---: |
| **Day-1 "Aha!" Factor** | 3.0 / 5 *(Strong for Logic/Reason XL-7 veterans; invisible plumbing otherwise)* | **5.0 / 5** *(Instant 15-sec visual magic on idle iPad/iMac at \$0 BOM)* | 2.0 / 5 *("Protocol without a face" for most musicians)* |
| **Solo-Dev Feasibility (to Usable v0.1)** | 2.5 / 5 *(**10–13 wks** solo incl. `clap-wrapper`, `auval`, Gatekeeper)* | **4.0 / 5** *(**6–8 wks** solo if UI stays disciplined)* | 3.5 / 5 *(2–3 wks CLI; **7–9 wks** w/ custom PE responder)* |
| **Community Virality & Profile Growth** | 2.5 / 5 *(Narrow XL-7 + Logic/Reason intersection)* | **4.5 / 5** *(Broadest DAWless + old-iPad + rack pull)* | 3.5 / 5 *(10× AI profile leverage, but "empty airport" risk)* |
| **Long-Term Defensibility (Moat)** | **5.0 / 5** *(Hardest unbuilt layer: `Q0–Q3` MUX + zero-port recall)* | 4.0 / 5 *(Strong zero-WebMIDI niche; deepened by Phase 2 recall)* | 4.5 / 5 *(Canonical `CC0` SysEx profile standard)* |
| **Optional Paid-Convenience Fit** | 4.0 / 5 *(Direct notarized `.dmg`/Sparkle installer)* | **4.5 / 5** *(**\$4.99–\$9.99 iPadOS `WKWebView` App** + desktop installer)* | 2.5 / 5 *(CLI/protocol users rarely pay)* |
| **Weighted Launch Score** | **3.4 / 5** *(Best Moat)* | **4.4 / 5** *(Best Visual Launch Wedge)* | **3.2 / 5** *(Best Phase 3 + Profile CLI)* |

> **Why Variant A Still Wins *Right Now*:** The stress-test explicitly noted the exact flip condition for leading with Variant A: *"Choose Variant A first if the #1 personal goal is solving real **Logic Pro / Reason E-MU XL-7 song recall** immediately — before investing in visual UI polish, DAWless marketing, or speculative MIDI-CI PE standards."* Locking **Variant A** aligns execution directly with core studio utility while preserving the zero-rewrite path into **Variant B (Phase 2)** and **Variant C (Phase 3)**.

---

## 4. Risk Mitigations Baked Into the Variant A Plan

1. **Split Phase 1 with `M0.5` Smoke Spike + Decoupled Post-1A Execution (Kill the 10–13 Week Black Hole):**
   - **`M0.5` (Day 2–3):** ~50-LOC dummy stereo pass-through `patchscreen-bridge` (`.clap`, `.component` `aufx`, `.vst3`) verifies `auval -strict -v aufx` + Logic `AUHostingService` (`sandboxSafe`, `network.client`, `~/.patchscreen/hub.token` read) + Reason VST3 loading **before** writing 1,500 lines of engine/recall code.
   - **`M1A` (Weeks 1–3):** 4-crate acyclic workspace (`patchscreen-core`, `patchscreen-engine`, `patchscreen-hub`) + `Q0–Q3` MUX + atomic `Q2` + `emu_xl7.synth.yaml` + `patchscreen profile test` CLI + zero-Node plain `ES2017` Shell skeleton. Hits a **live hardware XL-7 win** fast.
   - **`M1B` (~3–4 wks post-1A, default 1st) / `M2` (~2–3 wks, independent `:48100` client):** **`M1B`** expands the `M0.5` skeleton with `rtrb v0.4.1` + 1 `std::thread` sync `tungstenite` (zero `tokio` in plugin!), `Task::RescanParamValues`, 128 static slots, Master Multi-Bridge `project_key`, two-tier XL-7 recall (`slot_leases` cache, cold 16-ch `~27.5 s` @ `150 ms` pause w/ ROM-ID-preserving `0A 01` unlock footer), and Logic/Reason validation. **`M2`** (7-primitive Wireframe Stage + `"XL-7 4×4 Twin"`) can follow or run in parallel via `/swarm`.
2. **Defer Public Gatekeeper / Signing Cost Until Release:**
   - Use local dev signing / `xattr` during personal Phase 1B bring-up; reserve Apple Developer ID notarization (\$99/yr) and the optional *Ardour*/*UTM*-style **Sparkle** convenience installer for public release.
3. **Preserve Zero-Rewrite Optionality for Variants B & C:**
   - Keep `patchscreen.profile/v0.1`, `patchscreen.wire/v0.1` (`:48100`), and `cargo-deny` CI strictly clean so Variant B's 2-screen Universal UI (Phase 2) and Variant C's importers / `zmidi-net` / MIDI-CI PE gateway (Phase 3) drop straight on top without touching the core engine.

---

## 5. Phase 0 Progress Snapshot

- [x] **Original Hardware & DAW Guide:** [xl7-original-question-and-guide.md](../research/xl7-original-question-and-guide.md)
- [x] **4-Plane Technical Research, Latency Math & Rust Architecture:** [patchscreen-research-and-architecture.md](../research/patchscreen-research-and-architecture.md)
- [x] **Open Standard Spec v0.1 (+ §4.3 `safari12` Fix):** [SPEC.md](../SPEC.md)
- [x] **Expanded Competitor Teardown (30+ Products / 7 Segments):** [competitor-research.md](../research/competitor-research.md)
- [x] **Universal Screen Market Check, GitHub OSS 80/20 Audit (5 Landmines) & Apple Distribution Analysis:** [oss-ecosystem-and-universal-screen-research.md](../research/oss-ecosystem-and-universal-screen-research.md)
- [x] **3-Variant Product Pitch Stress-Test & Variant A Locked:** *(this document)* + synced [PLAN.md](../PLAN.md)
- [ ] **Next Milestone (On Hold Until Green Light):** Phase 1A environment setup (`xcode-select --install`, `rustup`) & Rust `patchscreen-hub` workspace scaffold.
