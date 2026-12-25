"""Fixed workload against the private synthetic campus, no external destinations."""
import asyncio
import collections
import http.client
import json
import math
import secrets
import sys
import threading
import time
from pathlib import Path
from datetime import datetime, timezone

from run import people

mode, cohort, start = sys.argv[1:4]
cohort, start = int(cohort), int(start)
assert 0 <= cohort < 8 and mode in ("login","upload","attendance","result","pilot","verify")
directory = Path("/clients")
local = threading.local()
rows = collections.defaultdict(list)
score = 92 if "--repeat" in sys.argv else 91
password = (directory/"temporary").read_text() if mode == "login" else None
staff = [] if password else json.loads((directory/"faculty").read_text())
by_student = {s:f for f in staff for s in f["ids"]}
csrf = secrets.token_hex(16)


def call(kind, key, path, data, check):
    headers = {"Host":"localhost","Cookie":f"acadex_v1_csrf={csrf}", "X-CSRFToken":csrf}
    if key:
        headers["Cookie"] += f"; acadex_v1_session={key}"
    if isinstance(data,bytes):
        headers["Content-Type"]="multipart/form-data; boundary=acadex-fixture"
    elif data is not None:
        headers["Content-Type"]="application/json"
        data=json.dumps(data)
    if not getattr(local,"conn",None):
        local.conn=http.client.HTTPConnection("edge",8000,timeout=30)
    before=time.monotonic()
    result=None
    try:
        local.conn.request("GET" if data is None else "POST", "/api/v1/"+path, data, headers)
        res=local.conn.getresponse()
        body=res.read()
        status=str(res.status)
        if res.status in (200,204):
            value=json.loads(body) if body else {}
            if check(value,res):
                result=value
            else:
                status="wrong_result"
    except Exception as exc:
        local.conn.close()
        local.conn=None
        status=type(exc).__name__
    rows[kind].append((status,round((time.monotonic()-before)*1000,2)))
    return result


def insert(table,key,values):
    return call(table,key,"portal/query/",dict(op="register" if table=="attendance" else "insert",columns="*",filters=[],table=table,values=values),
                lambda v,r:v.get("data")==[])


def exercise(index):
    if mode=="login":
        call("login",None,"auth/login/",dict(email=f"bench{index}@load.invalid",password=password),
             lambda v,r:r.status==204 and "acadex_v1_session=" in r.getheader("Set-Cookie",""))
        return
    if mode in ("attendance","result"):
        f=staff[index]
        if mode=="attendance":
            for i in range(0,1000,25):
                items=[dict(student_id=s,course_id=f["course"],attendance_date=f["day"],status="present")
                       for s in f["ids"][i:i+25]]
                if insert("attendance",f["teacher"],items) is None:
                    break
            return
        marks=[dict(student_id=s,component_marks=[dict(name="Final",max=100,marks=score)]) for s in f["ids"]]
        when=datetime.fromtimestamp(start+45,timezone.utc).isoformat()
        result=call("submit",f["teacher"],"portal/award-rolls/",
              dict(operation="submit",course=f["course"],revision=f["revision"],rows=marks,release_at=when),
              lambda v,r:v["roll"]["status"]=="pending" and v["roll"]["count"]==1000)
        if result:
            roll=result["roll"]
            call("approve",f["hod"],"portal/award-rolls/",
                 dict(operation="approve",id=roll["id"],revision=roll["revision"]),
                 lambda v,r:v["roll"]["status"]=="approved" and v["roll"]["count"]==1000)
        return
    s,user,key=people[index]
    f=by_student[s]
    if mode=="verify":
        call("marks",key,"portal/query/",dict(op="select",table="student_marks",columns="*",filters=[["eq","student_id",s]]),
             lambda v,r:len(v["data"])==4 and all(row["student_id"]==s for row in v["data"]) and
             any(row["course_id"]==f["course"] and float(row["total_marks"])==score and row["grade"]=="A+" for row in v["data"]))
        return
    data=(b'--acadex-fixture\r\nContent-Disposition: form-data; name="file"; filename="work.txt"\r\n'
          b'Content-Type: text/plain\r\n\r\n'+(s+'\n').encode().ljust(4096,b'x')+b'\r\n--acadex-fixture--\r\n')
    result=call("upload",key,"portal/upload/",data,lambda v,r:v["url"].startswith("/api/v1/portal/file/"))
    if result:
        insert("assignment_submissions",key,dict(assignment_id=f["task"],file_url=result["url"],
                                               student_id=s,status="submitted"))


async def main():
    if mode in ("attendance","result"):
        indices=list(range(cohort,40,8))
    else:
        indices=list(range(cohort*5000,(cohort+1)*5000))
    if mode=="pilot":
        indices=indices[:1]
    if mode=="upload":
        indices=indices[1:] if "--after-pilot" in sys.argv else indices
    limit=asyncio.Semaphore(5 if mode in ("attendance","result") else 4)
    gate=asyncio.Event()
    next_read = 0.0
    async def user(i):
        nonlocal next_read
        await gate.wait()
        async with limit:
            if mode=="login" and "--paced" in sys.argv:
                # Ordinary arrivals on the private synthetic campus, no automatic retries.
                next_read=max(time.monotonic(),next_read)+0.4
                await asyncio.sleep(next_read-time.monotonic())
            if mode in ("upload", "verify"):
                next_read=max(time.monotonic(),next_read)+.05
                await asyncio.sleep(next_read-time.monotonic())
            await asyncio.to_thread(exercise,i)
    tasks=[asyncio.create_task(user(i)) for i in indices]
    await asyncio.sleep(max(0,start-time.time()))
    gate.set()
    for task in asyncio.as_completed(tasks):
        await task

    print(json.dumps(dict(end=time.time(),rows=rows)),flush=True)


asyncio.run(main())
