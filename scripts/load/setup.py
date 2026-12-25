"""Create an independent development configuration for the load stack."""
from pathlib import Path
from secrets import token_urlsafe

root = Path(__file__).resolve().parents[2]
target = root / ".env.load.local"
if not target.exists():
    lines = (root / ".env.m2.local").read_text().splitlines()
    with target.open("x") as out:
        for line in lines:
            key, _, value = line.partition("=")
            if key.startswith("M2_"):
                if key != "M2_GRAFANA_PASSWORD":
                    value = token_urlsafe(32 if key == "M2_UPLOAD_KEY" else 48)
                print(key + "=" + value, file=out)


keys = {line.partition("=")[0] for line in target.read_text().splitlines()}
with target.open("a") as out:
    for key in ("M2_OBJECT_SECRET", "M2_ARCHIVE_SECRET"):
        if key not in keys:
            print(key + "=" + token_urlsafe(48), file=out)
    for key in ("ACADEX_WEB_WORKERS", "ACADEX_SIGNIN_WORKERS", "ACADEX_STREAM_WORKERS"):
        if key not in keys:
            print(key + "=8", file=out)
