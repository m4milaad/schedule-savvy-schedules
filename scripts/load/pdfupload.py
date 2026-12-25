"""Submit signed-in students' real PDFs to the fixed private NGINX service."""
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import sys
import threading
import time

if os.environ.get("BENCH_PROJECT") != "acadexload":
    raise SystemExit("Isolated campus only")
root = Path("/clients")
offset, cohort = map(int,sys.argv[1:3])
assert 0 <= cohort < 8 and offset in range(0,40000,5000)
accounts = [x.split() for x in (root/f"batch-{offset}").read_text().splitlines()]
tasks = json.loads((root/"pdf-tasks").read_text())
mixed = "--mixed" in sys.argv
scanned = not mixed and len(sys.argv) == 5
if scanned:
    size,start = int(sys.argv[3]),float(sys.argv[4])
    tier = (1,5,10,15,20,21).index(size)
    accounts = accounts[tier*80+cohort:(tier+1)*80:8]
    pdf = Path(f"/bench/scans.local/{min(size,20)}.pdf").read_bytes()
    assert len(pdf)==min(size,20)*1024**2 and pdf.count(b"ACX00000")==1
    if size==21:
        pdf += b" "
else:
    accounts = accounts[cohort::8]
    pdf = Path("/bench/assignment.pdf").read_bytes()
    assert pdf.count(b"ACX00000")==2
local=threading.local()


def submit(entry,template=pdf):
    idx,key,csrf = entry
    i = int(idx)
    content=template.replace(b"ACX00000",f"ACX{i:05d}".encode())
    boundary="acadex-boundary"
    body=(f'--{boundary}\r\nContent-Disposition: form-data; name="assignment_id"\r\n\r\n{tasks[i//1000]}\r\n'
          f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="lab-{i:05d}.pdf"\r\n'
          'Content-Type: application/pdf\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
    headers={"Host":"localhost","Cookie":f"acadex_v1_session={key}; acadex_v1_csrf={csrf}",
             "X-CSRFToken":csrf,"Content-Type":"multipart/form-data; boundary="+boundary}
    if not getattr(local,"conn",None):
        local.conn=http.client.HTTPConnection("edge",8000,timeout=40)
    conn=local.conn
    before=time.monotonic()
    result=[]
    try:
        conn.request("POST","/api/v1/portal/upload/",body,headers)
        resp=conn.getresponse()
        raw=resp.read()
        result.append(["submit",str(resp.status),round(1000*(time.monotonic()-before),2)])
        if resp.status==200:
            info=json.loads(raw)
            if not info.get("submission_id") or not info["url"].startswith("/api/v1/portal/file/"):
                result[0][1]="wrong_response"
                return result
            before=time.monotonic()
            conn.request("GET",info["url"],headers={"Host":"localhost","Cookie":headers["Cookie"]})
            resp=conn.getresponse()
            matching=resp.read()==content
            status=str(resp.status) if resp.status!=200 or matching else "mismatch"
            result.append(["readback",status,round(1000*(time.monotonic()-before),2)])
    except Exception as exc:
        conn.close()
        local.conn=None
        result.append(["readback" if result else "submit",type(exc).__name__,round(1000*(time.monotonic()-before),2)])
    return result


if mixed:
    # All workers see the same 20-student distribution with staggered large files.
    sizes = [1]*12 + [5]*4 + [10]*2 + [15,20]
    scans = {m:Path(f"/bench/scans.local/{m}.pdf").read_bytes() for m in set(sizes)}
    assert all(len(b)==m*1024**2 and b.count(b"ACX00000")==1 for m,b in scans.items())
    results = []
    for entry in accounts:
        m = sizes[(int(entry[0])//8 + 3*cohort)%len(sizes)]
        sample = submit(entry, scans[m])
        results.extend([[kind,status,ms,m] for kind,status,ms in sample])
        # Record transient HTTP failures without retrying or hiding them.
        if any(status not in ("200","502","503","504") for _,status,_ in sample):
            break
    print(json.dumps(results))
elif scanned:
    time.sleep(max(0,start-time.time()))
    began = time.time()
    samples = [record for account in accounts for record in submit(account)]
    print(json.dumps(dict(start=began,end=time.time(),samples=samples)))
else:
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        started=time.monotonic()
        work=[]
        for j,entry in enumerate(accounts):
            time.sleep(max(0,started+j/24-time.monotonic()))
            work.append(pool.submit(submit,entry))
        print(json.dumps([sample for f in work for sample in f.result()]))
