#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"
TARGET_DIR="${PATCHSCREEN_BRIDGE_TARGET_DIR:-${REPO_ROOT}/target/bridge-build}"
PROFILE="${PATCHSCREEN_BRIDGE_PROFILE:-release}"
OUT_DIR="${REPO_ROOT}/target/bundled"
PLIST_SRC="${REPO_ROOT}/plugins/patchscreen-bridge/Info.auv2.plist"
DYLIB="${TARGET_DIR}/${PROFILE}/libpatchscreen_bridge.dylib"
BUNDLE_VERSION="${PATCHSCREEN_BRIDGE_VERSION:-$(awk -F'"' '/^version *= *"/ { print $2; exit }' "${REPO_ROOT}/Cargo.toml")}"
BUNDLE_VERSION="${BUNDLE_VERSION:-0.1.0}"

if [[ ! -f "${PLIST_SRC}" ]]; then
  echo "[bundle-bridge] ERROR: missing AUv2 plist at ${PLIST_SRC}" >&2
  exit 1
fi

if ! grep -q "<string>aumf</string>" "${PLIST_SRC}"; then
  echo "[bundle-bridge] ERROR: expected AUv2 component type 'aumf' in ${PLIST_SRC}" >&2
  exit 1
fi

echo "[bundle-bridge] Building patchscreen-bridge (${PROFILE}, MACOSX_DEPLOYMENT_TARGET=${MACOSX_DEPLOYMENT_TARGET}) -> ${TARGET_DIR} ..."
CARGO_BIN="${CARGO:-$(command -v cargo || echo "${HOME}/.cargo/bin/cargo")}"
if [[ "${PROFILE}" == "debug" ]]; then
  "${CARGO_BIN}" build --locked -p patchscreen-bridge --target-dir "${TARGET_DIR}"
  DYLIB="${TARGET_DIR}/debug/libpatchscreen_bridge.dylib"
else
  "${CARGO_BIN}" build --locked -p patchscreen-bridge --"${PROFILE}" --target-dir "${TARGET_DIR}"
fi

if [[ ! -f "${DYLIB}" ]]; then
  echo "[bundle-bridge] ERROR: expected dylib not found at ${DYLIB}" >&2
  exit 1
fi

rm -rf "${OUT_DIR}/PatchScreenBridge.clap" \
       "${OUT_DIR}/PatchScreenBridge.vst3" \
       "${OUT_DIR}/PatchScreenBridge.component"
mkdir -p "${OUT_DIR}"

write_plugin_plist() {
  local dest="$1"
  local bundle_id="$2"
  python3 - "${dest}" "${bundle_id}" "${BUNDLE_VERSION}" "${MACOSX_DEPLOYMENT_TARGET}" <<'PYEOF'
import sys
from pathlib import Path
from xml.sax.saxutils import escape

dest, bundle_id, ver, min_os = sys.argv[1:5]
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
    <string>{escape(ver)}</string>
    <key>CFBundleVersion</key>
    <string>{escape(ver)}</string>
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

# ---------------------------------------------------------------------------
# 1. CLAP bundle
# ---------------------------------------------------------------------------
CLAP_DIR="${OUT_DIR}/PatchScreenBridge.clap"
mkdir -p "${CLAP_DIR}/Contents/MacOS"
cp "${DYLIB}" "${CLAP_DIR}/Contents/MacOS/PatchScreenBridge"
write_plugin_plist "${CLAP_DIR}/Contents/Info.plist" "com.patchscreen.bridge.clap"
printf "BNDL????" > "${CLAP_DIR}/Contents/PkgInfo"

# ---------------------------------------------------------------------------
# 2. VST3 bundle (wrapped via clap-wrapper-rs 0.18.0)
# ---------------------------------------------------------------------------
VST3_DIR="${OUT_DIR}/PatchScreenBridge.vst3"
mkdir -p "${VST3_DIR}/Contents/MacOS"
cp "${DYLIB}" "${VST3_DIR}/Contents/MacOS/PatchScreenBridge"
write_plugin_plist "${VST3_DIR}/Contents/Info.plist" "com.patchscreen.bridge.vst3"
printf "BNDL????" > "${VST3_DIR}/Contents/PkgInfo"

# ---------------------------------------------------------------------------
# 3. AUv2 component bundle (explicit Info.auv2.plist with aumf & sandboxSafe=true)
# ---------------------------------------------------------------------------
AU_DIR="${OUT_DIR}/PatchScreenBridge.component"
mkdir -p "${AU_DIR}/Contents/MacOS"
cp "${DYLIB}" "${AU_DIR}/Contents/MacOS/PatchScreenBridge"
cp "${PLIST_SRC}" "${AU_DIR}/Contents/Info.plist"
if command -v plutil >/dev/null 2>&1; then
  plutil -replace CFBundleShortVersionString -string "${BUNDLE_VERSION}" "${AU_DIR}/Contents/Info.plist"
  plutil -replace CFBundleVersion -string "${BUNDLE_VERSION}" "${AU_DIR}/Contents/Info.plist"
  plutil -replace LSMinimumSystemVersion -string "${MACOSX_DEPLOYMENT_TARGET}" "${AU_DIR}/Contents/Info.plist"
  AU_VERSION_INT="$(python3 - "${BUNDLE_VERSION}" <<'PYEOF'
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
  plutil -replace AudioComponents.0.version -integer "${AU_VERSION_INT}" "${AU_DIR}/Contents/Info.plist"
fi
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
  xattr -cr "${bundle}"
  codesign --force --deep -s - "${bundle}"
  codesign --verify --deep --strict "${bundle}"
done

echo "[bundle-bridge] Done! Bundles written to ${OUT_DIR}:"
ls -la "${OUT_DIR}"
