import logging

from django.db import DatabaseError
from django.http import JsonResponse
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


def envelope(status, fields=None):
    code, message = {
        400: ("invalid_request", "Check the request parameters."),
        401: ("authentication_required", "Sign in to continue."),
        403: ("access_denied", "Access denied."),
        404: ("not_found", "Resource not found."),
        405: ("method_not_allowed", "Method not allowed."),
        406: ("not_acceptable", "Request JSON."),
        409: ("stale_revision", "The plan changed. Refresh and check its latest revision."),
        429: ("rate_limited", "Try again later."),
        503: ("unavailable", "Service temporarily unavailable."),
    }.get(status, ("internal_error", "Request failed."))
    return {"error": {"code": code, "message": message, "fields": fields or {}}}


def api_exception(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        status = 503 if isinstance(exc, DatabaseError) else 500
        logger.error("api_failure view=%s type=%s", type(context["view"]).__name__, type(exc).__name__)
        return Response(envelope(status), status=status)
    fields = response.data if isinstance(exc, ValidationError) else None
    response.data = envelope(response.status_code, fields)
    return response


def not_found(request, exception):
    return JsonResponse(envelope(404), status=404)


def bad_request(request, exception):
    return JsonResponse(envelope(400), status=400)


def server_error(request):
    return JsonResponse(envelope(500), status=500)
