#!/bin/bash
# Fill a new, empty server from a folder of backups. Run it in the Acadex folder, before the first start:
#   bash deploy/restore.sh ./backups
# The folder holds acadex-<date>.dump.gpg files and objects/, as in the off-site copy. The newest one is used.
set -euo pipefail
folder=$(cd "${1:?Give the folder with the backups}" && pwd)
latest=$(cd "$folder" && ls -1 acadex-*.dump.gpg | sort | tail -1)
[[ -f "$folder/objects/$latest.json" ]] || { echo "objects/$latest.json is missing"; exit 1; }
chmod -R a+rX "$folder"
docker compose up -d --wait postgres19 cache broker seaweedfs object-gateway
db() { docker compose exec -T postgres19 "$@" -U acadex_m2 -d acadex_m2; }
if [[ "$(db psql -XAtc "SELECT to_regclass('django_migrations') IS NULL")" != t ]]; then
  echo "This server already has data. Restore only into a new, empty one."; exit 1
fi
for role in api worker backup metrics; do db psql -Xqc "CREATE ROLE acadex_$role" 2>/dev/null || true; done
echo "Restoring $latest"
docker compose run --rm --no-deps -T -v "$folder:/snapshots:ro" --entrypoint bash backup -ec '
  export GNUPGHOME=$(mktemp -d)
  gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "/snapshots/$1" 3<<<"$BACKUP_KEY"' - "$latest" |
  db pg_restore --no-owner --no-acl --exit-on-error --single-transaction
docker compose run --rm --no-deps -T migrate sh -ec "python manage.py migrate --noinput && python manage.py runtime_roles"
docker compose run --rm --no-deps -T --user 0:0 -v "$folder:/snapshots:ro" migrate \
  python manage.py move_assignment_files --restore "/snapshots/objects/$latest.json"
echo "Done. Now run: docker compose up -d --wait"
