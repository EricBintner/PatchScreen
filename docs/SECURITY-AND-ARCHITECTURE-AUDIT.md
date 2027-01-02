# PatchScreen — Security Audit & Architectural Code Review

> **Date:** 2027-01-01 · **Re-verified:** 2027-01-02 (every check in §3.1 re-run against the working tree; counts, file sizes, and §2 locations below reconciled to it)  
> **Branch:** `feat/chrome-kit` (pre-existing WIP edits preserved intact)  
> **Scope:** `crates/patchscreen-core`, `crates/patchscreen-engine`, `crates/patchscreen-hub`, `plugins/patchscreen-bridge`, `packaging/macos`, `scripts`, `.github/workflows`, `ui/` (excluding `site/**`, `netlify.toml`, `PatchScreen-load-flash/`, and marketing docs).  
> **Git Status Note:** Committed on `feat/chrome-kit` as two commits, because the branch already carried uncommitted chrome-kit UI work when the audit ran. The first holds the audit fixes in files only the audit touched. The second holds the 10 UI files both efforts edited (listed in §3.3), the chrome-kit-only files, and the `HUB-21` stylesheet assertion, which depends on `chrome.css`.

---

## Executive Summary

A four-domain defensive security audit and architectural review was run across the entire PatchScreen application (`patchscreen-core`, `patchscreen-engine`, `patchscreen-hub`, `patchscreen-bridge`, macOS packaging/scripts, CI workflows, and the zero-Node Safari 12 `ES2017` browser UI).

- **Fixed immediately (obvious, backwards-compatible issues):** **64 finding IDs (§1.1–§1.4) + 7 follow-up entries (§1.5)** covering DOM XSS sinks, bypassable hygiene filters, prototype-chain tampering, URL/authority parsing differentials, token file symlink/permission hardening, `Host`/`Origin` port-omission bypasses, fixed-length SHA-256 constant-time token comparison, `DawBridge`-only `TransportState`, plaintext LAN bind warning, root `.pkg` installer `PATH` hijacking, unverified Sparkle cache execution & release-tag `rust-cache` skipping in signed CI jobs, `AudioComponents[0].version` semver stamping, CLAP/FFI unsoundness and OOM/threading bugs, Obj-C ARC lifetime bugs, Roland/Waldorf `0x7F` broadcast rejection, integer/UTF-8/buffer-growth panics, SQLite safety flags, `deny.toml` git-source allowlist & license cleanup, `overlay.v1.schema.json` CC-mode sync, `/showcase/` sandbox preview blocking on security/grid errors, listener/timer leaks, async synth-switch races, and the stale `e2e_server.rs` stylesheet assertion.
- **Documented for owner review (genuinely open trade-offs & architectural debt):** **20 open items** (10 trust-boundary decisions in §2.1, 10 architectural items in §2.2) spanning local `/v1/hub/proof` relay/plaintext LAN auth, `localStorage` token persistence, CSP `connect-src`/`style-src` trade-offs, same-host `?ws=`/`?hub=` cross-port policy (kept per `smoke-jsc.js:3955`), macOS App Sandbox / Sparkle 2.9.6 / Bridge skew, `clap-wrapper` / `nih-plug` maintenance, mutable `@v4` `actions/*` tags & `NOTARY_PROFILE` default, and monolith decomposition (`server.rs` 9,622 LOC, `store.js` 7,016 LOC, `storage.rs` 3,392 LOC, `profile.rs` 2,403 LOC, `midi_io.rs` 2,497 LOC, `db.rs` 2,336 LOC).
- **Verification baseline after fixes:** `165/165` Rust workspace tests pass (up from `133` pass / `1` fail), `0` clippy warnings (`-D warnings`), `cargo deny check` ok (`0` source/license warnings), `BRIDGE CLEAN` isolation check, `2,658/2,658` `smoke-jsc.js` assertions pass (up from `2,558`), `19/19` profiles, `4/4` overlays, `5/5` controller/map packs, `9/9` panels, all shell/plist/JSON/YAML/Obj-C syntax checks green.

---

## §1. Obvious Security, Safety & Code Quality Issues Fixed

### 1.1 Browser UI (`ui/`) — Safari 12 `ES2017` Preserved

| ID | Sev | Category | Location | Root Cause | Fix Applied | Regression Coverage |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **UI-01** | CRITICAL | Security | `ui/stages/panel-renderer.js`, `ui/stages/panel-editor.js`, `ui/components/controls-display.js` | Unescaped `colSpan`/`rowSpan`/`grid.cols` interpolated raw into `style="..."`; `validatePanel()` defaulted non-numeric string spans to `1`. | Added `validateNumericGridField()` rejecting non-integer / out-of-range grid fields (`INVALID_GRID_COORD`); coerced all grid coords/spans via bounded `clampInt(1..24)` before CSS interpolation. | `smoke-jsc.js` |
| **UI-02** | HIGH | Security | `ui/components/{knob,controls-basic,controls-display,curves,patch-bar,part-strip}.js` | Unescaped `role`, `accent`, `stroke`, `gridGap`, `envOpts.mode`, `slot_start`/`slot_end`, and part numbers in HTML/SVG/CSS sinks. | Allowlisted `role` (`tone\|mod\|space\|neutral`) & `envOpts.mode`; validated color/CSS-length regexes; coerced numeric attributes; escaped class lists and attributes. | `smoke-jsc.js` |
| **UI-03** | HIGH | Security | `ui/stages/panel-editor.js` | Trace Photo overlay accepted arbitrary files (incl. `image/svg+xml`) with no size cap and emitted unquoted CSS `background-image:url(...)`. | Enforced raster MIME allowlist (`png`/`jpeg`/`webp`/`gif`), 15 MB cap, managed `blob:` URLs revoked on replace/clear/unmount, validated `data:image/...;base64,...` regex, clamped transforms, and rendered via `<img>` instead of CSS `url(...)`. | `smoke-jsc.js` |
| **UI-04** | HIGH | Security | `ui/stages/panel-renderer.js`, `ui/stages/panel-editor.js`, `ui/shell/store.js`, `ui/components/{dom,controls-basic,controls-display,utility-tabs}.js` | `__proto__`/`constructor`/`prototype` accepted in YAML parser & `cloneObj()` (hygiene bypass / prototype tampering); missing `hasOwnProperty` guards on dictionary lookups (`ICON_PATHS`, `ICON_LABELS`, `bodies`, `seen`). | Blocked/skipped prototype keys in YAML/JSON parsing, cloning, and dynamic map writes; added `hasOwnProperty` guards and `Object.create(null)` for `bodiesMap`. | `smoke-jsc.js` |
| **UI-05** | HIGH | Security | `ui/shell/store.js`, `ui/stages/panel-editor.js`, `ui/stages/panel-renderer.js` | `importBackup()`, `saveUserPanel()`, `registerDiscoveredPanelsForSynth()`, and `panel-editor.importYaml()` bypassed `validatePanel()`; `hasHygieneViolation()` only checked 7 literal strings. | Enforced `SM.Panels.validatePanel()` on all panel ingress/persistence paths (filtering invalid views from local storage and `hubPayload.views`); broadened hygiene check to reject control/zero-width chars, `<[a-z!/]`, `on[a-z]+\s*=`, `srcdoc=`, dangerous schemes, CSS `expression(`/ `url(`/ `@import`, and `//`. | `smoke-jsc.js` |
| **UI-06** | MEDIUM | Security | `ui/stages/panel-editor.js` | `serializePanelToYaml()` emitted mapping keys raw and missed control chars / Unicode separators / YAML special scalars in `needsYamlQuotes()`. | Added `formatYamlKey()` and expanded `needsYamlQuotes()`. | `smoke-jsc.js` |
| **UI-07** | MEDIUM | Security | `ui/components/utility-tabs.js`, `ui/shell/store.js`, `ui/shell/transport.js` | Token kept in DOM `<input value="...">` after submit; `clearPairingToken()` left `pairingInfo` (`#token=`) rendered and WS open; `extractFragmentToken()` lacked fallback hash strip on errors. | Cleared `state.hubTokenDraft` & input value on Connect/Save; cleared `pairingInfo = null` + disconnected WS in `clearPairingToken()`; isolated `decodeURIComponent` with `window.location.hash = ''` fallback. | `smoke-jsc.js` |
| **UI-08** | MEDIUM | Safety | `ui/shell/store.js` | `importBackup()` copied `experimental_hw_write: true` directly from untrusted backup JSON. | Blocked `importBackup()` from flipping `experimental_hw_write` (or legacy `tier2b_enabled`) to `true` locally or in `hubPayload.settings`. | `smoke-jsc.js` |
| **UI-09** | MEDIUM | Safety | `ui/stages/custom-grid.js:457` | `updateLive()` called 3-arg `updateKnobCardLive(card, idx, val)` with only 2 args. | Passed missing `idx` argument. | `smoke-jsc.js` |
| **UI-10** | MEDIUM | Architecture | `ui/shell/store.js` | `fetchSchemaForCurrent()`, `syncSettingsFromHub()`, and `syncPatchesFromHub()` lacked `reqSynthId` guards across async Hub fetches. | Captured `var reqSynthId = store.instId` before async requests so stale responses cannot overwrite the newly selected synth. | `smoke-jsc.js` |
| **UI-11** | MEDIUM | Architecture | `ui/components/controls-basic.js`, `ui/stages/panel-renderer.js`, `ui/showcase/showcase.js`, `ui/shell/transport.js` | Momentary button leaked `window` listeners & captured stale `pressPart`; drag cleanup arrays grew per drag; `panel-renderer` fallback skipped teardown & `_smTabCleanup()`; `showcase` skipped cleanup; `transport.disconnect()` left `activeGestures` stuck. | Detached release listeners on release, resolved `getPart()` on press, kept single mutable drag cleanup refs, ran full teardown on all exit paths, cleared `activeGestures = {}` on `disconnect()`, and passed `instSlot` at `transport.js:758`. | `smoke-jsc.js` |
| **UI-12** | LOW | Safety | `ui/components/{controls-display,utility-tabs}.js`, `ui/stages/panel-editor.js`, `ui/shell/{app,store}.js`, `ui/showcase/showcase.js` | Sync `URL.revokeObjectURL` download race in Safari 12; uncaught `clipboard.writeText()` rejection; dual `Cmd/Ctrl+Z` conflict; wrong `hasHardwareMap` check; `paramSearch` focus loss; uncapped showcase drop; `NaN` 7-seg digits; dead `renderSynthsTabHtml`. | Deferred revoke `1000 ms`; added clipboard `.catch` fallback; guarded global undo when panel editor active; used `store.hasHardwarePanel()`; preserved `paramSearch` focus; capped drop to 2 MB & slugified download filename; guarded `isNaN(segDigits)`; removed dead helper. | `smoke-jsc.js` |

### 1.2 Core & Engine (`crates/patchscreen-core`, `crates/patchscreen-engine`)

| ID | Sev | Category | Location | Root Cause | Fix Applied | Regression Coverage |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **CE-01** | HIGH | Security | `crates/patchscreen-core/src/{hygiene,lib,panel,overlay,controller,profile,csv_table}.rs`, `crates/patchscreen-engine/src/db.rs` | Duplicated 7-token substring scanners bypassed by control/zero-width chars, entities, other HTML tags/events, CSS functions, and `//`; `profile.rs`/`csv_table.rs` & non-view `import_bundle` fields unscanned; `panel.rs` failed open on `to_value` error. | Added shared `patchscreen_core::hygiene` module (`check_hygiene_str`, depth-capped `scan_json_hygiene`, `read_to_string_bounded`); wired into all core loaders & `db::import_bundle`; failed closed in `panel.rs`. | `patchscreen-core` & `patchscreen-engine` `security_hardening.rs` + full corpus sweep |
| **CE-02** | HIGH | Safety | `crates/patchscreen-core/src/hooks.rs` | `parse_hex_bytes` sliced `&tok[i..i+2]` without verifying `tok.is_ascii()`, panicking on multi-byte UTF-8 tokens. | Rejected `!tok.is_ascii()` upfront before slicing. | `patchscreen-core/tests/security_hardening.rs` |
| **CE-03** | HIGH | Safety | `crates/patchscreen-core/src/storage.rs`, `crates/patchscreen-engine/src/{storage_sim,librarian}.rs` | Unchecked `usize`/`i32` arithmetic on YAML-controlled offsets/strides/value offsets; panic on `off + need` inside error branch at `storage.rs:2131,2159`. | Switched to checked/saturating arithmetic and added bounds in `StorageSpec::validate` (`MAX_STORAGE_UNPACKED_BYTES = 4 MiB`, `MAX_STORAGE_NAME_LEN = 256`, `MAX_STORAGE_OFFSET = 4 MiB`). | `patchscreen-core/tests/security_hardening.rs` |
| **CE-04** | HIGH | Safety | `crates/patchscreen-engine/src/shadow_state.rs` | 37-byte E-MU `0x1C` dump with `n_channels = 16383, n_per_channel = 0` amplified 440× and panicked on `255u8 + 1`. | Validated `data[3] <= 0x7F`, capped `n_channels <= 32` & `n_per_channel <= 64`, rejected `n_channels > 0 && n_per_channel == 0`, checked remaining bytes before allocation, sanitized ASCII title, used `u8::try_from` + `saturating_add(1)`. | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-05** | HIGH | Security | `crates/patchscreen-core/src/csv_table.rs`, `crates/patchscreen-engine/src/db.rs` | `load_param_table_csv` followed symlinks outside `profile_dir`; `EngineDb::open` ignored `create_dir_all` errors, followed symlinks, and created world-readable DB files under default umask. | Rejected symlinks & verified canonical prefix in `csv_table.rs`; propagated `create_dir_all`, set new parent dir to `0o700`, rejected symlink DB/`-wal`/`-shm` paths, and enforced `0o600` on Unix in `EngineDb::open`. | `security_hardening.rs` (core & engine) |
| **CE-06** | HIGH | Security | `crates/patchscreen-engine/src/db.rs` | `import_bundle` overwrote `is_builtin = 1` views, had no row/item caps, skipped JSON validation, and imported armed `experimental_hw_write`/`tier2b_enabled`. | Protected builtin rows (`WHERE ui_views.is_builtin = 0`), enforced collection/item caps (`10,000` patches, `2,000` configs, `500` views, `128` settings, `256 KiB`/item), validated JSON, skipped trimmed `__meta.*`, preserved local safety flags (default `false`). | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-07** | HIGH | Safety | `crates/patchscreen-core/src/storage.rs`, `crates/patchscreen-engine/src/{sysex_asm,recall,mux,librarian}.rs` | Raw SysEx blobs & `bank.select_sysex` bypassed 7-bit & unicast checks; `plan_tier2b` skipped `sha256_hex(raw_blob) == *sha`. | Added `validate_sysex_frame_bytes` (also blocking Universal Realtime `F0 7F 7F`), enforced across raw blob paths & `bank.select_sysex`, verified SHA-256 in `plan_tier2b`. | `security_hardening.rs` (core & engine) |
| **CE-08** | HIGH | Safety | `crates/patchscreen-engine/src/sysex_asm.rs` | Unbounded `SysexAssembler::buffer` growth on unterminated `0xF0` streams. | Capped buffer at `DEFAULT_MAX_SYSEX_FRAME_BYTES = 1 MiB` (configurable), aborting cleanly on overflow. | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-09** | HIGH | Safety | `profile.rs`, `overlay.rs`, `q2_serializer.rs`, `controller_router.rs`, `shadow_state.rs`, `mux.rs`, `db.rs`, `recall.rs`, `librarian.rs` | Narrowing casts (`i32 as i8/u8`, `i64 as i32`), `i32`/`u16` overflows, `ids.len() & 0x7F` truncation, `.unwrap_or(0)` scratch-slot aliasing, skipped `diff_part_values` clamp, missed checksum/`range`/7-bit checks on template decode. | Switched to `i64` diffs, `try_from`, `saturating_add`, `ids.len() <= 0x7F`, `Err(ScratchSlotsUnavailable)` + stale-lease filtering, clamped diffs, and `verify_checksum` + `vb[0] <= 0x7F`. | `security_hardening.rs` (core & engine) |
| **CE-10** | MEDIUM | Safety | `crates/patchscreen-engine/src/db.rs` | `list_hw_backups` ignored `bank_id` when `slot` was `None`. | Added `(Some(b), None)` SQL filter arm on `bank_id`. | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-11** | MEDIUM | Safety | `crates/patchscreen-engine/src/vault.rs` | `export_bank_syx` deduplicated dumps `> 1024 B` using a size heuristic, dropping identical single-slot patches on XL-7 / P2000 / Rev2. | Added `vault_entries.is_container` column (via `add_column_if_missing`), set strictly for `TransferKind::BankContainer`, deduplicating only `is_container == 1`. | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-12** | MEDIUM | Security | `crates/patchscreen-engine/src/db.rs` | Missing `busy_timeout`/`trusted_schema = OFF`, TOCTOU on `readonly` checks, unbounded FTS5 tokens. | Enabled `PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;`, enforced `readonly = 0` atomically in SQL, capped `sanitize_fts_query` to `<= 16` tokens × `<= 64` chars. | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-13** | MEDIUM | Safety | `panel.rs`, `overlay.rs`, `controller.rs`, `profile.rs`, `csv_table.rs`, `vault.rs`, `storage_sim.rs` | No byte-size caps on YAML/JSON/CSV loaders or vault blobs. | Enforced `4 MiB` cap on profiles/CSVs/vault blobs and `1 MiB` cap on panels/overlays/controllers, plus `NameFormatSpec`/`NameQuerySpec` limits. | `security_hardening.rs` (core & engine) |
| **CE-14** | MEDIUM | Safety | `crates/patchscreen-engine/src/librarian.rs` | `restore_backup` skipped SHA-256 verification, pre-restore snapshot, and `hw_slots` update; `live_write` returned `verified: true` without read-back. | Verified SHA-256 before TX, captured pre-restore backup, updated `hw_slots`, set `verified: false` in `live_write`. | `patchscreen-engine/tests/security_hardening.rs` |
| **CE-15** | MEDIUM | Security | `crates/patchscreen-core/src/{wire,overlay,hooks}.rs` | `WireMessage::Hello::token` printed in `Debug`; substring `"MIT"` license check & lost YAML path in `overlay.rs`; `u32` checksum sum overflow. | Redacted `Hello::token` as `"[REDACTED]"` in `Debug`; exact SPDX allowlist + preserved path in `overlay.rs`; `u64` checksum accumulators in `hooks.rs`. | `patchscreen-core/tests/security_hardening.rs` |
| **CE-16** | LOW | Safety | `q2_serializer.rs`, `controller_router.rs`, `hooks.rs`, `controller.rs`, `panel.rs` | Production `.unwrap()`/`.expect()` calls; unchecked dual `cc`/`note` and `companion_panel_id`; stray `tabs`/`controls` ignored. | Removed production panics; enforced `cc`/`note` mutual exclusion + slug check; rejected stray `tabs`/`controls`. | `patchscreen-core/tests/security_hardening.rs` |

### 1.3 Hub Server, Auth, CLI, MIDI & mDNS (`crates/patchscreen-hub`)

| ID | Sev | Category | Location | Root Cause | Fix Applied | Regression Coverage |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **HUB-01** | HIGH | Security | `crates/patchscreen-hub/src/auth.rs` | `HostAllowlist::is_valid_host` & `is_valid_origin` skipped port checking when port was omitted (e.g., `http://localhost` passed on `:48100`). | Allowed omitted `Host` port only when `self.port == 80`; required explicit port match or scheme default (`80`/`443`) == `self.port` in `is_valid_origin`. | `auth.rs` unit + `e2e_server.rs` |
| **HUB-02** | HIGH | Security | `crates/patchscreen-hub/src/auth.rs`, `crates/patchscreen-hub/src/cli.rs` | `"patchscreen.local"` unconditionally allowlisted even on loopback-only binds without mDNS. | Removed from `HostAllowlist::new` defaults; added in `cli.rs` only on non-loopback binds with `!args.no_mdns` (or `--lan-host`). | `auth.rs` unit + `e2e_server.rs` |
| **HUB-03** | HIGH | Security | `crates/patchscreen-hub/src/server.rs` | `import_handler` & `put_settings_handler` didn't clamp `packet_delay_ms`; `import_handler` accepted unknown `inst_id`s and armed hardware-write flags. | Clamped `packet_delay_ms` to profile bounds in both handlers; dropped unknown `inst_id`s and preserved local `experimental_hw_write`/`tier2b_enabled` (default `false`) on import. | `e2e_server.rs` |
| **HUB-04** | MEDIUM | Security | `crates/patchscreen-hub/src/auth.rs`, `crates/patchscreen-hub/src/cli.rs` | Symlink/TOCTOU race & ignored `chmod` errors in `load_or_create_token`; non-atomic `--rotate`. | `symlink_metadata` + single-fd `(dev, ino)`/`is_file()`/`(mode & 0o077) == 0` check + `take(4096)` + control/whitespace rejection; fd-based `file.set_permissions(0o600)?`; `0o700` state dir; atomic temp+rename `rotate_token`. | `auth.rs` unit |
| **HUB-05** | MEDIUM | Security | `crates/patchscreen-hub/src/server.rs` | No `Cache-Control: no-store` on `/v1/*` (incl. `/v1/hub/pairing` returning Hub token). | Added `Cache-Control: no-store` and `Pragma: no-cache` to all non-101 `/v1/*` responses. | `e2e_server.rs` |
| **HUB-06** | MEDIUM | Security | `crates/patchscreen-hub/src/server.rs` | Missing `Cross-Origin-Resource-Policy` and `Cross-Origin-Opener-Policy`. | Added `CORP: same-origin` and `COOP: same-origin` in `attach_security_headers`. | `e2e_server.rs` |
| **HUB-07** | MEDIUM | Security | `crates/patchscreen-hub/src/cli.rs` | State dir and SQLite DB files created under default umask. | Enforced `0o700` on state dir and `0o600` on DB + `-wal`/`-shm` sidecars (refusing symlinks) on Unix. | `cli.rs` unit |
| **HUB-08** | MEDIUM | Security | `crates/patchscreen-hub/src/server.rs`, `crates/patchscreen-hub/src/cli.rs` | Unbounded pending WS handshakes, client count, Slowloris header reads, and no WS ping/pong liveness. | Added `ws_handshake_sem` (`32` -> `503`), `MAX_WS_CLIENTS = 128`, periodic WS `Ping`/Pong (`30s`/`15s`), and zero-new-dep `HardenedTcpListener` (`MAX_HTTP_CONNECTIONS = 256`, `10s` initial header-read timeout). | `e2e_server.rs` |
| **HUB-09** | MEDIUM | Security | `crates/patchscreen-hub/src/server.rs` | `import_handler` lacked row caps, ran under `state.inner.lock()`, and skipped `validate_panel`. | Enforced collection caps (`10,000`/`2,000`/`500`/`128`), ran `PanelSpec` + `validate_panel` outside `state.inner.lock()`, rejected trimmed `__meta.*` and builtin overwrites (`403`). | `e2e_server.rs` |
| **HUB-10** | MEDIUM | Security | `crates/patchscreen-hub/src/server.rs` | `save_config_handler` skipped `inst_id` check & accepted `readonly: true`; `put_instrument_panel` allowed overwriting builtin/foreign panels. | Normalized `kind`, forced `readonly: false`, enforced `existing.inst_id == inst_id` (`403`), protected builtin/foreign `view_id`s (`403`). | `e2e_server.rs` |
| **HUB-11** | MEDIUM | Safety | `crates/patchscreen-hub/src/midi_io.rs` | Concurrent rebinds could drop OS MIDI connections while holding `self.inner.lock()`. | Serialized `rebind_hardware_ports` with `rebind_lock`; moved displaced connections outside `self.inner.lock()` before `drop()`. | `cargo test -p patchscreen-hub` |
| **HUB-12** | MEDIUM | Safety | `crates/patchscreen-hub/src/midi_io.rs` | `LiveDinTransport` reset deadlines indefinitely on continuous frames / `WAIT` responses. | Added overall deadlines + `MAX_CHUNKED_DUMP_FRAMES = 512` + `MAX_CLOSED_LOOP_WAITS = 32`. | `midi_io.rs` unit |
| **HUB-13** | MEDIUM | Safety | `crates/patchscreen-hub/src/server.rs` | Six error paths in `hw_write_handler` exited without resetting MUX running status or flushing deferred DIN RX / MUX TX. | Added RAII `LiveDinCleanupGuard` covering every exit path. | `cargo test -p patchscreen-hub` |
| **HUB-14** | MEDIUM | Safety | `crates/patchscreen-hub/src/server.rs` | `put_overlays_handler` ran `HardwareOverlay::load_dir` while holding `HubInner` mutex; sync `std::fs`/`midir` on Tokio workers. | Offloaded overlay loading/merge via `spawn_blocking` outside `state.inner.lock()`; switched `serve_ui_file` to `tokio::fs::read`; wrapped panel/overlay/MIDI scans in `spawn_blocking`. | `cargo test -p patchscreen-hub` |
| **HUB-15** | MEDIUM | Security | `crates/patchscreen-hub/src/server.rs` | Static UI routes could serve dotfiles or symlinked files inside `ui_dir`. | Rejected raw & percent-decoded leading-`.` path segments on static routes; verified `symlink_metadata` & canonical prefix in `serve_screen_or_shell_asset` / `serve_ui_file`. | `e2e_server.rs` |
| **HUB-16** | LOW | Security | `crates/patchscreen-hub/src/auth.rs` | `?%74oken=` and `;token=` bypassed `has_forbidden_token_query`. | Split on `&` and `;`, percent-decoded keys (`%XX` and `+`), trimmed whitespace, matched `"token"` case-insensitively. | `auth.rs` unit + `e2e_server.rs` |
| **HUB-17** | LOW | Security | `crates/patchscreen-hub/src/mdns.rs`, `crates/patchscreen-hub/src/cli.rs` | `enable_addr_auto()` advertised unrelated NICs/VPN IPs even on single-IP binds. | Passed `bind_ip` to `MdnsAdvertiser::start`; enabled auto-addr only for unspecified IPs. | `cargo test -p patchscreen-hub` |
| **HUB-18** | LOW | Safety | `crates/patchscreen-hub/src/server.rs`, `crates/patchscreen-hub/src/midi_io.rs` | Unbounded `audition.notes`, `controller_event.midi`, ad-hoc controllers, `vault.limit`, `PresetSearch.limit`, `deferred_din_rx`, WS `part`/string lengths, and stale `sysex_taps`. | Applied explicit caps (`32`, `4096`, `64`, `2000`, `500`, `1024`, `32`, `256 B` for `Str` params only) and keyed `sysex_taps` removal in `LiveDinTransport::drop`. | `midi_io.rs` unit + `e2e_server.rs` |
| **HUB-19** | LOW | Security | `crates/patchscreen-hub/src/cli.rs` | Unvalidated `host`/`inst_id` in `format_pairing_url`; bare `xdg-open` without URL validation. | Validated `inst_id`/`host`, checked `http://` prefix & no control/whitespace chars before `--open`, preferred `/usr/bin/xdg-open` on Linux. | `cli.rs` unit |
| **HUB-20** | LOW | Safety | `crates/patchscreen-hub/src/cli.rs` | Detached background tasks/OS thread formed an `Arc` cycle and never exited on shutdown. | Added `watch::channel` + `AtomicBool` shutdown signaling and awaited/joined all 3 workers. | `cargo test -p patchscreen-hub` |
| **HUB-21** | LOW | Safety | `crates/patchscreen-hub/tests/e2e_server.rs` | `ui_shell_live_wiring_e2e` expected 3 stylesheets after `feat/chrome-kit` added `chrome.css` (4 total). | Updated assertion to expect all 4 stylesheets explicitly. | `e2e_server.rs` (`34/34` pass) |

### 1.4 DAW Bridge, macOS Packaging, Scripts & CI

| ID | Sev | Category | Location | Root Cause | Fix Applied | Regression Coverage |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **BP-02** | HIGH | Security | `plugins/patchscreen-bridge/src/ws_thread.rs` | URL authority differential (`ws://[::1]@evil:48100`), unverified `localhost`, and 3-way DNS-rebinding TOCTOU across proof/WS/schema fetch. | Strict URL validation (case-insensitive `ws://`, explicit `wss://` rejection, reject `@`/`?`/`#`/control/whitespace, strict IPv6 brackets, exact `/v1/ws` path); single DNS lookup pinned per attempt with `addr.ip().is_loopback()` check for local `hub.token`. | `bridge_tests.rs` |
| **BP-03** | HIGH | Security | `plugins/patchscreen-bridge/src/ws_thread.rs` | Raw `inst_id` interpolation (HTTP request/header injection) and unbounded `read_to_end` OOM in `fetch_compiled_schema_sync`. | Validated `inst_id` (`[A-Za-z0-9._-]{1,64}`, no `..`) and `token` (no CR/LF/whitespace); capped read at `4 MiB`. | `bridge_tests.rs` |
| **BP-04** | HIGH | Security | `plugins/patchscreen-bridge/src/ws_thread.rs` | `read_hub_token` followed symlinks, skipped Unix `0600` & size checks, and accepted short/control-char tokens. | Rejected symlinks (`symlink_metadata` + `O_NOFOLLOW`), checked `is_file()`, `(dev, ino)`, `(mode & 0o077) == 0`, size `<= 4096`, `32..=256` printable ASCII non-whitespace chars. | `bridge_tests.rs` |
| **BP-05** | HIGH | Safety | `plugins/patchscreen-bridge/src/{lib,params,rt_queue,state,ws_thread}.rs` | Unbounded `clap.state.load` length prefix OOM (`nih_plug` allocates `Vec::with_capacity`), uncapped chunk/snapshot JSON, `NaN` floats. | Added `BoundedIStreamCtx` (`MAX_CLAP_STATE_BYTES = 4 MiB`), capped chunk (`2 MiB`), `parts` (`64`), values/part (`4096`), `automation_map` (`128`), strings (`512`), and sanitized non-finite floats to `0.0`. | `bridge_tests.rs` |
| **BP-06** | HIGH | Safety | `plugins/patchscreen-bridge/src/lib.rs` | Calling `inner_params.flush` from `[main-thread]` inside `wrapped_state_load` risked `AtomicRefCell` double-borrow panic against active `process()`. | Tracked `wrapped_activate`/`wrapped_deactivate` and deferred active state sync to audio-thread `pending_state_sync_{mask,val}` drained in `drain_host_out_events`. | `bridge_tests.rs` |
| **BP-07** | HIGH | Safety | `plugins/patchscreen-bridge/src/lib.rs` | Missing `catch_unwind` across `extern "C"`, `param_index == 128` panic, missing null/zero-cap guards, mid-UTF-8 truncation & `\0` in `copy_str_to_clap_name`, unguarded TLS flag. | Wrapped all `extern "C"` entrypoints in `ffi_guard` (`catch_unwind`), added bounds/null/zero-cap guards, UTF-8 char-boundary truncation + `\0` stripping, and RAII `CaptureClapCreateGuard`. | `bridge_tests.rs` |
| **BP-08** | HIGH | Safety | `packaging/macos/patchscreen_launcher.m` | Weak `NSApplication.delegate` and local `dispatch_source_t` handles risked premature release under `-O2 -fobjc-arc`. | Retained all 4 in `static` globals, added exit cancellation, and checked `!g_proc_src` + `waitpid(..., WNOHANG)` after `dispatch_resume`. | `clang -fsyntax-only -Wall -Wextra -O2 -fobjc-arc` |
| **BP-09** | HIGH | Security | `packaging/macos/pkg/scripts/auv2/postinstall` | Root installer invoked unqualified `killall -9 AudioComponentRegistrar` (`PATH` hijack + abrupt `SIGKILL`). | Set explicit `PATH="/usr/bin:/bin:/usr/sbin:/sbin"` and switched to `/usr/bin/killall -TERM AudioComponentRegistrar >/dev/null 2>&1 || true`. | `sh -n` |
| **BP-10** | HIGH | Security | `scripts/fetch-sparkle.sh`, `.github/workflows/release-builds.yml` | Cache hits skipped SHA-256 verification inside the Apple signing job; `curl` lacked `--proto '=https' --tlsv1.2` & timeouts; unguarded `rm -rf`. | Pinned verified SHA-256 digests for all 7 Sparkle 2.9.6 executables on every run, hardened `curl`, guarded `rm -rf`, and removed Sparkle `actions/cache@v4` from `release-builds.yml`. | `./scripts/fetch-sparkle.sh --check` |
| **BP-11** | MEDIUM | Security | `packaging/macos/patchscreen_launcher.m` | Token in `/usr/bin/open` argv, symlink-following `hub.log`, unchecked `snprintf`, PID-reuse signal race. | Validated URL prefix & control chars, used `[[NSWorkspace sharedWorkspace] openURL:]` in GUI mode + `memset_s`, added `O_NOFOLLOW \| O_CLOEXEC` on `hub.log`, checked all `snprintf` returns, blocked signals around `waitpid`. | `clang -fsyntax-only` |
| **BP-12** | MEDIUM | Safety | `plugins/patchscreen-bridge/src/{ws_thread,rt_queue,params}.rs` | Out-of-bounds slot indexing panic in `find_slot_by_param_id`, `SlotMappingTable::get`, and `PatchScreenParams` getters. | Added explicit `< SLOT_COUNT` bounds checks. | `bridge_tests.rs` |
| **BP-13** | MEDIUM | Safety | `plugins/patchscreen-bridge/src/{lib,state}.rs` | `HostWaker` teardown race during `wrapped_destroy`; dropped pre-init `CLAP_PARAM_RESCAN_INFO`. | Protected `HostWaker` with `RwLock`; preserved rescan flag across `wrapped_state_load` → `wrapped_init` → `wrapped_on_main_thread`. | `bridge_tests.rs` |
| **BP-14** | MEDIUM | Security | `.github/workflows/release-builds.yml`, `scripts/build-macos-installers.sh` | `.p12` written with default umask and no trap cleanup; `security import -A`; unquoted keychain list; `notarytool` credentials left in default login keychain. | Added `umask 077`, `EXIT` trap, scoped `-T` ACLs, quoted keychain array, and `--keychain "${KEYCHAIN_PATH}"`. | Workflow YAML parse + `bash -n` |
| **BP-15** | MEDIUM | Security | `.github/workflows/{release-builds,validate-synth-pr}.yml`, `scripts/{build-macos-app,build-macos-installers,build-universal-macos,bundle-bridge}.sh` | Missing `--locked` builds; unvalidated `APP_VERSION`; unescaped XML attrs/heredocs; predictable `/tmp/panel_summary.md`; symlinks skipped by `clean-room-guard`; missing `xattr -cr` & plist version sync in `bundle-bridge.sh`. | Added `--locked`, semver validation, XML/attribute escaping, `"${RUNNER_TEMP}/panel_summary.md"`, `-type l` check, `xattr -cr`, and `Info.auv2.plist` version sync. | `bash -n` + YAML parse |
| **BP-16** | LOW | Safety | `plugins/patchscreen-bridge/src/rt_queue.rs`, `scripts/{build-universal-macos,bundle-bridge}.sh` | Torn `(meta, min, max)` reads in `SlotMappingTable::get` on RT audio thread; hardcoded `AudioComponents[0].version = 65536`. | Added per-slot bounded seqlock + writer mutex; stamped `AudioComponents.0.version` from semver `(major<<16)\|(minor<<8)\|patch` in both build scripts. | `slot_mapping_table_bounds_and_concurrent_seqlock_no_torn_reads` + `bash -n` |

### 1.5 Follow-Up Obvious Wins Applied (Post-Audit Pass)

| ID | Sev | Category | Location | Root Cause | Fix Applied | Regression Coverage |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **HUB-Q6** | LOW | Security | `crates/patchscreen-hub/src/{auth,server}.rs` | `constant_time_eq_token` short-circuited on length mismatch; `TransportState` trusted client-claimed `TransportSource::DawBridge` from non-bridge clients. | Digested both tokens with SHA-256 before `subtle::ConstantTimeEq`; required `client_kind == ClientKind::DawBridge` before updating `mux.set_daw_transport`. | `auth.rs` unit + `e2e_server.rs` (`hub_q6_transport_state_ignores_spoofed_daw_source_from_screen`) |
| **HUB-Q3 (warn)** | MEDIUM | Security | `crates/patchscreen-hub/src/cli.rs` | Non-loopback plaintext HTTP/WS binds printed no warning. | Logged clear plaintext-LAN `WARNING` to stderr whenever `!local_addr.ip().is_loopback()`. | `cargo test -p patchscreen-hub` |
| **CE-A01** | MEDIUM | Security | `deny.toml` | Unallowed git sources warning (`nih-plug.git`, transitive `clap-sys.git`) and unused `CC0-1.0` license allowance. | Removed unused `CC0-1.0`; added `[sources]` `unknown-registry = "deny"`, `unknown-git = "deny"`, explicit `allow-git` for `nih-plug.git` & `clap-sys.git`. | `cargo deny check` (0 source/license warnings) |
| **CE-A02 (sync)** | MEDIUM | Architecture | `schemas/patchscreen.overlay.v1.schema.json` | Missing `cc_wire_mode` and `cc_value_table` properties on `parameterDef`. | Added both properties matching `profile.rs` `CcWireMode` (incl. aliases) and `Vec<u8>` (`0..=127`). | `python3 -m json.tool` |
| **CE-A05 (vendor)** | LOW | Safety | `crates/patchscreen-engine/src/sysex_asm.rs` | `validate_sysex_device_id` omitted Roland (`F0 41 7F`) and Waldorf (`F0 3E <m> 7F`) broadcast IDs. | Rejected Roland `0x41/0x7F` and Waldorf `0x3E/*/0x7F` broadcast frames (`BroadcastIdRefused`); left Access Virus `0x10` allowed. | `ce_a05_validate_sysex_device_id_blocks_roland_and_waldorf_broadcast` |
| **UI-16** | MEDIUM | Security | `ui/showcase/showcase.js` | `/showcase/` sandbox mounted live `panel_renderer` previews even when `HYGIENE_VIOLATION` or `INVALID_GRID_COORD` errors were present. | Blocked preview mount on `HYGIENE_VIOLATION` / `INVALID_GRID_COORD` with a plain-text notice (keeping non-security warnings previewable). | `smoke-jsc.js` (`2,658/2,658`) |
| **BP-A06 (cache)** | MEDIUM | Security | `.github/workflows/release-builds.yml` | All 3 release jobs restored `Swatinem/rust-cache` even on tagged release runs holding signing keys. | Gated all 3 `Swatinem/rust-cache` steps with `if: ${{ !startsWith(github.ref, 'refs/tags/') }}`. | YAML parse + `grep` check |

---

## §2. Important but Questionable Findings & Architectural Items for Further Review

These items involve **protocol/API changes, UX vs. security trade-offs, signing/distribution policy, or large structural refactors** and were intentionally **not** auto-modified.

### 2.1 Security & Trust-Boundary Trade-Offs (Owner Decisions Needed)

1. **[BP-01 / BP-A01] [CRITICAL/HIGH] — Plaintext LAN WS auth & channel-unbound `/v1/hub/proof` relay risk**
   - **Locations:** `plugins/patchscreen-bridge/src/ws_thread.rs` (`resolve_ws_url`, `token_path_for_hub_url`, `verify_hub_proof_at_addr`, `send_handshake_sequence`), `crates/patchscreen-core/src/hub_proof.rs`
   - **Issue:** Remote hosts are already isolated to `~/.patchscreen/hubs/<host>.token`, but on loopback `chunk.hub_url` can target any local port (`127.0.0.1:<port>`). Because `/v1/hub/proof?nonce=...` is unauthenticated and unbound to port or WS session, another local process listening on an attacker port can relay the nonce to the real Hub on `:48100` and receive `~/.patchscreen/hub.token` in plaintext `WireMessage::Hello`. Restricting `chunk.hub_url` to `:48100` was deferred because existing `bridge_tests.rs` cases (e.g. `file_token_is_sent_only_after_the_listener_proves_it_is_the_hub`, `hub_url_persists_backward_compatibly_and_drives_lan_connection`) intentionally run the Bridge against ephemeral loopback ports via `chunk.hub_url`. On LAN, `wss://` is currently rejected and tokens cross the wire in cleartext.
   - **Options:** (a) Replace cleartext token auth in `Hello` with mutual HMAC challenge-response bound to server+client nonces and host/port (eliminates relay + cleartext token); (b) restrict untrusted project `chunk.hub_url` loopback tokens to `:48100` unless explicitly configured locally; (c) add optional `wss://` TLS for LAN Hubs.

2. **[UI-13] [HIGH] — Hub pairing token in `localStorage` & plaintext `#token=` LAN URL in Setup DOM**
   - **Locations:** `ui/shell/transport.js:30-80` (token read/persist), `ui/components/utility-tabs.js:1014-1026`
   - **Issue:** Storing the long-lived token in `localStorage` survives browser restarts on shared/kiosk iPads; Setup renders `lan_urls[0]` (with `#token=...`) and its QR code visibly whenever Setup opens.
   - **Options:** Restrict persistence to `sessionStorage` + memory (higher security, requires re-pairing when tab closes) and/or gate the LAN pairing URL + QR code behind a click-to-reveal control.

3. **[HUB-Q1 / UI-15] [MEDIUM] — CSP `connect-src` openness & `style-src 'unsafe-inline'`**
   - **Locations:** `crates/patchscreen-hub/src/server.rs:2719-2720`, ~100 inline `style="..."` attrs across 12 UI JS files
   - **Issue:** `script-src 'self'` is already strictly enforced (`0` inline `<script>`, `0` `on*=`, `0` external URLs). However, `connect-src 'self' ws: wss: http: https:` permits arbitrary outbound connections (supporting Settings pointing the UI at another Hub), and ~100 inline `style="..."` attrs require `style-src 'self' 'unsafe-inline'`.
   - **Options:** Keep as-is if arbitrary multi-Hub switching is required, or narrow `connect-src` to `'self'` + explicit loopback/LAN allowlist origins; optionally migrate inline `style="..."` to CSS classes/CSSOM after `feat/chrome-kit` lands.

4. **[HUB-Q2] [MEDIUM] — Token in `argv` on `patchscreen hub --open`**
   - **Location:** `crates/patchscreen-hub/src/cli.rs:1706-1730`
   - **Issue:** The CLI `--open` flag passes `http://...#token=<secret>` via process `argv` to `/usr/bin/open` / `xdg-open`, exposing it in `ps`/audit logs on multi-user systems. *(GUI launches via `patchscreen_launcher.m` were already fixed in `BP-11` using `NSWorkspace openURL:`.)*
   - **Options:** Switch to a short-lived one-time pairing code exchange endpoint or open a `0600` local HTML redirect file.

5. **[HUB-Q3 (remaining)] [MEDIUM] — Plaintext LAN HTTP/WS encryption & hardcoded mDNS identity**
   - **Locations:** `crates/patchscreen-hub/src/cli.rs:1585, 1597-1612`, `crates/patchscreen-hub/src/mdns.rs` (`MdnsAdvertiser::start`)
   - **Issue:** Plaintext LAN startup warning is now emitted (§1.5), but LAN mode still uses unencrypted HTTP/WS, and `cli.rs` passes the hardcoded `hub_id = "studio-hub-01"` and `patchscreen.local` to both `HubState::new` and `MdnsAdvertiser::start` (causing collisions with two Hubs on one LAN).
   - **Options:** Persist a generated unique `hub_id`, add configurable `--mdns-host`, and evaluate optional local TLS.

6. **[UI-14] [MEDIUM] — Same-host `?ws=`/`?hub=` cross-port override policy & `mode = 'hub'` before `welcome`**
   - **Location:** `ui/shell/transport.js:210-255, 635, 905`
   - **Issue:** `hostnameOfUrl()` intentionally ignores port on same-host overrides (`smoke-jsc.js:3955` explicitly asserts `http://192.168.1.20:8080?hub=http://192.168.1.20:48100` is honoured). `openWebSocket()` also sets `mode = 'hub'` before `welcome`, allowing Bearer HTTP calls while still connecting.
   - **Options:** Confirm whether same-host cross-port `?hub=` overrides should stay enabled for split static-host/Hub setups (or restrict to loopback dev servers only), and whether to gate Bearer calls on `wsStatus === 'connected'`.

7. **[BP-A02] [MEDIUM] — `PatchScreen.app` `app-sandbox: false` & AUv2 `hubs/` sandbox exception**
   - **Locations:** `packaging/macos/PatchScreen.entitlements`, `plugins/patchscreen-bridge/Info.auv2.plist:52-61`
   - **Issue:** Direct-distributed `PatchScreen.app` uses Hardened Runtime cleanly with `app-sandbox = false`; AUv2 declares `temporary-exception.files.home-relative-path.read-only` only for `/.patchscreen/hub.token` (not `/.patchscreen/hubs/`). (`AudioComponents[0].version` is now stamped from semver in §1.4.)
   - **Options:** Confirm Hardened Runtime posture (vs future App Group + sandboxed Sparkle XPC) and decide whether sandboxed AUv2 hosts should access `/.patchscreen/hubs/`.

8. **[BP-A06 (remaining)] [MEDIUM] — Mutable `@v4` `actions/*` tags & personal `NOTARY_PROFILE` default**
   - **Locations:** `.github/workflows/{release-builds,validate-synth-pr}.yml`, `scripts/build-macos-installers.sh:120`
   - **Issue:** `Swatinem/rust-cache` is now disabled on `refs/tags/*` release builds (§1.5), but first-party `actions/*` (`checkout`, `upload-artifact`, `download-artifact`, `setup-node`) still use mutable `@v4` tags (third-party actions are already SHA-pinned) and `build-macos-installers.sh:120` defaults `NOTARY_PROFILE="PowerMate-Notarization2"`.
   - **Options:** Pin the remaining `actions/*` to 40-char SHAs (with Dependabot), extract shared `scripts/lib-macos.sh`, and rename/require `NOTARY_PROFILE`.

9. **[CE-A05 (remaining)] [LOW] — `import_bundle` MIDI port scrubbing**
   - **Location:** `crates/patchscreen-engine/src/db.rs` (`import_bundle`, settings loop at `:2023-2053`)
   - **Issue:** Roland & Waldorf `0x7F` broadcast rejection is now enforced (§1.5). `import_bundle` still imports machine-specific MIDI port names verbatim.
   - **Options:** Decide whether importing a backup on another machine should scrub or preserve saved MIDI port strings.

10. **[HUB-Q5a / dev surface] [LOW] — `/showcase` mounted unconditionally in release builds**
    - **Location:** `crates/patchscreen-hub/src/server.rs:2442, 2446`
    - **Options:** Confirm whether `/showcase` should stay accessible in release builds or be gated behind `--dev-showcase` / debug builds.

### 2.2 Architectural & Maintainability Review

1. **[HUB-Q4] `server.rs` (9,622 LOC) monolith & global `Mutex<HubInner>`** — Split into `middleware`, `static_ui`, `rest_*`, `ws`, `din_rx`, and `recall` submodules; move protected `/v1/*` routes behind one Bearer-auth middleware layer (replacing 42 manual `require_bearer_auth` call sites); separate `EngineDb` locking from real-time MIDI state; index raw blob hashes instead of scanning/hashing every preset blob under lock in `find_raw_blob_in_db`. Note: adding `hyper`/`hyper-util` directly would also allow per-keep-alive HTTP/1 header timeouts (beyond the initial connection timeout added in `HUB-08`).
2. **[UI-17] `store.js` (7,016 LOC) & `utility-tabs.js` (2,288 LOC) monoliths** — Decompose after `feat/chrome-kit` merges into focused domain modules and reduce whole-subtree `innerHTML` re-rendering (eliminating `data-sm-keep-focus` workarounds).
3. **[CE-A03] Core/Engine monoliths & duplicated models** — `storage.rs` (3,392 LOC), `profile.rs` (2,403 LOC), `db.rs` (2,336 LOC), `panel.rs` (1,877 LOC), `controller_router.rs` (1,873 LOC), `q2_serializer.rs` (1,420 LOC). Consolidate single-param SysEx codecs into `patchscreen-core`, reuse `patchscreen_core::controller` types in `controller_router.rs`, and remove unnecessary `serde_json::Value` round-trips in `db.rs::{get,put}_settings`.
4. **[CE-A02 (remaining)] JSON Schema vs Rust `serde`/validator drift** — `overlay.v1.schema.json` now includes `cc_wire_mode`/`cc_value_table` (§1.5), but schemas still set `additionalProperties: false` while Rust structs omit `#[serde(deny_unknown_fields)]`, several schema regex/required constraints are enforced only in JSON Schema, and no JSON Schema exists for `patchscreen.profile/v0.2`.
5. **[CE-A04] Unbounded `PriorityMux` `Q0`/`Q1`/`Q3` queues & Tier 2A Edit Buffer SysEx in `Q1`** — Confirm API change to return `ErrorCode::QueueSaturated` from bounded `enqueue_*` methods and whether Tier 2A Edit Buffer dumps belong in `Q2`/`Q3`.
6. **[CE-A01 (remaining)] Duplicate transitive crate versions** — `cargo deny check` now reports `0` source/license warnings (§1.5), leaving 18 pre-existing duplicate crate-version warnings (`atomic_float`, `tungstenite`, `windows-sys`, `syn`, etc., mostly driven by pinned `nih_plug` and `midir`).
7. **[BP-A03] Sparkle 2.9.6 legacy pin & DAW Bridge version skew** — Sparkle 2.9.6 is pinned for macOS 10.15 floor and only updates `PatchScreen.app`, not installed AUv2/VST3/CLAP plugins. Consider adding `bridge_version` to `WireMessage::Hello` with a Hub UI update banner and CI checks for `docs/appcast.xml`.
8. **[BP-A04] Custom `BridgeClapInstance` shim around pinned `nih_plug` (`de42101`)** — Hand-duplicates 10 `#[repr(C)]` structs and carries `RUSTSEC-2024-0375` (`atty 0.2.14`) + ~35 transitive crates. Short-term: import ABI structs from `clap-sys`; long-term: evaluate direct `clap-sys` implementation.
9. **[BP-A05] `clap-wrapper 0.18.0` vendored C++ SDKs** — Compiles embedded copies of `clap-wrapper`, Apple `AudioUnitSDK`, and Steinberg `vst3sdk` outside `cargo-deny` CVE scanning. Track upstream commits/advisories.
10. **[HUB-Q5b] `midi_io.rs` (2,497 LOC) & `cli.rs` (1,899 LOC)** — Unify `Port A`/`Port B` ownership in `MidiPortPool`, switch RT callbacks to bounded `try_send`, and split offline YAML validators from daemon bootstrap in `cli.rs`.

---

## §3. Verification Results & Modified Files Ledger

### 3.1 Final Verification Output

| Check | Result | Exact Summary |
| :--- | :---: | :--- |
| `cargo test --locked --workspace --quiet` | **PASS** | `165 passed, 0 failed` (`patchscreen-bridge`: 20; `patchscreen-core`: 45 + 7 + 8; `patchscreen-engine`: 17 + 5 + 9 + 5; `patchscreen-hub`: 15 + 34) |
| `cargo clippy --locked --workspace --all-targets --quiet -- -D warnings` | **PASS** | `0` warnings |
| `cargo deny check` | **PASS** | `advisories ok, bans ok, licenses ok, sources ok` (`0` source/license warnings; 18 duplicate-crate warnings noted in `CE-A01`) |
| `cargo tree -p patchscreen-bridge \| grep -E "tokio\|axum\|rusqlite\|midir\|vst3-sys"` | **PASS** | `BRIDGE CLEAN` (0 matches) |
| `jsc ui/tests/smoke-jsc.js` | **PASS** | `PASS: 2658 assertions passed, 0 failed.` (up from `2558`) |
| `jsc` syntax check (`ui/showcase/showcase.js`) | **PASS** | `showcase.js syntax OK` |
| `patchscreen-hub profile test --all` | **PASS** | `19/19 passed (0 failed)`, plus `4/4` overlays passed |
| `patchscreen-hub controller test --all` | **PASS** | `5/5 passed (0 failed)` |
| `patchscreen-hub panel test --all` | **PASS** | `9/9 passed (0 failed)` |
| `bash -n scripts/*.sh`, `sh -n postinstall`, JSON & YAML parse | **PASS** | Clean syntax across scripts, `overlay.v1.schema.json`, and `release-builds.yml` |
| `plutil -lint` (3 plists) | **PASS** | `Info.auv2.plist`, `Info.plist.template`, `PatchScreen.entitlements` all `OK` |
| `clang -fsyntax-only -O2 -Wall -Wextra -fobjc-arc -mmacosx-version-min=10.15 packaging/macos/patchscreen_launcher.m` | **PASS** | `0` warnings (both without and with `-DPATCHSCREEN_USE_SPARKLE=1`) |
| `./scripts/fetch-sparkle.sh --check` | **PASS** | Verified SHA-256 of Sparkle 2.9.6 |

### 3.2 Files Created / Modified by This Audit

- **Created (4):**
  - `crates/patchscreen-core/src/hygiene.rs`
  - `crates/patchscreen-core/tests/security_hardening.rs`
  - `crates/patchscreen-engine/tests/security_hardening.rs`
  - `docs/SECURITY-AND-ARCHITECTURE-AUDIT.md`
- **Modified — Config, Schemas & Docs (5):**
  - `deny.toml`
  - `schemas/patchscreen.overlay.v1.schema.json`
  - `docs/MACOS-INSTALLERS-AND-AUTOUPDATER-HANDOFF.md`
  - `docs/README.md`
  - `TODO.md`
- **Modified — Core & Engine (20):**
  - `crates/patchscreen-core/src/{controller,csv_table,hooks,lib,overlay,panel,profile,storage,wire}.rs`
  - `crates/patchscreen-engine/src/{controller_router,db,lib,librarian,mux,q2_serializer,recall,shadow_state,storage_sim,sysex_asm,vault}.rs`
- **Modified — Hub (6):**
  - `crates/patchscreen-hub/src/{auth,cli,mdns,midi_io,server}.rs`
  - `crates/patchscreen-hub/tests/e2e_server.rs`
- **Modified — Bridge, Packaging, Scripts & CI (15):**
  - `plugins/patchscreen-bridge/src/{lib,params,rt_queue,state,ws_thread}.rs`
  - `plugins/patchscreen-bridge/tests/bridge_tests.rs`
  - `packaging/macos/patchscreen_launcher.m`
  - `packaging/macos/pkg/scripts/auv2/postinstall`
  - `scripts/{build-macos-app,build-macos-installers,build-universal-macos,bundle-bridge,fetch-sparkle}.sh`
  - `.github/workflows/{release-builds,validate-synth-pr}.yml`
- **Modified — UI (16, preserving all pre-existing `feat/chrome-kit` WIP edits):**
  - `ui/components/{controls-basic,controls-display,curves,dom,knob,part-strip,patch-bar,utility-tabs}.js`
  - `ui/shell/{app,store,transport}.js`
  - `ui/showcase/showcase.js`
  - `ui/stages/{custom-grid,panel-editor,panel-renderer}.js`
  - `ui/tests/smoke-jsc.js`

### 3.3 Pre-Existing `feat/chrome-kit` WIP Files Left Intact (NOT Created by Audit)

`docs/ui-component-plan.md`, `ui/README.md`, `ui/components/broadcast-bar.js`, `ui/components/chrome.css` *(untracked)*, `ui/components/components.css`, `ui/components/midi-learn.js`, `ui/shell/index.html`, `ui/shell/shell.css`, `ui/shell/tokens.css`, `ui/showcase/index.html`, `ui/stages/multi-mixer.js`, `ui/stages/xl7-hardware-map.js` *(plus earlier WIP hunks inside `ui/components/{dom,part-strip,patch-bar,utility-tabs}.js`, `ui/shell/app.js`, `ui/showcase/showcase.js`, `ui/stages/{custom-grid,panel-editor,panel-renderer}.js`, and `ui/tests/smoke-jsc.js`)*.

**Marketing exclusions confirmed untouched:** `site/**`, `netlify.toml`, and `PatchScreen-load-flash/`.
