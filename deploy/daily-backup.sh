#!/bin/bash
# Only publish complete, decryptable archives. No unencrypted dump on disk.
set -euo pipefail
umask 077
export GNUPGHOME
GNUPGHOME=$(mktemp -d)
crypt() {
  gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 "$@" 3<<<"$BACKUP_KEY"
}
while true; do
  dest="/snapshots/acadex-$(date -u +%F).dump.gpg"
  if [[ ! -s "$dest" ]]; then
    pg_dump --enable-row-security -Fc --no-owner --no-acl | crypt --yes --cipher-algo AES256 --symmetric --output "$dest.part"
    crypt --decrypt "$dest.part" | pg_restore --file=/dev/null
    mv "$dest.part" "$dest"
    # Thirty days of history. Runs only after a new verified backup.
    find /snapshots -maxdepth 1 -name 'acadex-*.dump.gpg' -mtime +30 -delete
    echo "Verified encrypted backup $(date -u +%F)"
  fi
  sleep 3600
done
