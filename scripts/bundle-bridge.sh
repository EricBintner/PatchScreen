#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${SYNTHMOD_BRIDGE_TARGET_DIR:-${REPO_ROOT}/target/bridge-build}"
PROFILE="${SYNTHMOD_BRIDGE_PROFILE:-release}"
OUT_DIR="${REPO_ROOT}/target/bundled"
PLIST_SRC="${REPO_ROOT}/plugins/synthmod-bridge/Info.auv2.plist"
DYLIB="${TARGET_DIR}/${PROFILE}/libsynthmod_bridge.dylib"

echo "[bundle-bridge] Building synthmod-bridge (${PROFILE}) -> ${TARGET_DIR} ..."
CARGO_BIN="${CARGO:-$(command -v cargo || echo "${HOME}/.cargo/bin/cargo")}"
"${CARGO_BIN}" build -p synthmod-bridge --"${PROFILE}" --target-dir "${TARGET_DIR}"

if [[ ! -f "${DYLIB}" ]]; then
  echo "[bundle-bridge] ERROR: expected dylib not found at ${DYLIB}" >&2
  exit 1
fi

rm -rf "${OUT_DIR}/SynthModBridge.clap" \
       "${OUT_DIR}/SynthModBridge.vst3" \
       "${OUT_DIR}/SynthModBridge.component"
mkdir -p "${OUT_DIR}"

# ---------------------------------------------------------------------------
# 1. CLAP bundle
# ---------------------------------------------------------------------------
CLAP_DIR="${OUT_DIR}/SynthModBridge.clap"
mkdir -p "${CLAP_DIR}/Contents/MacOS"
cp "${DYLIB}" "${CLAP_DIR}/Contents/MacOS/SynthModBridge"
cat > "${CLAP_DIR}/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleExecutable</key>
    <string>SynthModBridge</string>
    <key>CFBundleIdentifier</key>
    <string>com.patchscreen.synthmod-bridge.clap</string>
    <key>CFBundleName</key>
    <string>SynthMod Bridge</string>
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
  </dict>
</plist>
PLIST
printf "BNDL????" > "${CLAP_DIR}/Contents/PkgInfo"

# ---------------------------------------------------------------------------
# 2. VST3 bundle (wrapped via clap-wrapper-rs 0.18.0)
# ---------------------------------------------------------------------------
VST3_DIR="${OUT_DIR}/SynthModBridge.vst3"
mkdir -p "${VST3_DIR}/Contents/MacOS"
cp "${DYLIB}" "${VST3_DIR}/Contents/MacOS/SynthModBridge"
cat > "${VST3_DIR}/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleExecutable</key>
    <string>SynthModBridge</string>
    <key>CFBundleIdentifier</key>
    <string>com.patchscreen.synthmod-bridge.vst3</string>
    <key>CFBundleName</key>
    <string>SynthMod Bridge</string>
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
  </dict>
</plist>
PLIST
printf "BNDL????" > "${VST3_DIR}/Contents/PkgInfo"

# ---------------------------------------------------------------------------
# 3. AUv2 component bundle (explicit Info.auv2.plist with sandboxSafe=true)
# ---------------------------------------------------------------------------
AU_DIR="${OUT_DIR}/SynthModBridge.component"
mkdir -p "${AU_DIR}/Contents/MacOS"
cp "${DYLIB}" "${AU_DIR}/Contents/MacOS/SynthModBridge"
cp "${PLIST_SRC}" "${AU_DIR}/Contents/Info.plist"
printf "BNDL????" > "${AU_DIR}/Contents/PkgInfo"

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
