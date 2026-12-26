//! Unified `patchscreen` binary entrypoint (`hub`, `profile test`, `token`, `dump`).

use clap::Parser;
use patchscreen_hub::cli::{
    Cli, Commands, ControllerCommands, OverlayCommands, PanelCommands, ProfileCommands,
    run_controller_test_cmd, run_dump_cmd, run_hub_cmd, run_midi_cmd, run_overlay_test_cmd,
    run_panel_test_cmd, run_profile_sim_cmd, run_profile_test_cmd, run_token_cmd,
};

#[tokio::main]
async fn main() {
    let cli = Cli::parse();
    let res = match cli.command {
        Commands::Hub(args) => run_hub_cmd(args).await,
        Commands::Profile {
            action: ProfileCommands::Test { path, all },
        } => run_profile_test_cmd(path.as_deref(), all),
        Commands::Profile {
            action: ProfileCommands::Sim { path, all },
        } => run_profile_sim_cmd(path.as_deref(), all),
        Commands::Panel {
            action:
                PanelCommands::Test {
                    path,
                    profile,
                    all,
                    markdown_summary,
                },
        } => run_panel_test_cmd(path.as_deref(), profile.as_deref(), all, markdown_summary),
        Commands::Controller {
            action:
                ControllerCommands::Test {
                    path,
                    controller,
                    profile,
                    all,
                },
        } => run_controller_test_cmd(
            path.as_deref(),
            controller.as_deref(),
            profile.as_deref(),
            all,
        ),
        Commands::Overlay {
            action: OverlayCommands::Test { path, all },
        } => run_overlay_test_cmd(path.as_deref(), all),
        Commands::Token(args) => run_token_cmd(args),
        Commands::Dump(args) => run_dump_cmd(args),
        Commands::Midi(args) => run_midi_cmd(args),
    };

    if let Err(err) = res {
        eprintln!("error: {err}");
        std::process::exit(1);
    }
}
