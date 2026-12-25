"""Test image-only assignments on the isolated campus with eight authenticated clients."""
import concurrent.futures
import json
import subprocess
import time

from benchmark import DC, ROOT
from pdfcontroller import stats
from scenario import fixture

def invoke(cohort, size, start):
    cmd = DC + ["exec", "-T", "--index", str(cohort+1), "clients",
                "python", "/bench/pdfupload.py", "0", str(cohort), str(size), str(start)]
    return json.loads(subprocess.check_output(cmd,cwd=ROOT,text=True))


if __name__ == "__main__":
    start = int(time.time())
    path = ROOT / "docs/performance" / f"scans-{start}.json"
    report = dict(start=start,concurrency=8,tiers=[])
    fixture("pdf")
    try:
        fixture("enable")
        args = DC+["-f","scripts/load/pdf.yaml","run","--rm","--no-deps","-T",
                   "-e","SCAN_SAMPLE=1","backend","python","/bench/pdfauth.py"]
        login = json.loads(subprocess.check_output(args,cwd=ROOT,text=True).splitlines()[-1])
        report["login"] = stats(login["timings"])
        assert report["login"]["statuses"] == {"204":401}
        for size in (1,5,10,15,20,21):
            begin = time.time()+6
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                jobs = [pool.submit(invoke,i,size,begin) for i in range(1 if size==21 else 8)]
                cohorts = [job.result() for job in jobs]
            samples = [sample for cohort in cohorts for sample in cohort["samples"]]
            row = dict(bytes=min(20,size)*1024**2+int(size==21),
                       start=min(c["start"] for c in cohorts),end=max(c["end"] for c in cohorts))
            for kind in ("submit","readback"):
                row[kind] = stats([(status,ms) for name,status,ms in samples if name==kind])
            print(row,flush=True)
            report["tiers"].append(row)
            path.write_text(json.dumps(report,indent=2))
            if size==21:
                assert row["submit"]["statuses"]=={"400":1}
            elif row["submit"]["count"]!=80 or row["submit"]["statuses"].get("200",0)<72:
                raise RuntimeError("Excessive failure rate")
        report["db"]=fixture("pdfcheck")
        report["end"]=time.time()
        path.write_text(json.dumps(report,indent=2))
        print(path)
        assert report["db"]==dict(records=400,students=400,files=400,departments=40)
        assert all(r["readback"]["statuses"]=={"200":80} for r in report["tiers"][:-1])
    finally:
        fixture("disable")
        fixture("pdfcleanup")