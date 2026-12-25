"""Run local Acadex write scenarios and save only aggregate results."""
import collections
import concurrent.futures
import json
import math
import subprocess
import sys
import time
from benchmark import DC, ROOT

def fixture(action):
    result=subprocess.check_output(DC+["run","--rm","--no-deps","-T","-e","FIXTURE="+action,"migrate",
        "sh","-c","python manage.py shell < /bench/fixtures.py"],cwd=ROOT,text=True)
    print(result.splitlines()[-1],flush=True)
    if action in ("check", "files", "pdfcheck", "pdfexternal"):
        data = json.loads(result.splitlines()[-1])
        path = ROOT / "docs" / "performance" / f"{action}-{int(time.time())}.json"
        path.write_text(json.dumps(data,indent=2))
        return data


def run(mode):
    start=int(time.time())+9
    def cohort(i):
        command=DC+["exec","-T","--index",str(i+1),"clients","python","/bench/writes.py",mode,str(i),str(start)]
        if mode=="login" and "--paced" in sys.argv:
            command.append("--paced")
        if "--repeat" in sys.argv:
            command.append("--repeat")
        if "--after-pilot" in sys.argv:
            command.append("--after-pilot")
        return json.loads(subprocess.check_output(command,cwd=ROOT,text=True))
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        groups=list(pool.map(cohort,range(8)))
    summary=dict(mode=mode,paced="--paced" in sys.argv,repeat="--repeat" in sys.argv,start=start,end=max(r["end"] for r in groups),metrics={})
    for kind in sorted(set(k for r in groups for k in r["rows"])):
        samples=[s for r in groups for s in r["rows"].get(kind,[])]
        valid=sorted(ms for status,ms in samples if status in ("200","204"))
        summary["metrics"][kind]=dict(count=len(samples),statuses=dict(collections.Counter(s for s,_ in samples)),
            ms={str(p):valid[math.ceil(p*len(valid)/100)-1] for p in (50,95,99,100)} if valid else {})
    print(summary,flush=True)
    path=ROOT / "docs" / "performance" / f"{mode}-{start}.json"
    path.write_text(json.dumps(summary,indent=2))
    return summary


if __name__=="__main__":
    mode=sys.argv[1]
    if mode=="login":
        if sys.platform=="win32" and "--keep-awake" in sys.argv:
            import ctypes, atexit
            state = ctypes.windll.kernel32.SetThreadExecutionState
            if not state(0x80000001):
                raise RuntimeError("Unable to keep the test host awake")
            atexit.register(state,0x80000000)
        fixture("enable")
        try:
            run("login")
        finally:
            fixture("disable")
    elif mode in ("staff","check","files"):
        fixture(mode)
    elif mode in ("pilot","upload","attendance","result","verify"):
        run(mode)
    else:
        raise SystemExit("Unsupported workload")

