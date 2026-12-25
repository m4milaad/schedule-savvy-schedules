"""Send content-free events to the reserved synthetic roster only."""
import os
import time
from pathlib import Path
from campus.live import invalidate

if os.environ.get("BENCH_PROJECT") != "acadexload":
    raise SystemExit("Isolated project only")
users = [row.split()[1] for row in Path("/clients/ready").read_text().splitlines()]
for i in range(0, len(users), 500):
    invalidate(users[i:i+500], "Notice")
    time.sleep(.1)
