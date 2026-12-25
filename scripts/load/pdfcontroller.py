"""Measure protected Django test logins followed by session-authenticated network uploads."""
import collections
import concurrent.futures
import json
import math
import subprocess
import sys
import time
from benchmark import DC,ROOT
from scenario import fixture

pilot = "--pilot" in sys.argv
mixed = "--mixed" in sys.argv
if sys.platform=="win32" and "--keep-awake" in sys.argv:
    import ctypes,atexit
    state=ctypes.windll.kernel32.SetThreadExecutionState
    if not state(0x80000001):
        raise SystemExit("Cannot keep the test host awake")
    atexit.register(state,0x80000000)

def stats(items):
    values=sorted(ms for status,ms in items if status in ("204","200"))
    return dict(count=len(items),statuses=dict(collections.Counter(k for k,_ in items)),
        ms={str(p):values[math.ceil(p*len(values)/100)-1] for p in (50,95,99,100)} if values else {})


def upload(offset):
    def client(i):
        return json.loads(subprocess.check_output(DC+["exec","-T","--index",str(i+1),"clients",
            "python","/bench/pdfupload.py",str(offset),str(i)]+(["--mixed"] if mixed else []),cwd=ROOT))
    began=time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as clients:
        result=[sample for cohort in clients.map(client,range(8)) for sample in cohort]
    return dict(offset=offset,start=began,end=time.time()),result


if __name__=="__main__":
    samples=collections.defaultdict(list)
    batches=[]
    start=int(time.time())
    prefix = "seaweed" if mixed else "pdf"
    path=ROOT/"docs"/"performance"/f"{prefix}-{start}.json"
    print(path,flush=True)
    if mixed:
        import shutil
        if not pilot and shutil.disk_usage(ROOT).free < 240 * 1024**3:
            raise SystemExit("Insufficient host disk for the retained 170 GiB workload")
    fixture("pdfpilot" if pilot else "pdf")
    fixture("enable")
    try:
        args=DC+["-f","scripts/load/pdf.yaml","run","--rm","--name","acadexload-pdfauth","--no-deps","-T",
            "-e","PILOT="+str(int(pilot)),"backend","python","/bench/pdfauth.py"]
        with subprocess.Popen(args,cwd=ROOT,stdout=subprocess.PIPE,text=True) as runner:
            for line in runner.stdout:
                row=json.loads(line)
                if "batch" not in row:
                    print(row,flush=True)
                    continue
                samples["login"].extend(row["timings"])
                if any(code!="204" for code,ms in row["timings"]):
                    print(stats(row["timings"]),flush=True)
                    break
                window, data=upload(row["batch"])
                batches.append(window)
                for kind,status,ms,*size in data:
                    samples[kind].append([status,ms])
                    if size:
                        samples[f"{kind}_{size[0]}MiB"].append([status,ms])
                metrics={kind:stats(entries) for kind,entries in samples.items()}
                print(window,{k:v for k,v in metrics.items() if "_" not in k},flush=True)
                path.write_text(json.dumps(dict(start=start,batches=batches,metrics=metrics),indent=2))
                if any(d[1] not in ("200","502","503","504") for d in data) or sum(d[1]!="200" for d in data)>25:
                    subprocess.run(["docker","stop","acadexload-pdfauth"], check=False)
                    raise SystemExit("File validation failed")
            if runner.wait():
                raise SystemExit("Login runner failed")
        check=fixture("pdfexternal" if mixed else "pdfcheck")
        if mixed:
            assert check["external"] == check["records"]
        end=time.time()
        metrics={kind:stats(entries) for kind,entries in samples.items()}
        path.write_text(json.dumps(dict(start=start,end=end,batches=batches,metrics=metrics,db=check),indent=2))
        assert all(metrics[k]["statuses"] == {"200":check["records"]} for k in ("submit","readback"))
        assert check["files"]==check["students"]==check["records"]==(8 if pilot else 40000)
        assert all(metrics[k]["count"]==check["records"] for k in ("login","submit","readback"))
    finally:
        fixture("disable")
        fixture("pdfcleanup")
