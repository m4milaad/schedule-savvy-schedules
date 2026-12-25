"""Create local secrets once, without touching the legacy Vite environment."""
from pathlib import Path
from secrets import token_urlsafe

path = Path(__file__).resolve().parents[1] / ".env.compose.local"
if not path.exists():
    with path.open("x") as output:
        for key in ("DB_PASSWORD", "SECRET_KEY"):
            print(f"ACADEX_{key}={token_urlsafe(48)}", file=output)
