"""Save client and server evidence together and pin the isolated Grafana dashboard."""
import json
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
import sys
from dashboard import dashboard, grafana
from report import telemetry

path = Path(sys.argv[1])
data = json.loads(path.read_text())
start = data["start"]
end = min(row["t"] for row in data["final"])
series = data["series"]
points = []
for t in range(start, end + 1):
    rows = [max((r for r in group if r["t"] <= t), key=lambda r:r["t"], default={}) for group in series]
    point = {key:sum(r.get(key,0) for r in rows) for key in ("live","fresh","received","reads")}
    if not points or any(points[-1][k]!=point[k] for k in ("live","fresh","received")):
        points.append(dict(t=t,**point))
full = next((p["t"] for p in points if p["fresh"]==data["requested"]),None)
data["max_sample_gap_seconds"] = max(b["t"]-a["t"] for group in series for a,b in zip(group,group[1:]))
data["observations"] = points
data["peak"] = max(p["fresh"] for p in points)
data["full_seconds"] = end-full if full and data["max_sample_gap_seconds"] <= 15 and all(r["fresh"]==data["requested"] for r in points if r["t"]>=full) and sum(r["fresh"] for r in data["final"])==data["requested"] else 0
data["telemetry"] = telemetry(start,end)
data["maxima"] = {key:max(val for _,val in pairs) for key,pairs in data["telemetry"].items() if pairs}
path.write_text(json.dumps(data,indent=2))
print(data["peak"],data["full_seconds"],data["maxima"])
d = dashboard()
def iso(t):
    return str(int(t * 1000))
d.update(title="Acadex / Concurrent student sessions",uid="acadex-concurrent",refresh="",
         time={"from":iso(start),"to":iso(end)})
if data.get("mode") == "soak":
    d.update(title="Acadex / Two hour endurance", uid="acadex-soak")
if "--optimized" in sys.argv:
    d.update(title="Acadex / Batched session checks", uid="acadex-batched")
if "--tuned" in sys.argv:
    d.update(title="Acadex / Eight-worker sample", uid="acadex-concurrent-eight")
if "--baseline" in sys.argv:
    d.update(title="Acadex / Four-worker baseline", uid="acadex-concurrent-four")
panels = d["panels"]
throughput = deepcopy(panels[4])
throughput.update(id=11,title="Dashboard API reads / second · 1 minute average",
                  gridPos=dict(x=0,y=28,w=12,h=8))
throughput["targets"] = throughput["targets"][:1]
panels.append(throughput)
errors = deepcopy(panels[5])
errors.update(id=12,title="API latency by endpoint · successful reads",
              gridPos=dict(x=12,y=28,w=12,h=8),type="table",
              description="Milliseconds across the entire client run, including response validation.")
errors.pop("options")
errors["fieldConfig"] = {"defaults":{"unit":"ms"},"overrides":[]}
errors["targets"] = []
for i,(kind,stats) in enumerate(data["endpoints"].items()):
    if stats:
        errors["targets"].append(dict(refId=chr(65+i),instant=True,range=False,format="table",
            expr=f'label_replace(vector({stats["95"]}), "endpoint", "{kind}", "", "")',
            datasource={"type":"prometheus","uid":"acadex"}))
if errors["targets"]:
    combined = " or ".join(t["expr"] for t in errors["targets"])
    errors["targets"] = [dict(errors["targets"][0], expr=combined)]
errors["title"]="API p95 by endpoint · successful reads"
errors["transformations"]=[dict(id="merge",options={}),dict(id="organize",options={
    "excludeByName":{"Time":True},"renameByName":{"Value":"p95 (ms)"}})]
panels.append(errors)
for panel in panels:
    for target in panel["targets"]:
        target["expr"] = target["expr"].replace("postgres19|edge","postgres19|edge|cache")
def stat(i,title,v,unit):
    p=panels[i]
    p.update(title=title,description="Recorded by the isolated clients during this run.")
    p["fieldConfig"]["defaults"]["unit"]=unit
    p["targets"][0].update(expr=f"vector({v})",legendFormat=title)
stat(0,"Peak simultaneous streams",data["peak"],"short")
stat(1,"Seconds at full concurrency",data["full_seconds"],"s")
stat(2,"API p95 across run",data["api_ms"]["95"],"ms")
stat(3,"Distinct recipients",sum(r["received"] for r in data["final"]),"short")
panels[4]["fieldConfig"]["defaults"]["unit"]="short"
panels[4]["title"]="Connected students and notice recipients · client samples"
for target,key,label in zip(panels[4]["targets"],("fresh","received"),("Active streams","Received notice")):
    terms=[]
    prev=0
    for point in points:
        value=point[key]
        if value!=prev:
            terms.append(f'({value-prev}) * (time() >= bool {point["t"]})')
        prev=value
    target.update(expr="vector("+(" + ".join(terms) or "0")+")",legendFormat=label)
print(grafana("dashboards/db",dict(dashboard=d,overwrite=True))["url"])
