"""Dedicated WSGI entry for password verification, using the existing Django auth view."""
from .wsgi import application as django


def application(environ, start_response):
    if environ.get("PATH_INFO") not in ("/api/v1/auth/login/", "/api/v1/health/"):
        start_response("404 Not Found", [("Content-Length", "0")])
        return [b""]
    return django(environ, start_response)
