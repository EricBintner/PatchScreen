# Sparkle 2 Auto-Update Setup Guide (PatchScreen)

PatchScreen uses **Sparkle 2.9.6** (the last Sparkle 2.x release supporting macOS `10.13+`, preserving PatchScreen's `MACOSX_DEPLOYMENT_TARGET=10.15` floor) for macOS auto-updates, following the same GitHub Pages appcast pattern as `PowerMateReborn`.

> **Safety Guard:** `PatchScreen.app` only starts Sparkle when running inside a `.app` bundle **and** `SUFeedURL` starts with `https://` **and** `SUPublicEDKey` is a valid 44-character base64 Ed25519 public key (no `REPLACE_WITH` placeholder). Until you configure a real key, the updater stays safely disabled and **Check for Updates…** is greyed out with zero blocking error dialogs.

---

## Step 1: Fetch Pinned Sparkle 2.9.6

```zsh
./scripts/fetch-sparkle.sh
```

This downloads `Sparkle-2.9.6.tar.xz` into `target/vendor/sparkle-2.9.6/`, verifies its SHA256 (`52bf9e88cdd972fc0c81501377a880e90d47031bd8ca5462488f843e2609e192`), and checks that `Sparkle.framework` contains both `x86_64` and `arm64` slices.

---

## Step 2: Generate an Isolated Ed25519 Key Pair

Use `--account patchscreen` so PatchScreen's key stays isolated in Keychain from other apps (such as `PowerMateReborn`'s default `ed25519` account):

```zsh
./target/vendor/sparkle-2.9.6/bin/generate_keys --account patchscreen
```

This prints your **Ed25519 public key** and stores the **private key** securely in your macOS Keychain.

1. Commit the public key in `SUPublicEDKey` inside [`packaging/macos/Info.plist.template`](../packaging/macos/Info.plist.template) (single source of truth for local and CI builds).
   - Current key: `2I96eJpHOwI6Q/z6EQZc+joG3S/5Cw5x6tQxzoG5BEk=`
2. Optionally set the same value as a GitHub Actions repository variable named `PATCHSCREEN_SPARKLE_PUBLIC_KEY` to override the template.
3. Never commit or share the private key. Back it up securely to a password manager if needed (`generate_keys --account patchscreen -x <file>`, then delete the temp file).

*(Check the public key for case-sensitive typos before releasing — see `PowerMateReborn`'s release post-mortem.)*

---

## Step 3: Enable GitHub Pages for `docs/appcast.xml`

1. Open `https://github.com/EricBintner/PatchScreen/settings/pages`
2. Set **Source** to **Deploy from a branch**
3. Select branch **`main`** and folder **`/docs`**
4. Confirm [`docs/appcast.xml`](../docs/appcast.xml) is live at:
   `https://ericbintner.github.io/PatchScreen/appcast.xml`

---

## Step 4: Build, Notarize, and Sign a Release

Run the full release installer build (see [`scripts/CODE_SIGNING.md`](CODE_SIGNING.md) for Developer ID & `notarytool` setup):

```zsh
PATCHSCREEN_APP_VERSION=0.1.0 ./scripts/build-macos-installers.sh --release
```

After notarization and stapling complete, `build-macos-installers.sh` automatically runs:

```zsh
./target/vendor/sparkle-2.9.6/bin/sign_update --account patchscreen target/macos-installers/PatchScreen_v0.1.0.dmg
```

and prints a ready-to-paste `<item>` XML block containing the exact `sparkle:edSignature`, `length`, `pubDate`, `sparkle:version`, and `sparkle:shortVersionString`.

---

## Step 5: Publish the Release & Update `docs/appcast.xml`

1. Create a GitHub Release tagged `vX.Y.Z`.
2. Upload `PatchScreen_vX.Y.Z.dmg` (and optional `PatchScreen_vX.Y.Z.pkg` / `SHA256SUMS.txt`).
3. Paste the printed `<item>` block at the top of `<channel>` in [`docs/appcast.xml`](../docs/appcast.xml) (newest first).
4. Commit and push `docs/appcast.xml`.

> **Important:** The `sparkle:edSignature` and `length` cover the **exact** final notarized/stapled `.dmg` bytes. If you ever rebuild or re-upload the `.dmg`, regenerate `sign_update --account patchscreen` and update `docs/appcast.xml` in the same commit.

> **Note:** Sparkle `.dmg` updates replace `/Applications/PatchScreen.app` only and do **not** touch `/Library/Audio/Plug-Ins/{Components,VST3,CLAP}`. Keep the Hub↔Bridge protocol backwards-compatible, and ask users to copy updated bundles from `DAW-Plugins/` only when a bridge plug-in update is required.

---

## Troubleshooting

- **"Check for Updates…" is disabled** — Confirm `Info.plist` contains a real 44-character base64 `SUPublicEDKey` (no `REPLACE_WITH` placeholder) and `SUFeedURL` starts with `https://`.
- **Signature mismatch on update** — Re-run `sign_update` on the exact uploaded `.dmg` and verify `SUPublicEDKey` matches the Keychain key that signed it.
- **Port `:48100` stays busy during update** — `PatchScreenAppDelegate` implements `updaterWillRelaunchApplication:` to call `terminate_hub_child()` before Sparkle replaces the bundle and relaunches.
