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
#         synthmod                 (Native/Universal 2 synthmod Hub daemon & CLI binary)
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
PROFILE="${SYNTHMOD_APP_PROFILE:-release}"
TARGET_DIR="${SYNTHMOD_APP_TARGET_DIR:-${REPO_ROOT}/target/macos-app-build}"
OUT_DIR="${SYNTHMOD_APP_OUT_DIR:-${REPO_ROOT}/target/macos-app}"
APP_DIR="${OUT_DIR}/PatchScreen.app"
APP_VERSION="${SYNTHMOD_APP_VERSION:-0.1.0}"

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
  echo "[build-macos-app] Compiling synthmod-hub for ${triple} (MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}) ..."
  if [[ -n "${PROFILE_FLAG}" ]]; then
    "${CARGO_BIN}" build -p synthmod-hub "${PROFILE_FLAG}" --target "${triple}" --target-dir "${TARGET_DIR}"
  else
    "${CARGO_BIN}" build -p synthmod-hub --target "${triple}" --target-dir "${TARGET_DIR}"
  fi
}

mkdir -p "${TARGET_DIR}" "${OUT_DIR}"
rm -rf "${APP_DIR}"
mkdir -p "${APP_DIR}/Contents/MacOS" \
         "${APP_DIR}/Contents/Resources/ui" \
         "${APP_DIR}/Contents/Resources/profiles" \
         "${APP_DIR}/Contents/Resources/panels" \
         "${APP_DIR}/Contents/Resources/controllers"

LAUNCHER_SRC="${TARGET_DIR}/patchscreen_launcher.c"
cat > "${LAUNCHER_SRC}" <<'LAUNCHER_C'
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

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

    char synthmod_bin[PATH_MAX];
    char ui_dir[PATH_MAX];
    char profiles_dir[PATH_MAX];
    snprintf(synthmod_bin, sizeof(synthmod_bin), "%s/synthmod", macos_dir);
    snprintf(ui_dir, sizeof(ui_dir), "%s/../Resources/ui", macos_dir);
    snprintf(profiles_dir, sizeof(profiles_dir), "%s/../Resources/profiles", macos_dir);

    redirect_logs_if_gui_launch();

    /* If CLI subcommands were explicitly passed, forward directly to bundled synthmod. */
    if (argc > 1) {
        argv[0] = synthmod_bin;
        execv(synthmod_bin, argv);
        perror("[PatchScreen] execv synthmod failed");
        return 1;
    }

    /* If Hub is already listening on 127.0.0.1:48100, open the authenticated pairing URL. */
    if (hub_port_is_listening(48100)) {
        FILE *fp = NULL;
        char cmd[PATH_MAX + 64];
        snprintf(cmd, sizeof(cmd), "\"%s\" token --url --port 48100", synthmod_bin);
        fp = popen(cmd, "r");
        if (fp) {
            char url[1024];
            if (fgets(url, sizeof(url), fp)) {
                size_t len = strlen(url);
                while (len > 0 && (url[len - 1] == '\n' || url[len - 1] == '\r')) {
                    url[--len] = '\0';
                }
                if (len > 0) {
                    execl("/usr/bin/open", "open", url, (char *)NULL);
                }
            }
            pclose(fp);
        }
        execl("/usr/bin/open", "open", "http://127.0.0.1:48100/shell/", (char *)NULL);
        return 0;
    }

    char *hub_argv[] = {
        synthmod_bin,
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
    execv(synthmod_bin, hub_argv);
    perror("[PatchScreen] failed to launch synthmod hub");
    return 1;
}
LAUNCHER_C

BUNDLED_HUB="${APP_DIR}/Contents/MacOS/synthmod"
BUNDLED_LAUNCHER="${APP_DIR}/Contents/MacOS/PatchScreen"

if [[ "${MODE}" == "native" ]]; then
  build_hub_slice "${HOST_TRIPLE}"
  cp "${TARGET_DIR}/${HOST_TRIPLE}/${PROFILE_DIR}/synthmod" "${BUNDLED_HUB}"
  "${CLANG_BIN}" -O2 -Wall -Wextra \
    "-mmacosx-version-min=${MACOSX_DEPLOYMENT_TARGET}" \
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
    "${TARGET_DIR}/aarch64-apple-darwin/${PROFILE_DIR}/synthmod" \
    "${TARGET_DIR}/x86_64-apple-darwin/${PROFILE_DIR}/synthmod" \
    -output "${BUNDLED_HUB}"

  "${CLANG_BIN}" -O2 -Wall -Wextra \
    -arch arm64 -arch x86_64 \
    "-mmacosx-version-min=${MACOSX_DEPLOYMENT_TARGET}" \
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
