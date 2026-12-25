from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.db import IntegrityError, transaction
from django.db.models import F
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError as Invalid
from rest_framework.parsers import JSONParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.access import resolve_profile
from accounts.models import Role, User
from accounts.serializers import MeSerializer
from foundation.common import PrivateResponse
from identity.services import event, limit
from .directory import directory
from .learning import learning
from .planning import call, examinations
from .student_life import student_life
from .workspace import Workspace


class CampusAccess(BasePermission):
    def has_permission(self, request, view):
        if settings.ENVIRONMENT not in ("test", "development"):
            return False
        actor = resolve_profile(request.user)
        if not actor:
            return False
        if actor.user_type in (Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD):
            if not request.user.is_verified() or not request.user.otp_device.confirmed:
                return False
        from .scope import bind_actor
        bind_actor(actor.user_id)
        request.actor = actor
        return True


class CampusCommand(serializers.Serializer):
    action = serializers.CharField(max_length=50)
    values = serializers.DictField()


def build(request, command=None):
    if request.actor.user_type == Role.HOD:
        raise PermissionDenied()
    w = Workspace(request.actor, request.query_params.get("department"), command)
    directory(w, request)
    learning(w)
    student_life(w)
    examinations(w)
    return w


class Campus(PrivateResponse, APIView):
    @transaction.atomic
    def dispatch(self, *args, **kwargs):
        return super().dispatch(*args, **kwargs)

    permission_classes = [CampusAccess]
    parser_classes = [JSONParser]

    @extend_schema(responses={200: dict}, description="Scoped menu, tables, form fields and allowed choices.")
    def get(self, request):
        try:
            w = build(request)
        except ValidationError:
            raise PermissionDenied() from None
        return Response(dict(me=MeSerializer(w.actor).data, department=w.dept.pk,
            departments=[dict(id=d.pk, name=d.dept_name) for d in w.departments], pages=w.pages))

    @extend_schema(request=CampusCommand, responses={200: dict},
                   description="Submit an action listed in the current workspace. Session and CSRF required.")
    def post(self, request):
        form = CampusCommand(data=request.data)
        form.is_valid(raise_exception=True)
        action, values = form.validated_data["action"], form.validated_data["values"]
        if action == "help":
            query = values.get("query")
            if not isinstance(query, str) or not 2 <= len(query) <= 300:
                raise Invalid({"query": ["Enter 2 to 300 characters."]})
            limit("assistant", str(request.user.pk), 40)
            return Response({"answers": [r["text"] for r in call("help", {"query": query})["chunks"]]})
        try:
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=request.user.pk, is_active=True,
                    session_generation=request.session.get("generation"), email=F("verified_email"))
                if not CampusAccess().has_permission(request, self):
                    raise PermissionDenied()
                w = build(request, action)
                w.execute(values)
                event(user, "campus." + action, user)
        except ObjectDoesNotExist:
            raise PermissionDenied() from None
        except ValidationError as exc:
            raise Invalid({"input": exc.messages}) from None
        except IntegrityError:
            raise Invalid({"input": ["Duplicate or conflicting record. Refresh and review the current entries."]}) from None
        return Response({"saved": True})
