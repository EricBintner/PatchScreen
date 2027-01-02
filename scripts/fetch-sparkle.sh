#!/usr/bin/env bash
# PatchScreen — Pinned Sparkle 2.9.6 Vendor Fetcher
#
# Pins Sparkle 2.9.6 (last 2.x release supporting macOS 10.13+; 2.10+ requires 12.0+)
# to preserve PatchScreen's MACOSX_DEPLOYMENT_TARGET=10.15 support.
#
# Usage:
#   ./scripts/fetch-sparkle.sh            # Download, verify SHA256, and extract if missing
#   ./scripts/fetch-sparkle.sh --check    # Exit 0 if valid verified cache exists, 1 otherwise
#   ./scripts/fetch-sparkle.sh --print-dir # Ensure fetched/verified, then print dir to stdout
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SPARKLE_VERSION="2.9.6"
SPARKLE_URL="https://github.com/sparkle-project/Sparkle/releases/download/${SPARKLE_VERSION}/Sparkle-${SPARKLE_VERSION}.tar.xz"
SPARKLE_SHA256="52bf9e88cdd972fc0c81501377a880e90d47031bd8ca5462488f843e2609e192"
# Pinned SHA-256 digests of the extracted Sparkle 2.9.6 executables (verified on every cache hit).
SPARKLE_BIN_HASHES=(
  "af5e78fd89e26dedda1bbbe96221fd7e87abdbc58b4802e470f3157d5966bc5a  Sparkle.framework/Versions/B/Sparkle"
  "3fcecad5bccd77b920f122cb6b226bd43bad351fc4001d11f8624caef624e57a  Sparkle.framework/Versions/B/Autoupdate"
  "06a959c52f345b25e2c11dc2e229302a1a702873c81406b1944c15ca2819d200  Sparkle.framework/Versions/B/Updater.app/Contents/MacOS/Updater"
  "ee709ff01182fdc5a38d2679d495ccf5c0e7bd3607f1d047e0d28c8184cfa4bb  Sparkle.framework/Versions/B/XPCServices/Downloader.xpc/Contents/MacOS/Downloader"
  "46ae21bd526adf6c25789bbc0c9398cb2fe2201866b7ce3a314b90bdb1cb77ee  Sparkle.framework/Versions/B/XPCServices/Installer.xpc/Contents/MacOS/Installer"
  "bfb52400c3da18bb4c251ac4818c2c2e1e31c2e649a45b31c11109b6e57b34ad  bin/sign_update"
  "2d18ed3a9c744e58150513d9b2e3c2eb76fd0b9621e3e4678d46dd972547e8fe  bin/generate_keys"
)
SPARKLE_DIR="${PATCHSCREEN_SPARKLE_DIR:-${REPO_ROOT}/target/vendor/sparkle-${SPARKLE_VERSION}}"

MODE="fetch"
for arg in "$@"; do
  case "${arg}" in
    --check)
      MODE="check"
      ;;
    --print-dir)
      MODE="print-dir"
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/fetch-sparkle.sh [--check | --print-dir]

Downloads and verifies Sparkle 2.9.6 (macOS 10.13+ Universal 2) into
target/vendor/sparkle-2.9.6 (override with PATCHSCREEN_SPARKLE_DIR).

Options:
  --check      Verify an already-cached Sparkle directory (exit 0 if valid, 1 otherwise)
  --print-dir  Ensure Sparkle is fetched and verified, then print its path to stdout
EOF
      exit 0
      ;;
    *)
      echo "[fetch-sparkle] ERROR: unknown argument '${arg}' (try --help)" >&2
      exit 2
      ;;
  esac
done

verify_sparkle_dir() {
  local dir="$1"
  local fw_bin="${dir}/Sparkle.framework/Versions/B/Sparkle"
  local sign_tool="${dir}/bin/sign_update"
  local gen_tool="${dir}/bin/generate_keys"

  if [[ ! -d "${dir}/Sparkle.framework" ]]; then
    return 1
  fi
  if [[ ! -f "${fw_bin}" ]]; then
    return 1
  fi
  if [[ ! -x "${sign_tool}" || ! -x "${gen_tool}" ]]; then
    return 1
  fi
  local info_out
  if ! info_out="$(lipo -info "${fw_bin}" 2>/dev/null)"; then
    return 1
  fi
  if [[ "${info_out}" != *"x86_64"* || "${info_out}" != *"arm64"* ]]; then
    return 1
  fi
  if ! command -v shasum >/dev/null 2>&1; then
    return 1
  fi
  local entry expected_hash rel_path actual_hash
  for entry in "${SPARKLE_BIN_HASHES[@]}"; do
    expected_hash="${entry%%  *}"
    rel_path="${entry#*  }"
    if [[ ! -f "${dir}/${rel_path}" || -L "${dir}/${rel_path}" ]]; then
      return 1
    fi
    actual_hash="$(shasum -a 256 "${dir}/${rel_path}" | awk '{ print $1 }')"
    if [[ "${actual_hash}" != "${expected_hash}" ]]; then
      return 1
    fi
  done
  return 0
}

if [[ "${MODE}" == "check" ]]; then
  if verify_sparkle_dir "${SPARKLE_DIR}"; then
    echo "[fetch-sparkle] OK: Sparkle ${SPARKLE_VERSION} verified at ${SPARKLE_DIR}" >&2
    exit 0
  fi
  echo "[fetch-sparkle] MISSING or INVALID cache at ${SPARKLE_DIR}" >&2
  exit 1
fi

if verify_sparkle_dir "${SPARKLE_DIR}"; then
  echo "[fetch-sparkle] Using cached Sparkle ${SPARKLE_VERSION} at ${SPARKLE_DIR}" >&2
  if [[ "${MODE}" == "print-dir" ]]; then
    printf '%s\n' "${SPARKLE_DIR}"
  fi
  exit 0
fi

for tool in curl shasum tar lipo; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "[fetch-sparkle] ERROR: required tool '${tool}' not found on PATH" >&2
    exit 1
  fi
done

PARENT_DIR="$(dirname "${SPARKLE_DIR}")"
mkdir -p "${PARENT_DIR}"
TMP_ROOT="$(mktemp -d "${PARENT_DIR}/.sparkle-fetch.XXXXXX")"
cleanup() {
  rm -rf "${TMP_ROOT}"
}
trap cleanup EXIT

TARBALL="${TMP_ROOT}/Sparkle-${SPARKLE_VERSION}.tar.xz"
EXTRACT_DIR="${TMP_ROOT}/extract"
mkdir -p "${EXTRACT_DIR}"

echo "[fetch-sparkle] Downloading ${SPARKLE_URL} ..." >&2
curl --proto '=https' --tlsv1.2 --connect-timeout 15 --max-time 300 \
  -fSL --retry 3 --retry-delay 2 -o "${TARBALL}" "${SPARKLE_URL}"

ACTUAL_SHA256="$(shasum -a 256 "${TARBALL}" | awk '{ print $1 }')"
if [[ "${ACTUAL_SHA256}" != "${SPARKLE_SHA256}" ]]; then
  echo "[fetch-sparkle] ERROR: SHA256 mismatch for Sparkle-${SPARKLE_VERSION}.tar.xz" >&2
  echo "  expected: ${SPARKLE_SHA256}" >&2
  echo "  actual  : ${ACTUAL_SHA256}" >&2
  exit 1
fi
echo "[fetch-sparkle] SHA256 verified: ${ACTUAL_SHA256}" >&2

echo "[fetch-sparkle] Extracting Sparkle ${SPARKLE_VERSION} ..." >&2
tar -xJf "${TARBALL}" -C "${EXTRACT_DIR}"

if ! verify_sparkle_dir "${EXTRACT_DIR}"; then
  echo "[fetch-sparkle] ERROR: extracted Sparkle archive failed verification (missing framework, tools, or Universal 2 slices)" >&2
  exit 1
fi

if [[ -z "${SPARKLE_DIR}" || "${SPARKLE_DIR}" == "/" || "${SPARKLE_DIR}" == "${HOME:-}" ]]; then
  echo "[fetch-sparkle] ERROR: refusing unsafe SPARKLE_DIR '${SPARKLE_DIR}'" >&2
  exit 1
fi
rm -rf "${SPARKLE_DIR}"
mv "${EXTRACT_DIR}" "${SPARKLE_DIR}"
echo "[fetch-sparkle] Installed Sparkle ${SPARKLE_VERSION} -> ${SPARKLE_DIR}" >&2

if [[ "${MODE}" == "print-dir" ]]; then
  printf '%s\n' "${SPARKLE_DIR}"
fi
