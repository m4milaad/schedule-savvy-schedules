"""Small read-only load gate for a new local installation with synthetic accounts."""
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar
import json
from math import ceil
from pathlib import Path
from time import monotonic, sleep
from urllib.request import build_opener, HTTPCookieProcessor, Request

BASE = "http://127.0.0.1:8093/api/v1/"


def client(account):
    web = build_opener(HTTPCookieProcessor(CookieJar()))

    def call(path, data=None, token=None):
        headers = {"Content-Type": "application/json", "Origin": BASE.split("/api/")[0]}
        if token:
            headers["X-CSRFToken"] = token
        body = None if data is None else json.dumps(data).encode()
        with web.open(Request(BASE + path, body, headers), timeout=10) as response:
            return json.loads(response.read() or "{}")

    call("auth/login/", {k: account[k] for k in ("email", "password")}, call("auth/csrf/")["csrf"])
    token = call("auth/csrf/")["csrf"]

    def read():
        start = monotonic()
        rows = call("portal/query/", dict(table="courses", op="select", columns="*", filters=[]), token)["data"]
        if not rows:
            raise RuntimeError("Empty course list")
        return sorted(row["course_id"] for row in rows), monotonic() - start

    expected, _ = read()

    def measure():
        rows, elapsed = read()
        if rows != expected:
            raise RuntimeError("Unexpected course list")
        return elapsed

    return measure


def main():
    accounts = json.loads(Path("campus-accounts.local").read_text(encoding="utf8"))
    clients = [client(accounts[role]) for role in ("student", "teacher") for _ in range(2)]
    # Four independent cookie jars, at most four in flight and twenty reads per second.
    with ThreadPoolExecutor(max_workers=len(clients)) as pool:
        samples = []
        for _ in range(25):
            start = monotonic()
            samples.extend(pool.map(lambda read: read(), clients))
            sleep(max(0, 0.2 - (monotonic() - start)))
    p95 = sorted(samples)[ceil(len(samples) * 0.95) - 1]
    print(f"{len(samples)} verified requests, p95 {p95 * 1000:.0f} ms")
    if p95 > 1:
        raise SystemExit("Course read p95 exceeded one second")


if __name__ == "__main__":
    main()
