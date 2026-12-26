#!/usr/bin/env bash
# PatchScreen — Zero-Electron macOS Application Bundle Builder (`PatchScreen.app`)
#
# Assembles a self-contained, double-clickable macOS application bundle:
#   PatchScreen.app/
#     Contents/
#       Info.plist                 (LSMinimumSystemVersion = 10.15)
#       PkgInfo                    (APPL????)
#       MacOS/
#         PatchScreen              (Native/Universal 2 Mach-O launcher starting Hub & opening :48100)
#         patchscreen                 (Native/Universal 2 patchscreen Hub daemon & CLI binary)
#       Resources/
#         ui/                      (Safari-12 ES2017 web faceplate runtime)
#         profiles/                (Clean-room .synth.yaml profiles, CSVs & overlays)
#         panels/                  (Declarative .panel.yaml hardware faceplates)
#         controllers/             (Declarative .controller.yaml & .map.yaml templates)
#
# Modes:
#   ./scripts/build-macos-app.sh --check      # Validate toolchain & repo assets (exit 0)
#   ./scripts/build-macos-app.sh --native     # Build host-architecture PatchScreen.app
#   ./scripts/build-macos-app.sh --universal  # Build Universal 2 (arm64 + x86_64) PatchScreen.app
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"
PROFILE="${PATCHSCREEN_APP_PROFILE:-release}"
TARGET_DIR="${PATCHSCREEN_APP_TARGET_DIR:-${REPO_ROOT}/target/macos-app-build}"
OUT_DIR="${PATCHSCREEN_APP_OUT_DIR:-${REPO_ROOT}/target/macos-app}"
APP_DIR="${OUT_DIR}/PatchScreen.app"
APP_VERSION="${PATCHSCREEN_APP_VERSION:-0.1.0}"

MODE="native"
for arg in "$@"; do
  case "${arg}" in
    --check)
      MODE="check"
      ;;
    --native)
      MODE="native"
      ;;
    --universal)
      MODE="universal"
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/build-macos-app.sh [--check | --native | --universal]

Options:
  --check      Validate rustc, cargo, clang, lipo, otool, codesign, plutil & repo resource dirs
  --native     Assemble native host-architecture PatchScreen.app in target/macos-app/ (default)
  --universal  Assemble Universal 2 (aarch64 + x86_64) PatchScreen.app in target/macos-app/
EOF
      exit 0
      ;;
    *)
      echo "[build-macos-app] ERROR: unknown argument '${arg}' (try --help)" >&2
      exit 2
      ;;
  esac
done

resolve_tool() {
  local name="$1"
  local fallback="${2:-}"
  if command -v "${name}" >/dev/null 2>&1; then
    command -v "${name}"
    return 0
  fi
  if [[ -n "${fallback}" && -x "${fallback}" ]]; then
    echo "${fallback}"
    return 0
  fi
  echo "[build-macos-app] ERROR: required tool '${name}' not found on PATH" >&2
  exit 1
}

CARGO_BIN="${CARGO:-$(resolve_tool cargo "${HOME}/.cargo/bin/cargo")}"
RUSTC_BIN="${RUSTC:-$(resolve_tool rustc "${HOME}/.cargo/bin/rustc")}"
CLANG_BIN="$(resolve_tool clang)"
LIPO_BIN="$(resolve_tool lipo)"
OTOOL_BIN="$(resolve_tool otool)"
CODESIGN_BIN="$(resolve_tool codesign)"
PLUTIL_BIN="$(resolve_tool plutil)"

for req_dir in "${REPO_ROOT}/ui/shell" "${REPO_ROOT}/profiles" "${REPO_ROOT}/panels"; do
  if [[ ! -d "${req_dir}" ]]; then
    echo "[build-macos-app] ERROR: required resource directory missing: ${req_dir}" >&2
    exit 1
  fi
done

HOST_TRIPLE="$("${RUSTC_BIN}" -vV | awk '/^host:/ { print $2 }')"

echo "MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}"
echo "[build-macos-app] Toolchain & asset check:"
echo "  rustc    : ${RUSTC_BIN} ($("${RUSTC_BIN}" --version))"
echo "  cargo    : ${CARGO_BIN}"
echo "  clang    : ${CLANG_BIN}"
echo "  lipo     : ${LIPO_BIN}"
echo "  otool    : ${OTOOL_BIN}"
echo "  codesign : ${CODESIGN_BIN}"
echo "  plutil   : ${PLUTIL_BIN}"
echo "  host     : ${HOST_TRIPLE}"
echo "  app_out  : ${APP_DIR}"

if [[ "${MODE}" == "check" ]]; then
  echo "[build-macos-app] Check OK."
  exit 0
fi

cargo_profile_flag() {
  if [[ "${PROFILE}" == "debug" ]]; then
    echo ""
  else
    echo "--${PROFILE}"
  fi
}

PROFILE_DIR="${PROFILE}"
PROFILE_FLAG="$(cargo_profile_flag)"

build_hub_slice() {
  local triple="$1"
  echo "[build-macos-app] Compiling patchscreen-hub for ${triple} (MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}) ..."
  if [[ -n "${PROFILE_FLAG}" ]]; then
    "${CARGO_BIN}" build -p patchscreen-hub "${PROFILE_FLAG}" --target "${triple}" --target-dir "${TARGET_DIR}"
  else
    "${CARGO_BIN}" build -p patchscreen-hub --target "${triple}" --target-dir "${TARGET_DIR}"
  fi
}

mkdir -p "${TARGET_DIR}" "${OUT_DIR}"
rm -rf "${APP_DIR}"
mkdir -p "${APP_DIR}/Contents/MacOS" \
         "${APP_DIR}/Contents/Resources/ui" \
         "${APP_DIR}/Contents/Resources/profiles" \
         "${APP_DIR}/Contents/Resources/panels" \
         "${APP_DIR}/Contents/Resources/controllers"

LAUNCHER_SRC="${TARGET_DIR}/patchscreen_launcher.m"
cat > "${LAUNCHER_SRC}" <<'LAUNCHER_M'
#import <Cocoa/Cocoa.h>
#include <arpa/inet.h>
#include <dispatch/dispatch.h>
#include <errno.h>
#include <fcntl.h>
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <netinet/in.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

static volatile sig_atomic_t g_child_pid = 0;
static volatile sig_atomic_t g_stop_requested = 0;
static char g_patchscreen_bin[PATH_MAX];

static int hub_port_is_listening(unsigned short port) {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) {
        return 0;
    }
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int ok = (connect(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0);
    close(fd);
    return ok;
}

static void redirect_logs_if_gui_launch(void) {
    if (isatty(STDERR_FILENO)) {
        return;
    }
    const char *home = getenv("HOME");
    if (!home || !home[0]) {
        return;
    }
    char log_dir[PATH_MAX];
    char log_file[PATH_MAX];
    snprintf(log_dir, sizeof(log_dir), "%s/Library/Logs/PatchScreen", home);
    mkdir(log_dir, 0700);
    snprintf(log_file, sizeof(log_file), "%s/hub.log", log_dir);
    int fd = open(log_file, O_CREAT | O_WRONLY | O_APPEND, 0600);
    if (fd >= 0) {
        dup2(fd, STDOUT_FILENO);
        dup2(fd, STDERR_FILENO);
        if (fd > STDERR_FILENO) {
            close(fd);
        }
    }
}

/* Spawns `patchscreen token --url --port 48100` directly via posix_spawn (ZERO /bin/sh). */
static int capture_pairing_url(const char *patchscreen_bin, char *out_url, size_t out_cap) {
    if (!out_url || out_cap == 0) {
        return 0;
    }
    out_url[0] = '\0';

    int pipefd[2];
    if (pipe(pipefd) != 0) {
        return 0;
    }

    posix_spawn_file_actions_t actions;
    if (posix_spawn_file_actions_init(&actions) != 0) {
        close(pipefd[0]);
        close(pipefd[1]);
        return 0;
    }
    posix_spawn_file_actions_addclose(&actions, pipefd[0]);
    posix_spawn_file_actions_adddup2(&actions, pipefd[1], STDOUT_FILENO);
    posix_spawn_file_actions_addclose(&actions, pipefd[1]);

    char *tok_argv[] = {
        (char *)patchscreen_bin,
        "token",
        "--url",
        "--port",
        "48100",
        NULL
    };

    pid_t pid = 0;
    int rc = posix_spawn(&pid, patchscreen_bin, &actions, NULL, tok_argv, environ);
    posix_spawn_file_actions_destroy(&actions);
    close(pipefd[1]);

    if (rc != 0) {
        close(pipefd[0]);
        return 0;
    }

    size_t total = 0;
    while (total + 1 < out_cap) {
        ssize_t n = read(pipefd[0], out_url + total, out_cap - 1 - total);
        if (n > 0) {
            total += (size_t)n;
        } else if (n == 0) {
            break;
        } else if (errno != EINTR) {
            break;
        }
    }
    out_url[total] = '\0';
    close(pipefd[0]);

    int status = 0;
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}

    while (total > 0 && (out_url[total - 1] == '\n' || out_url[total - 1] == '\r')) {
        out_url[--total] = '\0';
    }
    return (total > 0 && WIFEXITED(status) && WEXITSTATUS(status) == 0);
}

/* Spawns `/usr/bin/open <url>` directly via posix_spawn (ZERO /bin/sh). */
static void open_browser_url(const char *url) {
    if (!url || !url[0]) {
        return;
    }
    char *open_argv[] = {
        "/usr/bin/open",
        (char *)url,
        NULL
    };
    pid_t pid = 0;
    if (posix_spawn(&pid, "/usr/bin/open", NULL, NULL, open_argv, environ) == 0) {
        int status = 0;
        while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
    }
}

static void open_authenticated_hub_in_browser(const char *patchscreen_bin) {
    char url[1024];
    if (capture_pairing_url(patchscreen_bin, url, sizeof(url))) {
        open_browser_url(url);
    } else {
        open_browser_url("http://127.0.0.1:48100/shell/");
    }
}

/* Gracefully stops the supervised `patchscreen hub` child via SIGINT -> SIGTERM -> SIGKILL. */
static void terminate_hub_child(void) {
    pid_t pid = (pid_t)g_child_pid;
    if (pid <= 0) {
        return;
    }
    g_child_pid = 0;

    int status = 0;
    pid_t r = waitpid(pid, &status, WNOHANG);
    if (r == pid || (r < 0 && errno == ECHILD)) {
        return;
    }

    /* Send SIGINT first so tokio::signal::ctrl_c() performs graceful Axum/mDNS/SQLite shutdown. */
    kill(pid, SIGINT);
    for (int i = 0; i < 60; ++i) {
        usleep(25000);
        r = waitpid(pid, &status, WNOHANG);
        if (r == pid || (r < 0 && errno == ECHILD)) {
            return;
        }
    }

    kill(pid, SIGTERM);
    for (int i = 0; i < 20; ++i) {
        usleep(25000);
        r = waitpid(pid, &status, WNOHANG);
        if (r == pid || (r < 0 && errno == ECHILD)) {
            return;
        }
    }

    kill(pid, SIGKILL);
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
}

static void tty_signal_handler(int sig) {
    (void)sig;
    g_stop_requested = 1;
    pid_t pid = (pid_t)g_child_pid;
    if (pid > 0) {
        kill(pid, SIGINT);
    }
}

@interface PatchScreenAppDelegate : NSObject <NSApplicationDelegate>
@end

@implementation PatchScreenAppDelegate

- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    (void)sender;
    (void)flag;
    open_authenticated_hub_in_browser(g_patchscreen_bin);
    return NO;
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender {
    (void)sender;
    terminate_hub_child();
    return NSTerminateNow;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    (void)notification;
    terminate_hub_child();
}

@end

int main(int argc, char **argv) {
    char exe_buf[PATH_MAX];
    uint32_t exe_size = (uint32_t)sizeof(exe_buf);
    if (_NSGetExecutablePath(exe_buf, &exe_size) != 0) {
        fprintf(stderr, "[PatchScreen] failed to resolve executable path\n");
        return 1;
    }

    char resolved_exe[PATH_MAX];
    if (!realpath(exe_buf, resolved_exe)) {
        strncpy(resolved_exe, exe_buf, sizeof(resolved_exe) - 1);
        resolved_exe[sizeof(resolved_exe) - 1] = '\0';
    }

    char dir_copy[PATH_MAX];
    strncpy(dir_copy, resolved_exe, sizeof(dir_copy) - 1);
    dir_copy[sizeof(dir_copy) - 1] = '\0';
    char *macos_dir = dirname(dir_copy);

    char resources_dir[PATH_MAX];
    char ui_dir[PATH_MAX];
    char profiles_dir[PATH_MAX];
    snprintf(g_patchscreen_bin, sizeof(g_patchscreen_bin), "%s/patchscreen", macos_dir);
    snprintf(resources_dir, sizeof(resources_dir), "%s/../Resources", macos_dir);
    snprintf(ui_dir, sizeof(ui_dir), "%s/ui", resources_dir);
    snprintf(profiles_dir, sizeof(profiles_dir), "%s/profiles", resources_dir);

    /* Ignore macOS LaunchServices legacy `-psn_*` argument; forward genuine CLI subcommands. */
    int has_cli_args = (argc > 1 && !(argc == 2 && strncmp(argv[1], "-psn_", 5) == 0));
    if (has_cli_args) {
        char cwd_buf[PATH_MAX];
        if (getcwd(cwd_buf, sizeof(cwd_buf)) && strcmp(cwd_buf, "/") == 0) {
            (void)chdir(resources_dir);
        }
        argv[0] = g_patchscreen_bin;
        execv(g_patchscreen_bin, argv);
        perror("[PatchScreen] execv patchscreen failed");
        return 1;
    }

    redirect_logs_if_gui_launch();
    (void)chdir(resources_dir);

    /* If Hub is already listening on 127.0.0.1:48100, open the authenticated pairing URL and exit. */
    if (hub_port_is_listening(48100)) {
        open_authenticated_hub_in_browser(g_patchscreen_bin);
        return 0;
    }

    char *hub_argv[] = {
        g_patchscreen_bin,
        "hub",
        "--port",
        "48100",
        "--ui-dir",
        ui_dir,
        "--profiles-dir",
        profiles_dir,
        "--open",
        NULL
    };

    pid_t child = 0;
    int spawn_rc = posix_spawn(&child, g_patchscreen_bin, NULL, NULL, hub_argv, environ);
    if (spawn_rc != 0) {
        fprintf(stderr, "[PatchScreen] posix_spawn patchscreen hub failed: %s\n", strerror(spawn_rc));
        return 1;
    }
    g_child_pid = child;

    const char *no_gui = getenv("PATCHSCREEN_LAUNCHER_NO_GUI");
    if (isatty(STDERR_FILENO) || (no_gui && no_gui[0] == '1')) {
        struct sigaction sa;
        memset(&sa, 0, sizeof(sa));
        sa.sa_handler = tty_signal_handler;
        sigemptyset(&sa.sa_mask);
        sigaction(SIGINT, &sa, NULL);
        sigaction(SIGTERM, &sa, NULL);

        int status = 0;
        while (waitpid(child, &status, 0) < 0) {
            if (errno == EINTR) {
                if (g_stop_requested) {
                    terminate_hub_child();
                    return 0;
                }
                continue;
            }
            break;
        }
        g_child_pid = 0;
        return WIFEXITED(status) ? WEXITSTATUS(status) : 0;
    }

    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        PatchScreenAppDelegate *delegate = [[PatchScreenAppDelegate alloc] init];
        [app setDelegate:delegate];

        signal(SIGINT, SIG_IGN);
        signal(SIGTERM, SIG_IGN);
        dispatch_queue_t main_q = dispatch_get_main_queue();

        dispatch_source_t sigint_src =
            dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGINT, 0, main_q);
        dispatch_source_set_event_handler(sigint_src, ^{
            terminate_hub_child();
            [app terminate:nil];
        });
        dispatch_resume(sigint_src);

        dispatch_source_t sigterm_src =
            dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGTERM, 0, main_q);
        dispatch_source_set_event_handler(sigterm_src, ^{
            terminate_hub_child();
            [app terminate:nil];
        });
        dispatch_resume(sigterm_src);

        dispatch_source_t proc_src = dispatch_source_create(
            DISPATCH_SOURCE_TYPE_PROC, (uintptr_t)child, DISPATCH_PROC_EXIT, main_q);
        if (proc_src) {
            dispatch_source_set_event_handler(proc_src, ^{
                int st = 0;
                (void)waitpid(child, &st, WNOHANG);
                g_child_pid = 0;
                [app terminate:nil];
            });
            dispatch_resume(proc_src);
        }

        [app run];
    }
    terminate_hub_child();
    return 0;
}
LAUNCHER_M

BUNDLED_HUB="${APP_DIR}/Contents/MacOS/patchscreen"
BUNDLED_LAUNCHER="${APP_DIR}/Contents/MacOS/PatchScreen"

if [[ "${MODE}" == "native" ]]; then
  build_hub_slice "${HOST_TRIPLE}"
  cp "${TARGET_DIR}/${HOST_TRIPLE}/${PROFILE_DIR}/patchscreen" "${BUNDLED_HUB}"
  "${CLANG_BIN}" -O2 -Wall -Wextra -fobjc-arc \
    "-mmacosx-version-min=${MACOSX_DEPLOYMENT_TARGET}" \
    -framework Cocoa \
    "${LAUNCHER_SRC}" -o "${BUNDLED_LAUNCHER}"
else
  if command -v rustup >/dev/null 2>&1; then
    INSTALLED_TARGETS="$(rustup target list --installed || true)"
    for req_target in aarch64-apple-darwin x86_64-apple-darwin; do
      if ! printf '%s\n' "${INSTALLED_TARGETS}" | grep -qx "${req_target}"; then
        echo "[build-macos-app] ERROR: missing Rust target '${req_target}'." >&2
        echo "  Run: rustup target add aarch64-apple-darwin x86_64-apple-darwin" >&2
        exit 1
      fi
    done
  fi

  build_hub_slice "aarch64-apple-darwin"
  build_hub_slice "x86_64-apple-darwin"

  "${LIPO_BIN}" -create \
    "${TARGET_DIR}/aarch64-apple-darwin/${PROFILE_DIR}/patchscreen" \
    "${TARGET_DIR}/x86_64-apple-darwin/${PROFILE_DIR}/patchscreen" \
    -output "${BUNDLED_HUB}"

  "${CLANG_BIN}" -O2 -Wall -Wextra -fobjc-arc \
    -arch arm64 -arch x86_64 \
    "-mmacosx-version-min=${MACOSX_DEPLOYMENT_TARGET}" \
    -framework Cocoa \
    "${LAUNCHER_SRC}" -o "${BUNDLED_LAUNCHER}"
fi

chmod +x "${BUNDLED_HUB}" "${BUNDLED_LAUNCHER}"

# ---------------------------------------------------------------------------
# Bundle clean-room static UI, profiles, panels, and controller templates
# ---------------------------------------------------------------------------
for ui_sub in shell components stages showcase; do
  if [[ -d "${REPO_ROOT}/ui/${ui_sub}" ]]; then
    cp -R "${REPO_ROOT}/ui/${ui_sub}" "${APP_DIR}/Contents/Resources/ui/${ui_sub}"
  fi
done

cp -R "${REPO_ROOT}/profiles/." "${APP_DIR}/Contents/Resources/profiles/"
cp -R "${REPO_ROOT}/panels/." "${APP_DIR}/Contents/Resources/panels/"
if [[ -d "${REPO_ROOT}/controllers" ]]; then
  cp -R "${REPO_ROOT}/controllers/." "${APP_DIR}/Contents/Resources/controllers/"
fi

# ---------------------------------------------------------------------------
# Write Contents/Info.plist & PkgInfo
# ---------------------------------------------------------------------------
cat > "${APP_DIR}/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleDisplayName</key>
    <string>PatchScreen</string>
    <key>CFBundleExecutable</key>
    <string>PatchScreen</string>
    <key>CFBundleIdentifier</key>
    <string>com.patchscreen.app</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>PatchScreen</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>${APP_VERSION}</string>
    <key>CFBundleVersion</key>
    <string>${APP_VERSION}</string>
    <key>CFBundleSupportedPlatforms</key>
    <array>
      <string>MacOSX</string>
    </array>
    <key>LSMinimumSystemVersion</key>
    <string>${MACOSX_DEPLOYMENT_TARGET}</string>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSHumanReadableCopyright</key>
    <string>PatchScreen Contributors (MIT OR Apache-2.0)</string>
  </dict>
</plist>
PLIST
printf "APPL????" > "${APP_DIR}/Contents/PkgInfo"

"${PLUTIL_BIN}" -lint "${APP_DIR}/Contents/Info.plist"

# ---------------------------------------------------------------------------
# Verify Mach-O slices, deployment target load commands, and ad-hoc signature
# ---------------------------------------------------------------------------
for mach_bin in "${BUNDLED_LAUNCHER}" "${BUNDLED_HUB}"; do
  INFO_OUT="$("${LIPO_BIN}" -info "${mach_bin}")"
  echo "[build-macos-app] lipo -info: ${INFO_OUT}"
  if [[ "${MODE}" == "universal" ]]; then
    if [[ "${INFO_OUT}" != *"x86_64"* || "${INFO_OUT}" != *"arm64"* ]]; then
      echo "[build-macos-app] ERROR: expected both x86_64 and arm64 slices in ${mach_bin}" >&2
      exit 1
    fi
  fi
  LOAD_CMDS="$("${OTOOL_BIN}" -l "${mach_bin}")"
  if ! printf '%s\n' "${LOAD_CMDS}" | grep -qE "LC_BUILD_VERSION|LC_VERSION_MIN_MACOSX"; then
    echo "[build-macos-app] ERROR: missing macOS deployment version load command in ${mach_bin}" >&2
    exit 1
  fi
done

echo "[build-macos-app] Ad-hoc signing ${APP_DIR} ..."
"${CODESIGN_BIN}" --force -s - "${BUNDLED_HUB}"
"${CODESIGN_BIN}" --force --deep -s - "${APP_DIR}"
"${CODESIGN_BIN}" --verify --deep --strict "${APP_DIR}"

echo "[build-macos-app] Success! Assembled ${APP_DIR}"
ls -la "${APP_DIR}/Contents/MacOS" "${APP_DIR}/Contents/Resources"
