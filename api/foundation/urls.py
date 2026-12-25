from django.db import connection
from django.urls import include, path
from drf_spectacular.utils import extend_schema
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.views import Departments, Me
from campus.views import Campus
from campus.portal import Portal
from campus.live import events
from examinations.views import Schedule
from .common import ErrorSerializer, PrivateResponse
from .errors import bad_request, not_found, server_error

handler400 = bad_request
handler404 = not_found
handler500 = server_error


class HealthSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=["ok"])


class Health(PrivateResponse, APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(auth=[], responses={200: HealthSerializer, 503: ErrorSerializer},
                   summary="Check the API and PostgreSQL connection")
    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        return Response({"status": "ok"})


urlpatterns = [
    path("api/v1/portal/events/", events),
    path("api/v1/portal/<slug:action>/", Portal.as_view()),
    path("api/v1/portal/file/<uuid:pk>/", Portal.as_view()),
    path("api/v1/campus/", Campus.as_view()),
    path("api/v1/auth/", include("identity.views")),
    path("api/v1/health/", Health.as_view(), name="health"),
    path("api/v1/me/", Me.as_view(), name="me"),
    path("api/v1/departments/", Departments.as_view(), name="departments"),
    path("api/v1/examinations/schedule/", Schedule.as_view(), name="schedule"),
    path("api/v1/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/v1/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger"),
]
