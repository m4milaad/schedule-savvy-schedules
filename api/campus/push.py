"""Phone notifications through Firebase Cloud Messaging. Only the worker holds the service account key."""
import base64
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import json
import time
from urllib.parse import urlencode

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from django.conf import settings
import urllib3

TOKEN_URL = "https://oauth2.googleapis.com/token"
http = urllib3.PoolManager(maxsize=10, timeout=10, retries=False)
_token = {"value": "", "expires": 0}


class Unavailable(RuntimeError):
    """Firebase cannot take messages now. Try the same notifications again later."""


@lru_cache(maxsize=1)
def account():
    data = json.loads(settings.FCM_SERVICE_ACCOUNT)
    return data["project_id"], data["client_email"], data["private_key"]


def _part(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def access_token():
    now = int(time.time())
    if _token["expires"] > now + 60:
        return _token["value"]
    _, email, key = account()
    claims = dict(iss=email, scope="https://www.googleapis.com/auth/firebase.messaging",
                  aud=TOKEN_URL, iat=now, exp=now + 3600)
    unsigned = b".".join(_part(json.dumps(part).encode()) for part in ({"alg": "RS256", "typ": "JWT"}, claims))
    signature = serialization.load_pem_private_key(key.encode(), None).sign(
        unsigned, padding.PKCS1v15(), hashes.SHA256())
    try:
        reply = http.request("POST", TOKEN_URL, body=urlencode({
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": (unsigned + b"." + _part(signature)).decode()}),
            headers={"Content-Type": "application/x-www-form-urlencoded"})
    except urllib3.exceptions.HTTPError as error:
        raise Unavailable("Firebase sign-in is unreachable") from error
    if reply.status != 200:
        raise Unavailable(f"Firebase sign-in answered {reply.status}")
    data = reply.json()
    _token.update(value=data["access_token"], expires=now + data["expires_in"])
    return _token["value"]


def send(note, device, bearer):
    """Return sent, gone (the phone no longer has the app) or refused."""
    pk, title, text = str(note.pk), note.title[:200], note.message[:1000]
    # Android shows the notification part itself while the app is closed. The tag stops repeats from piling up.
    message = {"token": device, "notification": {"title": title, "body": text},
               "android": {"priority": "HIGH", "notification": {
                   "channel_id": "notifications", "icon": "ic_notification", "tag": pk}},
               "data": {"id": pk, "title": title, "message": text, "type": note.type}}
    try:
        reply = http.request("POST", f"https://fcm.googleapis.com/v1/projects/{account()[0]}/messages:send",
                             body=json.dumps({"message": message}),
                             headers={"Authorization": "Bearer " + bearer, "Content-Type": "application/json"})
    except urllib3.exceptions.HTTPError as error:
        raise Unavailable("Firebase is unreachable") from error
    if reply.status == 200:
        return "sent"
    if reply.status == 404:
        return "gone"
    if reply.status == 400:
        return "refused"
    raise Unavailable(f"Firebase answered {reply.status}")


def send_all(jobs):
    """Send (note, device) pairs ten at a time. Returns each outcome, or the error to retry after."""
    bearer = access_token()

    def attempt(job):
        try:
            return send(*job, bearer)
        except Unavailable as error:
            return error
    with ThreadPoolExecutor(max_workers=10) as threads:
        return list(threads.map(attempt, jobs))
