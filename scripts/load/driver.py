"""Host controller for the isolated Compose project only."""
import collections
import json
import math
from pathlib import Path
import subprocess
import sys
import time

size = 250 if "--pilot" in sys.argv else 5000
roster = "--roster" in sys.argv
soak = "--soak" in sys.argv
if soak and (roster or size != 5000):
    raise SystemExit("Use --soak alone")
if roster and size != 5000:
    raise SystemExit("Use the full roster without --pilot")
if soak and sys.platform == "win32" and "--keep-awake" in sys.argv:
    import ctypes
    import atexit
    # Prevent automatic idle sleep only for this process. The display can turn off.
    state = ctypes.windll.kernel32.SetThreadExecutionState
    if not state(0x80000001):
        raise RuntimeError("Could not request an uninterrupted endurance run")
    atexit.register(state, 0x80000000)
start = int(time.time()) + 10
root = Path(__file__).resolve().parents[2]
cmd = ["docker","compose","-p","acadexload","--env-file",".env.load.local","-f","compose.base.yaml",
       "-f","compose.campus.yaml","-f","scripts/load/compose.yaml"]
out = root / "docs/performance"
out.mkdir(parents=True, exist_ok=True)
files = [out / f"active-{start}-{i}.tmp" for i in range(8)]
jobs = []
for i, path in enumerate(files):
    with path.open("wb") as fp:
        jobs.append(subprocess.Popen(cmd+["exec","-T","--index",str(i+1),"clients","python",
            "/bench/active.py",str(i),str(size),str(start)] + (["--soak"] if soak else ["--roster"] if roster else []),cwd=root,stdout=fp))
pulse = None
renewals = [2400, 4900]
while any(p.poll() is None for p in jobs):
    time.sleep(5)
    elapsed = int(time.time())-start
    if elapsed >= size/25+4 and pulse is None:
        pulse = subprocess.Popen(cmd+["run","--rm","--no-deps","-T","migrate","sh","-c",
            "python manage.py shell < /bench/pulse.py"],cwd=root)
    if soak and renewals and elapsed >= renewals[0]:
        subprocess.run(cmd+["run","--rm","--no-deps","-T","migrate","sh","-c",
            "python manage.py shell < /bench/seed.py"],cwd=root,check=True)
        renewals.pop(0)
    rows = []
    for path in files:
        lines = path.read_bytes().splitlines()
        if lines:
            try:
                rows.append(json.loads(lines[-1]))
            except ValueError:
                pass
    print(elapsed, {k:sum(r[k] for r in rows) for k in ["live","fresh","received","reads"]},
          sum(sum(r["errors"].values()) for r in rows),flush=True)
if any(p.returncode for p in jobs):
    raise SystemExit("Client failed")
if pulse:
    if pulse.wait():
        raise SystemExit("Notice publishing failed")
series = [[json.loads(line) for line in path.read_bytes().splitlines()] for path in files]
final = [s[-1] for s in series]
samples = [item for r in final for item in r.pop("samples")]
def stats(values):
    values.sort()
    return {str(q):values[math.ceil(len(values)*q/100)-1] for q in (50,95,99,100)} if values else {}
result = dict(start=start, requested=size*8, mode="soak" if soak else "roster" if roster else "sample", final=final,
              connect_ms=stats([v for r in final for v in r.pop("latency")]),
              statuses=dict(collections.Counter(row[1] for row in samples)),
              api_ms=stats([ms for _,s,ms in samples if s=="200"]),
              endpoints={kind:stats([ms for k,s,ms in samples if k==kind and s=="200"])
                         for kind in sorted({r[0] for r in samples})},
              series=[s[:-1] for s in series])
(out / f"active-{start}.json").write_text(json.dumps(result,indent=2))
print(start, result["connect_ms"],result["statuses"],result["api_ms"])
for path in files:
    path.unlink()
