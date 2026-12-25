from ipaddress import ip_address
from functools import lru_cache
import socket
import time

from django.conf import settings
from django.contrib.auth import logout
from django.http import JsonResponse

from foundation.errors import envelope


def csrf_failure(request, reason=""):
    return JsonResponse(envelope(403), status=403)


@lru_cache(maxsize=1)
def compose_edge(interval):
    # Resolve the exact Compose service after startup. The proxy depends on Django.
    try:
        return socket.gethostbyname("edge")
    except OSError:
        return None


class ProxyBoundary:
    """Trust a single overwriting proxy hop only when explicitly allowlisted."""
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        meta = request.META
        addr = meta.pop("HTTP_X_REAL_IP", "")
        proto = meta.pop("HTTP_X_FORWARDED_PROTO", "")
        for key in ("HTTP_FORWARDED", "HTTP_X_FORWARDED_FOR", "HTTP_X_FORWARDED_HOST"):
            meta.pop(key, None)
        peer = meta.get("REMOTE_ADDR")
        if peer in settings.TRUSTED_PROXIES or (
            settings.COMPOSE_EDGE and addr and peer and peer == compose_edge(int(time.monotonic() // 10))
        ):
            try:
                meta["REMOTE_ADDR"] = str(ip_address(addr))
            except ValueError:
                return JsonResponse(envelope(400), status=400)
            if proto == "https":
                meta["wsgi.url_scheme"] = "https"
        return self.get_response(request)


class Assurance:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = request.user
        if user.is_authenticated and (
            not user.email or user.verified_email != user.email
            or request.session.get("generation") != user.session_generation
        ):
            logout(request)
        return self.get_response(request)
