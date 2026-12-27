# macOS Code Signing & Notarization Guide (PatchScreen)

PatchScreen ships a signed, notarized macOS Universal 2 (`arm64` + `x86_64`, `MACOSX_DEPLOYMENT_TARGET=10.15`) `.dmg` installer by default (matching `PowerMateReborn`):

- **`PatchScreen_vX.Y.Z.dmg`** *(default)* — drag-install `PatchScreen.app`, `/Applications` symlink, and optional `DAW-Plugins/` folder. Also used as the **Sparkle 2** auto-update archive.
- **`PatchScreen_vX.Y.Z.pkg`** *(optional, `--with-pkg`)* — one-click installer with selectable components (requires a **Developer ID Installer** certificate in Keychain):
  - `PatchScreen.app` → `/Applications` (required)
  - `PatchScreenBridge.component` (AUv2) → `/Library/Audio/Plug-Ins/Components` (refreshes `AudioComponentRegistrar`)
  - `PatchScreenBridge.vst3` (VST3) → `/Library/Audio/Plug-Ins/VST3`
  - `PatchScreenBridge.clap` (CLAP) → `/Library/Audio/Plug-Ins/CLAP`

Without Developer ID signing and notarization, macOS Gatekeeper blocks downloaded installers.

---

## Prerequisites

1. **Apple Developer Program** membership ($99/yr) — https://developer.apple.com/programs/
2. **Xcode Command Line Tools** — `xcode-select --install`
3. **Both certificates** installed in Keychain Access:
   - **Developer ID Application** — signs `patchscreen-hub` (inside `PatchScreen.app`), standalone `patchscreen`, `PatchScreen.app`, Sparkle nested helpers, DAW plug-ins, and the `.dmg`
   - **Developer ID Installer** — signs the `.pkg` (`productsign`)

Verify both identities are visible:

```zsh
security find-identity -v -p codesigning
security find-identity -v -p basic | grep "Developer ID Installer"
```

---

## Step 1: Verify `notarytool` Credentials

`build-macos-installers.sh` defaults to `NOTARY_PROFILE="PowerMate-Notarization2"` (already configured for team `FU96NT58N5` on the release Mac). To store a separate profile instead, create an **App-Specific Password** at https://account.apple.com (Sign-In and Security → App-Specific Passwords), then run:

```zsh
xcrun notarytool store-credentials "PatchScreen-Notarization" \
  --apple-id "your@email.com" \
  --team-id "FU96NT58N5"
```

Test readiness without building:

```zsh
xcrun notarytool history --keychain-profile "PowerMate-Notarization2"
```

> If Apple responds with `403. A required agreement is missing or has expired`, sign in at https://developer.apple.com/account as the account holder and accept the pending agreement before retrying.

---

## Step 2: Build, Sign, Notarize & Staple

Ensure your Sparkle Ed25519 key pair is set up first (see [`scripts/SPARKLE_SETUP.md`](SPARKLE_SETUP.md)), then run from a clean checkout of the release tag:

```zsh
git fetch --tags
git checkout vX.Y.Z

# Optional overrides if using a different identity, notary profile, or Sparkle account:
# export SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)"
# export INSTALLER_SIGN_IDENTITY="Developer ID Installer: Your Name (TEAMID)"
# export NOTARY_PROFILE="PowerMate-Notarization2"
# export SPARKLE_ACCOUNT="patchscreen"

PATCHSCREEN_APP_VERSION=X.Y.Z ./scripts/build-macos-installers.sh --release
# Add --with-pkg only if a Developer ID Installer cert is installed in Keychain.
```

For local testing without Developer ID certs or notarization:

```zsh
./scripts/build-macos-installers.sh --native
```

*(Never pass `--timestamp` or `--options runtime` on ad-hoc `-` signatures; the scripts handle that automatically. Never publish ad-hoc builds.)*

---

## Step 3: Pre-Publish Verification Checklist

Before uploading to GitHub Releases, verify the exact artifacts built in Step 2:

```zsh
# 1. Info.plist version & Sparkle public key (stale-bundle check)
plutil -p target/macos-app/PatchScreen.app/Contents/Info.plist \
  | grep -E "CFBundleShortVersionString|CFBundleVersion|SUFeedURL|SUPublicEDKey"

# 2. Sparkle load path points inside the bundle
otool -L target/macos-app/PatchScreen.app/Contents/MacOS/PatchScreen | grep Sparkle

# 3. Strict signatures on app and DAW plug-ins (plus .pkg if built with --with-pkg)
codesign --verify --deep --strict target/macos-app/PatchScreen.app
codesign --verify --deep --strict target/universal/PatchScreenBridge.component
codesign --verify --deep --strict target/universal/PatchScreenBridge.vst3
codesign --verify --deep --strict target/universal/PatchScreenBridge.clap
# pkgutil --check-signature target/macos-installers/PatchScreen_vX.Y.Z.pkg

# 4. Notarization ticket & Gatekeeper assessment (build-macos-installers.sh also checks mounted .dmg)
xcrun stapler validate target/macos-installers/PatchScreen_vX.Y.Z.dmg
# xcrun stapler validate target/macos-installers/PatchScreen_vX.Y.Z.pkg
# spctl -a -vv /Volumes/PatchScreen/PatchScreen.app  # after mounting the notarized .dmg
```

---

## Step 4: GitHub Actions CI Secrets (Optional Automated Signing)

In `.github/workflows/release-builds.yml`, the `macos-universal2` job builds **ad-hoc** artifacts cleanly by default if no signing secrets are set. To enable automated Developer ID signing and notarization in CI, configure these repository secrets/variables:

| Name | Kind | Purpose |
| :--- | :--- | :--- |
| `MACOS_APP_CERT_P12` | Secret | Base64-encoded `.p12` containing **Developer ID Application** cert + private key |
| `MACOS_APP_CERT_PASSWORD` | Secret | Password for `MACOS_APP_CERT_P12` |
| `MACOS_INSTALLER_CERT_P12` | Secret | Base64-encoded `.p12` containing **Developer ID Installer** cert + private key (optional if same `.p12`) |
| `MACOS_INSTALLER_CERT_PASSWORD` | Secret | Password for `MACOS_INSTALLER_CERT_P12` |
| `MACOS_SIGN_IDENTITY` | Secret | Full identity string, e.g. `Developer ID Application: Eric Bintner (FU96NT58N5)` |
| `MACOS_INSTALLER_SIGN_IDENTITY` | Secret | Full identity string, e.g. `Developer ID Installer: Eric Bintner (FU96NT58N5)` |
| `APPLE_ID` | Secret | Apple ID email for `notarytool` |
| `APPLE_TEAM_ID` | Secret | 10-character Apple Team ID |
| `APPLE_APP_PASSWORD` | Secret | App-specific password for `notarytool` |
| `PATCHSCREEN_SPARKLE_PUBLIC_KEY` | Variable | 44-char base64 Sparkle Ed25519 public key embedded into `Info.plist` |

*(Sparkle EdDSA DMG signing for `docs/appcast.xml` can continue to run locally via `sign_update` or later via a CI secret.)*
