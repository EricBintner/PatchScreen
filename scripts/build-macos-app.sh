#!/usr/bin/env bash
# PatchScreen — Zero-Electron macOS Application Bundle Builder (`PatchScreen.app`)
#
# Assembles a self-contained, double-clickable macOS application bundle:
#   PatchScreen.app/
#     Contents/
#       Info.plist                 (Rendered from packaging/macos/Info.plist.template)
#       PkgInfo                    (APPL????)
#       Frameworks/
#         Sparkle.framework/       (Pinned Sparkle 2.9.6 Universal 2, when enabled)
#       MacOS/
#         PatchScreen              (Native/Universal 2 Obj-C launcher + Sparkle + NSStatusItem)
#         patchscreen-hub          (Native/Universal 2 patchscreen Hub daemon & CLI binary)
#       Resources/
#         ui/                      (Safari-12 ES2017 web faceplate runtime)
#         profiles/                (Clean-room .synth.yaml profiles, CSVs & overlays)
#         panels/                  (Declarative .panel.yaml hardware faceplates)
#         controllers/             (Declarative .controller.yaml & .map.yaml templates)
#
# Modes:
#   ./scripts/build-macos-app.sh --check          # Validate toolchain & repo assets (exit 0)
#   ./scripts/build-macos-app.sh --native         # Build host-architecture PatchScreen.app
#   ./scripts/build-macos-app.sh --universal      # Build Universal 2 (arm64 + x86_64) PatchScreen.app
#   ./scripts/build-macos-app.sh --with-sparkle   # Fetch (if needed) & embed Sparkle 2.9.6
#   ./scripts/build-macos-app.sh --no-sparkle     # Build without Sparkle (offline dev builds)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"
PROFILE="${PATCHSCREEN_APP_PROFILE:-release}"
TARGET_DIR="${PATCHSCREEN_APP_TARGET_DIR:-${REPO_ROOT}/target/macos-app-build}"
OUT_DIR="${PATCHSCREEN_APP_OUT_DIR:-${REPO_ROOT}/target/macos-app}"
APP_DIR="${OUT_DIR}/PatchScreen.app"
DEFAULT_VERSION="$(awk -F'"' '/^version *= *"/ { print $2; exit }' "${REPO_ROOT}/Cargo.toml")"
APP_VERSION="${PATCHSCREEN_APP_VERSION:-${DEFAULT_VERSION:-0.1.0}}"
APP_BUILD="${PATCHSCREEN_APP_BUILD:-$(date +%Y%m%d%H%M)}"
SIGN_IDENTITY="${SIGN_IDENTITY:--}"

LAUNCHER_SRC="${REPO_ROOT}/packaging/macos/patchscreen_launcher.m"
PLIST_TEMPLATE="${REPO_ROOT}/packaging/macos/Info.plist.template"
ENTITLEMENTS="${REPO_ROOT}/packaging/macos/PatchScreen.entitlements"
ICON_SRC="${REPO_ROOT}/packaging/macos/AppIcon.icns"
FETCH_SPARKLE="${REPO_ROOT}/scripts/fetch-sparkle.sh"

SPARKLE_FEED_URL="${PATCHSCREEN_SPARKLE_FEED_URL:-https://ericbintner.github.io/PatchScreen/appcast.xml}"
SPARKLE_PUBLIC_KEY="${PATCHSCREEN_SPARKLE_PUBLIC_KEY:-}"
PREBUILT_HUB_BIN="${PATCHSCREEN_HUB_BIN:-}"

MODE="native"
SPARKLE_MODE="auto" # auto | on | off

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
    --with-sparkle)
      SPARKLE_MODE="on"
      ;;
    --no-sparkle)
      SPARKLE_MODE="off"
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/build-macos-app.sh [--check | --native | --universal] [--with-sparkle | --no-sparkle]

Options:
  --check         Validate tools, templates, and repo resource dirs
  --native        Assemble native host-architecture PatchScreen.app in target/macos-app/ (default)
  --universal     Assemble Universal 2 (aarch64 + x86_64) PatchScreen.app in target/macos-app/
  --with-sparkle  Ensure Sparkle 2.9.6 is fetched and embed Sparkle.framework (required)
  --no-sparkle    Disable Sparkle embedding for offline development builds

Environment:
  PATCHSCREEN_APP_VERSION        CFBundleShortVersionString (default: Cargo.toml version)
  PATCHSCREEN_APP_BUILD          CFBundleVersion (default: YYYYMMDDHHMM)
  PATCHSCREEN_SPARKLE_FEED_URL   SUFeedURL (default: https://ericbintner.github.io/PatchScreen/appcast.xml)
  PATCHSCREEN_SPARKLE_PUBLIC_KEY Optional override for SUPublicEDKey (default: value in Info.plist.template)
  PATCHSCREEN_HUB_BIN            Optional prebuilt patchscreen-hub binary to reuse (skips cargo build)
  SIGN_IDENTITY                  Signing identity (default: "-" for ad-hoc)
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
INSTALL_NAME_TOOL_BIN="$(resolve_tool install_name_tool)"
CODESIGN_BIN="$(resolve_tool codesign)"
PLUTIL_BIN="$(resolve_tool plutil)"

for req_file in "${LAUNCHER_SRC}" "${PLIST_TEMPLATE}" "${ENTITLEMENTS}" "${FETCH_SPARKLE}"; do
  if [[ ! -f "${req_file}" ]]; then
    echo "[build-macos-app] ERROR: required packaging file missing: ${req_file}" >&2
    exit 1
  fi
done

for req_dir in "${REPO_ROOT}/ui/shell" "${REPO_ROOT}/profiles" "${REPO_ROOT}/panels"; do
  if [[ ! -d "${req_dir}" ]]; then
    echo "[build-macos-app] ERROR: required resource directory missing: ${req_dir}" >&2
    exit 1
  fi
done

USE_SPARKLE=0
SPARKLE_DIR=""
if [[ "${SPARKLE_MODE}" == "on" ]]; then
  USE_SPARKLE=1
elif [[ "${SPARKLE_MODE}" == "auto" ]]; then
  if "${FETCH_SPARKLE}" --check >/dev/null 2>&1; then
    USE_SPARKLE=1
  fi
fi

HOST_TRIPLE="$("${RUSTC_BIN}" -vV | awk '/^host:/ { print $2 }')"

echo "MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}"
echo "[build-macos-app] Toolchain & asset check:"
echo "  rustc             : ${RUSTC_BIN} ($("${RUSTC_BIN}" --version))"
echo "  cargo             : ${CARGO_BIN}"
echo "  clang             : ${CLANG_BIN}"
echo "  lipo              : ${LIPO_BIN}"
echo "  otool             : ${OTOOL_BIN}"
echo "  install_name_tool : ${INSTALL_NAME_TOOL_BIN}"
echo "  codesign          : ${CODESIGN_BIN}"
echo "  plutil            : ${PLUTIL_BIN}"
echo "  host              : ${HOST_TRIPLE}"
echo "  version           : ${APP_VERSION} (${APP_BUILD})"
echo "  signing           : ${SIGN_IDENTITY}"
echo "  sparkle           : $([[ "${USE_SPARKLE}" -eq 1 ]] && echo "enabled (${SPARKLE_MODE})" || echo "disabled (${SPARKLE_MODE})")"
echo "  app_out           : ${APP_DIR}"

if [[ "${MODE}" == "check" ]]; then
  echo "[build-macos-app] Check OK."
  exit 0
fi

if [[ "${USE_SPARKLE}" -eq 1 ]]; then
  SPARKLE_DIR="$("${FETCH_SPARKLE}" --print-dir)"
  if [[ ! -d "${SPARKLE_DIR}/Sparkle.framework" ]]; then
    echo "[build-macos-app] ERROR: Sparkle.framework missing at ${SPARKLE_DIR}" >&2
    exit 1
  fi
  echo "[build-macos-app] Embedding Sparkle from ${SPARKLE_DIR}"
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
    "${CARGO_BIN}" build --locked -p patchscreen-hub "${PROFILE_FLAG}" --target "${triple}" --target-dir "${TARGET_DIR}"
  else
    "${CARGO_BIN}" build --locked -p patchscreen-hub --target "${triple}" --target-dir "${TARGET_DIR}"
  fi
}

mkdir -p "${TARGET_DIR}" "${OUT_DIR}"
rm -rf "${APP_DIR}"
mkdir -p "${APP_DIR}/Contents/MacOS" \
         "${APP_DIR}/Contents/Resources/ui" \
         "${APP_DIR}/Contents/Resources/profiles" \
         "${APP_DIR}/Contents/Resources/panels" \
         "${APP_DIR}/Contents/Resources/controllers"

BUNDLED_HUB="${APP_DIR}/Contents/MacOS/patchscreen-hub"
BUNDLED_LAUNCHER="${APP_DIR}/Contents/MacOS/PatchScreen"

CLANG_FLAGS=(
  -O2 -Wall -Wextra -fobjc-arc
  "-mmacosx-version-min=${MACOSX_DEPLOYMENT_TARGET}"
  -framework Cocoa
)
if [[ "${USE_SPARKLE}" -eq 1 ]]; then
  CLANG_FLAGS+=(
    -DPATCHSCREEN_USE_SPARKLE=1
    -F "${SPARKLE_DIR}"
    -framework Sparkle
    -Wl,-rpath,@executable_path/../Frameworks
  )
fi

if [[ -n "${PREBUILT_HUB_BIN}" ]]; then
  if [[ ! -f "${PREBUILT_HUB_BIN}" || ! -x "${PREBUILT_HUB_BIN}" ]]; then
    echo "[build-macos-app] ERROR: PATCHSCREEN_HUB_BIN is not an executable file: ${PREBUILT_HUB_BIN}" >&2
    exit 1
  fi
  echo "[build-macos-app] Reusing prebuilt patchscreen-hub: ${PREBUILT_HUB_BIN}"
  cp "${PREBUILT_HUB_BIN}" "${BUNDLED_HUB}"
  if [[ "${MODE}" == "native" ]]; then
    "${CLANG_BIN}" "${CLANG_FLAGS[@]}" "${LAUNCHER_SRC}" -o "${BUNDLED_LAUNCHER}"
  else
    "${CLANG_BIN}" -arch arm64 -arch x86_64 "${CLANG_FLAGS[@]}" "${LAUNCHER_SRC}" -o "${BUNDLED_LAUNCHER}"
  fi
elif [[ "${MODE}" == "native" ]]; then
  build_hub_slice "${HOST_TRIPLE}"
  cp "${TARGET_DIR}/${HOST_TRIPLE}/${PROFILE_DIR}/patchscreen" "${BUNDLED_HUB}"
  "${CLANG_BIN}" "${CLANG_FLAGS[@]}" "${LAUNCHER_SRC}" -o "${BUNDLED_LAUNCHER}"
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

  "${CLANG_BIN}" -arch arm64 -arch x86_64 "${CLANG_FLAGS[@]}" "${LAUNCHER_SRC}" -o "${BUNDLED_LAUNCHER}"
fi

chmod +x "${BUNDLED_HUB}" "${BUNDLED_LAUNCHER}"

# ---------------------------------------------------------------------------
# Embed Sparkle.framework & rewrite launcher load command
# ---------------------------------------------------------------------------
SPARKLE_VER_DIR=""
if [[ "${USE_SPARKLE}" -eq 1 ]]; then
  mkdir -p "${APP_DIR}/Contents/Frameworks"
  cp -R "${SPARKLE_DIR}/Sparkle.framework" "${APP_DIR}/Contents/Frameworks/"

  SPARKLE_BINARY="${APP_DIR}/Contents/Frameworks/Sparkle.framework/Versions/Current/Sparkle"
  if [[ ! -f "${SPARKLE_BINARY}" ]]; then
    SPARKLE_BINARY="$(find "${APP_DIR}/Contents/Frameworks/Sparkle.framework/Versions" -type f -name Sparkle -print -quit 2>/dev/null)"
  fi
  if [[ -z "${SPARKLE_BINARY}" || ! -f "${SPARKLE_BINARY}" ]]; then
    echo "[build-macos-app] ERROR: Sparkle binary not found inside bundled framework" >&2
    exit 1
  fi
  SPARKLE_VER_DIR="$(basename "$(dirname "${SPARKLE_BINARY}")")"

  # If Versions/Current is a symlink, resolve the real version directory name (e.g. "B").
  if [[ "${SPARKLE_VER_DIR}" == "Current" ]]; then
    REAL_SPARKLE_BIN="$(cd "$(dirname "${SPARKLE_BINARY}")" && pwd -P)/Sparkle"
    SPARKLE_VER_DIR="$(basename "$(dirname "${REAL_SPARKLE_BIN}")")"
  fi

  SPARKLE_DEP="$("${OTOOL_BIN}" -L "${BUNDLED_LAUNCHER}" | grep 'Sparkle.framework' | head -n 1 | awk '{print $1}')"
  if [[ -z "${SPARKLE_DEP}" ]]; then
    echo "[build-macos-app] ERROR: Sparkle.framework dependency not found in ${BUNDLED_LAUNCHER} load commands" >&2
    exit 1
  fi

  TARGET_SPARKLE_DEP="@executable_path/../Frameworks/Sparkle.framework/Versions/${SPARKLE_VER_DIR}/Sparkle"
  if [[ "${SPARKLE_DEP}" != "${TARGET_SPARKLE_DEP}" ]]; then
    "${INSTALL_NAME_TOOL_BIN}" -change "${SPARKLE_DEP}" "${TARGET_SPARKLE_DEP}" "${BUNDLED_LAUNCHER}"
  fi

  if ! "${OTOOL_BIN}" -L "${BUNDLED_LAUNCHER}" | grep -qF "${TARGET_SPARKLE_DEP}"; then
    echo "[build-macos-app] ERROR: launcher failed to resolve Sparkle load command to ${TARGET_SPARKLE_DEP}" >&2
    exit 1
  fi
  echo "[build-macos-app] Verified Sparkle load command: ${TARGET_SPARKLE_DEP}"
fi

# ---------------------------------------------------------------------------
# Bundle clean-room static UI, profiles, panels, controller templates & icon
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

if [[ -f "${ICON_SRC}" ]]; then
  cp "${ICON_SRC}" "${APP_DIR}/Contents/Resources/AppIcon.icns"
fi

# ---------------------------------------------------------------------------
# Render Contents/Info.plist from source-controlled template & write PkgInfo
# ---------------------------------------------------------------------------
python3 - "${PLIST_TEMPLATE}" "${APP_DIR}/Contents/Info.plist" \
  "${APP_VERSION}" "${APP_BUILD}" "${MACOSX_DEPLOYMENT_TARGET}" \
  "${SPARKLE_FEED_URL}" "${SPARKLE_PUBLIC_KEY}" <<'PYEOF'
import sys
from pathlib import Path
from xml.sax.saxutils import escape

src, dst, ver, build, min_os, feed_url, pub_key = sys.argv[1:8]
text = Path(src).read_text(encoding="utf-8")
replacements = {
    "__APP_VERSION__": escape(ver),
    "__APP_BUILD__": escape(build),
    "__MIN_MACOS__": escape(min_os),
    "__SU_FEED_URL__": escape(feed_url),
}
if pub_key:
    replacements["__SU_PUBLIC_ED_KEY__"] = escape(pub_key)
for token, value in replacements.items():
    text = text.replace(token, value)
Path(dst).write_text(text, encoding="utf-8")
PYEOF

if [[ -n "${SPARKLE_PUBLIC_KEY}" ]]; then
  "${PLUTIL_BIN}" -replace SUPublicEDKey -string "${SPARKLE_PUBLIC_KEY}" "${APP_DIR}/Contents/Info.plist"
fi

if [[ -f "${APP_DIR}/Contents/Resources/AppIcon.icns" ]]; then
  "${PLUTIL_BIN}" -insert CFBundleIconFile -string "AppIcon" "${APP_DIR}/Contents/Info.plist"
fi

printf "APPL????" > "${APP_DIR}/Contents/PkgInfo"

"${PLUTIL_BIN}" -lint "${APP_DIR}/Contents/Info.plist"

# Stale-bundle guard: packaged Info.plist version must match requested APP_VERSION.
PACKAGED_VERSION="$("${PLUTIL_BIN}" -extract CFBundleShortVersionString raw "${APP_DIR}/Contents/Info.plist")"
if [[ "${PACKAGED_VERSION}" != "${APP_VERSION}" ]]; then
  echo "[build-macos-app] ERROR: packaged version (${PACKAGED_VERSION}) != requested version (${APP_VERSION})" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# Verify Mach-O slices & deployment target load commands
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

# ---------------------------------------------------------------------------
# Strip extended attributes & sign strictly inside-out (ZERO `|| true`)
# ---------------------------------------------------------------------------
echo "[build-macos-app] Stripping extended attributes ..."
xattr -cr "${APP_DIR}"

sign_item() {
  local target_path="$1"
  if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    "${CODESIGN_BIN}" --force -s - "${target_path}"
  else
    "${CODESIGN_BIN}" --force --options runtime --timestamp --sign "${SIGN_IDENTITY}" "${target_path}"
  fi
}

echo "[build-macos-app] Signing inside-out (identity: ${SIGN_IDENTITY}) ..."
# 1. Helper Hub binary
sign_item "${BUNDLED_HUB}"

# 2. Embedded Sparkle.framework nested helpers (inside-out)
if [[ "${USE_SPARKLE}" -eq 1 && -d "${APP_DIR}/Contents/Frameworks/Sparkle.framework" ]]; then
  SPARKLE_VER_PATH="${APP_DIR}/Contents/Frameworks/Sparkle.framework/Versions/${SPARKLE_VER_DIR}"
  for nested in \
    "${SPARKLE_VER_PATH}/XPCServices/Installer.xpc" \
    "${SPARKLE_VER_PATH}/XPCServices/Downloader.xpc" \
    "${SPARKLE_VER_PATH}/Autoupdate" \
    "${SPARKLE_VER_PATH}/Updater.app"; do
    if [[ -e "${nested}" ]]; then
      echo "  signing nested: ${nested}"
      sign_item "${nested}"
    fi
  done
  echo "  signing framework: ${APP_DIR}/Contents/Frameworks/Sparkle.framework"
  sign_item "${APP_DIR}/Contents/Frameworks/Sparkle.framework"
fi

# 3. Outer application bundle (NO --deep for Developer ID signing!)
if [[ "${SIGN_IDENTITY}" == "-" ]]; then
  "${CODESIGN_BIN}" --force -s - "${APP_DIR}"
else
  "${CODESIGN_BIN}" --force --options runtime --timestamp \
    --entitlements "${ENTITLEMENTS}" \
    --sign "${SIGN_IDENTITY}" \
    "${APP_DIR}"
fi

# 4. Strict verification + distinct-binary & CLI-forwarding guard (catches case-insensitive APFS collisions)
if [[ "${BUNDLED_HUB}" -ef "${BUNDLED_LAUNCHER}" ]]; then
  echo "[build-macos-app] ERROR: bundled hub and launcher resolve to the same file (${BUNDLED_HUB})" >&2
  exit 1
fi
"${CODESIGN_BIN}" --verify --deep --strict "${APP_DIR}"
"${CODESIGN_BIN}" -dv --verbose=2 "${APP_DIR}" 2>&1 | grep -E "(Authority|TeamIdentifier|Signature|Format)" || true

LAUNCHER_VER_OUT="$("${BUNDLED_LAUNCHER}" --version)"
echo "[build-macos-app] CLI passthrough check: ${LAUNCHER_VER_OUT}"
if [[ "${LAUNCHER_VER_OUT}" != "patchscreen "* ]]; then
  echo "[build-macos-app] ERROR: unexpected launcher --version output: ${LAUNCHER_VER_OUT}" >&2
  exit 1
fi

echo "[build-macos-app] Success! Assembled ${APP_DIR}"
ls -la "${APP_DIR}/Contents/MacOS" "${APP_DIR}/Contents/Resources"
