# macOS Installers & Sparkle 2 Auto-Updater Handoff

This document captures the completed macOS installer (`.dmg` + `.pkg`) and Sparkle 2 auto-updater implementation (patterned after [`EricBintner/PowerMateReborn`](https://github.com/EricBintner/PowerMateReborn)), plus the exact remaining manual steps required to ship the first signed, notarized public release.

> Companion references: [`scripts/SPARKLE_SETUP.md`](../scripts/SPARKLE_SETUP.md) · [`scripts/CODE_SIGNING.md`](../scripts/CODE_SIGNING.md) · [`docs/appcast.xml`](appcast.xml) · [`.github/workflows/release-builds.yml`](../.github/workflows/release-builds.yml)

---

## 1. What Is Implemented & Verified

### Architecture & Decisions
- **Platform scope:** macOS only for now (Universal 2 `arm64 + x86_64`, `MACOSX_DEPLOYMENT_TARGET=10.15`).
- **Installer formats:**
  1. **`PatchScreen_v<VERSION>.dmg`** *(default, matching `PowerMateReborn`)* — drag-install `PatchScreen.app`, `/Applications` symlink, and `DAW-Plugins/` (`AUv2`, `VST3`, `CLAP`, `README.txt`). Also serves as the Sparkle 2 auto-update archive.
  2. **`PatchScreen_v<VERSION>.pkg`** *(opt-in via `--with-pkg`)* — `productbuild` installer with required `PatchScreen.app` (`/Applications`) and selectable `AUv2` (`/Library/Audio/Plug-Ins/Components`), `VST3` (`/Library/Audio/Plug-Ins/VST3`), and `CLAP` (`/Library/Audio/Plug-Ins/CLAP`), all selected by default, with `BundleIsRelocatable=false` and AUv2 `AudioComponentRegistrar` refresh postinstall. Requires a Developer ID Installer certificate for `--release`.
- **Appcast hosting:** GitHub Pages serving `docs/appcast.xml` at `https://ericbintner.github.io/PatchScreen/appcast.xml` (marketing site lives separately on Netlify).
- **Pinned Sparkle 2 version:** **`Sparkle 2.9.6`** (`Sparkle-2.9.6.tar.xz`, SHA256 `52bf9e88cdd972fc0c81501377a880e90d47031bd8ca5462488f843e2609e192`) — the last 2.x release supporting macOS `10.13+`. (Sparkle `2.10+` requires macOS `12.0+`, which would break PatchScreen's `10.15` floor.)
- **Isolated Sparkle Keychain key (`--account patchscreen`):** Public key `2I96eJpHOwI6Q/z6EQZc+joG3S/5Cw5x6tQxzoG5BEk=` committed directly in `packaging/macos/Info.plist.template` (isolated from `PowerMateReborn`'s default `ed25519` account).

### Files Added / Updated
| Path | Purpose |
| :--- | :--- |
| `scripts/fetch-sparkle.sh` | Downloads, SHA256-verifies (archive + all 7 Sparkle 2.9.6 executables on every run, including cache hits), enforces HTTPS/TLS 1.2 + timeouts, guards `rm -rf`, and caches Universal 2 Sparkle 2.9.6 into `target/vendor/sparkle-2.9.6/` (`--check`, `--print-dir`). |
| `packaging/macos/AppIcon.icns` | Multi-resolution macOS icon rendered from the locked `B6` mark (`site/public/favicon.svg`). |
| `packaging/macos/Info.plist.template` | Source-controlled `Info.plist` template with `__APP_VERSION__`, `__APP_BUILD__`, `__MIN_MACOS__`, `__SU_FEED_URL__`, committed `SUPublicEDKey`, `SUEnableAutomaticChecks`, and macOS 15+ Bonjour/Local Network keys (`_patchscreen._tcp`). |
| `packaging/macos/PatchScreen.entitlements` | Non-sandboxed entitlements plist for hardened-runtime Developer ID signing. |
| `packaging/macos/patchscreen_launcher.m` | Objective-C launcher with CLI passthrough, Hub supervision (`:48100`), Main Menu + `PS` status bar item, `Open PatchScreen in Browser` (opens via `[[NSWorkspace sharedWorkspace] openURL:]` so the token never touches `/usr/bin/open` `argv`, validates URL prefix, wipes buffer with `memset_s`), `Open Logs Folder`, `About PatchScreen`, `Check for Updates…`, static-retained ARC delegate & dispatch sources under `-O2 -fobjc-arc`, `O_NOFOLLOW \| O_CLOEXEC` `hub.log`, checked `snprintf` calls, signal-safe TTY reaping, and guarded Sparkle 2 integration (`updaterWillRelaunchApplication:` terminates the Hub child before relaunch). |
| `packaging/macos/pkg/distribution.xml.template` | `installer-gui-script` defining selectable App + AUv2 / VST3 / CLAP choices. |
| `packaging/macos/pkg/resources/{welcome,conclusion}.html` | Self-contained installer screens (zero external URLs/images). |
| `packaging/macos/pkg/scripts/auv2/postinstall` | Sets explicit `PATH="/usr/bin:/bin:/usr/sbin:/sbin"` and runs `/usr/bin/killall -TERM AudioComponentRegistrar >/dev/null 2>&1 \|\| true` after installing the AUv2 bundle. |
| `scripts/build-universal-macos.sh` | Reads version from `Cargo.toml`, builds with `--locked`, XML-escapes generated plugin `Info.plist` files, stamps `AudioComponents[0].version` from semver `(major<<16)\|(minor<<8)\|patch`, and supports `SIGN_IDENTITY` (ad-hoc without `--timestamp`, or Developer ID with `--options runtime --timestamp`). |
| `scripts/bundle-bridge.sh` | Local ad-hoc bridge bundler building with `--locked`, XML-escaping plists, syncing `Info.auv2.plist` versions + `AudioComponents[0].version`, and running `xattr -cr` before `codesign`. |
| `scripts/build-macos-app.sh` | Adds `--with-sparkle` / `--no-sparkle`, builds with `--locked`, optional `PATCHSCREEN_HUB_BIN` reuse (avoids duplicate Hub builds), embeds & rewires `Sparkle.framework` via `install_name_tool`, renders `Info.plist` using template `SUPublicEDKey` (overridable via `PATCHSCREEN_SPARKLE_PUBLIC_KEY`) with stale-bundle version guard, bundles `AppIcon.icns`, signs strictly inside-out (no `--deep` for Developer ID), renames bundled Hub binary to `patchscreen-hub` to avoid macOS case-insensitive APFS collision, and asserts distinct binaries + `PatchScreen --version` passthrough. |
| `scripts/build-macos-installers.sh` | Builds `.dmg` by default (`.pkg` opt-in via `--with-pkg`), quote-escapes XML attributes in `distribution.xml`, enforces pre-package version / release-mode `SUPublicEDKey` / Sparkle load-path / `codesign` checks, disables `.pkg` bundle relocation (`BundleIsRelocatable=false`), runs `notarytool` (supporting `--keychain` when provided; default profile `PowerMate-Notarization2`) + `stapler` + mounted-`.dmg` `spctl` check in `--release` mode with Apple agreement diagnostics, and prints the post-notarization Sparkle `sign_update --account patchscreen` `<item>` block. |
| `docs/appcast.xml` & `scripts/appcast-template.xml` | Valid RSS 2.0 Sparkle 2 appcast channel and release `<item>` template. |
| `scripts/SPARKLE_SETUP.md` & `scripts/CODE_SIGNING.md` | Focused reference guides for Sparkle key/appcast setup, Developer ID signing, notarization, and CI secrets. |
| `.github/workflows/release-builds.yml` | Builds with `--locked`, validates semver `APP_VERSION`, fetches & SHA-256-verifies Sparkle 2.9.6 without `actions/cache`, skips `Swatinem/rust-cache` on `refs/tags/*` release runs, imports Apple signing secrets under `umask 077` with `EXIT` trap cleanup + scoped `-T` keychain ACLs + quoted keychain array + `--keychain` on `notarytool`, and uploads `.dmg` + `.pkg` alongside the `.zip`. |

### Local Verification Completed (Native `arm64` Ad-Hoc Dev Build)
- `bash -n` and `xmllint --noout` passed on all shell scripts, entitlements, appcast XMLs, and plist/distribution templates.
- `patchscreen_launcher.m` compiled cleanly with `clang -O2 -Wall -Wextra -fobjc-arc` both with and without `-DPATCHSCREEN_USE_SPARKLE=1`.
- `./scripts/build-macos-installers.sh --native` succeeded and produced:
  - `target/macos-installers/PatchScreen_v0.1.0.dmg` (10M, `10531601` bytes) — `hdiutil verify` **VALID**, contains `PatchScreen.app` (`PatchScreen` + `patchscreen-hub`), `/Applications` symlink, and `DAW-Plugins/{PatchScreenBridge.component,PatchScreenBridge.vst3,PatchScreenBridge.clap,README.txt}`.
  - `target/macos-installers/PatchScreen_v0.1.0.pkg` (9.0M, `9436435` bytes) — `pkgutil --expand-full` confirmed both `PatchScreen` and `patchscreen-hub`, `relocatable="false"` on all 4 components, and the AUv2 `postinstall` script.
- `PatchScreen.app/Contents/MacOS/PatchScreen --version` exited `0` and returned `patchscreen 0.1.0`.
- `otool -L` confirmed `@executable_path/../Frameworks/Sparkle.framework/Versions/B/Sparkle` (`current version 2.9.6`).
- `codesign --verify --deep --strict` and `plutil -lint` passed (`CFBundleShortVersionString` = `0.1.0`).

---

## 2. Remaining Manual Steps for First Public Release

### Step 1 — One-Time Setup: Sparkle Ed25519 Key & GitHub Pages Appcast

Run on the Mac you will sign releases from:

1. **Fetch Sparkle 2.9.6** (skip if already cached on that Mac):
   ```zsh
   ./scripts/fetch-sparkle.sh
   ```
2. **Generate your Sparkle Ed25519 key pair:**
   ```zsh
   ./target/vendor/sparkle-2.9.6/bin/generate_keys
   ```
   - Saves the **private key** in macOS Keychain and prints a 44-character base64 **public key** (ending in `=`).
   - Back up the private key securely in a password manager (`./target/vendor/sparkle-2.9.6/bin/generate_keys -x sparkle_private.key`, then delete the temp file). If lost, existing installs cannot verify future updates.
3. **Confirm the committed public key & Keychain backup:**
   - The isolated `--account patchscreen` public key `2I96eJpHOwI6Q/z6EQZc+joG3S/5Cw5x6tQxzoG5BEk=` is **already committed** in [`packaging/macos/Info.plist.template`](../packaging/macos/Info.plist.template).
   - Confirm the matching private key exists in Keychain on your signing Mac (`./target/vendor/sparkle-2.9.6/bin/generate_keys --account patchscreen -p`) and keep a secure backup in your password manager (only replace the committed key in `Info.plist.template` if rotating keys).
4. **Enable GitHub Pages for `docs/appcast.xml`:**
   - Open `https://github.com/EricBintner/PatchScreen/settings/pages`
   - **Source:** `Deploy from a branch`
   - **Branch:** `main`, **Folder:** `/docs`, click **Save**
   - Verify `https://ericbintner.github.io/PatchScreen/appcast.xml` loads in a browser (allow 1–2 minutes).

### Step 2 — One-Time Setup: Apple Signing Certificates & Notarization

*(Note: The dev Mac used to build the scripts currently has `0 valid identities` in Keychain. Perform these steps on your signing Mac, or install the certificates there first.)*

1. **Install both Apple Developer ID certificates in Keychain Access** (from https://developer.apple.com/account/resources/certificates/list):
   - **Developer ID Application** — signs `patchscreen-hub`, standalone `patchscreen`, `PatchScreen.app`, Sparkle nested helpers, AUv2/VST3/CLAP plug-ins, and the `.dmg`
   - **Developer ID Installer** — signs the `.pkg` via `productsign`
   - Verify both are visible:
     ```zsh
     security find-identity -v -p codesigning
     security find-identity -v -p basic | grep "Developer ID Installer"
     ```
   - `build-macos-installers.sh --release` defaults to `Developer ID Application: Eric Bintner (FU96NT58N5)` and `Developer ID Installer: Eric Bintner (FU96NT58N5)`. Override via `SIGN_IDENTITY` / `INSTALLER_SIGN_IDENTITY` if needed.
2. **Store `notarytool` credentials:**
   - Create an App-Specific Password at https://account.apple.com (**Sign-In and Security → App-Specific Passwords**), then run:
     ```zsh
     xcrun notarytool store-credentials "PatchScreen-Notarization" \
       --apple-id "YOUR_APPLE_ID_EMAIL" \
       --team-id "FU96NT58N5"
     ```
   - *(Shortcut: if `PowerMate-Notarization2` is already stored on that Mac for the same Apple ID and team `FU96NT58N5`, reuse it via `NOTARY_PROFILE="PowerMate-Notarization2"`.)*
   - Verify readiness:
     ```zsh
     xcrun notarytool history --keychain-profile "PatchScreen-Notarization"
     ```
     If Apple returns `403. A required agreement is missing or has expired`, sign in at https://developer.apple.com/account and accept the pending agreement first.
3. **Ensure both Rust macOS targets are installed** (Universal 2 `arm64 + x86_64`):
   ```zsh
   rustup target add aarch64-apple-darwin x86_64-apple-darwin
   ```

### Step 3 — Build, Sign, Notarize & Publish a Release

1. **Bump version (if needed) in `Cargo.toml` under `[workspace.package]` and tag a clean commit:**
   ```zsh
   git tag v0.1.0
   git push origin main --tags
   ```
2. **Build, sign, notarize, staple, and Sparkle-sign both installers:**
   ```zsh
   PATCHSCREEN_APP_VERSION=0.1.0 ./scripts/build-macos-installers.sh --release
   ```
   Outputs `target/macos-installers/PatchScreen_v0.1.0.dmg`, `target/macos-installers/PatchScreen_v0.1.0.pkg`, and a ready-to-paste `<item>...</item>` XML block with the post-notarization `sparkle:edSignature`, `length`, `pubDate`, and `sparkle:version`.
3. **Run the pre-publish verification checklist:**
   ```zsh
   plutil -p target/macos-app/PatchScreen.app/Contents/Info.plist \
     | grep -E "CFBundleShortVersionString|CFBundleVersion|SUFeedURL|SUPublicEDKey"
   otool -L target/macos-app/PatchScreen.app/Contents/MacOS/PatchScreen | grep Sparkle
   codesign --verify --deep --strict target/macos-app/PatchScreen.app
   pkgutil --check-signature target/macos-installers/PatchScreen_v0.1.0.pkg
   xcrun stapler validate target/macos-installers/PatchScreen_v0.1.0.dmg
   xcrun stapler validate target/macos-installers/PatchScreen_v0.1.0.pkg
   spctl -a -vv target/macos-app/PatchScreen.app
   spctl -a -vv -t install target/macos-installers/PatchScreen_v0.1.0.pkg
   ```
4. **Upload to GitHub Releases:**
   - Open `https://github.com/EricBintner/PatchScreen/releases`, create or edit release `v0.1.0`, attach `PatchScreen_v0.1.0.dmg` and `PatchScreen_v0.1.0.pkg`, and publish.
   - *(If you ever rebuild and re-upload the `.dmg`, re-run `./target/vendor/sparkle-2.9.6/bin/sign_update target/macos-installers/PatchScreen_v0.1.0.dmg` so the appcast matches the exact uploaded bytes.)*
5. **Update the live Sparkle feed:**
   - Paste the printed `<item>...</item>` block at the top of `<channel>` in [`docs/appcast.xml`](appcast.xml) and fill in the release notes bullets.
   - Commit and push:
     ```zsh
     git add docs/appcast.xml
     git commit -m "chore(release): publish v0.1.0 Sparkle appcast"
     git push origin main
     ```

### Step 4 — Optional: Automated Signing & Notarization in GitHub Actions

To let [`.github/workflows/release-builds.yml`](../.github/workflows/release-builds.yml) sign and notarize tagged releases automatically on `macos-latest` runners, add these under **Repo Settings → Secrets and variables → Actions**:

| Name | Kind | Purpose |
| :--- | :--- | :--- |
| `MACOS_APP_CERT_P12` | Secret | Base64-encoded `.p12` containing **Developer ID Application** cert + key |
| `MACOS_APP_CERT_PASSWORD` | Secret | Password for `MACOS_APP_CERT_P12` |
| `MACOS_INSTALLER_CERT_P12` | Secret | Base64-encoded `.p12` containing **Developer ID Installer** cert + key |
| `MACOS_INSTALLER_CERT_PASSWORD` | Secret | Password for `MACOS_INSTALLER_CERT_P12` |
| `MACOS_SIGN_IDENTITY` | Secret | Full identity string (e.g. `Developer ID Application: Eric Bintner (FU96NT58N5)`) |
| `MACOS_INSTALLER_SIGN_IDENTITY` | Secret | Full identity string (e.g. `Developer ID Installer: Eric Bintner (FU96NT58N5)`) |
| `APPLE_ID` | Secret | Apple ID email for `notarytool` |
| `APPLE_TEAM_ID` | Secret | 10-character Apple Team ID |
| `APPLE_APP_PASSWORD` | Secret | App-specific password for `notarytool` |
| `PATCHSCREEN_SPARKLE_PUBLIC_KEY` | Variable | 44-char base64 Sparkle Ed25519 public key |

After a tagged CI run attaches the signed/notarized `.dmg` to GitHub Releases, download that exact `.dmg`, run `sign_update` on it locally, and commit the updated [`docs/appcast.xml`](appcast.xml).

---

## 3. Key Safeguards & Pitfalls Recorded

- **Sparkle `2.9.6` vs `2.10+`:** Stay pinned to `2.9.6` (`10.13+`) unless PatchScreen raises `MACOSX_DEPLOYMENT_TARGET` to `12.0+`.
- **Case-insensitive APFS collision (`patchscreen-hub`):** Inside `PatchScreen.app/Contents/MacOS/`, the Rust Hub binary is named `patchscreen-hub` (not `patchscreen`) so it never collides with the `PatchScreen` launcher executable. `build-macos-app.sh` checks both inode distinctness and `PatchScreen --version` passthrough.
- **No `.pkg` bundle relocation:** Every component `.pkg` sets `BundleIsRelocatable=false` so macOS Installer never overwrites copies inside `target/` or `~/Downloads`.
- **Inside-out Developer ID signing (no `--deep`):** Sign `patchscreen-hub`, Sparkle nested XPCs/helpers (`Installer.xpc`, `Downloader.xpc`, `Autoupdate`, `Updater.app`), `Sparkle.framework`, then `PatchScreen.app` with `--options runtime --timestamp`. Never pass `--timestamp` on ad-hoc `-` signatures, and never swallow `codesign` errors with `|| true`.
- **Post-notarization `sign_update`:** Always compute `sparkle:edSignature` and `length` on the final notarized and stapled `.dmg`.
- **Guarded Sparkle startup:** `PatchScreenAppDelegate` leaves Sparkle disabled (greyed-out menu item, zero error sheets) unless running inside a `.app` bundle with a valid `https://` `SUFeedURL` and a non-placeholder 44-char base64 `SUPublicEDKey`.

---

## 4. Security & Release Hardening Follow-Ups

See [`docs/SECURITY-AND-ARCHITECTURE-AUDIT.md`](SECURITY-AND-ARCHITECTURE-AUDIT.md) for the full Pass 3 audit ledger. Remaining packaging/release decisions awaiting owner sign-off:

- **App Sandbox posture (`BP-A02`):** Confirm keeping Hardened Runtime + `app-sandbox: false` on direct-distributed `PatchScreen.app` (vs. future App Group + sandboxed Sparkle XPC).
- **AUv2 `hubs/` sandbox exception (`BP-A02`):** Decide whether sandboxed AUv2 hosts should also receive `temporary-exception.files.home-relative-path.read-only` for `/.patchscreen/hubs/` (for remote LAN Hub tokens).
- **Sparkle 2.9.6 floor vs. Bridge plugin skew (`BP-A03`):** Revisit macOS 10.15 vs. 12+ floor for Sparkle 2.10+ updates, and consider reporting `bridge_version` in `WireMessage::Hello` so the UI alerts users when auto-updating `PatchScreen.app` leaves installed DAW plugins behind.
- **CI action SHA-pinning & `NOTARY_PROFILE` default (`BP-A06`):** Pin remaining mutable `@v4` `actions/*` tags to full 40-char commit SHAs, extract shared `scripts/lib-macos.sh` helpers, and replace the hardcoded personal default `NOTARY_PROFILE="PowerMate-Notarization2"` in `scripts/build-macos-installers.sh`.
