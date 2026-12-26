#!/usr/bin/env bash
# PatchScreen — macOS Universal 2 Binary & Plugin Bundler (`x86_64` + `arm64`)
#
# Modes:
#   ./scripts/build-universal-macos.sh --check   # Validate toolchain + print MACOSX_DEPLOYMENT_TARGET (exit 0)
#   ./scripts/build-universal-macos.sh --native  # Build & ad-hoc sign native host slice only
#   ./scripts/build-universal-macos.sh           # Full Universal 2 (`aarch64` + `x86_64`) build, lipo, verify & sign
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"
PROFILE="${PATCHSCREEN_UNIVERSAL_PROFILE:-release}"
TARGET_DIR="${PATCHSCREEN_UNIVERSAL_TARGET_DIR:-${REPO_ROOT}/target/macos-universal-build}"
OUT_DIR="${PATCHSCREEN_UNIVERSAL_OUT_DIR:-${REPO_ROOT}/target/universal}"
PLIST_SRC="${REPO_ROOT}/plugins/patchscreen-bridge/Info.auv2.plist"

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
  --check      Validate rustc, clang, lipo, otool, codesign & print MACOSX_DEPLOYMENT_TARGET
  --native     Compile and package native macOS host architecture slice
  --universal  Compile aarch64-apple-darwin + x86_64-apple-darwin, merge via lipo -create,
               verify with lipo -info + otool -l, and ad-hoc codesign (default)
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
echo "  host     : ${HOST_TRIPLE}"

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
    "${CARGO_BIN}" build -p patchscreen-hub -p patchscreen-bridge "${PROFILE_FLAG}" --target "${triple}" --target-dir "${TARGET_DIR}"
  else
    "${CARGO_BIN}" build -p patchscreen-hub -p patchscreen-bridge --target "${triple}" --target-dir "${TARGET_DIR}"
  fi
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
  cat > "${dest}" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleExecutable</key>
    <string>PatchScreenBridge</string>
    <key>CFBundleIdentifier</key>
    <string>${bundle_id}</string>
    <key>CFBundleName</key>
    <string>PatchScreen Bridge</string>
    <key>CFBundlePackageType</key>
    <string>BNDL</string>
    <key>CFBundleShortVersionString</key>
    <string>0.1.0</string>
    <key>CFBundleVersion</key>
    <string>0.1.0</string>
    <key>CFBundleSupportedPlatforms</key>
    <array>
      <string>MacOSX</string>
    </array>
    <key>LSMinimumSystemVersion</key>
    <string>${MACOSX_DEPLOYMENT_TARGET}</string>
  </dict>
</plist>
PLIST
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
printf "BNDL????" > "${AU_DIR}/Contents/PkgInfo"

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
# Ad-hoc codesign (strictly WITHOUT --timestamp for local ad-hoc signing)
# ---------------------------------------------------------------------------
echo "[build-universal-macos] Ad-hoc signing ${MERGED_HUB} ..."
"${CODESIGN_BIN}" --force -s - "${MERGED_HUB}"
"${CODESIGN_BIN}" --verify --strict "${MERGED_HUB}"

for bundle in "${CLAP_DIR}" "${VST3_DIR}" "${AU_DIR}"; do
  echo "[build-universal-macos] Ad-hoc signing ${bundle} ..."
  "${CODESIGN_BIN}" --force --deep -s - "${bundle}"
  "${CODESIGN_BIN}" --verify --deep --strict "${bundle}"
done

echo "[build-universal-macos] Success! Artifacts written to ${OUT_DIR}:"
ls -la "${OUT_DIR}"
