"""Generate the versioned, static benchmark view used by main Grafana."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

root = Path(__file__).resolve().parents[2]
source = Path(sys.argv[1])
run = json.loads(source.read_text(encoding="utf8"))
if "external" in run["db"]:
    assert run["db"] == dict(students=40000, records=40000, files=40000, departments=40, external=40000)
    assert run["metrics"]["login"]["statuses"] == {"204":40000}
    rows = []
    for size, count in [(1,24000),(5,8000),(10,4000),(15,2000),(20,2000)]:
        row = {"bytes":size*1024**2}
        for key in ("submit","readback"):
            row[key] = run["metrics"][f"{key}_{size}MiB"]
            assert row[key]["statuses"] == {"200":count}
        rows.append(row)
    seconds = sum(b["end"]-b["start"] for b in run["batches"])
    summary = ("**SeaweedFS · isolated Docker benchmark** · 40,000 synthetic students · 40 departments · "
               "8 concurrent clients. All downloads matched the originals. "
               f"169.9 GiB uploaded and read back in {seconds/60:.1f} active minutes "
               f"({40000/seconds:.1f} verified submissions/s). "
               f"Total including Django authentication and setup was {(run['end']-run['start'])/60:.1f} minutes.")
else:
    rows = run["tiers"][:-1]
    assert [r["bytes"] for r in rows] == [m * 1024**2 for m in (1,5,10,15,20)]
    assert all(r[k]["statuses"] == {"200":80} for r in rows for k in ("submit","readback"))
    assert run["db"] == {"students":400,"records":400,"files":400,"departments":40}
    assert run["tiers"][-1]["submit"]["statuses"] == {"400":1}
    summary = ("**Isolated Docker benchmark** · 400 synthetic students · 40 departments · 8 concurrent clients. "
               "All 400 downloads matched the originals. The API rejected a file one byte above 20 MiB.")
date = datetime.fromtimestamp(run["start"],timezone.utc).strftime("%d %b %Y")
panels = []
ds = {"type":"prometheus","uid":"acadex"}

def panel(title,kind,x,y,w,h,**kwargs):
    panels.append(dict(id=len(panels)+1,title=title,type=kind,gridPos=dict(x=x,y=y,w=w,h=h),**kwargs))


def note(title,body,y,h):
    panel(title,"text",0,y,24,h,options=dict(mode="markdown",content=body))


note("Recorded test results  /  "+date, summary,0,4)
for i,(key,title,color) in enumerate([("submit","Submit and save · p95","blue"),("readback","Download and verify · p95","green")]):
    targets = []
    for j,r in enumerate(rows):
        targets.append(dict(refId=chr(65+j),legendFormat=f'{r["bytes"]//1048576} MiB',
            expr=f'vector({r[key]["ms"]["95"]})',instant=True,range=False,datasource=ds))
    panel(title,"bargauge",i*12,4,12,8,datasource=ds,targets=targets,
          fieldConfig=dict(defaults=dict(unit="ms",min=0,max=max(5000, max(r[key]['ms']['95'] for r in rows)*1.1),color=dict(mode="fixed",fixedColor=color)),overrides=[]),
          options=dict(orientation="horizontal",displayMode="basic",showUnfilled=True,
                       reduceOptions=dict(calcs=["lastNotNull"],fields="",values=False)))
table = ["| File size | Pages | Upload median | Upload p95 | Download p95 | Verified |",
         "|---|---:|---:|---:|---:|---:|"]
for r in rows:
    m = r["bytes"]//1048576
    table.append(f'| {m} MiB | {m} | {r["submit"]["ms"]["50"]:,.0f} ms | {r["submit"]["ms"]["95"]:,.0f} ms | '
                 f'{r["readback"]["ms"]["95"]:,.0f} ms | {r["readback"]["count"]:,} / {r["submit"]["count"]:,} |')
note("Transfer times by file size","\n".join(table),12,9)
note("How to read the results",
     "These files are grayscale rasterizations of synthetic coursework, with one image per page. "
     "The client measured HTTP requests through NGINX using authenticated sessions. Login time is excluded. "
     "Each size used a different set of students.\n\n"
     "The earlier 40,000-student trial used 145 KiB documents and up to 64 simultaneous file operations. "
     "The different file sizes and concurrency make the two runs unsuitable for a direct speed comparison.",21,6)
dashboard = dict(uid="acadex-benchmarks",title="Acadex / PDF benchmarks",schemaVersion=39,
    tags=["acadex","benchmark"],editable=False,refresh="",time=dict(**{"from":"now-1h","to":"now"}),
    links=[dict(type="link",title="Operations and security",url="/d/acadex-health/",targetBlank=False)],
    panels=panels)
(root/"deploy/monitoring/benchmarks.json").write_text(json.dumps(dashboard,indent=2)+"\n")
(root/"docs/performance"/(source.stem+".md")).write_text(
    f"# Scanned assignment benchmark · {date}\n\n"+panels[0]["options"]["content"]+"\n\n"+
    "\n".join(table)+"\n\n"+panels[-1]["options"]["content"]+"\n\n"+
    f"[Source measurements]({source.name}) · [Grafana](http://127.0.0.1:3000/d/acadex-benchmarks/acadex-pdf-benchmarks)\n",
    encoding="utf8")