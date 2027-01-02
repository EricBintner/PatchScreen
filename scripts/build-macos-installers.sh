#!/usr/bin/env bash
# PatchScreen — macOS Installer Builder (.dmg primary, optional .pkg) & Sparkle EdDSA Signing
#
# Follows the PowerMateReborn release & notarization safeguards:
#   - Stale-bundle version guard (Info.plist CFBundleShortVersionString == APP_VERSION)
#   - Release-mode SUPublicEDKey guard (rejects missing/placeholder Ed25519 keys)
#   - Strict codesign + Sparkle @executable_path load-command verification
#   - Optional non-relocatable .pkg components (BundleIsRelocatable=false) + AUv2 registrar refresh
#   - Notarytool preflight check printing Apple's exact response (catches pending agreements)
#   - Post-notarization Gatekeeper check on mounted .dmg + Sparkle EdDSA signing with appcast <item>
#
# Outputs (default: target/macos-installers/):
#   PatchScreen_v<VERSION>.dmg   (default: PatchScreen.app + /Applications symlink + DAW-Plugins/)
#   PatchScreen_v<VERSION>.pkg   (opt-in via --with-pkg or --pkg-only)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-10.15}"

DEFAULT_VERSION="$(awk -F'"' '/^version *= *"/ { print $2; exit }' "${REPO_ROOT}/Cargo.toml")"
APP_VERSION="${PATCHSCREEN_APP_VERSION:-${DEFAULT_VERSION:-0.1.0}}"
APP_BUILD="${PATCHSCREEN_APP_BUILD:-$(date +%Y%m%d%H%M)}"

OUT_DIR="${PATCHSCREEN_INSTALLER_OUT_DIR:-${REPO_ROOT}/target/macos-installers}"
APP_BUNDLE="${PATCHSCREEN_APP_OUT_DIR:-${REPO_ROOT}/target/macos-app}/PatchScreen.app"
PLUGINS_DIR="${PATCHSCREEN_UNIVERSAL_OUT_DIR:-${REPO_ROOT}/target/universal}"

DIST_TEMPLATE="${REPO_ROOT}/packaging/macos/pkg/distribution.xml.template"
PKG_RESOURCES="${REPO_ROOT}/packaging/macos/pkg/resources"
AUV2_SCRIPTS="${REPO_ROOT}/packaging/macos/pkg/scripts/auv2"
FETCH_SPARKLE="${REPO_ROOT}/scripts/fetch-sparkle.sh"

MODE=""
RELEASE_MODE=0
BUILD_DMG=1
BUILD_PKG=0
SKIP_BUILD=0
CHECK_ONLY=0

for arg in "$@"; do
  case "${arg}" in
    --check)
      CHECK_ONLY=1
      ;;
    --native)
      MODE="native"
      ;;
    --universal)
      MODE="universal"
      ;;
    --release)
      RELEASE_MODE=1
      ;;
    --dmg-only)
      BUILD_DMG=1
      BUILD_PKG=0
      ;;
    --with-pkg)
      BUILD_DMG=1
      BUILD_PKG=1
      ;;
    --pkg-only)
      BUILD_DMG=0
      BUILD_PKG=1
      ;;
    --skip-build)
      SKIP_BUILD=1
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/build-macos-installers.sh [options]

Options:
  --check       Validate required macOS installer tools, templates, and Sparkle cache
  --native      Build native host-architecture binaries (default in dev mode)
  --universal   Build Universal 2 (arm64 + x86_64) binaries (default with --release)
  --release     Enable release defaults (Universal 2, Developer ID App & Installer signing,
                notarization enabled, Sparkle required, fails if signing/notarization missing)
  --dmg-only    Build only PatchScreen_v<VERSION>.dmg (default)
  --with-pkg    Also build PatchScreen_v<VERSION>.pkg (requires Developer ID Installer cert in --release)
  --pkg-only    Build only PatchScreen_v<VERSION>.pkg
  --skip-build  Reuse already-built target/macos-app/PatchScreen.app and target/universal/*

Environment:
  PATCHSCREEN_APP_VERSION        Version string (default: Cargo.toml version)
  PATCHSCREEN_APP_BUILD          Build number (default: YYYYMMDDHHMM)
  SIGN_IDENTITY                  Developer ID Application identity (default "-" in dev mode)
  INSTALLER_SIGN_IDENTITY        Developer ID Installer identity (default "-" in dev mode)
  NOTARIZE                       1 to notarize & staple via notarytool, 0 to skip
  NOTARY_PROFILE                 Keychain profile name (default: PowerMate-Notarization2)
  SPARKLE_ACCOUNT                Sparkle Keychain account for sign_update (default: patchscreen)
  SKIP_SPARKLE_SIGN              1 to skip failing if Sparkle private key is missing in --release
EOF
      exit 0
      ;;
    *)
      echo "[build-macos-installers] ERROR: unknown argument '${arg}' (try --help)" >&2
      exit 2
      ;;
  esac
done

if [[ -z "${MODE}" ]]; then
  if [[ "${RELEASE_MODE}" -eq 1 ]]; then
    MODE="universal"
  else
    MODE="native"
  fi
fi

if [[ "${RELEASE_MODE}" -eq 1 ]]; then
  SIGN_IDENTITY="${SIGN_IDENTITY:-Developer ID Application: Eric Bintner (FU96NT58N5)}"
  INSTALLER_SIGN_IDENTITY="${INSTALLER_SIGN_IDENTITY:-Developer ID Installer: Eric Bintner (FU96NT58N5)}"
  NOTARIZE="${NOTARIZE:-1}"
else
  SIGN_IDENTITY="${SIGN_IDENTITY:--}"
  INSTALLER_SIGN_IDENTITY="${INSTALLER_SIGN_IDENTITY:--}"
  NOTARIZE="${NOTARIZE:-0}"
fi
NOTARY_PROFILE="${NOTARY_PROFILE:-PowerMate-Notarization2}"
SPARKLE_ACCOUNT="${SPARKLE_ACCOUNT:-patchscreen}"

resolve_tool() {
  local name="$1"
  if ! command -v "${name}" >/dev/null 2>&1; then
    echo "[build-macos-installers] ERROR: required tool '${name}' not found on PATH" >&2
    exit 1
  fi
  command -v "${name}"
}

HDIUTIL_BIN="$(resolve_tool hdiutil)"
PKGBUILD_BIN="$(resolve_tool pkgbuild)"
PRODUCTBUILD_BIN="$(resolve_tool productbuild)"
PRODUCTSIGN_BIN="$(resolve_tool productsign)"
PKGUTIL_BIN="$(resolve_tool pkgutil)"
CODESIGN_BIN="$(resolve_tool codesign)"
OTOOL_BIN="$(resolve_tool otool)"
PLUTIL_BIN="$(resolve_tool plutil)"
SPCTL_BIN="$(resolve_tool spctl)"
XCRUN_BIN="$(resolve_tool xcrun)"

for req_path in "${DIST_TEMPLATE}" "${PKG_RESOURCES}/welcome.html" "${PKG_RESOURCES}/conclusion.html" "${AUV2_SCRIPTS}/postinstall" "${FETCH_SPARKLE}"; do
  if [[ ! -e "${req_path}" ]]; then
    echo "[build-macos-installers] ERROR: missing required installer asset: ${req_path}" >&2
    exit 1
  fi
done

echo "[build-macos-installers] Configuration:"
echo "  mode              : ${MODE} (release=${RELEASE_MODE}, skip_build=${SKIP_BUILD})"
echo "  version           : ${APP_VERSION} (${APP_BUILD})"
echo "  build_dmg / pkg   : ${BUILD_DMG} / ${BUILD_PKG}"
echo "  app_sign_identity : ${SIGN_IDENTITY}"
echo "  pkg_sign_identity : ${INSTALLER_SIGN_IDENTITY}"
echo "  notarize          : ${NOTARIZE} (profile: ${NOTARY_PROFILE})"
echo "  sparkle_account   : ${SPARKLE_ACCOUNT}"
echo "  out_dir           : ${OUT_DIR}"
echo "  tools             : hdiutil, pkgbuild, productbuild, productsign, pkgutil, codesign, otool, plutil, spctl, xcrun OK"

if [[ "${CHECK_ONLY}" -eq 1 ]]; then
  if "${FETCH_SPARKLE}" --check >/dev/null 2>&1; then
    echo "  sparkle           : cached and verified"
  else
    echo "  sparkle           : not yet cached (run ./scripts/fetch-sparkle.sh)"
  fi
  echo "[build-macos-installers] Check OK."
  exit 0
fi

# Ensure Sparkle 2.9.6 is fetched and verified
SPARKLE_DIR="$("${FETCH_SPARKLE}" --print-dir)"

if [[ "${RELEASE_MODE}" -eq 1 ]]; then
  if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    echo "[build-macos-installers] ERROR: --release requires a Developer ID Application SIGN_IDENTITY" >&2
    exit 1
  fi
  if [[ "${BUILD_PKG}" -eq 1 && "${INSTALLER_SIGN_IDENTITY}" == "-" ]]; then
    echo "[build-macos-installers] ERROR: --release with .pkg requires a Developer ID Installer INSTALLER_SIGN_IDENTITY" >&2
    exit 1
  fi
fi

# ---------------------------------------------------------------------------
# Step 1: Build DAW plugins & PatchScreen.app unless --skip-build
# ---------------------------------------------------------------------------
if [[ "${SKIP_BUILD}" -eq 0 ]]; then
  echo "==> Building PatchScreen Hub + DAW Bridge plugins (${MODE}) ..."
  PATCHSCREEN_APP_VERSION="${APP_VERSION}" \
  PATCHSCREEN_APP_BUILD="${APP_BUILD}" \
  SIGN_IDENTITY="${SIGN_IDENTITY}" \
    "${REPO_ROOT}/scripts/build-universal-macos.sh" "--${MODE}"

  echo "==> Building PatchScreen.app (${MODE}, Sparkle enabled) ..."
  PATCHSCREEN_APP_VERSION="${APP_VERSION}" \
  PATCHSCREEN_APP_BUILD="${APP_BUILD}" \
  PATCHSCREEN_HUB_BIN="${PLUGINS_DIR}/patchscreen" \
  SIGN_IDENTITY="${SIGN_IDENTITY}" \
    "${REPO_ROOT}/scripts/build-macos-app.sh" "--${MODE}" --with-sparkle
fi

# ---------------------------------------------------------------------------
# Step 2: Pre-package verification (runs even with --skip-build)
# ---------------------------------------------------------------------------
echo "==> Verifying app & plugin bundles before packaging ..."
AU_BUNDLE="${PLUGINS_DIR}/PatchScreenBridge.component"
VST3_BUNDLE="${PLUGINS_DIR}/PatchScreenBridge.vst3"
CLAP_BUNDLE="${PLUGINS_DIR}/PatchScreenBridge.clap"

for required_bundle in "${APP_BUNDLE}" "${AU_BUNDLE}" "${VST3_BUNDLE}" "${CLAP_BUNDLE}"; do
  if [[ ! -d "${required_bundle}" ]]; then
    echo "[build-macos-installers] ERROR: missing bundle ${required_bundle}" >&2
    exit 1
  fi
done

PACKAGED_VERSION="$("${PLUTIL_BIN}" -extract CFBundleShortVersionString raw "${APP_BUNDLE}/Contents/Info.plist")"
PACKAGED_BUILD="$("${PLUTIL_BIN}" -extract CFBundleVersion raw "${APP_BUNDLE}/Contents/Info.plist")"
if [[ "${PACKAGED_VERSION}" != "${APP_VERSION}" ]]; then
  echo "[build-macos-installers] ERROR: stale bundle! Info.plist reports '${PACKAGED_VERSION}', expected '${APP_VERSION}'" >&2
  exit 1
fi
echo "  Info.plist version: ${PACKAGED_VERSION} (${PACKAGED_BUILD})"

PACKAGED_ED_KEY="$("${PLUTIL_BIN}" -extract SUPublicEDKey raw "${APP_BUNDLE}/Contents/Info.plist" 2>/dev/null || true)"
if [[ "${RELEASE_MODE}" -eq 1 ]]; then
  UPPER_ED_KEY="$(printf '%s' "${PACKAGED_ED_KEY}" | tr '[:lower:]' '[:upper:]')"
  if [[ "${#PACKAGED_ED_KEY}" -ne 44 || "${PACKAGED_ED_KEY}" != *= || "${UPPER_ED_KEY}" == *"REPLACE_WITH"* ]]; then
    echo "[build-macos-installers] ERROR: invalid or placeholder SUPublicEDKey in Info.plist ('${PACKAGED_ED_KEY}')" >&2
    exit 1
  fi
  echo "  SUPublicEDKey     : valid (44 chars)"
fi

if ! "${OTOOL_BIN}" -L "${APP_BUNDLE}/Contents/MacOS/PatchScreen" | grep -q '@executable_path/../Frameworks/Sparkle.framework/'; then
  echo "[build-macos-installers] ERROR: PatchScreen launcher does not load Sparkle from @executable_path/../Frameworks/" >&2
  exit 1
fi
echo "  Sparkle load path : OK"

for b in "${APP_BUNDLE}" "${AU_BUNDLE}" "${VST3_BUNDLE}" "${CLAP_BUNDLE}"; do
  "${CODESIGN_BIN}" --verify --deep --strict "${b}"
done
echo "  codesign verify   : OK (app + AUv2 + VST3 + CLAP)"

# ---------------------------------------------------------------------------
# Stage workspace & clean up on exit
# ---------------------------------------------------------------------------
mkdir -p "${OUT_DIR}"
STAGE_ROOT="$(mktemp -d "${OUT_DIR}/.installer-stage.XXXXXX")"
DMG_VERIFY_MOUNT=""
cleanup() {
  if [[ -n "${DMG_VERIFY_MOUNT}" && -d "${DMG_VERIFY_MOUNT}" ]]; then
    "${HDIUTIL_BIN}" detach "${DMG_VERIFY_MOUNT}" -quiet >/dev/null 2>&1 || true
    rmdir "${DMG_VERIFY_MOUNT}" >/dev/null 2>&1 || true
  fi
  rm -rf "${STAGE_ROOT}"
}
trap cleanup EXIT

DMG_PATH="${OUT_DIR}/PatchScreen_v${APP_VERSION}.dmg"
PKG_PATH="${OUT_DIR}/PatchScreen_v${APP_VERSION}.pkg"

# ---------------------------------------------------------------------------
# Step 3: Build .dmg (PatchScreen.app + /Applications + DAW-Plugins/)
# ---------------------------------------------------------------------------
if [[ "${BUILD_DMG}" -eq 1 ]]; then
  echo "==> Creating ${DMG_PATH} ..."
  DMG_STAGE="${STAGE_ROOT}/dmg"
  mkdir -p "${DMG_STAGE}/DAW-Plugins"
  cp -R "${APP_BUNDLE}" "${DMG_STAGE}/PatchScreen.app"
  ln -s /Applications "${DMG_STAGE}/Applications"
  cp -R "${AU_BUNDLE}" "${DMG_STAGE}/DAW-Plugins/PatchScreenBridge.component"
  cp -R "${VST3_BUNDLE}" "${DMG_STAGE}/DAW-Plugins/PatchScreenBridge.vst3"
  cp -R "${CLAP_BUNDLE}" "${DMG_STAGE}/DAW-Plugins/PatchScreenBridge.clap"

  cat > "${DMG_STAGE}/DAW-Plugins/README.txt" <<TXT
PatchScreen Bridge DAW Plug-ins (v${APP_VERSION}, optional)
===========================================================

To install the DAW Bridge plug-in formats you use, copy the bundles into:

  AUv2 (Logic Pro, GarageBand):
    PatchScreenBridge.component -> /Library/Audio/Plug-Ins/Components/

  VST3:
    PatchScreenBridge.vst3      -> /Library/Audio/Plug-Ins/VST3/

  CLAP:
    PatchScreenBridge.clap      -> /Library/Audio/Plug-Ins/CLAP/

Restart your DAW after copying so it rescans the new plug-ins.
TXT

  rm -f "${DMG_PATH}"
  "${HDIUTIL_BIN}" create \
    -volname "PatchScreen" \
    -srcfolder "${DMG_STAGE}" \
    -ov \
    -format UDZO \
    "${DMG_PATH}"

  if [[ "${SIGN_IDENTITY}" != "-" ]]; then
    echo "==> Signing DMG with Developer ID Application ..."
    "${CODESIGN_BIN}" --force --timestamp --sign "${SIGN_IDENTITY}" "${DMG_PATH}"
  fi
fi

# ---------------------------------------------------------------------------
# Step 4: Build .pkg (productbuild with selectable App / AUv2 / VST3 / CLAP)
# ---------------------------------------------------------------------------
build_component_pkg() {
  local identifier="$1"
  local rel_install_dir="$2"
  local src_bundle="$3"
  local out_pkg="$4"
  local scripts_dir="${5:-}"
  local work_name="$6"

  local comp_root="${STAGE_ROOT}/pkg-roots/${work_name}"
  local comp_plist="${STAGE_ROOT}/pkg-plists/${work_name}.plist"
  mkdir -p "${comp_root}/${rel_install_dir}" "$(dirname "${comp_plist}")"
  cp -R "${src_bundle}" "${comp_root}/${rel_install_dir}/"

  "${PKGBUILD_BIN}" --analyze --root "${comp_root}" "${comp_plist}" >/dev/null
  # Disable bundle relocation so Installer NEVER overwrites copies in target/ or ~/Downloads.
  "${PLUTIL_BIN}" -replace 0.BundleIsRelocatable -bool false "${comp_plist}"

  local cmd=(
    "${PKGBUILD_BIN}"
    --root "${comp_root}"
    --component-plist "${comp_plist}"
    --identifier "${identifier}"
    --version "${APP_VERSION}"
    --install-location "/"
  )
  if [[ -n "${scripts_dir}" ]]; then
    cmd+=(--scripts "${scripts_dir}")
  fi
  cmd+=("${out_pkg}")
  "${cmd[@]}"
}

if [[ "${BUILD_PKG}" -eq 1 ]]; then
  echo "==> Building component packages ..."
  PKGS_DIR="${STAGE_ROOT}/pkgs"
  mkdir -p "${PKGS_DIR}"

  build_component_pkg \
    "com.patchscreen.pkg.app" "Applications" \
    "${APP_BUNDLE}" "${PKGS_DIR}/PatchScreenApp.pkg" "" "app"

  build_component_pkg \
    "com.patchscreen.pkg.auv2" "Library/Audio/Plug-Ins/Components" \
    "${AU_BUNDLE}" "${PKGS_DIR}/PatchScreenBridgeAUv2.pkg" "${AUV2_SCRIPTS}" "auv2"

  build_component_pkg \
    "com.patchscreen.pkg.vst3" "Library/Audio/Plug-Ins/VST3" \
    "${VST3_BUNDLE}" "${PKGS_DIR}/PatchScreenBridgeVST3.pkg" "" "vst3"

  build_component_pkg \
    "com.patchscreen.pkg.clap" "Library/Audio/Plug-Ins/CLAP" \
    "${CLAP_BUNDLE}" "${PKGS_DIR}/PatchScreenBridgeCLAP.pkg" "" "clap"

  RENDERED_DIST="${STAGE_ROOT}/distribution.xml"
  python3 - "${DIST_TEMPLATE}" "${RENDERED_DIST}" "${APP_VERSION}" <<'PYEOF'
import sys
from pathlib import Path
from xml.sax.saxutils import escape

src, dst, ver = sys.argv[1:4]
text = Path(src).read_text(encoding="utf-8")
text = text.replace("__APP_VERSION__", escape(ver, {'"': "&quot;", "'": "&apos;"}))
Path(dst).write_text(text, encoding="utf-8")
PYEOF

  UNSIGNED_PKG="${STAGE_ROOT}/PatchScreen_v${APP_VERSION}-unsigned.pkg"
  rm -f "${PKG_PATH}"
  "${PRODUCTBUILD_BIN}" \
    --distribution "${RENDERED_DIST}" \
    --resources "${PKG_RESOURCES}" \
    --package-path "${PKGS_DIR}" \
    "${UNSIGNED_PKG}"

  if [[ "${INSTALLER_SIGN_IDENTITY}" != "-" ]]; then
    echo "==> Signing PKG with Developer ID Installer ..."
    "${PRODUCTSIGN_BIN}" \
      --sign "${INSTALLER_SIGN_IDENTITY}" \
      --timestamp \
      "${UNSIGNED_PKG}" \
      "${PKG_PATH}"
    "${PKGUTIL_BIN}" --check-signature "${PKG_PATH}"
  else
    mv "${UNSIGNED_PKG}" "${PKG_PATH}"
  fi
fi

# ---------------------------------------------------------------------------
# Step 5: Notarize & staple (when NOTARIZE != 0)
# ---------------------------------------------------------------------------
if [[ "${NOTARIZE}" != "0" ]]; then
  NOTARY_KEYCHAIN_ARGS=()
  if [[ -n "${SIGN_KEYCHAIN_PATH:-}" ]]; then
    NOTARY_KEYCHAIN_ARGS+=(--keychain "${SIGN_KEYCHAIN_PATH}")
  fi
  echo "==> Checking Apple notary service credentials (profile: ${NOTARY_PROFILE}) ..."
  if NOTARY_CHECK="$("${XCRUN_BIN}" notarytool history --keychain-profile "${NOTARY_PROFILE}" "${NOTARY_KEYCHAIN_ARGS[@]}" 2>&1)"; then
    TARGETS_TO_NOTARIZE=()
    if [[ "${BUILD_DMG}" -eq 1 ]]; then TARGETS_TO_NOTARIZE+=("${DMG_PATH}"); fi
    if [[ "${BUILD_PKG}" -eq 1 ]]; then TARGETS_TO_NOTARIZE+=("${PKG_PATH}"); fi

    for artifact in "${TARGETS_TO_NOTARIZE[@]}"; do
      echo "==> Submitting $(basename "${artifact}") for notarization (2-5 min) ..."
      if "${XCRUN_BIN}" notarytool submit "${artifact}" --keychain-profile "${NOTARY_PROFILE}" "${NOTARY_KEYCHAIN_ARGS[@]}" --wait; then
        echo "==> Stapling notarization ticket to $(basename "${artifact}") ..."
        "${XCRUN_BIN}" stapler staple "${artifact}"
        "${XCRUN_BIN}" stapler validate "${artifact}"
        if [[ "${artifact}" == *.dmg ]]; then
          echo "==> Verifying Gatekeeper assessment on mounted $(basename "${artifact}") ..."
          DMG_VERIFY_MOUNT="$(mktemp -d "${TMPDIR:-/tmp}/patchscreen-dmg-verify.XXXXXX")"
          "${HDIUTIL_BIN}" attach "${artifact}" -nobrowse -readonly -mountpoint "${DMG_VERIFY_MOUNT}" -quiet
          "${SPCTL_BIN}" -a -vv "${DMG_VERIFY_MOUNT}/PatchScreen.app"
          "${HDIUTIL_BIN}" detach "${DMG_VERIFY_MOUNT}" -quiet
          rmdir "${DMG_VERIFY_MOUNT}" >/dev/null 2>&1 || true
          DMG_VERIFY_MOUNT=""
        fi
      else
        echo "[build-macos-installers] ERROR: notarization failed for ${artifact} — do not publish." >&2
        echo "  Inspect: xcrun notarytool log <id> --keychain-profile \"${NOTARY_PROFILE}\"" >&2
        exit 1
      fi
    done
  else
    echo "[build-macos-installers] ERROR: Apple's notary service refused the request — do not publish." >&2
    echo "  Apple's answer (profile '${NOTARY_PROFILE}'):" >&2
    printf '%s\n' "${NOTARY_CHECK}" | head -5 | sed 's/^/    /' >&2
    if grep -qi "agreement" <<<"${NOTARY_CHECK}"; then
      echo "  This is an Apple developer account issue, not this Mac or the saved password." >&2
      echo "  Sign in at https://developer.apple.com/account as the account holder and" >&2
      echo "  accept the pending agreement, or renew the membership if it has lapsed." >&2
    else
      echo "  If the profile is missing or rejected, run scripts/CODE_SIGNING.md Step 2" >&2
      echo "  (xcrun notarytool store-credentials) or set NOTARY_PROFILE=<name>." >&2
    fi
    echo "  To build without notarizing (testing only, never to publish), re-run with NOTARIZE=0." >&2
    exit 1
  fi
fi

# ---------------------------------------------------------------------------
# Step 6: Post-notarization Sparkle EdDSA signing
# ---------------------------------------------------------------------------
if [[ "${BUILD_DMG}" -eq 1 ]]; then
  SIGN_UPDATE="${SPARKLE_DIR}/bin/sign_update"
  DMG_BYTES="$(wc -c < "${DMG_PATH}" | tr -d ' ')"
  PUB_DATE="$(date -R)"

  echo ""
  echo "==> Sparkle EdDSA signature (post-notarization, account: ${SPARKLE_ACCOUNT}) for $(basename "${DMG_PATH}") ..."
  SIGN_UPDATE_ARGS=()
  if [[ -n "${SPARKLE_ACCOUNT}" ]]; then
    SIGN_UPDATE_ARGS+=(--account "${SPARKLE_ACCOUNT}")
  fi
  if EDDSA_OUTPUT="$("${SIGN_UPDATE}" "${SIGN_UPDATE_ARGS[@]}" "${DMG_PATH}" 2>&1)"; then
    echo "    ${EDDSA_OUTPUT}"
    echo ""
    echo "==> Ready-to-paste docs/appcast.xml <item>:"
    cat <<APPCAST_ITEM
    <item>
      <title>PatchScreen ${APP_VERSION}</title>
      <description><![CDATA[
        <h2>PatchScreen ${APP_VERSION}</h2>
        <ul>
          <li>Summarize changes here</li>
        </ul>
      ]]></description>
      <pubDate>${PUB_DATE}</pubDate>
      <sparkle:version>${PACKAGED_BUILD}</sparkle:version>
      <sparkle:shortVersionString>${APP_VERSION}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>${MACOSX_DEPLOYMENT_TARGET}</sparkle:minimumSystemVersion>
      <enclosure
        url="https://github.com/EricBintner/PatchScreen/releases/download/v${APP_VERSION}/PatchScreen_v${APP_VERSION}.dmg"
        ${EDDSA_OUTPUT}
        type="application/octet-stream"
      />
    </item>
APPCAST_ITEM
  else
    echo "    [warn] sign_update did not complete: ${EDDSA_OUTPUT}"
    echo "    Generate a Sparkle Ed25519 key pair once with: ${SPARKLE_DIR}/bin/generate_keys --account ${SPARKLE_ACCOUNT}"
    if [[ "${RELEASE_MODE}" -eq 1 && "${SKIP_SPARKLE_SIGN:-0}" != "1" ]]; then
      echo "[build-macos-installers] ERROR: Sparkle EdDSA signing failed in --release mode." >&2
      exit 1
    fi
  fi
fi

echo ""
echo "==> Done!"
if [[ "${BUILD_DMG}" -eq 1 ]]; then
  echo "    DMG : ${DMG_PATH} ($(du -h "${DMG_PATH}" | cut -f1), $(wc -c < "${DMG_PATH}" | tr -d ' ') bytes)"
fi
if [[ "${BUILD_PKG}" -eq 1 ]]; then
  echo "    PKG : ${PKG_PATH} ($(du -h "${PKG_PATH}" | cut -f1), $(wc -c < "${PKG_PATH}" | tr -d ' ') bytes)"
fi
