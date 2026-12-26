#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"
TARGET_DIR="${SYNTHMOD_BRIDGE_TARGET_DIR:-${REPO_ROOT}/target/bridge-build}"
PROFILE="${SYNTHMOD_BRIDGE_PROFILE:-release}"
OUT_DIR="${REPO_ROOT}/target/bundled"
PLIST_SRC="${REPO_ROOT}/plugins/synthmod-bridge/Info.auv2.plist"
DYLIB="${TARGET_DIR}/${PROFILE}/libsynthmod_bridge.dylib"
BUNDLE_VERSION="${SYNTHMOD_BRIDGE_VERSION:-$(awk -F'"' '/^version *= *"/ { print $2; exit }' "${REPO_ROOT}/Cargo.toml")}"
BUNDLE_VERSION="${BUNDLE_VERSION:-0.1.0}"

if [[ ! -f "${PLIST_SRC}" ]]; then
  echo "[bundle-bridge] ERROR: missing AUv2 plist at ${PLIST_SRC}" >&2
  exit 1
fi

if ! grep -q "<string>aumf</string>" "${PLIST_SRC}"; then
  echo "[bundle-bridge] ERROR: expected AUv2 component type 'aumf' in ${PLIST_SRC}" >&2
  exit 1
fi

echo "[bundle-bridge] Building synthmod-bridge (${PROFILE}, MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}) -> ${TARGET_DIR} ..."
CARGO_BIN="${CARGO:-$(command -v cargo || echo "${HOME}/.cargo/bin/cargo")}"
if [[ "${PROFILE}" == "debug" ]]; then
  "${CARGO_BIN}" build -p synthmod-bridge --target-dir "${TARGET_DIR}"
  DYLIB="${TARGET_DIR}/debug/libsynthmod_bridge.dylib"
else
  "${CARGO_BIN}" build -p synthmod-bridge --"${PROFILE}" --target-dir "${TARGET_DIR}"
fi

if [[ ! -f "${DYLIB}" ]]; then
  echo "[bundle-bridge] ERROR: expected dylib not found at ${DYLIB}" >&2
  exit 1
fi

rm -rf "${OUT_DIR}/SynthModBridge.clap" \
       "${OUT_DIR}/SynthModBridge.vst3" \
       "${OUT_DIR}/SynthModBridge.component"
mkdir -p "${OUT_DIR}"

write_plugin_plist() {
  local dest="$1"
  local bundle_id="$2"
  cat > "${dest}" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleExecutable</key>
    <string>SynthModBridge</string>
    <key>CFBundleIdentifier</key>
    <string>${bundle_id}</string>
    <key>CFBundleName</key>
    <string>SynthMod Bridge</string>
    <key>CFBundlePackageType</key>
    <string>BNDL</string>
    <key>CFBundleShortVersionString</key>
    <string>${BUNDLE_VERSION}</string>
    <key>CFBundleVersion</key>
    <string>${BUNDLE_VERSION}</string>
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

# ---------------------------------------------------------------------------
# 1. CLAP bundle
# ---------------------------------------------------------------------------
CLAP_DIR="${OUT_DIR}/SynthModBridge.clap"
mkdir -p "${CLAP_DIR}/Contents/MacOS"
cp "${DYLIB}" "${CLAP_DIR}/Contents/MacOS/SynthModBridge"
write_plugin_plist "${CLAP_DIR}/Contents/Info.plist" "com.patchscreen.synthmod-bridge.clap"
printf "BNDL????" > "${CLAP_DIR}/Contents/PkgInfo"

# ---------------------------------------------------------------------------
# 2. VST3 bundle (wrapped via clap-wrapper-rs 0.18.0)
# ---------------------------------------------------------------------------
VST3_DIR="${OUT_DIR}/SynthModBridge.vst3"
mkdir -p "${VST3_DIR}/Contents/MacOS"
cp "${DYLIB}" "${VST3_DIR}/Contents/MacOS/SynthModBridge"
write_plugin_plist "${VST3_DIR}/Contents/Info.plist" "com.patchscreen.synthmod-bridge.vst3"
printf "BNDL????" > "${VST3_DIR}/Contents/PkgInfo"

# ---------------------------------------------------------------------------
# 3. AUv2 component bundle (explicit Info.auv2.plist with aumf & sandboxSafe=true)
# ---------------------------------------------------------------------------
AU_DIR="${OUT_DIR}/SynthModBridge.component"
mkdir -p "${AU_DIR}/Contents/MacOS"
cp "${DYLIB}" "${AU_DIR}/Contents/MacOS/SynthModBridge"
cp "${PLIST_SRC}" "${AU_DIR}/Contents/Info.plist"
printf "BNDL????" > "${AU_DIR}/Contents/PkgInfo"

if command -v plutil >/dev/null 2>&1; then
  for bundle in "${CLAP_DIR}" "${VST3_DIR}" "${AU_DIR}"; do
    plutil -lint "${bundle}/Contents/Info.plist" >/dev/null
  done
fi

# ---------------------------------------------------------------------------
# Ad-hoc codesign (NO --timestamp for local ad-hoc signing!)
# ---------------------------------------------------------------------------
for bundle in "${CLAP_DIR}" "${VST3_DIR}" "${AU_DIR}"; do
  echo "[bundle-bridge] Signing ${bundle} ..."
  codesign --force --deep -s - "${bundle}"
  codesign --verify --deep --strict "${bundle}"
done

echo "[bundle-bridge] Done! Bundles written to ${OUT_DIR}:"
ls -la "${OUT_DIR}"
