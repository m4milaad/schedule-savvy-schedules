"""Publish fixed-window metrics for one completed, verified login and PDF trial."""
import json
import sys
from pathlib import Path

from dashboard import dashboard, grafana
from report import telemetry

source = Path(sys.argv[1])
trial = json.loads(source.read_text())
metrics = trial["metrics"]
assert trial["db"]["students"] == trial["db"]["files"] == trial["db"]["records"] == 40000
assert all(metrics[k]["statuses"] == {code: 40000}
           for k,code in (("login","204"),("submit","200"),("readback","200")))
trial["pdf_bytes"] = source.parents[2].joinpath("scripts/load/assignment.pdf").stat().st_size
trial["upload_window_seconds"] = sum(b["end"] - b["start"] for b in trial["batches"])
trial["completed_per_active_second"] = 40000/trial["upload_window_seconds"]
trial["telemetry"] = telemetry(trial["start"],trial["end"])
trial["maxima"] = {key:max(v for _,v in samples) for key,samples in trial["telemetry"].items() if samples}
source.write_text(json.dumps(trial,indent=2))
d = dashboard()
d.update(title="Acadex / Student logins and PDF submissions",uid="acadex-pdf",refresh="",
         time={k:str(int(trial[v]*1000)) for k,v in (("from","start"),("to","end"))})
panels=d["panels"]
note=("Successful Django integration logins use independent in-memory test clients with CSRF and real password "
      "verification. Only the subsequent PDF submissions and readbacks traverse the private NGINX service.")
for panel, (label, unit, value) in zip(panels, [
    ("Verified student submissions","short",trial["db"]["students"]),
    ("Django login p95","ms",metrics["login"]["ms"]["95"]),
    ("PDF submission p95","ms",metrics["submit"]["ms"]["95"]),
    ("Owner download p95","ms",metrics["readback"]["ms"]["95"]),
]):
    panel.update(title=label,description=note)
    panel["fieldConfig"]["defaults"]["unit"]=unit
    panel["targets"][0].update(expr=f"vector({value})",legendFormat=label)
panels[4].update(title="NGINX requests per second",description=note,targets=panels[4]["targets"][:1])
panels[5].update(title="NGINX latency during upload windows",description=note)
panels[6]["description"]="The backend cgroup includes the isolated Django login runner and the upload API."
panels[7]["description"]=panels[6]["description"]
print(trial["completed_per_active_second"],trial["maxima"])
print(grafana("dashboards/db",{"dashboard":d,"overwrite":True})["url"])
