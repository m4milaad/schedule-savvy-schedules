"""Sign in to a freshly installed package as each student and teacher. Run inside its folder."""
from http.cookiejar import CookieJar
import json
from urllib.request import HTTPCookieProcessor, Request, build_opener

BASE = "http://127.0.0.1:8093"
accounts = json.load(open("campus-accounts.local", encoding="utf8"))
for role in ("student", "teacher"):
    web = build_opener(HTTPCookieProcessor(CookieJar()))

    def call(path, body=None):
        headers = {"Content-Type": "application/json", "Origin": BASE}
        if body is not None:
            headers["X-CSRFToken"] = call("auth/csrf/")["csrf"]
        data = json.dumps(body).encode() if body is not None else None
        with web.open(Request(f"{BASE}/api/v1/{path}", data, headers), timeout=30) as response:
            return json.loads(response.read() or "{}")

    call("auth/login/", {key: accounts[role][key] for key in ("email", "password")})
    courses = call("portal/query/", dict(table="courses", op="select", columns="*", filters=[]))["data"]
    assert courses, role + " sees no courses"
    print(role, "signed in and sees", len(courses), "courses")
assert b'id="root"' in web.open(BASE + "/", timeout=30).read()
