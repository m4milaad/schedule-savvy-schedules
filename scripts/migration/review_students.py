"""Use the same session, MFA and scoped review commands as the browser."""
from getpass import getpass
from http.cookiejar import CookieJar
import json
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, ProxyHandler, Request

base = "http://127.0.0.1:8093/api/v1/"
client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))


def api(path, body=None):
    headers = {}
    if body is not None:
        headers = {"X-CSRFToken": api("auth/csrf/")["csrf"], "Content-Type": "application/json"}
    request = Request(base+path, data=None if body is None else json.dumps(body).encode(), headers=headers)
    with client.open(request, timeout=10) as response:
        return json.loads(response.read() or b"{}")


def select(choices):
    if not choices:
        raise SystemExit("No eligible entries.")
    for index, (_, name) in enumerate(choices, 1):
        print(index, name)
    n = int(input("Choose a number: "))
    if n < 1 or n > len(choices):
        raise SystemExit("Invalid selection.")
    return choices[n-1][0]


def main():
    api("auth/login/", {"email":input("Reviewer email: "), "password":getpass(),
                        "otp":getpass("Authenticator code: ")})
    try:
        departments = api("campus/")["departments"]
        dept = select([(d["id"], d["name"]) for d in departments])
        path = "campus/?department="+dept
        forms = api(path)["pages"]["Approvals"]["forms"]
        fields = next(f["fields"] for f in forms if f["key"] == "approve_student")
        print("Verified applicants")
        applicant = select(fields[0]["options"])
        print("Unlinked student records")
        record = select(fields[1]["options"])
        if input("After checking the university roster, type APPROVE to link these identities: ") == "APPROVE":
            api(path, {"action":"approve_student", "values":{"applicant":applicant,"record":record}})
            print("Approved.")
    finally:
        api("auth/logout/", {})


if __name__ == "__main__":
    try:
        main()
    except (HTTPError, ValueError, KeyError) as error:
        raise SystemExit("Review failed. Check permissions, selection and account verification.") from None
