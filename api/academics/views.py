import httpx
from django.contrib import auth
from django.core.cache import cache
from django.db import IntegrityError, connection, transaction
from django.db.models import Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from .models import Department, Exam, User


class LoginLimit(AnonRateThrottle):
    scope = "login"


class SearchLimit(UserRateThrottle):
    scope = "search"


def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    cache.get("health")
    return JsonResponse({"status": "ok"})


def admin(user):
    return user.is_superuser or user.role == User.Role.ADMIN


@never_cache
@api_view(["GET"])
@permission_classes([AllowAny])
def session(request):
    user = request.user
    profile = None
    if user.is_authenticated:
        profile = {
            "id": user.pk, "name": user.get_full_name() or user.username,
            "role": "admin" if admin(user) else user.role,
            "department": user.department_id,
        }
    return Response({"csrf": get_token(request), "profile": profile})


class Credentials(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(trim_whitespace=False, max_length=1024)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginLimit])
@csrf_protect
def login(request):
    credentials = Credentials(data=request.data)
    credentials.is_valid(raise_exception=True)
    user = auth.authenticate(request, **credentials.validated_data)
    if user is None:
        return Response({"detail": "Incorrect username or password."}, status=403)
    auth.login(request, user)
    return Response(status=204)


@api_view(["POST"])
def logout(request):
    auth.logout(request)
    return Response(status=204)


@api_view(["GET"])
def departments(request):
    if not admin(request.user):
        rows = Department.objects.filter(pk=request.user.department_id)
        return Response(list(rows.values("dept_id", "dept_name")))
    return Response(cache.get_or_set(
        "department-directory", lambda: list(Department.objects.values("dept_id", "dept_name")), 60
    ))


class ExamSerializer(serializers.ModelSerializer):
    semester = serializers.IntegerField(min_value=1, max_value=32767)

    class Meta:
        model = Exam
        fields = ["id", "subject", "room", "department", "semester", "start", "end"]

    def validate_room(self, value):
        return " ".join(value.upper().split())

    def validate(self, attrs):
        if attrs["end"] <= attrs["start"]:
            raise serializers.ValidationError({"detail": "End time must follow start time."})
        return attrs


@never_cache
@api_view(["GET", "POST"])
def exams(request):
    if request.method == "GET":
        rows = Exam.objects.filter(end__gt=timezone.now())
        if not admin(request.user):
            rows = rows.filter(department_id=request.user.department_id)
        return Response(ExamSerializer(rows, many=True).data)

    if not admin(request.user):
        return Response({"detail": "Only administrators can schedule exams."}, status=403)
    serializer = ExamSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    conflict = Response({"detail": "This room or semester already has an exam at that time."}, status=409)
    overlaps = Exam.objects.filter(start__lt=data["end"], end__gt=data["start"])
    if overlaps.filter(Q(room=data["room"]) | Q(
        department=data["department"], semester=data["semester"]
    )).exists():
        return conflict
    try:
        with transaction.atomic():
            serializer.save(created_by=request.user)
    except IntegrityError as error:
        # PostgreSQL also enforces both exclusions for concurrent requests.
        if getattr(error.__cause__, "sqlstate", None) == "23P01":
            return conflict
        raise
    return Response(serializer.data, status=201)


class Query(serializers.Serializer):
    query = serializers.CharField(min_length=2, max_length=600)


@api_view(["POST"])
@throttle_classes([SearchLimit])
def search(request):
    query = Query(data=request.data)
    query.is_valid(raise_exception=True)
    try:
        result = httpx.post("http://ai:8001/search", json=query.validated_data, timeout=5)
        result.raise_for_status()
        return Response([row["text"] for row in result.json()["chunks"]])
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return Response({"detail": "Help search is temporarily unavailable."}, status=503)
