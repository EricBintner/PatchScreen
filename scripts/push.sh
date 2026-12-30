#!/usr/bin/env bash
# Push helper for PatchScreen with explicit `--deploy` gating for patchscreen.app.
#
# Usage:
#   ./scripts/push.sh                    # Normal git push (does NOT deploy the website)
#   ./scripts/push.sh --deploy           # Push `main` and trigger website deploy on Netlify
#   ./scripts/push.sh --deploy origin    # Same, forwarding remaining args to `git push`
#
# How `--deploy` works:
#   - `.github/workflows/deploy-site.yml` (and `netlify.toml` `[build].ignore`) skip every
#     push unless the HEAD commit message on `main` contains `--deploy` (or `[deploy]`).
#   - If HEAD's commit message already contains `--deploy` or `[deploy]`, this script pushes
#     as-is without adding an extra commit.
#   - Otherwise, `--deploy` appends an empty trigger commit (`chore(site): deploy --deploy`)
#     on `main` and pushes so production deploys without rewriting existing commit SHAs.
set -euo pipefail

DEPLOY=0
PUSH_ARGS=()

for arg in "$@"; do
  case "$arg" in
    --deploy)
      DEPLOY=1
      ;;
    -h|--help)
      sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      PUSH_ARGS+=("$arg")
      ;;
  esac
done

if [ "$DEPLOY" -eq 0 ]; then
  if [ "${#PUSH_ARGS[@]}" -gt 0 ]; then
    exec git push "${PUSH_ARGS[@]}"
  else
    exec git push
  fi
fi

BRANCH="$(git symbolic-ref --quiet --short HEAD || true)"
if [ "$BRANCH" != "main" ]; then
  echo "error: --deploy only deploys from 'main' (currently on '${BRANCH:-detached HEAD}')." >&2
  echo "       Merge your changes into 'main' first, then run: ./scripts/push.sh --deploy" >&2
  exit 1
fi

HEAD_MSG="$(git log -1 --pretty=%B HEAD)"
if printf '%s\n' "$HEAD_MSG" | grep -qE '(^|[[:space:]])(--deploy|\[deploy\])([[:space:]]|$)'; then
  echo "==> HEAD commit already carries deploy flag; pushing main..."
else
  echo "==> Creating empty deploy-trigger commit on main (--deploy)..."
  git commit --allow-empty -m "chore(site): deploy patchscreen.app --deploy"
fi

if [ "${#PUSH_ARGS[@]}" -gt 0 ]; then
  exec git push "${PUSH_ARGS[@]}"
else
  exec git push origin main
fi
