//! PatchScreen Hub daemon library (`M1A.3`).
//!
//! Exports:
//! - [`auth`]: Token file management (`0600`), constant-time equality, `Host`/`Origin` allowlists,
//!   query-token rejection, and security response headers.
//! - [`midi_io`]: `midir` v0.11.2 physical DIN + `"PatchScreen XL-7"` virtual port pair with
//!   mock-DIN fallback and mandatory E-MU SysEx stripping on Virtual MIDI Out.
//! - [`mdns`]: `mdns-sd` `_patchscreen._tcp.local.` (`v=0.1`) advertisement.
//! - [`server`]: `axum` HTTP + WebSocket `:48100` broker, static UI hosting, and REST endpoints.
//! - [`cli`]: `clap` CLI definition and subcommand runners (`hub`, `profile test`, `token`, `dump`).

pub mod auth;
pub mod cli;
pub mod mdns;
pub mod midi_io;
pub mod server;
