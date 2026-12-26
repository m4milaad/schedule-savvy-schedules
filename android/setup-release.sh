#!/usr/bin/env bash
# Makes the key that signs Android releases, once, and gives it to GitHub. Run it from Git Bash with `gh` signed in.
# The key stays in .acadex/signing-key next to the project folder, outside git. Keep a copy somewhere safe: without it, installed apps can never be updated.
# In GitHub Actions it only makes a throwaway key, so test builds go through the same steps.
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
# The main checkout's parent, so a git worktree finds the same key instead of making a second one.
dir="$(cd "$root" && dirname "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")")/.acadex/signing-key"
[ -z "${GITHUB_ACTIONS:-}" ] || dir="$HOME/.acadex"
mkdir -p "$dir" && cd "$dir"

if [ ! -e release.env ]; then
  pass="$(openssl rand -hex 24)"; export pass
  # Git Bash would turn "/CN=" into a Windows path.
  MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:4096 -sha256 -days 10950 -nodes -subj "/CN=Acadex" -keyout key.tmp -out cert.tmp 2>/dev/null
  openssl pkcs12 -export -inkey key.tmp -in cert.tmp -name acadex -out acadex-release.keystore -passout env:pass
  rm key.tmp cert.tmp
  printf 'RELEASE_STORE_PASSWORD=%s\nRELEASE_KEY_ALIAS=acadex\nRELEASE_KEY_PASSWORD=%s\n' "$pass" "$pass" > release.env
  echo "Made a new signing key in $dir"
fi
[ -z "${GITHUB_ACTIONS:-}" ] || exit 0

cd "$root"
base64 -w0 "$dir/acadex-release.keystore" | gh secret set RELEASE_KEYSTORE
sed -n 's/^RELEASE_STORE_PASSWORD=//p' "$dir/release.env" | tr -d '\n' | gh secret set RELEASE_PASSWORD

# These end up inside every website and app build, so they are plain variables, not secrets.
for name in VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY VITE_CHATBOT_API_URL VITE_APP_URL; do
  value="$(sed -n "s/^$name=//p" .env | tr -d "\r\"'")"
  # An address on this laptop would not work on a phone.
  if [ -n "$value" ] && [[ "$value" != *localhost* ]]; then gh variable set "$name" --body "$value"; fi
done

if grep -q '"com.acadex.app"' android/app/google-services.json 2>/dev/null; then
  gh secret set GOOGLE_SERVICES_JSON < android/app/google-services.json
else
  echo "Note: android/app/google-services.json is not for com.acadex.app, so the app will have no push notifications."
fi

echo "Ready. To release the version in package.json on main now, run:"
echo "gh workflow run android-release-gates.yml --ref main"
