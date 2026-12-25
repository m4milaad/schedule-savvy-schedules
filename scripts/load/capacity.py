"""Read-only stages. Launch on host with 'student', 'steady' or 'teacher'."""
import concurrent.futures as cf
import http.client
import json
import math
from pathlib import Path
import subprocess
import sys
import time


def worker(mode, cohort, start):
    import run
    assert 0 <= cohort < 8
    run.notification_counts = json.loads(Path("/clients/counts").read_text())
    faculty = json.loads(Path("/clients/faculty").read_text())[cohort::8]
    urls = {}
    timings = []
    seen = {m["task"]:set() for m in faculty}
    def teacher(i):
        member = faculty[i%5]
        key = member["task"]
        before = time.monotonic()
        if mode in ("list","pages"):
            page = 1 if mode=="list" else 1+i//5
            path = f"/api/v1/portal/submissions/?assignment={key}&view=submitted&page={page}"
        else:
            path = urls[key][i//5]
        try:
            if not getattr(run.local,"conn",None):
                run.local.conn = http.client.HTTPConnection("edge",8000,timeout=15)
            conn = run.local.conn
            conn.request("GET",path,headers={"Host":"localhost","Cookie":"acadex_v1_session="+member["teacher"]})
            resp = conn.getresponse()
            raw = resp.read()
            status = str(resp.status)
            ms = round(1000*(time.monotonic()-before),2)
            if status=="200":
                if mode in ("list","pages"):
                    data = json.loads(raw)
                    links = [r["url"] for r in data["data"]]
                    if mode=="list":
                        urls[key] = links
                    else:
                        seen[key].update(links)
                    if (len(set(links))!=50 or None in links or data["missing"] or data["pages"]!=20
                            or data["page"]!=page or data["totals"]["submitted"]!=1000
                            or data["totals"]["missing"]!=0):
                        status="bad_list"
                elif len(raw)!=4096 or raw.split(b"\n")[0].decode() not in member["ids"]:
                    status="bad_file"
                else:
                    parts=resp.getheader("Server-Timing","").split(", ")
                    timings.append([float(v.split("=")[1]) for v in parts])
        except Exception as exc:
            status=type(exc).__name__
            ms=round(1000*(time.monotonic()-before),2)
            run.local.conn=None
        return mode,status,ms

    student = mode in ("student", "steady")
    stages = [(10,500),(25,1000),(40,1500),(50,2000)] if student else [(2,5),(2,20),(8,75),(4,100)]
    if mode=="steady":
        stages=[(50,5000)]
    offset=cohort*5000
    for j,(rate,n) in enumerate(stages):
        if not student:
            mode=("list","list","file","pages")[j]
        time.sleep(max(0,start-time.time()))
        began=time.time()
        with cf.ThreadPoolExecutor(max_workers=12 if student else 5) as pool:
            jobs=[]
            for i in range(n):
                time.sleep(max(0,began+i/rate-time.time()))
                jobs.append(pool.submit(run.visit,offset+i) if student else pool.submit(teacher,i))
                if len(jobs)>=24:
                    jobs[-24].result()
            rows=[job.result() for job in jobs]
        if mode=="pages":
            assert all(len(ids)==1000 for ids in seen.values())
        print(json.dumps([began,time.time(),rate,rows,timings if mode=="file" else []]),flush=True)
        if any(status!="200" for _,status,_ in rows) or run.describe(rows)["p95_ms"]>3000:
            break
        start += n/rate+5
        offset += n


def summary(rows):
    ms=sorted(r[2] for r in rows if r[1]=="200")
    from collections import Counter
    return dict(count=len(rows),statuses=dict(Counter(r[1] for r in rows)),
                ms={str(p):ms[math.ceil(len(ms)*p/100)-1] for p in (50,95,99,100)} if ms else {})


def host(mode):
    from benchmark import DC,ROOT
    assert mode in ("student","teacher","steady")
    start=int(time.time())+7
    dest=ROOT/"docs"/"performance"/f"capacity-{mode}-{start}.json"
    print(dest,flush=True)
    def launch(i):
        output=subprocess.check_output(DC+["exec","--index",str(i+1),"-T","clients","python","/bench/capacity.py",
            mode,str(i),str(start)],cwd=ROOT,text=True)
        return [json.loads(line) for line in output.splitlines()]
    with cf.ThreadPoolExecutor(max_workers=8) as pool:
        reports=list(pool.map(launch,range(8)))
    results=[]
    for group in zip(*reports):
        rows=[r for batch in group for r in batch[3]]
        a=min(b[0] for b in group)
        b=max(b[1] for b in group)
        item=dict(start=a,end=b,target=8*group[0][2],rps=round(len(rows)/(b-a),2),total=summary(rows),
            endpoints={kind:summary([r for r in rows if r[0]==kind]) for kind in sorted({r[0] for r in rows})})
        durations=[times for batch in group for times in batch[4]]
        if durations:
            assert len(durations)==len(rows)
            item["server_ms"]={key:summary([(key,"200",t[i]) for t in durations])["ms"]
                               for i,key in enumerate(("authorization","storage_and_decryption"))}
        print(item["rps"],item["total"],flush=True)
        results.append(item)
    dest.write_text(json.dumps(results,indent=2))
    assert all(len(r)=={"student":4,"teacher":4,"steady":1}[mode] for r in reports)
    assert all(r["total"]["statuses"]=={"200":r["total"]["count"]} for r in results)


if __name__=="__main__":
    if len(sys.argv)==2:
        host(sys.argv[1])
    else:
        worker(sys.argv[1],int(sys.argv[2]),int(sys.argv[3]))
