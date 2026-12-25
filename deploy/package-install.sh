#!/bin/sh
# Never replaces existing secrets or accounts, so running it again is an upgrade.
set -eu
[ -d /out ] || { echo 'Run: docker run --rm -v "${PWD}:/out" ghcr.io/m4milaad/acadex'; exit 1; }
if [ -e /out/.git ]; then echo "Use an empty folder, not the source repository."; exit 1; fi
cp -R /bundle/. /out/
python /out/scripts/migration/setup_acadex.py
cd /out
chmod 600 .env.m2.local campus-accounts.local
chown -R "$(stat -c %u:%g .)" compose*.yaml deploy scripts .env.m2.local .mailpit-users.local campus-accounts.local
echo "Ready. Next: docker compose up -d --wait"
echo "Then open http://127.0.0.1:8093 with an account from campus-accounts.local"
