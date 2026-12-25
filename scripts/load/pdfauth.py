"""In-process Django integration test, using only the isolated synthetic roster."""
import concurrent.futures
import ipaddress
import json
import multiprocessing
import os
from pathlib import Path
import time
import sys
sys.path.insert(0, '/app')

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "foundation.settings")
import django
django.setup()
from django.conf import settings
from django.test import Client
from django.db import connection
from accounts.models import User

root = Path("/clients")
if (os.environ.get("BENCH_PROJECT") != "acadexload" or settings.ENVIRONMENT != "development"
    or connection.settings_dict["HOST"] != "postgres19" or connection.settings_dict["USER"] != "acadex_api"):
    raise SystemExit("Synthetic campus required")


def authenticate(i):
    # Each test client represents an independent device in Django's in-memory
    # WSGI environment. No proxy headers or network login requests are sent.
    client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost",
                    REMOTE_ADDR=str(ipaddress.IPv6Address("2001:db8::")+i+1))
    before = time.monotonic()
    csrf = client.get("/api/v1/auth/csrf/").json()["csrf"]
    response = client.post("/api/v1/auth/login/",
        {"email":f"bench{i}@load.invalid","password":password},
        content_type="application/json", HTTP_X_CSRFTOKEN=csrf)
    ms = round((time.monotonic()-before)*1000,2)
    if response.status_code != 204:
        return [i,str(response.status_code),ms,None,None]
    return [i,"204",ms,client.cookies[settings.SESSION_COOKIE_NAME].value,
            client.cookies[settings.CSRF_COOKIE_NAME].value]


def setup():
    global password
    password = (root/"temporary").read_text()


if __name__ == "__main__":
    if User.objects.exclude(email__endswith="@load.invalid").exists():
        raise SystemExit("Unexpected accounts")
    connection.close()
    roster = range(8 if os.environ.get("PILOT") == "1" else 40000)
    if os.environ.get("SCAN_SAMPLE") == "1":
        roster = [dept*1000+n for n in range(10) for dept in range(40)] + [10]
    count = len(roster)
    with concurrent.futures.ProcessPoolExecutor(max_workers=8,
          mp_context=multiprocessing.get_context("spawn"),initializer=setup) as pool:
        for offset in range(0,count,5000):
            timings = []
            dest = root/f"batch-{offset}"
            with dest.with_suffix(".pending").open("w") as fp:
                for i,status,ms,key,csrf in pool.map(authenticate,roster[offset:offset+5000],chunksize=4):
                    timings.append([status,ms])
                    if key:
                        fp.write(f"{i} {key} {csrf}\n")
                    if len(timings)%500 == 0:
                        print(json.dumps(dict(done=offset+len(timings),epoch=time.time())),flush=True)
            dest.with_suffix(".pending").replace(dest)
            print(json.dumps(dict(batch=offset,timings=timings,epoch=time.time())),flush=True)
            if any(status!="204" for status,_ in timings):
                raise SystemExit("Integration login failed")
