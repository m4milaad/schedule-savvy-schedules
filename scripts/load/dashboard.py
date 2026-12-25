"""Install a run dashboard on the isolated local Grafana only."""
import base64
import json
from pathlib import Path
import urllib.request
import urllib.parse

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]

def grafana(path, data=None):
    key=next(line.partition("=")[2] for line in (ROOT/".env.load.local").read_text().splitlines()
             if line.startswith("M2_GRAFANA_PASSWORD="))
    auth=base64.b64encode(("admin:"+key).encode()).decode()
    req=urllib.request.Request("http://127.0.0.1:13000/api/"+path, headers={
        "Authorization":"Basic "+auth, "Content-Type":"application/json"},
        data=json.dumps(data).encode() if data else None)
    return json.load(urllib.request.urlopen(req,timeout=15))

def dashboard():
    panels=[]
    source={"type":"prometheus","uid":"acadex"}
    def add(title,x,y,w,h,unit,queries,color="blue",note=""):
        instant=h==4
        options={"legend":{"displayMode":"list","placement":"bottom","showLegend":True},
                 "tooltip":{"mode":"multi","sort":"desc"}}
        defaults={"unit":unit,"min":0,"color":{"mode":"palette-classic"},
                  "custom":{"lineWidth":2,"fillOpacity":10,"showPoints":"never"}}
        if instant:
            defaults={"unit":unit,"color":{"mode":"fixed","fixedColor":color}}
            options={"colorMode":"value","graphMode":"none","textMode":"value",
                     "reduceOptions":{"calcs":["lastNotNull"],"fields":"","values":False}}
        panels.append(dict(id=len(panels)+1,title=title,type="stat" if instant else "timeseries",
            description=note,datasource=source,gridPos=dict(x=x,y=y,w=w,h=h),options=options,
            fieldConfig=dict(defaults=defaults,overrides=[]),
            targets=[dict(refId=chr(65+i),legendFormat=k,expr=q,instant=instant,range=not instant,
                      editorMode="code",datasource=source) for i,(k,q) in enumerate(queries.items())]))
    count="clamp_min(sum(acadex_api_requests_total)-10,0)"
    rate="sum(rate(acadex_api_requests_total[1m]))"
    latency=lambda p: f"histogram_quantile({p}, sum by(le) (rate(acadex_api_duration_seconds_bucket[1m])))"
    add("Visits received / 40,000",0,0,6,4,"short",{"Visits":count},"green",
        "One request per synthetic student. Excludes ten preflight requests. Counters are sampled every 15 seconds.")
    add("Requests / second",6,0,6,4,"reqps",{"Rate":rate})
    add("API p95 / last minute",12,0,6,4,"s",{"p95":latency(.95)},"purple","NGINX histogram estimate. Final client timings are in the test report.")
    add("HTTP 4xx + 5xx",18,0,6,4,"short",{"Errors":'sum(acadex_api_requests_total{code=~"[45]xx"})'},"orange")
    add("Paced HTTP arrivals",0,4,10,8,"reqps",{"Observed":rate,"Target ceiling":"vector(55)"})
    add("API latency / NGINX estimate",10,4,14,8,"s",{"p50":latency(.5),"p95":latency(.95),"p99":latency(.99)})
    cpu='100 * rate(acadex_cpu_seconds_total{service=~"backend|postgres19|edge"}[1m])'
    add("CPU / 100% equals one core",0,12,12,8,"percent",{"{{service}}":cpu})
    add("Container memory / includes cache",12,12,12,8,"bytes",{"{{service}}":'acadex_memory_bytes{service=~"backend|postgres19|edge"}'})
    add("PostgreSQL / commits and rollbacks",0,20,12,8,"ops",{"Commits":"rate(acadex_pg_commits_total[1m])","Rollbacks":"rate(acadex_pg_rollbacks_total[1m])"})
    add("PostgreSQL / active test database",12,20,12,8,"short",{"Connections":"acadex_pg_numbackends","Waiting locks":"acadex_pg_waiting_locks","Slow":"acadex_pg_active_slow"})
    return dict(title="Acadex / 40,000 student visits",uid="acadex-40k",schemaVersion=39,
        tags=["load-test"],refresh="15s",time={"from":"now-20m","to":"now"},panels=panels)

if __name__=="__main__":
    d=dashboard()
    for panel in d["panels"]:
        for t in panel["targets"]:
            grafana("datasources/proxy/uid/acadex/api/v1/query?"+urllib.parse.urlencode({"query":t["expr"]}))
    print(grafana("dashboards/db",dict(dashboard=d,overwrite=True))["url"])

