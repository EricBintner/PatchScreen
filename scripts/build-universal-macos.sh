#!/usr/bin/env bash
# PatchScreen — macOS Universal 2 Binary & Plugin Bundler (`x86_64` + `arm64`)
#
# Modes:
#   ./scripts/build-universal-macos.sh --check   # Validate toolchain + print MACOSX_DEPLOYMENT_TARGET (exit 0)
#   ./scripts/build-universal-macos.sh --native  # Build & sign native host slice only
#   ./scripts/build-universal-macos.sh           # Full Universal 2 (`aarch64` + `x86_64`) build, lipo, verify & sign
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"
PROFILE="${PATCHSCREEN_UNIVERSAL_PROFILE:-release}"
TARGET_DIR="${PATCHSCREEN_UNIVERSAL_TARGET_DIR:-${REPO_ROOT}/target/macos-universal-build}"
OUT_DIR="${PATCHSCREEN_UNIVERSAL_OUT_DIR:-${REPO_ROOT}/target/universal}"
PLIST_SRC="${REPO_ROOT}/plugins/patchscreen-bridge/Info.auv2.plist"
DEFAULT_VERSION="$(awk -F'"' '/^version *= *"/ { print $2; exit }' "${REPO_ROOT}/Cargo.toml")"
APP_VERSION="${PATCHSCREEN_APP_VERSION:-${DEFAULT_VERSION:-0.1.0}}"
APP_BUILD="${PATCHSCREEN_APP_BUILD:-${APP_VERSION}}"
SIGN_IDENTITY="${SIGN_IDENTITY:--}"

MODE="universal"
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
Usage: ./scripts/build-universal-macos.sh [--check | --native | --universal]

Options:
  --check      Validate rustc, clang, lipo, otool, codesign, plutil & print MACOSX_DEPLOYMENT_TARGET
  --native     Compile and package native macOS host architecture slice
  --universal  Compile aarch64-apple-darwin + x86_64-apple-darwin, merge via lipo -create,
               verify with lipo -info + otool -l, and codesign (default)

Environment:
  PATCHSCREEN_APP_VERSION  Bundle CFBundleShortVersionString (default: Cargo.toml version)
  PATCHSCREEN_APP_BUILD    Bundle CFBundleVersion (default: PATCHSCREEN_APP_VERSION)
  SIGN_IDENTITY            Signing identity (default: "-" for ad-hoc)
EOF
      exit 0
      ;;
    *)
      echo "[build-universal-macos] ERROR: unknown argument '${arg}' (try --help)" >&2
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
  echo "[build-universal-macos] ERROR: required tool '${name}' not found on PATH" >&2
  exit 1
}

CARGO_BIN="${CARGO:-$(resolve_tool cargo "${HOME}/.cargo/bin/cargo")}"
RUSTC_BIN="${RUSTC:-$(resolve_tool rustc "${HOME}/.cargo/bin/rustc")}"
CLANG_BIN="$(resolve_tool clang)"
LIPO_BIN="$(resolve_tool lipo)"
OTOOL_BIN="$(resolve_tool otool)"
CODESIGN_BIN="$(resolve_tool codesign)"
PLUTIL_BIN="$(resolve_tool plutil)"

if [[ ! -f "${PLIST_SRC}" ]]; then
  echo "[build-universal-macos] ERROR: missing AUv2 plist at ${PLIST_SRC}" >&2
  exit 1
fi

HOST_TRIPLE="$("${RUSTC_BIN}" -vV | awk '/^host:/ { print $2 }')"

echo "MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}"
echo "[build-universal-macos] Toolchain verified:"
echo "  rustc    : ${RUSTC_BIN} ($("${RUSTC_BIN}" --version))"
echo "  cargo    : ${CARGO_BIN}"
echo "  clang    : ${CLANG_BIN}"
echo "  lipo     : ${LIPO_BIN}"
echo "  otool    : ${OTOOL_BIN}"
echo "  codesign : ${CODESIGN_BIN}"
echo "  plutil   : ${PLUTIL_BIN}"
echo "  host     : ${HOST_TRIPLE}"
echo "  version  : ${APP_VERSION} (${APP_BUILD})"
echo "  signing  : ${SIGN_IDENTITY}"

if [[ "${MODE}" == "check" ]]; then
  if command -v rustup >/dev/null 2>&1; then
    INSTALLED_TARGETS="$(rustup target list --installed || true)"
    echo "[build-universal-macos] Installed rustup targets:"
    printf '%s\n' "${INSTALLED_TARGETS}" | sed 's/^/  - /'
  fi
  echo "[build-universal-macos] Check OK."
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

build_target_slice() {
  local triple="$1"
  echo "[build-universal-macos] Compiling patchscreen-hub + patchscreen-bridge for ${triple} (MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}) ..."
  if [[ -n "${PROFILE_FLAG}" ]]; then
    "${CARGO_BIN}" build --locked -p patchscreen-hub -p patchscreen-bridge "${PROFILE_FLAG}" --target "${triple}" --target-dir "${TARGET_DIR}"
  else
    "${CARGO_BIN}" build --locked -p patchscreen-hub -p patchscreen-bridge --target "${triple}" --target-dir "${TARGET_DIR}"
  fi
}

sign_mach_binary() {
  local bin_path="$1"
  if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    "${CODESIGN_BIN}" --force -s - "${bin_path}"
  else
    "${CODESIGN_BIN}" --force --options runtime --timestamp --sign "${SIGN_IDENTITY}" "${bin_path}"
  fi
}

sign_bundle() {
  local bundle_path="$1"
  local inner_bin="${bundle_path}/Contents/MacOS/PatchScreenBridge"
  xattr -cr "${bundle_path}"
  if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    "${CODESIGN_BIN}" --force -s - "${inner_bin}"
    "${CODESIGN_BIN}" --force --deep -s - "${bundle_path}"
  else
    "${CODESIGN_BIN}" --force --options runtime --timestamp --sign "${SIGN_IDENTITY}" "${inner_bin}"
    "${CODESIGN_BIN}" --force --options runtime --timestamp --sign "${SIGN_IDENTITY}" "${bundle_path}"
  fi
  "${CODESIGN_BIN}" --verify --deep --strict "${bundle_path}"
}

rm -rf "${OUT_DIR}/patchscreen" \
       "${OUT_DIR}/PatchScreenBridge.clap" \
       "${OUT_DIR}/PatchScreenBridge.vst3" \
       "${OUT_DIR}/PatchScreenBridge.component"
mkdir -p "${OUT_DIR}"

MERGED_HUB="${OUT_DIR}/patchscreen"
MERGED_DYLIB="${TARGET_DIR}/libpatchscreen_bridge_merged.dylib"

if [[ "${MODE}" == "native" ]]; then
  build_target_slice "${HOST_TRIPLE}"
  cp "${TARGET_DIR}/${HOST_TRIPLE}/${PROFILE_DIR}/patchscreen" "${MERGED_HUB}"
  cp "${TARGET_DIR}/${HOST_TRIPLE}/${PROFILE_DIR}/libpatchscreen_bridge.dylib" "${MERGED_DYLIB}"
else
  if command -v rustup >/dev/null 2>&1; then
    INSTALLED_TARGETS="$(rustup target list --installed || true)"
    for req_target in aarch64-apple-darwin x86_64-apple-darwin; do
      if ! printf '%s\n' "${INSTALLED_TARGETS}" | grep -qx "${req_target}"; then
        echo "[build-universal-macos] ERROR: missing Rust target '${req_target}'." >&2
        echo "  Run: rustup target add aarch64-apple-darwin x86_64-apple-darwin" >&2
        exit 1
      fi
    done
  fi

  build_target_slice "aarch64-apple-darwin"
  build_target_slice "x86_64-apple-darwin"

  ARM_HUB="${TARGET_DIR}/aarch64-apple-darwin/${PROFILE_DIR}/patchscreen"
  X86_HUB="${TARGET_DIR}/x86_64-apple-darwin/${PROFILE_DIR}/patchscreen"
  ARM_DYLIB="${TARGET_DIR}/aarch64-apple-darwin/${PROFILE_DIR}/libpatchscreen_bridge.dylib"
  X86_DYLIB="${TARGET_DIR}/x86_64-apple-darwin/${PROFILE_DIR}/libpatchscreen_bridge.dylib"

  echo "[build-universal-macos] Merging Universal 2 Mach-O binaries via lipo -create ..."
  "${LIPO_BIN}" -create "${ARM_HUB}" "${X86_HUB}" -output "${MERGED_HUB}"
  "${LIPO_BIN}" -create "${ARM_DYLIB}" "${X86_DYLIB}" -output "${MERGED_DYLIB}"
fi

chmod +x "${MERGED_HUB}"

# ---------------------------------------------------------------------------
# Assemble CLAP, VST3, and AUv2 bundles
# ---------------------------------------------------------------------------
write_generic_plist() {
  local dest="$1"
  local bundle_id="$2"
  python3 - "${dest}" "${bundle_id}" "${APP_VERSION}" "${APP_BUILD}" "${MACOSX_DEPLOYMENT_TARGET}" <<'PYEOF'
import sys
from pathlib import Path
from xml.sax.saxutils import escape

dest, bundle_id, app_ver, app_build, min_os = sys.argv[1:6]
plist = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleExecutable</key>
    <string>PatchScreenBridge</string>
    <key>CFBundleIdentifier</key>
    <string>{escape(bundle_id)}</string>
    <key>CFBundleName</key>
    <string>PatchScreen Bridge</string>
    <key>CFBundlePackageType</key>
    <string>BNDL</string>
    <key>CFBundleShortVersionString</key>
    <string>{escape(app_ver)}</string>
    <key>CFBundleVersion</key>
    <string>{escape(app_build)}</string>
    <key>CFBundleSupportedPlatforms</key>
    <array>
      <string>MacOSX</string>
    </array>
    <key>LSMinimumSystemVersion</key>
    <string>{escape(min_os)}</string>
  </dict>
</plist>
"""
Path(dest).write_text(plist, encoding="utf-8")
PYEOF
}

CLAP_DIR="${OUT_DIR}/PatchScreenBridge.clap"
mkdir -p "${CLAP_DIR}/Contents/MacOS"
cp "${MERGED_DYLIB}" "${CLAP_DIR}/Contents/MacOS/PatchScreenBridge"
write_generic_plist "${CLAP_DIR}/Contents/Info.plist" "com.patchscreen.bridge.clap"
printf "BNDL????" > "${CLAP_DIR}/Contents/PkgInfo"

VST3_DIR="${OUT_DIR}/PatchScreenBridge.vst3"
mkdir -p "${VST3_DIR}/Contents/MacOS"
cp "${MERGED_DYLIB}" "${VST3_DIR}/Contents/MacOS/PatchScreenBridge"
write_generic_plist "${VST3_DIR}/Contents/Info.plist" "com.patchscreen.bridge.vst3"
printf "BNDL????" > "${VST3_DIR}/Contents/PkgInfo"

AU_DIR="${OUT_DIR}/PatchScreenBridge.component"
mkdir -p "${AU_DIR}/Contents/MacOS"
cp "${MERGED_DYLIB}" "${AU_DIR}/Contents/MacOS/PatchScreenBridge"
cp "${PLIST_SRC}" "${AU_DIR}/Contents/Info.plist"
"${PLUTIL_BIN}" -replace CFBundleShortVersionString -string "${APP_VERSION}" "${AU_DIR}/Contents/Info.plist"
"${PLUTIL_BIN}" -replace CFBundleVersion -string "${APP_BUILD}" "${AU_DIR}/Contents/Info.plist"
"${PLUTIL_BIN}" -replace LSMinimumSystemVersion -string "${MACOSX_DEPLOYMENT_TARGET}" "${AU_DIR}/Contents/Info.plist"
AU_VERSION_INT="$(python3 - "${APP_VERSION}" <<'PYEOF'
import re, sys
raw = sys.argv[1].split("-", 1)[0].split("+", 1)[0]
m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", raw)
if not m:
    print(65536)
else:
    maj, min_, pat = (int(x) for x in m.groups())
    if 0 <= maj <= 255 and 0 <= min_ <= 255 and 0 <= pat <= 255 and (maj or min_ or pat):
        print((maj << 16) | (min_ << 8) | pat)
    else:
        print(65536)
PYEOF
)"
"${PLUTIL_BIN}" -replace AudioComponents.0.version -integer "${AU_VERSION_INT}" "${AU_DIR}/Contents/Info.plist"
printf "BNDL????" > "${AU_DIR}/Contents/PkgInfo"

for bundle in "${CLAP_DIR}" "${VST3_DIR}" "${AU_DIR}"; do
  "${PLUTIL_BIN}" -lint "${bundle}/Contents/Info.plist"
done

# ---------------------------------------------------------------------------
# Verify Mach-O slices & deployment target load commands (`lipo -info` + `otool -l`)
# ---------------------------------------------------------------------------
for mach_bin in "${MERGED_HUB}" "${CLAP_DIR}/Contents/MacOS/PatchScreenBridge"; do
  INFO_OUT="$("${LIPO_BIN}" -info "${mach_bin}")"
  echo "[build-universal-macos] lipo -info: ${INFO_OUT}"
  if [[ "${MODE}" == "universal" ]]; then
    if [[ "${INFO_OUT}" != *"x86_64"* || "${INFO_OUT}" != *"arm64"* ]]; then
      echo "[build-universal-macos] ERROR: expected both x86_64 and arm64 slices in ${mach_bin}" >&2
      exit 1
    fi
  fi
  LOAD_CMDS="$("${OTOOL_BIN}" -l "${mach_bin}")"
  if ! printf '%s\n' "${LOAD_CMDS}" | grep -qE "LC_BUILD_VERSION|LC_VERSION_MIN_MACOSX"; then
    echo "[build-universal-macos] ERROR: missing macOS deployment version load command in ${mach_bin}" >&2
    exit 1
  fi
done

# ---------------------------------------------------------------------------
# Codesign (ad-hoc without --timestamp, or Developer ID inside-out w/ hardened runtime)
# ---------------------------------------------------------------------------
xattr -c "${MERGED_HUB}" 2>/dev/null || true
echo "[build-universal-macos] Signing ${MERGED_HUB} (identity: ${SIGN_IDENTITY}) ..."
sign_mach_binary "${MERGED_HUB}"
"${CODESIGN_BIN}" --verify --strict "${MERGED_HUB}"

for bundle in "${CLAP_DIR}" "${VST3_DIR}" "${AU_DIR}"; do
  echo "[build-universal-macos] Signing ${bundle} (identity: ${SIGN_IDENTITY}) ..."
  sign_bundle "${bundle}"
done

echo "[build-universal-macos] Success! Artifacts written to ${OUT_DIR}:"
ls -la "${OUT_DIR}"
