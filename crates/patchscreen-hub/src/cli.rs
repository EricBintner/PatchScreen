//! Unified `patchscreen` CLI (`clap`): `hub`, `profile test`, `profile sim`, `token`, `dump`, `midi`.

use std::collections::BTreeMap;
use std::io::IsTerminal;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use clap::{Parser, Subcommand};
use patchscreen_core::controller::{
    ControllerMapSpec, ControllerSpec, validate_controller, validate_controller_and_map,
};
use patchscreen_core::golden::run_golden_tests;
use patchscreen_core::overlay::HardwareOverlay;
use patchscreen_core::panel::{PanelSpec, validate_panel};
use patchscreen_core::profile::Profile;
use patchscreen_core::storage::{StorageTier, run_storage_golden_tests};
use patchscreen_engine::{
    EngineDb, HwWriteRequest, InstrumentPrefsRecord, LibrarianEngine, UpsertPatchInput,
    VirtualSynthSim,
};

use crate::auth::{
    HostAllowlist, default_token_path, ensure_private_state_dir, load_or_create_token,
    rotate_token,
};
use crate::mdns::MdnsAdvertiser;
use crate::midi_io::{
    DEFAULT_VIRTUAL_PORT_NAME, MidiBridge, MidiRxEvent, list_hardware_ports, now_epoch_ms,
};
use crate::server::{DEFAULT_PORT, HardenedTcpListener, HubState, bind_and_prepare, build_router};

#[derive(Debug, Parser)]
#[command(
    name = "patchscreen",
    version,
    about = "PatchScreen open studio hub daemon & CLI"
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Commands,
}

#[derive(Debug, Subcommand)]
pub enum Commands {
    /// Start the HTTP + WebSocket Hub daemon (:48100).
    Hub(HubArgs),
    /// Synth profile validation and golden byte test commands.
    Profile {
        #[command(subcommand)]
        action: ProfileCommands,
    },
    /// Declarative hardware faceplate (.panel.yaml) validation commands.
    Panel {
        #[command(subcommand)]
        action: PanelCommands,
    },
    /// Declarative hardware MIDI controller (.controller.yaml & .map.yaml) validation commands.
    Controller {
        #[command(subcommand)]
        action: ControllerCommands,
    },
    /// Declarative hardware expansion & firmware overlay (.overlay.yaml) validation commands.
    Overlay {
        #[command(subcommand)]
        action: OverlayCommands,
    },
    /// Initialize or print the local Hub pairing token (~/.patchscreen/hub.token, 0600).
    Token(TokenArgs),
    /// Inspect or capture MIDI SysEx bulk dumps (.syx).
    Dump(DumpArgs),
    /// List or inspect MIDI hardware ports.
    Midi(MidiArgs),
}

#[derive(Debug, clap::Args)]
pub struct HubArgs {
    /// TCP port to bind.
    #[arg(long, default_value_t = DEFAULT_PORT)]
    pub port: u16,
    /// IP address to bind (default loopback).
    #[arg(long, default_value = "127.0.0.1")]
    pub host: String,
    /// Extra allowed Host/Origin names or LAN IPs (repeatable).
    #[arg(long = "lan-host")]
    pub lan_hosts: Vec<String>,
    /// SQLite+FTS5 database path.
    #[arg(long)]
    pub db: Option<PathBuf>,
    /// Pairing token file path (default ~/.patchscreen/hub.token, mode 0600).
    #[arg(long = "token-file")]
    pub token_file: Option<PathBuf>,
    /// Synth profile YAML path(s) to load (repeatable; defaults to profiles/emu_xl7.synth.yaml).
    #[arg(long = "profile")]
    pub profiles: Vec<PathBuf>,
    /// Load all *.synth.yaml profiles found in this directory.
    #[arg(long = "profiles-dir")]
    pub profiles_dir: Option<PathBuf>,
    /// Managed instrument id override (auto-derived from profile when omitted; in --profiles-dir mode, promotes this id to slot 0).
    #[arg(long)]
    pub inst_id: Option<String>,
    /// Static UI directory containing shell/, components/, stages/.
    #[arg(long = "ui-dir", default_value = "ui")]
    pub ui_dir: PathBuf,
    /// List available MIDI hardware ports and exit.
    #[arg(long = "list-midi")]
    pub list_midi: bool,
    /// Preferred physical MIDI In port name substring.
    #[arg(long = "midi-in")]
    pub midi_in: Option<String>,
    /// Preferred physical MIDI Out port name substring.
    #[arg(long = "midi-out")]
    pub midi_out: Option<String>,
    /// Open the browser pairing URL (#token=...) automatically on startup.
    #[arg(long)]
    pub open: bool,
    /// Disable CoreMIDI/ALSA hardware & virtual port opening (mock-DIN mode).
    #[arg(long = "no-midi")]
    pub no_midi: bool,
    /// Disable mDNS (_patchscreen._tcp.local.) advertisement.
    #[arg(long = "no-mdns")]
    pub no_mdns: bool,
}

#[derive(Debug, Subcommand)]
pub enum ProfileCommands {
    /// Validate .synth.yaml profile(s) (+ CSV) and run all golden_tests[] and storage_golden_tests[].
    Test {
        /// Path to a .synth.yaml file or directory of profiles.
        path: Option<PathBuf>,
        /// Scan profiles/*.synth.yaml and profiles/templates/*.synth.yaml.
        #[arg(long)]
        all: bool,
    },
    /// Run full VirtualSynthSim E2E cycle (scan → pull → mutate → dry-run → write → re-pull → restore).
    Sim {
        /// Path to a .synth.yaml file or directory of profiles.
        path: Option<PathBuf>,
        /// Scan profiles/*.synth.yaml and profiles/templates/*.synth.yaml.
        #[arg(long)]
        all: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum PanelCommands {
    /// Validate .panel.yaml faceplate spec(s) against Contract A and matching synth profile(s).
    Test {
        /// Path to a .panel.yaml file or directory of panels.
        path: Option<PathBuf>,
        /// Explicit .synth.yaml profile path for referential integrity checking.
        #[arg(long)]
        profile: Option<PathBuf>,
        /// Validate every panels/*.panel.yaml, auto-resolving profiles/*.synth.yaml by profile_id.
        #[arg(long)]
        all: bool,
        /// Output a GitHub-Flavored Markdown table + ASCII section layout map (for GITHUB_STEP_SUMMARY).
        #[arg(long = "markdown-summary")]
        markdown_summary: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum ControllerCommands {
    /// Validate .controller.yaml physical blueprints and .map.yaml synth bindings.
    Test {
        /// Path to a .controller.yaml / .map.yaml file or directory of controller specs.
        path: Option<PathBuf>,
        /// Optional explicit .controller.yaml path when validating a single .map.yaml.
        #[arg(long)]
        controller: Option<PathBuf>,
        /// Optional explicit .synth.yaml profile path when validating a single .map.yaml.
        #[arg(long)]
        profile: Option<PathBuf>,
        /// Validate every controllers/*.controller.yaml and controllers/*.map.yaml.
        #[arg(long)]
        all: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum OverlayCommands {
    /// Validate .overlay.yaml expansion/firmware specs and verify Profile::apply_overlay merges.
    Test {
        /// Path to an .overlay.yaml file or directory of overlays.
        path: Option<PathBuf>,
        /// Validate every profiles/overlays/*.overlay.yaml against matching base profiles.
        #[arg(long)]
        all: bool,
    },
}

#[derive(Debug, clap::Args)]
pub struct TokenArgs {
    /// Token file path (default ~/.patchscreen/hub.token).
    #[arg(long = "token-file")]
    pub token_file: Option<PathBuf>,
    /// Print full browser pairing URL with #token= fragment instead of bare token.
    #[arg(long)]
    pub url: bool,
    /// Target instrument id when used with --url.
    #[arg(long, default_value = "xl7")]
    pub inst: String,
    /// Hub host when used with --url.
    #[arg(long, default_value = "127.0.0.1")]
    pub host: String,
    /// Hub port when used with --url.
    #[arg(long, default_value_t = DEFAULT_PORT)]
    pub port: u16,
    /// Print nothing and exit non-zero unless the listener on --host/--port proves it holds this
    /// token (GET /v1/hub/proof). Used by the macOS launcher so a pairing URL is never opened
    /// against some other program that happens to occupy the Hub port.
    #[arg(long = "verify-hub")]
    pub verify_hub: bool,
    /// Replace the token with a new one first (use after a token was exposed, e.g. in a shared
    /// log). Restart the Hub and re-pair every screen afterwards; the old token stops working.
    #[arg(long)]
    pub rotate: bool,
}

#[derive(Debug, clap::Args)]
pub struct DumpArgs {
    /// Optional .syx file to inspect (counts SysEx messages and checks E-MU headers).
    #[arg(long)]
    pub inspect: Option<PathBuf>,
    /// List available MIDI input/output port names via midir.
    #[arg(long)]
    pub list_ports: bool,
}

#[derive(Debug, clap::Args)]
pub struct MidiArgs {
    #[command(subcommand)]
    pub action: MidiCommands,
}

#[derive(Debug, Subcommand)]
pub enum MidiCommands {
    /// List available hardware MIDI input/output ports (excluding PatchScreen virtual port).
    List,
}

/// Validates an instrument identifier (`^[a-zA-Z0-9_-]{1,64}$`).
pub fn validate_inst_id(inst: &str) -> Result<(), String> {
    let trimmed = inst.trim();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || trimmed != inst
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(format!(
            "invalid instrument id '{inst}' (expected 1..=64 ASCII alphanumeric, '-', or '_' characters)"
        ));
    }
    Ok(())
}

/// Validates a host value used in pairing URLs or Hub proof requests (rejects whitespace,
/// control chars, path/query/fragment/userinfo delimiters).
pub fn validate_pairing_host(host: &str) -> Result<(), String> {
    let trimmed = host.trim();
    if trimmed.is_empty()
        || trimmed.len() > 253
        || trimmed.chars().any(|c| {
            c.is_whitespace()
                || c.is_control()
                || matches!(c, '/' | '\\' | '?' | '#' | '@')
        })
    {
        return Err(format!(
            "invalid host '{host}' (contains disallowed URL or control characters)"
        ));
    }
    Ok(())
}

fn is_safe_opener_url(url: &str) -> bool {
    url.starts_with("http://")
        && !url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
}

/// Formats a ready-to-click browser pairing URL using the `#token=` fragment (never `?token=`).
pub fn format_pairing_url(host: &str, port: u16, inst: &str, token: &str) -> String {
    let raw_host = match host.trim() {
        "" | "0.0.0.0" | "::" | "[::]" => "127.0.0.1",
        other => other,
    };
    let clean_host: String = raw_host
        .chars()
        .filter(|c| {
            !c.is_whitespace()
                && !c.is_control()
                && !matches!(c, '/' | '\\' | '?' | '#' | '@')
        })
        .collect();
    let display_host = if clean_host.is_empty() {
        "127.0.0.1"
    } else {
        clean_host.as_str()
    };
    let clean_inst: String = inst
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .take(64)
        .collect();
    let safe_inst = if clean_inst.is_empty() {
        "xl7"
    } else {
        clean_inst.as_str()
    };
    if display_host.contains(':') && !display_host.starts_with('[') {
        format!("http://[{display_host}]:{port}/screen/{safe_inst}#token={token}")
    } else {
        format!("http://{display_host}:{port}/screen/{safe_inst}#token={token}")
    }
}

fn print_midi_ports() {
    let (inputs, outputs) = list_hardware_ports(DEFAULT_VIRTUAL_PORT_NAME);
    println!("MIDI Inputs:");
    if inputs.is_empty() {
        println!("  (none)");
    } else {
        for name in inputs {
            println!("  - {name}");
        }
    }
    println!("MIDI Outputs:");
    if outputs.is_empty() {
        println!("  (none)");
    } else {
        for name in outputs {
            println!("  - {name}");
        }
    }
}

pub fn run_midi_cmd(args: MidiArgs) -> Result<(), String> {
    match args.action {
        MidiCommands::List => {
            print_midi_ports();
            Ok(())
        }
    }
}

fn collect_synth_yaml_in_dir(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file()
            && let Some(name) = p.file_name().and_then(|n| n.to_str())
            && name.ends_with(".synth.yaml")
        {
            found.push(p);
        }
    }
    found.sort();
    out.extend(found);
}

pub fn resolve_profile_paths(path: Option<&Path>, all: bool) -> Result<Vec<PathBuf>, String> {
    let mut out = Vec::new();
    if all {
        collect_synth_yaml_in_dir(Path::new("profiles"), &mut out);
        collect_synth_yaml_in_dir(Path::new("profiles/templates"), &mut out);
        if out.is_empty() {
            return Err("no *.synth.yaml files found in profiles/ or profiles/templates/".into());
        }
        return Ok(out);
    }
    match path {
        Some(p) if p.is_dir() => {
            collect_synth_yaml_in_dir(p, &mut out);
            if out.is_empty() {
                return Err(format!("no *.synth.yaml files found in {}", p.display()));
            }
            Ok(out)
        }
        Some(p) => Ok(vec![p.to_path_buf()]),
        None => Err("provide a profile path or pass --all".into()),
    }
}

pub fn derive_inst_id(profile: &Profile, index: usize) -> String {
    let id = profile.meta.id.as_str();
    match id {
        "emu.xl7_command_station" => "xl7".into(),
        "emu.proteus_2000" => "p2000".into(),
        "roland.jv_1080" | "roland.jv1080" => "jv1080".into(),
        "oberheim.matrix_1000" | "oberheim.matrix1000" => "m1000".into(),
        "waldorf.blofeld" => "blofeld".into(),
        "sequential.prophet_rev2" => "rev2".into(),
        "yamaha.tx81z" => "tx81z".into(),
        "korg.ms2000" => "ms2000".into(),
        "generic.cc_synth" => "generic_cc".into(),
        _ => id
            .rsplit('.')
            .next()
            .filter(|s| !s.is_empty())
            .map(|s| {
                let sanitized: String = s
                    .chars()
                    .map(|c| {
                        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_') {
                            c
                        } else {
                            '-'
                        }
                    })
                    .take(64)
                    .collect();
                if sanitized.is_empty() {
                    format!("synth-{index}")
                } else {
                    sanitized
                }
            })
            .unwrap_or_else(|| format!("synth-{index}")),
    }
}

/// Orders loaded multi-profile entries so the explicit `preferred_primary` (or `"xl7"` /
/// `emu.xl7_command_station` by default) occupies index `0` (`inst_slot = 0`), preserving
/// deterministic relative order of all remaining profiles.
pub fn order_loaded_profiles(
    mut loaded: Vec<(String, String, u8, Profile)>,
    preferred_primary: Option<&str>,
) -> Vec<(String, String, u8, Profile)> {
    if loaded.len() <= 1 {
        return loaded;
    }
    let want = preferred_primary
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("xl7");
    if let Some(pos) = loaded.iter().position(|(id, _, _, prof)| {
        id == want || prof.meta.id == want || (want == "xl7" && prof.meta.id == "emu.xl7_command_station")
    }) && pos > 0
    {
        let primary = loaded.remove(pos);
        loaded.insert(0, primary);
    }
    loaded
}

pub fn run_profile_test(path: &Path) -> Result<(), String> {
    let profile = Profile::load_from_path(path).map_err(|e| format!("profile load error: {e}"))?;
    let report = run_golden_tests(&profile).map_err(|e| format!("golden test error: {e}"))?;
    let storage_report =
        run_storage_golden_tests(&profile).map_err(|e| format!("storage golden error: {e}"))?;
    println!(
        "PASS {} ({}) — {} params | golden: {}/{} | storage_golden: {}/{}",
        path.display(),
        profile.meta.id,
        profile.parameters.len(),
        report.passed,
        report.total,
        storage_report.passed,
        storage_report.total
    );
    for warn in profile.audit_warnings() {
        println!("  WARN {}: {warn}", profile.meta.id);
    }
    if !report.is_ok() {
        for f in &report.failures {
            eprintln!("  FAIL golden [{}]: {}", f.name, f.reason);
        }
        return Err(format!("{} golden test(s) failed", report.failures.len()));
    }
    if !storage_report.is_ok() {
        for f in &storage_report.failures {
            eprintln!("  FAIL storage_golden [{}]: {}", f.name, f.reason);
        }
        return Err(format!(
            "{} storage golden test(s) failed",
            storage_report.failures.len()
        ));
    }
    Ok(())
}

pub fn run_profile_test_cmd(path: Option<&Path>, all: bool) -> Result<(), String> {
    let paths = resolve_profile_paths(path, all)?;
    let mut passed = 0usize;
    let mut failed = Vec::new();
    for p in &paths {
        match run_profile_test(p) {
            Ok(()) => passed += 1,
            Err(e) => {
                eprintln!("FAIL {}: {e}", p.display());
                failed.push(format!("{}: {e}", p.display()));
            }
        }
    }
    if paths.len() > 1 {
        println!(
            "Profile test summary: {passed}/{} passed ({} failed)",
            paths.len(),
            failed.len()
        );
    }
    if !failed.is_empty() {
        return Err(format!("{} profile(s) failed validation", failed.len()));
    }
    if all && Path::new("profiles/overlays").is_dir() {
        run_overlay_test_cmd(None, true)?;
    }
    Ok(())
}

fn collect_overlay_yaml_in_dir(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file()
            && let Some(name) = p.file_name().and_then(|n| n.to_str())
            && name.ends_with(".overlay.yaml")
        {
            found.push(p);
        }
    }
    found.sort();
    out.extend(found);
}

pub fn resolve_overlay_paths(path: Option<&Path>, all: bool) -> Result<Vec<PathBuf>, String> {
    let mut out = Vec::new();
    if all {
        collect_overlay_yaml_in_dir(Path::new("profiles/overlays"), &mut out);
        if out.is_empty() {
            return Err("no *.overlay.yaml files found in profiles/overlays/".into());
        }
        return Ok(out);
    }
    match path {
        Some(p) if p.is_dir() => {
            collect_overlay_yaml_in_dir(p, &mut out);
            if out.is_empty() {
                return Err(format!("no *.overlay.yaml files found in {}", p.display()));
            }
            Ok(out)
        }
        Some(p) => Ok(vec![p.to_path_buf()]),
        None => Err("provide an overlay path or pass --all".into()),
    }
}

pub fn run_overlay_test_cmd(path: Option<&Path>, all: bool) -> Result<(), String> {
    let paths = resolve_overlay_paths(path, all)?;
    let mut base_paths = Vec::new();
    collect_synth_yaml_in_dir(Path::new("profiles"), &mut base_paths);
    let base_profiles: Vec<Profile> = base_paths
        .iter()
        .filter_map(|p| Profile::load_from_path(p).ok())
        .collect();
    let mut passed = 0usize;
    let mut failed = Vec::new();

    for p in &paths {
        let overlay = match HardwareOverlay::load_from_path(p) {
            Ok(ov) => ov,
            Err(e) => {
                eprintln!("FAIL {}: {e}", p.display());
                failed.push(format!("{}: {e}", p.display()));
                continue;
            }
        };

        let matching: Vec<&Profile> = base_profiles
            .iter()
            .filter(|prof| overlay.targets_profile(prof))
            .collect();
        if matching.is_empty() {
            let msg = format!(
                "overlay '{}' matched 0 loaded base profiles (targets={:?}, families={:?})",
                overlay.id, overlay.target_profiles, overlay.target_families
            );
            eprintln!("FAIL {}: {msg}", p.display());
            failed.push(format!("{}: {msg}", p.display()));
            continue;
        }

        let mut target_err = None;
        let mut applied_ids = Vec::with_capacity(matching.len());
        for base in matching {
            let mut merged = base.clone();
            if let Err(e) = merged.apply_overlay(&overlay) {
                target_err = Some(format!("apply_overlay on '{}': {e}", base.meta.id));
                break;
            }
            let _ = merged.to_compiled_schema();
            applied_ids.push(base.meta.id.clone());
        }

        if let Some(err) = target_err {
            eprintln!("FAIL {} ({}): {err}", p.display(), overlay.id);
            failed.push(format!("{}: {err}", p.display()));
        } else {
            println!(
                "PASS {} ({}, {}) — verified against {} profile(s): {}",
                p.display(),
                overlay.id,
                overlay.kind.as_str(),
                applied_ids.len(),
                applied_ids.join(", ")
            );
            passed += 1;
        }
    }

    if paths.len() > 1 {
        println!(
            "Overlay test summary: {passed}/{} passed ({} failed)",
            paths.len(),
            failed.len()
        );
    }
    if !failed.is_empty() {
        return Err(format!("{} overlay(s) failed validation", failed.len()));
    }
    Ok(())
}

pub fn run_profile_sim_one(path: &Path) -> Result<(), String> {
    let profile = Profile::load_from_path(path).map_err(|e| format!("profile load error: {e}"))?;
    let Some(storage) = &profile.storage else {
        println!("SKIP {} ({}) — no storage section (S0)", path.display(), profile.meta.id);
        return Ok(());
    };
    if storage.tier == StorageTier::None || storage.banks.is_empty() {
        println!("SKIP {} ({}) — software-only (tier=none)", path.display(), profile.meta.id);
        return Ok(());
    }

    let writable_bank = storage
        .banks
        .iter()
        .find(|b| b.writable && (b.slot_start..=b.slot_end).any(|s| b.is_slot_writable(s)))
        .ok_or_else(|| format!("profile {} has no writable slots", profile.meta.id))?;
    let target_slot = (writable_bank.slot_start..=writable_bank.slot_end)
        .find(|&s| writable_bank.is_slot_writable(s))
        .ok_or_else(|| format!("profile {} has no writable slot", profile.meta.id))?;

    let db = EngineDb::open_in_memory().map_err(|e| e.to_string())?;
    let mut sim = VirtualSynthSim::from_profile(&profile);
    let inst_id = derive_inst_id(&profile, 0);
    let dev_id = profile.capabilities.sysex_device_id.default.min(126);

    // 1. Scan bank (cap to 4 slots for crisp sim speed).
    let scan = LibrarianEngine::scan_bank(
        &profile,
        &db,
        &mut sim,
        &inst_id,
        dev_id,
        Some(&writable_bank.id),
        "names",
        Some(4),
    )
    .map_err(|e| format!("scan failed: {e}"))?;
    if scan.scanned == 0 {
        return Err("scan returned 0 slots".into());
    }

    // 2. Pull target slot & capture untouched baseline.
    let pulled = LibrarianEngine::pull_slot(
        &profile,
        &db,
        &mut sim,
        &inst_id,
        dev_id,
        &writable_bank.id,
        target_slot,
        true,
    )
    .map_err(|e| format!("pull failed: {e}"))?;
    let orig_unpacked = sim
        .slot_unpacked(&profile, writable_bank, target_slot)
        .map_err(|e| format!("sim read orig failed: {e}"))?;

    // 3. Mutate first mapped parameter (and name if supported).
    let mut mutated_params: BTreeMap<String, serde_json::Value> = pulled.patch.params.clone();
    let mut mutated_field: Option<(String, i32)> = None;
    if let Some(field) = storage.field_map.first()
        && let Some(pdef) = profile.parameters.iter().find(|p| p.id == field.param_id)
    {
        let cur = mutated_params
            .get(&field.param_id)
            .and_then(|v| v.as_i64())
            .map(|n| n as i32)
            .unwrap_or(pdef.range[0]);
        let next_val = if let Some(table) = &field.value_table {
            table
                .iter()
                .copied()
                .find(|&v| v != cur)
                .unwrap_or(cur)
        } else if cur < pdef.range[1] {
            cur + 1
        } else if cur > pdef.range[0] {
            cur - 1
        } else {
            cur
        };
        mutated_params.insert(field.param_id.clone(), serde_json::json!(next_val));
        mutated_field = Some((field.param_id.clone(), next_val));
    }

    let edited = db
        .upsert_patch(
            &inst_id,
            &profile.meta.id,
            &UpsertPatchInput {
                preset_id: Some(pulled.patch.preset_id.clone()),
                name: pulled.patch.name.clone(),
                category: pulled.patch.category.clone(),
                source_bank: pulled.patch.source_bank.clone(),
                tags: pulled.patch.tags.clone(),
                params: mutated_params,
                custom_labels: BTreeMap::new(),
                is_favorite: false,
                as_copy: false,
                hw_link: pulled.patch.hw_link.clone(),
                raw_blob: None,
            },
        )
        .map_err(|e| format!("mutate upsert failed: {e}"))?;

    // 4. Dry-run write (must transmit 0 bytes).
    let tx_before_dry = sim.total_bytes_written;
    let dry_req = HwWriteRequest {
        inst_id: inst_id.clone(),
        preset_id: edited.preset_id.clone(),
        bank_id: writable_bank.id.clone(),
        slot: target_slot,
        device_id: dev_id,
        allow_hw_write: false,
        experimental_hw_write: false,
        params_override: None,
        name_override: None,
    };
    let dry = LibrarianEngine::dry_run_write(&profile, &db, &dry_req)
        .map_err(|e| format!("dry-run failed: {e}"))?;
    if sim.total_bytes_written != tx_before_dry {
        return Err("dry-run unexpectedly transmitted bytes".into());
    }

    // 5. Guard check: live write MUST fail when disabled.
    if LibrarianEngine::live_write(&profile, &db, &mut sim, &dry_req).is_ok() {
        return Err("live_write must fail when experimental_hw_write/allow_hw_write are false".into());
    }

    // 6. Live write enabled.
    let live_req = HwWriteRequest {
        allow_hw_write: true,
        experimental_hw_write: true,
        ..dry_req
    };
    let live = LibrarianEngine::live_write(&profile, &db, &mut sim, &live_req)
        .map_err(|e| format!("live write failed: {e}"))?;

    // 7. Re-pull and verify mutated param persisted on virtual synth.
    let repulled = LibrarianEngine::pull_slot(
        &profile,
        &db,
        &mut sim,
        &inst_id,
        dev_id,
        &writable_bank.id,
        target_slot,
        false,
    )
    .map_err(|e| format!("re-pull failed: {e}"))?;
    if let Some((pid, exp)) = mutated_field {
        let got = repulled
            .patch
            .params
            .get(&pid)
            .and_then(|v| v.as_i64())
            .map(|n| n as i32);
        if got != Some(exp) {
            return Err(format!("re-pull mismatch for '{pid}': expected {exp}, got {got:?}"));
        }
    }

    // 8. Restore pre-overwrite backup and verify byte-exact restoration.
    let restored = LibrarianEngine::restore_backup(
        &profile,
        &db,
        &mut sim,
        &inst_id,
        dev_id,
        &live.backup_id,
        true,
        true,
    )
    .map_err(|e| format!("restore_backup failed: {e}"))?;
    let after_restore = sim
        .slot_unpacked(&profile, writable_bank, target_slot)
        .map_err(|e| format!("sim read restored failed: {e}"))?;
    if after_restore != orig_unpacked {
        return Err("restored slot bytes do not match original pre-write bytes".into());
    }

    println!(
        "SIM PASS {} ({}) — scanned={} dry_bytes={} live_bytes={} restore_bytes={}",
        path.display(),
        profile.meta.id,
        scan.scanned,
        dry.bytes_to_send,
        live.bytes_sent,
        restored.bytes_sent
    );
    Ok(())
}

pub fn run_profile_sim_cmd(path: Option<&Path>, all: bool) -> Result<(), String> {
    let paths = resolve_profile_paths(path, all)?;
    let mut passed = 0usize;
    let mut failed = Vec::new();
    for p in &paths {
        match run_profile_sim_one(p) {
            Ok(()) => passed += 1,
            Err(e) => {
                eprintln!("SIM FAIL {}: {e}", p.display());
                failed.push(format!("{}: {e}", p.display()));
            }
        }
    }
    if paths.len() > 1 {
        println!(
            "Profile sim summary: {passed}/{} passed ({} failed)",
            paths.len(),
            failed.len()
        );
    }
    if !failed.is_empty() {
        return Err(format!("{} profile sim(s) failed", failed.len()));
    }
    Ok(())
}

fn collect_panel_yaml_in_dir(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file()
            && let Some(name) = p.file_name().and_then(|n| n.to_str())
            && (name.ends_with(".panel.yaml") || name.ends_with(".panel.json"))
        {
            found.push(p);
        }
    }
    found.sort();
    out.extend(found);
}

pub fn resolve_panel_paths(path: Option<&Path>, all: bool) -> Result<Vec<PathBuf>, String> {
    let mut out = Vec::new();
    if all {
        collect_panel_yaml_in_dir(Path::new("panels"), &mut out);
        if out.is_empty() {
            return Err("no *.panel.yaml files found in panels/".into());
        }
        return Ok(out);
    }
    match path {
        Some(p) if p.is_dir() => {
            collect_panel_yaml_in_dir(p, &mut out);
            if out.is_empty() {
                return Err(format!("no *.panel.yaml files found in {}", p.display()));
            }
            Ok(out)
        }
        Some(p) => Ok(vec![p.to_path_buf()]),
        None => Err("provide a panel path or pass --all".into()),
    }
}

fn build_profile_index() -> BTreeMap<String, Profile> {
    let mut paths = Vec::new();
    collect_synth_yaml_in_dir(Path::new("profiles"), &mut paths);
    collect_synth_yaml_in_dir(Path::new("profiles/templates"), &mut paths);
    let mut by_id = BTreeMap::new();
    for p in paths {
        if let Ok(prof) = Profile::load_from_path(&p) {
            by_id.insert(prof.meta.id.clone(), prof);
        }
    }
    by_id
}

pub fn render_panel_markdown_summary(
    entries: &[(PathBuf, PanelSpec, patchscreen_core::panel::PanelValidationReport)],
) -> String {
    let mut out = String::new();
    out.push_str("### PatchScreen Panel Validation Summary\n\n");
    out.push_str("| Panel | ID | Profile | Fidelity | Params Mapped | Status |\n");
    out.push_str("| :--- | :--- | :--- | :--- | :---: | :---: |\n");
    for (path, spec, rep) in entries {
        let status = if rep.ok {
            "PASS".to_string()
        } else {
            format!("FAIL ({} error(s))", rep.errors.len())
        };
        out.push_str(&format!(
            "| `{}` | `{}` | `{}` | `{}` | {}/{} ({}%) | {} |\n",
            path.display(),
            rep.panel_id,
            rep.profile_id,
            spec.verification.panel_fidelity,
            rep.mapped_params,
            rep.total_params,
            rep.coverage_pct,
            status
        ));
    }
    for (_path, spec, rep) in entries {
        out.push_str(&format!(
            "\n#### `{}` (`{}` cols)\n\n```text\n",
            rep.panel_id, spec.chassis.columns
        ));
        for sec in &spec.sections {
            let col_start = sec.col.unwrap_or(1);
            let col_end = col_start.saturating_add(sec.col_span.saturating_sub(1));
            let row = sec.row.unwrap_or(1);
            if sec.section_type == "tab_group" {
                let tab_labels: Vec<String> = sec
                    .tabs
                    .iter()
                    .map(|t| format!("{} ({} sec)", t.label, t.sections.len()))
                    .collect();
                out.push_str(&format!(
                    "[r{} c{}-{}] {} (tab_group): {}\n",
                    row,
                    col_start,
                    col_end,
                    sec.title,
                    tab_labels.join(" | ")
                ));
            } else {
                let g = sec
                    .grid
                    .as_ref()
                    .map(|g| format!("{}x{}", g.cols, g.rows))
                    .unwrap_or_else(|| "?".into());
                out.push_str(&format!(
                    "[r{} c{}-{}] {} (grid {}, {} ctrl)\n",
                    row,
                    col_start,
                    col_end,
                    sec.title,
                    g,
                    sec.controls.len()
                ));
            }
        }
        out.push_str("```\n");
    }
    out
}

pub fn run_panel_test_cmd(
    path: Option<&Path>,
    explicit_profile: Option<&Path>,
    all: bool,
    markdown_summary: bool,
) -> Result<(), String> {
    let paths = resolve_panel_paths(path, all)?;
    let loaded_explicit = match explicit_profile {
        Some(prof_path) => Some(
            Profile::load_from_path(prof_path)
                .map_err(|e| format!("failed to load --profile {}: {e}", prof_path.display()))?,
        ),
        None => None,
    };
    let profile_index = if loaded_explicit.is_none() {
        build_profile_index()
    } else {
        BTreeMap::new()
    };

    let mut passed = 0usize;
    let mut failed = Vec::new();
    let mut summary_entries = Vec::new();

    for p in &paths {
        let spec = match PanelSpec::load_from_path(p) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("FAIL {}: {e}", p.display());
                failed.push(format!("{}: {e}", p.display()));
                continue;
            }
        };
        let profile_ref = loaded_explicit
            .as_ref()
            .or_else(|| profile_index.get(&spec.profile_id));
        if profile_ref.is_none() {
            let msg = format!(
                "no matching profile found for profile_id '{}' (pass --profile <YAML>)",
                spec.profile_id
            );
            eprintln!("FAIL {}: {msg}", p.display());
            failed.push(format!("{}: {msg}", p.display()));
            continue;
        }
        let report = validate_panel(&spec, profile_ref);
        if report.ok {
            if !markdown_summary {
                println!(
                    "PASS {} ({}) -> {} | params: {}/{} ({}%) | fidelity: {}",
                    p.display(),
                    report.panel_id,
                    report.profile_id,
                    report.mapped_params,
                    report.total_params,
                    report.coverage_pct,
                    spec.verification.panel_fidelity
                );
            }
            passed += 1;
        } else {
            eprintln!(
                "FAIL {} ({}) — {} error(s):",
                p.display(),
                report.panel_id,
                report.errors.len()
            );
            for err in &report.errors {
                eprintln!("  [{}] {}: {}", err.code, err.path, err.message);
            }
            failed.push(format!("{}: {} error(s)", p.display(), report.errors.len()));
        }
        summary_entries.push((p.clone(), spec, report));
    }

    if markdown_summary {
        print!("{}", render_panel_markdown_summary(&summary_entries));
    } else if paths.len() > 1 {
        println!(
            "Panel test summary: {passed}/{} passed ({} failed)",
            paths.len(),
            failed.len()
        );
    }
    if !failed.is_empty() {
        return Err(format!("{} panel(s) failed validation", failed.len()));
    }
    Ok(())
}

fn collect_controller_files_in_dir(
    dir: &Path,
    controllers_out: &mut Vec<PathBuf>,
    maps_out: &mut Vec<PathBuf>,
) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut ctrl_found = Vec::new();
    let mut map_found = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.ends_with(".controller.yaml") {
            ctrl_found.push(p);
        } else if name.ends_with(".map.yaml") {
            map_found.push(p);
        }
    }
    ctrl_found.sort();
    map_found.sort();
    controllers_out.extend(ctrl_found);
    maps_out.extend(map_found);
}

fn build_controller_index() -> BTreeMap<String, ControllerSpec> {
    let mut ctrl_paths = Vec::new();
    let mut ignored_maps = Vec::new();
    collect_controller_files_in_dir(
        Path::new("controllers"),
        &mut ctrl_paths,
        &mut ignored_maps,
    );
    let mut by_id = BTreeMap::new();
    for p in ctrl_paths {
        if let Ok(spec) = ControllerSpec::load_from_path(&p) {
            by_id.insert(spec.id.clone(), spec);
        }
    }
    by_id
}

pub fn run_controller_test_cmd(
    path: Option<&Path>,
    explicit_controller: Option<&Path>,
    explicit_profile: Option<&Path>,
    all: bool,
) -> Result<(), String> {
    let mut ctrl_paths = Vec::new();
    let mut map_paths = Vec::new();

    if all {
        collect_controller_files_in_dir(Path::new("controllers"), &mut ctrl_paths, &mut map_paths);
        if ctrl_paths.is_empty() && map_paths.is_empty() {
            return Err(
                "no *.controller.yaml or *.map.yaml files found in controllers/".into(),
            );
        }
    } else {
        match path {
            Some(p) if p.is_dir() => {
                collect_controller_files_in_dir(p, &mut ctrl_paths, &mut map_paths);
                if ctrl_paths.is_empty() && map_paths.is_empty() {
                    return Err(format!(
                        "no *.controller.yaml or *.map.yaml files found in {}",
                        p.display()
                    ));
                }
            }
            Some(p) => {
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or_default();
                if name.ends_with(".map.yaml") {
                    map_paths.push(p.to_path_buf());
                } else {
                    ctrl_paths.push(p.to_path_buf());
                }
            }
            None => return Err("provide a controller/map path or pass --all".into()),
        }
    }

    let explicit_ctrl_spec = match explicit_controller {
        Some(cp) => Some(
            ControllerSpec::load_from_path(cp)
                .map_err(|e| format!("failed to load --controller {}: {e}", cp.display()))?,
        ),
        None => None,
    };
    let explicit_prof_spec = match explicit_profile {
        Some(pp) => Some(
            Profile::load_from_path(pp)
                .map_err(|e| format!("failed to load --profile {}: {e}", pp.display()))?,
        ),
        None => None,
    };

    let mut ctrl_index = build_controller_index();
    let profile_index = if explicit_prof_spec.is_none() {
        build_profile_index()
    } else {
        BTreeMap::new()
    };

    let mut passed = 0usize;
    let mut failed = Vec::new();
    let total = ctrl_paths.len() + map_paths.len();

    for cp in &ctrl_paths {
        let spec = match ControllerSpec::load_from_path(cp) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("FAIL {}: {e}", cp.display());
                failed.push(format!("{}: {e}", cp.display()));
                continue;
            }
        };
        let rep = validate_controller(&spec);
        if rep.is_ok() {
            println!(
                "PASS {} ({}) — {} controls | {} bank button(s)",
                cp.display(),
                spec.id,
                spec.controls.len(),
                spec.bank_buttons.len()
            );
            ctrl_index.insert(spec.id.clone(), spec);
            passed += 1;
        } else {
            eprintln!(
                "FAIL {} ({}) — {} error(s):",
                cp.display(),
                spec.id,
                rep.errors.len()
            );
            for err in &rep.errors {
                eprintln!("  [{}] {}: {}", err.code, err.path, err.message);
            }
            failed.push(format!("{}: {} error(s)", cp.display(), rep.errors.len()));
        }
    }

    for mp in &map_paths {
        let map = match ControllerMapSpec::load_from_path(mp) {
            Ok(m) => m,
            Err(e) => {
                eprintln!("FAIL {}: {e}", mp.display());
                failed.push(format!("{}: {e}", mp.display()));
                continue;
            }
        };
        let Some(ctrl_ref) = explicit_ctrl_spec
            .as_ref()
            .or_else(|| ctrl_index.get(&map.controller_id))
        else {
            let msg = format!(
                "no matching controller found for controller_id '{}' (pass --controller <YAML>)",
                map.controller_id
            );
            eprintln!("FAIL {}: {msg}", mp.display());
            failed.push(format!("{}: {msg}", mp.display()));
            continue;
        };
        let Some(prof_ref) = explicit_prof_spec
            .as_ref()
            .or_else(|| profile_index.get(&map.profile_id))
        else {
            let msg = format!(
                "no matching profile found for profile_id '{}' (pass --profile <YAML>)",
                map.profile_id
            );
            eprintln!("FAIL {}: {msg}", mp.display());
            failed.push(format!("{}: {msg}", mp.display()));
            continue;
        };

        let rep = validate_controller_and_map(ctrl_ref, &map, prof_ref);
        if rep.is_ok() {
            println!(
                "PASS {} ({}) — {} -> {} | {} page(s) | {} bindings ({} unique params)",
                mp.display(),
                map.id,
                map.controller_id,
                map.profile_id,
                map.pages.len(),
                rep.bound_controls,
                rep.mapped_params
            );
            passed += 1;
        } else {
            eprintln!(
                "FAIL {} ({}) — {} error(s):",
                mp.display(),
                map.id,
                rep.errors.len()
            );
            for err in &rep.errors {
                eprintln!("  [{}] {}: {}", err.code, err.path, err.message);
            }
            failed.push(format!("{}: {} error(s)", mp.display(), rep.errors.len()));
        }
    }

    if total > 1 {
        println!(
            "Controller test summary: {passed}/{total} passed ({} failed)",
            failed.len()
        );
    }
    if !failed.is_empty() {
        return Err(format!(
            "{} controller/map spec(s) failed validation",
            failed.len()
        ));
    }
    Ok(())
}

pub fn run_token_cmd(args: TokenArgs) -> Result<(), String> {
    if args.url || args.verify_hub {
        validate_pairing_host(&args.host)?;
    }
    if args.url {
        validate_inst_id(&args.inst)?;
    }
    let path = args.token_file.unwrap_or_else(default_token_path);
    let token = if args.rotate {
        let rotated = rotate_token(&path).map_err(|e| e.to_string())?;
        eprintln!(
            "[patchscreen] token rotated at {}; restart the Hub and re-pair your screens",
            path.display()
        );
        rotated
    } else {
        load_or_create_token(&path).map_err(|e| e.to_string())?
    };
    if args.verify_hub {
        verify_hub_listener(&args.host, args.port, &token, std::time::Duration::from_secs(2))?;
    }
    if args.url {
        println!("{}", format_pairing_url(&args.host, args.port, &args.inst, &token));
    } else {
        println!("{token}");
    }
    Ok(())
}

/// Challenges whatever listens on `host:port` to prove it holds `token` (see
/// `patchscreen_core::hub_proof`). `Ok` only for a correct proof; a closed port, a timeout, an
/// older Hub without the endpoint and a wrong answer are all errors.
pub fn verify_hub_listener(
    host: &str,
    port: u16,
    token: &str,
    timeout: std::time::Duration,
) -> Result<(), String> {
    use patchscreen_core::hub_proof::{
        HUB_PROOF_PATH, extract_proof_from_json, proof_nonce_from_bytes, verify_hub_proof,
    };
    use std::io::{Read, Write};
    use std::net::{TcpStream, ToSocketAddrs};

    validate_pairing_host(host)?;
    let connect_host = match host.trim().trim_start_matches('[').trim_end_matches(']') {
        "" | "0.0.0.0" | "::" => "127.0.0.1",
        other => other,
    };
    let not_hub = |why: &str| {
        format!("{connect_host}:{port} did not prove it is this PatchScreen Hub ({why})")
    };
    let addr = (connect_host, port)
        .to_socket_addrs()
        .ok()
        .and_then(|mut addrs| addrs.next())
        .ok_or_else(|| not_hub("address did not resolve"))?;
    let mut stream =
        TcpStream::connect_timeout(&addr, timeout).map_err(|e| not_hub(&e.to_string()))?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));

    let nonce = proof_nonce_from_bytes(&rand::random::<[u8; 16]>());
    let host_hdr = if connect_host.contains(':') {
        format!("[{connect_host}]:{port}")
    } else {
        format!("{connect_host}:{port}")
    };
    let req = format!(
        "GET {HUB_PROOF_PATH}?nonce={nonce} HTTP/1.1\r\nHost: {host_hdr}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| not_hub(&e.to_string()))?;
    // The genuine answer is a few hundred bytes; never buffer more from an unknown listener.
    let mut raw = Vec::new();
    let _ = stream.take(16 * 1024).read_to_end(&mut raw);
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .ok_or_else(|| not_hub("no HTTP response"))?;
    if !head.starts_with("HTTP/1.1 200") && !head.starts_with("HTTP/1.0 200") {
        return Err(not_hub("no proof endpoint; is an older Hub or another program on this port?"));
    }
    let proof = extract_proof_from_json(body).ok_or_else(|| not_hub("malformed proof"))?;
    if verify_hub_proof(token, &nonce, proof) {
        Ok(())
    } else {
        Err(not_hub("wrong proof; it does not hold this token"))
    }
}

pub fn run_dump_cmd(args: DumpArgs) -> Result<(), String> {
    if args.list_ports {
        print_midi_ports();
        return Ok(());
    }
    if let Some(syx_path) = args.inspect {
        let bytes = std::fs::read(&syx_path)
            .map_err(|e| format!("failed to read {}: {e}", syx_path.display()))?;
        let mut asm = patchscreen_engine::SysexAssembler::new();
        let mut frames = Vec::new();
        asm.feed(&bytes, |f| frames.push(f));
        let emu_count = frames
            .iter()
            .filter(|f| patchscreen_engine::is_emu_sysex(f))
            .count();
        println!(
            "{}: {} bytes, {} SysEx frame(s) ({} E-MU 18 0F)",
            syx_path.display(),
            bytes.len(),
            frames.len(),
            emu_count
        );
        return Ok(());
    }
    println!("Use --list-ports or --inspect <file.syx>");
    Ok(())
}

pub async fn run_hub_cmd(args: HubArgs) -> Result<(), String> {
    if args.list_midi {
        print_midi_ports();
        return Ok(());
    }

    let mut profile_paths: Vec<PathBuf> = args.profiles.clone();
    if let Some(dir) = &args.profiles_dir {
        collect_synth_yaml_in_dir(dir, &mut profile_paths);
    }
    if profile_paths.is_empty() {
        let cwd_profiles = Path::new("profiles");
        if cwd_profiles.is_dir() {
            collect_synth_yaml_in_dir(cwd_profiles, &mut profile_paths);
        } else if let Some(sibling_profiles) = args.ui_dir.parent().map(|p| p.join("profiles"))
            && sibling_profiles.is_dir()
        {
            collect_synth_yaml_in_dir(&sibling_profiles, &mut profile_paths);
        }
        if profile_paths.is_empty() {
            profile_paths.push(PathBuf::from("profiles/emu_xl7.synth.yaml"));
        }
    }

    if let Some(ref explicit_id) = args.inst_id {
        validate_inst_id(explicit_id)?;
    }

    let mut loaded_profiles = Vec::with_capacity(profile_paths.len());
    let mut used_inst_ids = std::collections::BTreeSet::new();
    let single = profile_paths.len() == 1;
    for (idx, p) in profile_paths.iter().enumerate() {
        let profile = Profile::load_from_path(p)
            .map_err(|e| format!("failed to load profile {}: {e}", p.display()))?;
        let report = run_golden_tests(&profile).map_err(|e| format!("golden test error: {e}"))?;
        if !report.is_ok() {
            return Err(format!(
                "profile {} failed {}/{} golden tests",
                profile.meta.id,
                report.failures.len(),
                report.total
            ));
        }
        let base_inst_id = if single {
            args.inst_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| derive_inst_id(&profile, idx))
        } else {
            derive_inst_id(&profile, idx)
        };
        validate_inst_id(&base_inst_id)?;
        let mut inst_id = base_inst_id.clone();
        let mut suffix = 2usize;
        while !used_inst_ids.insert(inst_id.clone()) {
            inst_id = format!("{base_inst_id}-{suffix}");
            suffix += 1;
        }
        validate_inst_id(&inst_id)?;
        let display_name = format!("{} {}", profile.meta.manufacturer, profile.meta.model);
        let device_id = profile.capabilities.sysex_device_id.default.min(126);
        loaded_profiles.push((inst_id, display_name, device_id, profile));
    }

    if !single {
        loaded_profiles = order_loaded_profiles(loaded_profiles, args.inst_id.as_deref());
    }

    let primary_inst_id = loaded_profiles[0].0.clone();
    let primary_profile_id = loaded_profiles[0].3.meta.id.clone();
    let primary_display_name = loaded_profiles[0].1.clone();
    let primary_device_id = loaded_profiles[0].2;
    let primary_default_delay = loaded_profiles[0].3.capabilities.packet_delay_ms.default;

    let token_path = args.token_file.unwrap_or_else(default_token_path);
    if let Some(parent) = token_path.parent()
        && !parent.as_os_str().is_empty()
    {
        ensure_private_state_dir(parent).map_err(|e| e.to_string())?;
    }
    let token = load_or_create_token(&token_path).map_err(|e| e.to_string())?;

    let db_path = match args.db {
        Some(path) => path,
        None => default_token_path()
            .parent()
            .map(|p| p.join("patchscreen.db"))
            .unwrap_or_else(|| PathBuf::from("patchscreen.db")),
    };
    if let Some(parent) = db_path.parent()
        && !parent.as_os_str().is_empty()
    {
        ensure_private_state_dir(parent).map_err(|e| e.to_string())?;
    }
    prepare_private_db_path(&db_path)?;
    let db = EngineDb::open(&db_path).map_err(|e| e.to_string())?;
    tighten_private_db_files(&db_path);

    let saved_prefs = db.get_instrument_prefs(&primary_inst_id).ok().flatten();
    let preferred_in = args
        .midi_in
        .as_deref()
        .or_else(|| saved_prefs.as_ref().and_then(|p| p.midi_in_port.as_deref()));
    let preferred_out = args
        .midi_out
        .as_deref()
        .or_else(|| saved_prefs.as_ref().and_then(|p| p.midi_out_port.as_deref()));

    let (midi_rx_tx, mut midi_rx) = tokio::sync::mpsc::unbounded_channel::<MidiRxEvent>();
    let midi = if args.no_midi {
        MidiBridge::mock(DEFAULT_VIRTUAL_PORT_NAME)
    } else {
        MidiBridge::open_or_mock(
            DEFAULT_VIRTUAL_PORT_NAME,
            preferred_in,
            preferred_out,
            midi_rx_tx,
        )
    };

    if args.midi_in.is_some() || args.midi_out.is_some() {
        let now = now_epoch_ms() as i64;
        let mut prefs = saved_prefs.unwrap_or_else(|| InstrumentPrefsRecord {
            inst_id: primary_inst_id.clone(),
            inst_profile_id: primary_profile_id,
            display_name: primary_display_name,
            midi_in_port: None,
            midi_out_port: None,
            sysex_device_id: primary_device_id,
            packet_delay_ms: primary_default_delay,
            soft_thru: "auto".to_string(),
            tier2b_enabled: false,
            default_view_id: None,
            checklist_ack_json: "{}".to_string(),
            updated_at: now,
        });
        if let Some(in_arg) = &args.midi_in {
            prefs.midi_in_port = Some(
                midi.hardware_in_port()
                    .unwrap_or_else(|| in_arg.clone()),
            );
        }
        if let Some(out_arg) = &args.midi_out {
            prefs.midi_out_port = Some(
                midi.hardware_out_port()
                    .unwrap_or_else(|| out_arg.clone()),
            );
        }
        prefs.updated_at = now;
        if let Err(err) = db.upsert_instrument_prefs(&prefs) {
            eprintln!("[patchscreen] warning: failed to save MIDI port prefs: {err}");
        }
    }

    let ip: IpAddr = args
        .host
        .parse()
        .map_err(|e| format!("invalid --host '{}': {e}", args.host))?;

    let mut extra_hosts = args.lan_hosts.clone();
    extra_hosts.push(args.host.clone());
    // HUB-02: only allowlist `patchscreen.local` when binding non-loopback with mDNS enabled
    // (or when explicitly passed via `--lan-host`).
    if !ip.is_loopback() && !args.no_mdns {
        extra_hosts.push("patchscreen.local".to_string());
    }
    let allowlist = HostAllowlist::new(args.port, extra_hosts);

    let state = HubState::new(
        "studio-hub-01",
        token.clone(),
        allowlist,
        args.ui_dir.clone(),
        db,
        midi.clone(),
        loaded_profiles,
    );

    let bind_addr = SocketAddr::new(ip, args.port);
    let (listener, local_addr, state) =
        bind_and_prepare(bind_addr, state).await.map_err(|e| e.to_string())?;
    if !local_addr.ip().is_loopback() {
        eprintln!(
            "[patchscreen] WARNING: listening on non-loopback address {local_addr} over plaintext HTTP/WS; use only on a trusted local studio network."
        );
    }

    let _mdns = if args.no_mdns || local_addr.ip().is_loopback() {
        MdnsAdvertiser::disabled()
    } else {
        MdnsAdvertiser::start(
            "studio-hub-01",
            "patchscreen.local",
            local_addr.ip(),
            local_addr.port(),
        )
    };

    let (shutdown_tx, mut rx_shutdown) = tokio::sync::watch::channel(false);
    let mut tx_shutdown = shutdown_tx.subscribe();
    let ctrl_shutdown = Arc::new(AtomicBool::new(false));

    // Spawn live MIDI RX -> PriorityMux / ShadowState + WS broadcast task.
    let rx_state = state.clone();
    let midi_rx_handle = tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = rx_shutdown.changed() => break,
                maybe_ev = midi_rx.recv() => {
                    let Some(ev) = maybe_ev else { break; };
                    match ev {
                        MidiRxEvent::HardwareDin { bytes, ts_ms } => {
                            rx_state.handle_raw_din_in(&bytes, ts_ms);
                        }
                        MidiRxEvent::DawVirtualIn { bytes, ts_ms } => {
                            rx_state.handle_daw_virtual_in(&bytes, ts_ms);
                        }
                    }
                }
            }
        }
    });

    // Periodic MUX pump (flushes paced Q2/Q3 packets while running).
    let tx_state = state.clone();
    let mux_tick_handle = tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_millis(2));
        loop {
            tokio::select! {
                _ = tx_shutdown.changed() => break,
                _ = tick.tick() => {
                    tx_state.flush_mux_tx(now_epoch_ms());
                }
            }
        }
    });

    // Dedicated physical USB-MIDI ControllerPort RX -> ControllerRouter + WS Learn bridge.
    let ctrl_rx = state.port_pool.subscribe_controller_rx();
    let ctrl_state = state.clone();
    let ctrl_shutdown_flag = Arc::clone(&ctrl_shutdown);
    let ctrl_thread = std::thread::Builder::new()
        .name("patchscreen-ctrl-bridge".into())
        .spawn(move || {
            while !ctrl_shutdown_flag.load(Ordering::Acquire) {
                match ctrl_rx.recv_timeout(Duration::from_millis(50)) {
                    Ok((controller_id, bytes, ts_ms)) => {
                        let _ =
                            ctrl_state.handle_controller_midi(&controller_id, None, &bytes, ts_ms);
                    }
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        })
        .ok();

    let app = build_router(state);
    let display_host = local_addr.ip().to_string();
    let pair_inst_url = format_pairing_url(&display_host, local_addr.port(), &primary_inst_id, &token);
    let pair_follow_url = format_pairing_url(&display_host, local_addr.port(), "follow", &token);
    let midi_summary = if midi.is_mock_mode() {
        "mock (no physical DIN interface detected)".to_string()
    } else {
        format!(
            "in={} | out={}",
            midi.hardware_in_port().as_deref().unwrap_or("(none)"),
            midi.hardware_out_port().as_deref().unwrap_or("(none)")
        )
    };
    eprintln!(
        "[patchscreen] listening on http://{local_addr} | midi virtual: {} | hw: {midi_summary}",
        midi.virtual_port_name
    );
    // The pairing URLs carry the long-lived Hub token. Print them only to an interactive
    // terminal: when stderr is a file or pipe (e.g. the macOS launcher's hub.log) they would be
    // persisted, and logs get attached to bug reports.
    if std::io::stderr().is_terminal() {
        eprintln!("[patchscreen] pair {}: {pair_inst_url}", primary_inst_id);
        eprintln!("[patchscreen] pair follow: {pair_follow_url}");
    } else {
        eprintln!(
            "[patchscreen] pairing URLs withheld from this log (they contain the Hub token); run `patchscreen token --url` to print one"
        );
    }
    eprintln!(
        "[patchscreen] daw bridge: auto-reads {} (zero config in Logic Pro / Reason)",
        token_path.display()
    );

    if args.open {
        if !is_safe_opener_url(&pair_inst_url) {
            eprintln!("[patchscreen] warning: refused to launch browser for malformed URL");
        } else {
            #[cfg(target_os = "macos")]
            {
                let opener = "/usr/bin/open";
                if let Err(err) = std::process::Command::new(opener)
                    .arg(&pair_inst_url)
                    .spawn()
                {
                    eprintln!("[patchscreen] warning: failed to launch browser via {opener}: {err}");
                }
            }
            #[cfg(all(unix, not(target_os = "macos")))]
            {
                let opener = if Path::new("/usr/bin/xdg-open").is_file() {
                    "/usr/bin/xdg-open"
                } else {
                    "xdg-open"
                };
                if let Err(err) = std::process::Command::new(opener)
                    .arg(&pair_inst_url)
                    .spawn()
                {
                    eprintln!("[patchscreen] warning: failed to launch browser via {opener}: {err}");
                }
            }
            #[cfg(not(unix))]
            {
                eprintln!(
                    "[patchscreen] warning: --open is not supported on this platform; open the pairing URL manually"
                );
            }
        }
    }

    let hardened_listener = HardenedTcpListener::new(listener);
    let serve_res = axum::serve(hardened_listener, app)
        .with_graceful_shutdown(wait_for_shutdown_signal())
        .await
        .map_err(|e| e.to_string());

    // HUB-20: cleanly terminate all 3 background workers so `Arc<HubState>` drops without leaking.
    ctrl_shutdown.store(true, Ordering::Release);
    let _ = shutdown_tx.send(true);
    let _ = midi_rx_handle.await;
    let _ = mux_tick_handle.await;
    if let Some(handle) = ctrl_thread {
        let _ = handle.join();
    }

    serve_res?;
    Ok(())
}

fn prepare_private_db_path(db_path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        match std::fs::symlink_metadata(db_path) {
            Ok(meta) => {
                if meta.file_type().is_symlink() || !meta.file_type().is_file() {
                    return Err(format!(
                        "refusing symlink or non-regular database file at {}",
                        db_path.display()
                    ));
                }
                let _ = std::fs::set_permissions(db_path, std::fs::Permissions::from_mode(0o600));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let file = std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .mode(0o600)
                    .open(db_path)
                    .map_err(|err| format!("failed to pre-create {}: {err}", db_path.display()))?;
                let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
            }
            Err(err) => {
                return Err(format!("failed to inspect {}: {err}", db_path.display()));
            }
        }
    }
    #[cfg(not(unix))]
    let _ = db_path;
    Ok(())
}

fn tighten_private_db_files(db_path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let base = db_path.as_os_str().to_os_string();
        for suffix in ["", "-wal", "-shm"] {
            let mut candidate = base.clone();
            candidate.push(suffix);
            let p = PathBuf::from(candidate);
            if let Ok(meta) = std::fs::symlink_metadata(&p)
                && meta.file_type().is_file()
            {
                let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600));
            }
        }
    }
    #[cfg(not(unix))]
    let _ = db_path;
}

async fn wait_for_shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        match signal(SignalKind::terminate()) {
            Ok(mut sigterm) => {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {}
                    _ = sigterm.recv() => {}
                }
            }
            Err(_) => {
                let _ = tokio::signal::ctrl_c().await;
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_validates_inst_id_and_pairing_host_and_sanitizes_url() {
        assert!(validate_inst_id("xl7").is_ok());
        assert!(validate_inst_id("synth_01-a").is_ok());
        assert!(validate_inst_id("").is_err());
        assert!(validate_inst_id("xl7?evil=1").is_err());
        assert!(validate_inst_id("xl7#frag").is_err());
        assert!(validate_inst_id("../etc").is_err());
        assert!(validate_inst_id("xl7 bad").is_err());
        assert!(validate_inst_id(&"a".repeat(65)).is_err());

        assert!(validate_pairing_host("127.0.0.1").is_ok());
        assert!(validate_pairing_host("[::1]").is_ok());
        assert!(validate_pairing_host("192.168.1.42").is_ok());
        assert!(validate_pairing_host("127.0.0.1@evil.example").is_err());
        assert!(validate_pairing_host("evil.example/path").is_err());
        assert!(validate_pairing_host("127.0.0.1\r\nX-Injected: 1").is_err());
        assert!(validate_pairing_host("host?q=1").is_err());
        assert!(validate_pairing_host("host#frag").is_err());

        // `verify_hub_listener` must refuse malformed hosts before touching sockets.
        assert!(verify_hub_listener("127.0.0.1\r\nEvil: 1", 48100, "tok", Duration::from_millis(50)).is_err());
        assert!(verify_hub_listener("127.0.0.1@evil", 48100, "tok", Duration::from_millis(50)).is_err());

        // `format_pairing_url` sanitizes any injected delimiters if called directly.
        let sanitized = format_pairing_url("127.0.0.1@evil", 48100, "xl7?x=1#y", "abc123");
        assert!(!sanitized.contains('@'));
        assert!(!sanitized.contains('?'));
        assert!(is_safe_opener_url(&sanitized));
    }

    #[cfg(unix)]
    #[test]
    fn private_db_and_state_dir_enforce_owner_only_permissions() {
        use std::os::unix::fs::{PermissionsExt, symlink};

        let root = std::env::temp_dir().join(format!(
            "patchscreen-cli-perms-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let state_dir = root.join(".patchscreen");
        ensure_private_state_dir(&state_dir).expect("create private .patchscreen");
        let dir_mode = std::fs::metadata(&state_dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);

        let db_path = state_dir.join("patchscreen.db");
        prepare_private_db_path(&db_path).expect("pre-create private db");
        let db_mode = std::fs::metadata(&db_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(db_mode, 0o600);

        // Symlink DB path must be refused.
        let link_db = state_dir.join("link.db");
        symlink(&db_path, &link_db).unwrap();
        assert!(prepare_private_db_path(&link_db).is_err());

        let _ = std::fs::remove_dir_all(&root);
    }
}
