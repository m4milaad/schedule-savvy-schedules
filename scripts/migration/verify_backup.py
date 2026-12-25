"""Restore the latest encrypted local backup in an isolated, disposable PostgreSQL server."""
import subprocess
from start_campus import COMPOSE, ROOT

IMAGE = "pgvector/pgvector:pg19@sha256:982950097fbc56a7e66f3e2a064d767c7421bd58cf879d9ea1e4be403e2bb837"
DECRYPT = """
set -eu
export GNUPGHOME=$(mktemp -d)
latest=$(ls -1 /snapshots/acadex-*.dump.gpg | sort | tail -1)
test -n "$latest"
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$latest" 3<<<"$BACKUP_KEY"
"""
RESTORE = """
set -eu
export PGHOST=/tmp
initdb -D /tmp/db --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D /tmp/db -o "-c listen_addresses='' -k /tmp" -l /tmp/server.log -w start >/dev/null
psql -Xq -v ON_ERROR_STOP=1 -d postgres -c "CREATE ROLE acadex_api; CREATE ROLE acadex_worker; CREATE ROLE acadex_backup;"
pg_restore --no-owner --no-acl --exit-on-error --single-transaction -d postgres
psql -XAtq -v ON_ERROR_STOP=1 -d postgres -c "SELECT count(*) FROM django_migrations" | grep -Eq '^[1-9][0-9]*$'
pg_ctl -D /tmp/db -m fast -w stop >/dev/null
"""


def main():
    with subprocess.Popen(COMPOSE + ["exec", "-T", "backup", "bash", "-ec", DECRYPT],
                          cwd=ROOT, stdout=subprocess.PIPE) as decrypt:
        try:
            subprocess.run(["docker", "run", "--rm", "-i", "--network", "none", "--user", "postgres",
                            "--tmpfs", "/tmp:mode=1777", "--entrypoint", "bash", IMAGE, "-ec", RESTORE],
                           stdin=decrypt.stdout, check=True, cwd=ROOT)
        finally:
            decrypt.stdout.close()
        if decrypt.wait():
            raise SystemExit("Backup authentication failed.")
    print("Encrypted archive restored in an isolated PostgreSQL container.")


if __name__ == "__main__":
    main()
