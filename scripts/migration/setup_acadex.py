"""Generate isolated, local-only secrets. Never overwrite existing configuration."""
from base64 import b32encode, b64encode
from hashlib import sha1
import json
import os
from pathlib import Path
from secrets import token_bytes, token_urlsafe

path = Path(__file__).resolve().parents[2] / ".env.m2.local"
keys = ("M2_SECRET_KEY", "M2_DB_PASSWORD", "M2_API_PASSWORD", "M2_WORKER_PASSWORD",
        "M2_CACHE_PASSWORD", "M2_BROKER_PASSWORD", "M2_BACKUP_PASSWORD", "M2_BACKUP_KEY",
        "M2_METRICS_PASSWORD", "M2_GRAFANA_PASSWORD", "M2_MAILPIT_PASSWORD", "M2_UPLOAD_KEY",
        "M2_OBJECT_SECRET", "M2_ARCHIVE_SECRET", "M2_CLEANER_SECRET", "M2_PROXY_SECRET")
existing = path.read_text(encoding="utf8") if path.exists() else ""
present = {line.split("=", 1)[0].strip() for line in existing.splitlines()}
with path.open("a", encoding="utf8") as output:
    if existing and not existing.endswith("\n"):
        print(file=output)
    for key in keys:
        if key not in present:
            size = 32 if key == "M2_UPLOAD_KEY" else 48
            print(f"{key}={token_urlsafe(size)}", file=output)

# NGINX accepts salted RFC 2307 verifiers. The credential is a random 48-byte token.
password = next(line.split("=", 1)[1] for line in path.read_text(encoding="utf8").splitlines()
                if line.startswith("M2_MAILPIT_PASSWORD="))
if len(password) < 32:
    raise SystemExit("Use a generated Mailpit token of at least 32 characters.")
salt = token_bytes(16)
digest = b64encode(sha1(password.encode() + salt).digest() + salt).decode()
path.with_name(".mailpit-users.local").write_text("admin:{SSHA}" + digest + "\n", encoding="ascii")

# Random sign-ins for the synthetic people that seed_campus creates.
path = path.with_name("campus-accounts.local")
accounts = json.loads(path.read_text(encoding="utf8")) if path.exists() else {}
# A live server creates its first administrator with the first_admin command instead.
missing = [] if os.getenv("ACADEX_DOMAIN") else [role for role in ("student", "teacher", "department_admin", "admin", "hod") if role not in accounts]
for role in missing:
    accounts[role] = dict(email=role + "@example.invalid", password=token_urlsafe(24))
    if role in ("department_admin", "admin", "hod"):
        accounts[role]["authenticator"] = b32encode(token_bytes(20)).decode()
if missing:
    temp = path.with_suffix(".new.local")
    temp.touch(mode=0o600)
    temp.write_text(json.dumps(accounts, indent=2), encoding="utf8")
    temp.replace(path)
