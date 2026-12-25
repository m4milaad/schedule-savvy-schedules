#!/bin/sh
# Never replaces existing secrets, settings or accounts, so running it again is an upgrade.
set -eu
[ -d /out ] || { echo 'Run: docker run --rm -v "${PWD}:/out" ghcr.io/m4milaad/acadex'; exit 1; }
if [ -e /out/.git ]; then echo "Use an empty folder, not the source repository."; exit 1; fi
cd /out
if [ -e .env ]; then
  ACADEX_DOMAIN=$(sed -n 's/^ACADEX_DOMAIN=//p' .env)
elif [ -n "${ACADEX_DOMAIN:-}" ]; then
  case "$ACADEX_DOMAIN" in *[!a-z0-9.-]*) echo "ACADEX_DOMAIN must be a name such as acadex.example.edu"; exit 1;; esac
  if [ -e campus-accounts.local ]; then echo "This folder holds test accounts. Use an empty folder for a live server."; exit 1; fi
  sed "s/@DOMAIN@/$ACADEX_DOMAIN/" /bundle/deploy/production.env > .env
  chmod 600 .env
fi
export ACADEX_DOMAIN="${ACADEX_DOMAIN:-}"
cp -R /bundle/. .
python scripts/migration/setup_acadex.py
owner=$(stat -c %u:%g .)
chown -R "$owner" compose*.yaml deploy scripts .env.m2.local .mailpit-users.local
chmod 600 .env.m2.local
if [ -n "$ACADEX_DOMAIN" ]; then
  sed -i 's/^\( *\)- compose.package.yaml/&\n\1- compose.production.yaml/' compose.yaml
  chown "$owner" .env
  echo "Ready for https://$ACADEX_DOMAIN. Next:"
  echo "1. Fill in the mail settings in .env"
  echo "2. docker compose up -d --wait"
  echo "3. docker compose exec backend python manage.py first_admin"
  echo "Keep a copy of .env.m2.local somewhere else. Backups cannot be opened without it."
else
  chown "$owner" campus-accounts.local
  chmod 600 campus-accounts.local
  echo "Ready. Next: docker compose up -d --wait"
  echo "Then open http://127.0.0.1:8093 with an account from campus-accounts.local"
fi
