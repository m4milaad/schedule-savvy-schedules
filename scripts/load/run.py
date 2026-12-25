"""Paced read-only campus visits, one request per distinct synthetic account."""
import concurrent.futures as futures
import collections
import http.client
import json
import math
import os
from pathlib import Path
import secrets
import statistics
import sys
import threading
import time

if os.environ.get("BENCH_PROJECT") != "acadexload":
    raise SystemExit("Only the isolated Compose project is supported")
people = [line.split() for line in Path("/clients/ready").read_text().splitlines()]
assert len(people) == len({p[0] for p in people}) == len({p[1] for p in people}) == 40000
local = threading.local()
notification_counts = {}
mix = ["marks", "notifications", "courses", "session", "marks",
       "notifications", "courses", "marks", "session", "notifications"]

def visit(i):
    student, user, key = people[i]
    kind = mix[i%10]
    csrf = secrets.token_hex(16)
    headers = {"Host":"localhost","Cookie":f"acadex_v1_session={key}; acadex_v1_csrf={csrf}",
               "X-CSRFToken":csrf, "Content-Type":"application/json"}
    if kind != "session":
        table, columns, field, expected, count = {
            "marks":("student_marks","*,course:course_id(course_code,course_name)","student_id",student,4),
            "courses":("student_enrollments","*,courses(course_code,course_name)","student_id",student,4),
            "notifications":("user_notifications","*","user_id",user,notification_counts.get(user,1))
        }[kind]
        body = json.dumps(dict(table=table,columns=columns,op="select",filters=[["eq",field,expected]]))
    started = time.monotonic()
    if not getattr(local,"conn",None):
        local.conn = http.client.HTTPConnection("edge",8000,timeout=6)
    try:
        if kind=="session":
            local.conn.request("GET","/api/v1/portal/session/",headers=headers)
        else:
            local.conn.request("POST","/api/v1/portal/query/",body,headers)
        response = local.conn.getresponse()
        raw = response.read()
        status = str(response.status)
        if response.status==200:
            data = json.loads(raw)
            valid = (data["session"]["user"]["id"]==user if kind=="session" else
                     len(data["data"])==count and all(r[field]==expected for r in data["data"]))
            if not valid:
                status = "wrong_result"
    except Exception as exc:
        local.conn.close()
        local.conn = None
        status = type(exc).__name__
    return kind,status,round(1000*(time.monotonic()-started),2)

def emit(**data):
    print(json.dumps(dict(epoch=time.time(),**data)),flush=True)

def describe(rows):
    values=sorted(ms for _,status,ms in rows if status=="200")
    result={"requests":len(rows),"statuses":dict(collections.Counter(s for _,s,_ in rows))}
    if values:
        result.update({f"p{p}_ms":values[math.ceil(len(values)*p/100)-1] for p in (50,95,99)})
        result.update(mean_ms=round(statistics.mean(values),2),max_ms=values[-1])
    return result

if __name__=="__main__":
    start=time.monotonic()
    total=[]
    stages=[(10,100),(25,500),(40,1000),(55,38400)]
    if "--check" in sys.argv:
        stages=[(5,10)]
    emit(event="start", stages=stages)
    with futures.ThreadPoolExecutor(max_workers=24) as pool:
        for rate,count in stages:
            window=time.monotonic()
            samples=[]
            deadline=window
            pending=set()
            peak=0
            for i in range(len(total),len(total)+count):
                time.sleep(max(0,deadline-time.monotonic()))
                deadline=max(deadline+1/rate,time.monotonic()+.5/rate)
                pending.add(pool.submit(visit,i))
                peak=max(peak,len(pending))
                done,pending=futures.wait(pending,timeout=None if len(pending)>=24 else 0,
                                         return_when=futures.FIRST_COMPLETED)
                samples.extend(job.result() for job in done)
                if (i+1)%500==0 or i==19:
                    recent=describe(samples[-500:])
                    emit(event="progress",target=rate,submitted=i+1,**recent)
                    if recent["statuses"].get("200",0)<.97*recent["requests"] or recent.get("p95_ms",0)>3500:
                        raise SystemExit("Stopped at safety threshold")
            samples.extend(job.result() for job in pending)
            duration=time.monotonic()-window
            emit(event="stage",target=rate,rps=round(count/duration,2),duration=round(duration,2),
                 peak_pending=peak,**describe(samples))
            total.extend(samples)
            if sum(s!="200" for _,s,_ in samples)>.02*len(samples):
                raise SystemExit("Stage error budget exceeded")
    for kind in sorted(set(mix)):
        emit(event="endpoint",kind=kind,**describe([row for row in total if row[0]==kind]))
    emit(event="complete",duration=round(time.monotonic()-start,2),**describe(total))

