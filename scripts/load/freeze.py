"""Keep the load test history available without running a second campus stack."""
from datetime import datetime, timezone
import json
from benchmark import run, DC, HERE
from dashboard import grafana

def freeze():
    samples=[json.loads(line) for line in (HERE/"results.local").read_text(encoding="utf-8-sig").splitlines()]
    if samples[-1]["event"]!="complete":
        raise SystemExit("Wait for the completed run before freezing history.")
    def iso(t):
        return datetime.fromtimestamp(t,timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    d=grafana("dashboards/uid/acadex-40k")["dashboard"]
    d["time"]={"from":iso(samples[0]["epoch"]-10),"to":iso(samples[-1]["epoch"]+25)}
    d["refresh"]=""
    print(grafana("dashboards/db",{"dashboard":d,"overwrite":True})["url"])
    run(*DC,"-f","scripts/load/history.yaml","up","-d","--no-deps","--no-build","prometheus")
    run(*DC,"stop","clients","signin","streams","security-mail","worker","backup","backend","metrics","edge","alertmanager",
        "ai","planner","mailpit","broker","cache","postgres19","object-gateway","seaweedfs")

if __name__=="__main__":
    freeze()

