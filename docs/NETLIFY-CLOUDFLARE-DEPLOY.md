# Deploying `patchscreen.app` (Netlify + Cloudflare + `--deploy` Gate)

`site/` is deployed as a **prebuilt static bundle (`site/dist/`)** from GitHub Actions ([`.github/workflows/deploy-site.yml`](../.github/workflows/deploy-site.yml)) to **Netlify**, with **`patchscreen.app`** DNS managed on **Cloudflare**.

Ordinary `git push` commands **never** deploy the website. A deploy happens **only** when the pushed `HEAD` commit on `main` carries `--deploy` (or `[deploy]`), or when you trigger the workflow manually in GitHub Actions.

---

## 1. One-Time Setup Checklist

### Step A — Create a Manual Site on Netlify (Do NOT Connect Git Auto-Deploy)

Because GitHub Actions builds and tests `site/` for free and uploads the prebuilt `site/dist/` bundle, **do not** link Netlify's Git Continuous Deployment (which would consume Netlify build credits and try to watch pushes directly):

1. Open [app.netlify.com](https://app.netlify.com) (or run `npx netlify-cli login && npx netlify-cli sites:create --name patchscreen`).
   - In the Netlify dashboard: **Projects → Add new project → Deploy manually** (drag `site/dist` once if prompted, or create via `npx netlify-cli sites:create --name patchscreen`).
2. Copy two values from Netlify:
   - **`NETLIFY_SITE_ID`**: **Project configuration → General → Project details → Project ID** (UUID).
   - **`NETLIFY_AUTH_TOKEN`**: **User avatar (top-right) → User settings → Applications → Personal access tokens → New access token**.
3. Note your Netlify subdomain (e.g., `patchscreen.netlify.app`).

### Step B — Add the Two Secrets to GitHub

1. Open [`https://github.com/EricBintner/PatchScreen/settings/secrets/actions`](https://github.com/EricBintner/PatchScreen/settings/secrets/actions).
2. Click **New repository secret** and add:
   - `NETLIFY_AUTH_TOKEN` = your Netlify personal access token
   - `NETLIFY_SITE_ID` = your Netlify project ID

### Step C — Attach `patchscreen.app` in Netlify

1. In Netlify: **Project configuration → Domain management → Domains → Add a domain**.
2. Enter `patchscreen.app`, click **Verify**, and confirm **Add domain** (Netlify automatically adds both `patchscreen.app` as primary and `www.patchscreen.app` redirecting to `patchscreen.app`).
3. Leave **Netlify DNS** skipped — keep **Cloudflare Registrar's nameservers** (Cloudflare Registrar requires Cloudflare nameservers).

### Step D — Point Cloudflare DNS to Netlify (**DNS Only / Gray Cloud**)

> **Important (`.app` HSTS + Let's Encrypt):** `.app` is on Chrome/Safari/Firefox's HSTS preload list, so browsers refuse HTTP on `patchscreen.app` until TLS is active. Keep both records set to **DNS only (gray cloud)** so Netlify's Let's Encrypt ACME HTTP-01 challenge completes immediately without Cloudflare proxy interference or double-CDN stale caching.

1. Open [dash.cloudflare.com](https://dash.cloudflare.com) → select **`patchscreen.app`** → **DNS → Records**.
2. Remove any default Registrar parking `A` / `AAAA` / `CNAME` records on `@` or `www`.
3. Add these two **DNS only (gray cloud — Proxy status OFF)** records (replace `<your-site>.netlify.app` with your actual `.netlify.app` hostname):

| Type | Name | Target | Proxy Status | TTL |
| :--- | :--- | :--- | :--- | :--- |
| **`CNAME`** | `@` | `apex-loadbalancer.netlify.com` | **DNS only** *(gray cloud)* | Auto |
| **`CNAME`** | `www` | `<your-site>.netlify.app` | **DNS only** *(gray cloud)* | Auto |

*(Cloudflare automatically applies **CNAME Flattening** at the `@` apex. If you prefer an `A` record at `@`, point `A` `@` → `75.2.60.5` with **DNS only**.)*

4. Back in Netlify → **Domain management → HTTPS**, click **Verify DNS configuration** (and **Provision certificate** if it hasn't started automatically). Certificate issuance usually finishes within 1–5 minutes once the gray-cloud records propagate.

---

## 2. Everyday Deploy Workflow (`--deploy` Only)

### Normal Pushes (No Website Deploy)
Push code, synth profiles, panels, or WIP site commits as usual:

```zsh
git push
# or
./scripts/push.sh
```

GitHub Actions immediately skips `Deploy Website to Netlify` (`0s`, `0` deploys).

### Deploy Pushes (`--deploy`)
Use any of these three ways when you want `main` deployed to `https://patchscreen.app`:

1. **Push with the `--deploy` flag via `scripts/push.sh`:**
   ```zsh
   ./scripts/push.sh --deploy
   ```
   *(If `HEAD` doesn't already have `--deploy` or `[deploy]` in its commit message, `scripts/push.sh` appends an empty `chore(site): deploy patchscreen.app --deploy` trigger commit on `main` and pushes.)*

2. **Include `--deploy` (or `[deploy]`) directly in your commit message on `main`:**
   ```zsh
   git commit -m "feat(site): update setup copy --deploy"
   git push
   ```

3. **One-click manual trigger on GitHub:**
   - Open **Actions → Deploy Website to Netlify → Run workflow** on `main`.

*(Optional terminal shortcut — lets `git pushd` run `./scripts/push.sh --deploy` from anywhere in the repo:)*
```zsh
git config alias.pushd '!f() { "$(git rev-parse --show-toplevel)/scripts/push.sh" --deploy "$@"; }; f'
```

---

## 3. Post-Deploy Verification

Once the first deploy finishes and Netlify HTTPS shows active:

```zsh
curl -sI https://patchscreen.app/ | grep -iE 'HTTP/|strict-transport|content-security-policy|server'
curl -sI https://www.patchscreen.app/ | grep -iE 'HTTP/|location'
curl -sI https://patchscreen.app/setup/ | grep -iE 'HTTP/'
curl -sI https://patchscreen.app/nonexistent-route | grep -iE 'HTTP/'
```

Expected:
- `https://patchscreen.app/` → `HTTP/2 200` (`server: Netlify`, `content-security-policy: frame-ancestors 'self' https://ericbintner.com …`)
- `https://www.patchscreen.app/` → `301` redirect to `https://patchscreen.app/`
- `https://patchscreen.app/setup/` → `HTTP/2 200`
- `https://patchscreen.app/nonexistent-route` → `HTTP/2 404` (World B 404 page)
