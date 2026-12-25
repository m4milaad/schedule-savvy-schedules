"""Summarize client, DB and Prometheus observations without session data or credentials."""
from datetime import datetime, timezone
from pathlib import Path
from statistics import median, mean
import json
import urllib.parse
from dashboard import grafana

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / "docs" / "performance"

def records(name):
    return [json.loads(line) for line in (HERE / name).read_text(encoding="utf-8-sig").splitlines() if line.strip()]

def telemetry(start, end):
    metrics = {
        "backendCpu": '100*rate(acadex_cpu_seconds_total{service="backend"}[1m])',
        "dbCpu": '100*rate(acadex_cpu_seconds_total{service="postgres19"}[1m])',
        "edgeRam": 'acadex_memory_bytes{service="edge"}/1048576',
        "cacheRam": 'acadex_memory_bytes{service="cache"}/1048576',
        "cacheCpu": '100*rate(acadex_cpu_seconds_total{service="cache"}[1m])',
        "backendRam": 'acadex_memory_bytes{service="backend"}/1048576',
        "dbRam": 'acadex_memory_bytes{service="postgres19"}/1048576',
        "connections": 'acadex_pg_numbackends',
        "waiting": 'acadex_pg_waiting_locks',
        "probeMs": '1000*acadex_pg_probe_seconds',
        "rps": 'sum(rate(acadex_api_requests_total[1m]))',
    }
    series={}
    for label, q in metrics.items():
        params=urllib.parse.urlencode(dict(query=q,start=int(start),end=int(end),step="15s"))
        result=grafana("datasources/proxy/uid/acadex/api/v1/query_range?"+params)["data"]["result"]
        if len(result)!=1:
            raise RuntimeError("Unexpected series for "+label)
        series[label]=[[t,round(float(v),3)] for t,v in result[0]["values"] if v!="NaN"]
    return series

def phase(a,b,windows,series):
    n=b["calls"]-a["calls"]
    s=b["sessions"]-a["sessions"]
    elapsed=b["time"]-a["time"]
    def samples(label):
        return [v for t,v in series[label] if a["time"]+60 <= t <= b["time"]]
    return dict(marksCalls=n, marksMs=round((b["elapsed_ms"]-a["elapsed_ms"])/n,3),
                pgSessions=s,pgSessionsPerSecond=round(s/elapsed,2),
                commits=b["commits"]-a["commits"],rollbacks=b["rollbacks"]-a["rollbacks"],
                deadlocks=b["deadlocks"]-a["deadlocks"],tempBytes=b["temp_bytes"]-a["temp_bytes"],
                bufferHits=b["hits"]-a["hits"],bufferReads=b["reads"]-a["reads"],
                dbCpu=round(mean(samples("dbCpu")),1), backendCpu=round(mean(samples("backendCpu")),1),
                rps=round(mean(samples("rps")),2),
                windowP95=round(median(w["p95_ms"] for w in windows),2),
                windows=len(windows),meanMs=round(mean(w["mean_ms"] for w in windows),2))

def main():
    log=records("results.local")
    assert log[-1]["event"]=="complete" and log[-1]["requests"]==40000
    db=records("database.local")
    assert [r["event"] for r in db]==["baseline_start","baseline_end","indexed_start","indexed_end"]
    start=log[0]["epoch"]
    end=log[-1]["epoch"]
    series=telemetry(start,end)
    windows=[row for row in log if row["event"]=="progress" and row["requests"]==500 and row["target"]==55]
    def phase_at(i):
        a,b=db[i:i+2]
        return phase(a,b,[r for r in windows if a["time"]+10 <= r["epoch"] <= b["time"]],series)
    summary=dict(start=datetime.fromtimestamp(start,timezone.utc).isoformat(timespec="seconds"),
                 stages=[r for r in log if r["event"]=="stage"],
                 endpoints=[r for r in log if r["event"]=="endpoint"],total=log[-1],
                 before=phase_at(0), after=phase_at(2),indexBytes=db[2]["index_bytes"],
                 maxObserved={key:max(v for t,v in data) for key,data in series.items()},
                 windows=windows,telemetry=series,database=db)
    OUTPUT.mkdir(parents=True,exist_ok=True)
    data=json.dumps(summary,allow_nan=False)
    (OUTPUT/"acadex-40k.json").write_text(data+"\n")
    template=(HERE/"report.html").read_text(encoding="utf8")
    (OUTPUT/"acadex-40k.html").write_text(template.replace("/*DATA*/null",data),encoding="utf8")
    print(json.dumps({k:v for k,v in summary.items() if k not in ("windows","telemetry","database")},indent=2))

if __name__=="__main__":
    main()

