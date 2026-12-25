from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoError
from django.middleware.csrf import get_token
from django.urls import path
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import extend_schema
from rest_framework import serializers as s
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Role
from foundation.common import PrivateResponse, ErrorSerializer
from . import services
from .factors import Factor, Confirm


class Address(s.Serializer):
    email = s.EmailField(max_length=150)

    def validate_email(self, value):
        return value.lower()


class Credentials(Address):
    password = s.CharField(trim_whitespace=False, max_length=256, write_only=True)


class Login(Credentials):
    otp = s.RegexField(r"^[0-9]{6}$", required=False, write_only=True)


class Registration(Credentials):
    full_name = s.CharField(max_length=160)
    role = s.ChoiceField(choices=[Role.STUDENT, Role.TEACHER])
    department = s.UUIDField()


class Redemption(Address):
    token = s.CharField(max_length=256, write_only=True)


class Reset(Redemption):
    password = s.CharField(trim_whitespace=False, max_length=256, write_only=True)


class Review(s.Serializer):
    profile_id = s.UUIDField()
    record_id = s.UUIDField(required=False)
    decision = s.ChoiceField(choices=["approve", "reject"])

    def validate(self, attrs):
        if ("record_id" in attrs) != (attrs["decision"] == "approve"):
            raise ValidationError("Supply a record only for approval.")
        return attrs


class Empty(s.Serializer):
    pass


class CSRFToken(s.Serializer):
    csrf = s.CharField()


class CSRF(PrivateResponse, APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=CSRFToken)
    def get(self, request):
        return Response({"csrf": get_token(request)})


@method_decorator(csrf_protect, name="dispatch")
class Command(PrivateResponse, APIView):
    """Send JSON and the X-CSRFToken header from GET /api/v1/auth/csrf/ with the session cookies."""
    parser_classes = [JSONParser]
    permission_classes = [IsAuthenticated]
    serializer_class = Empty
    command = None

    @extend_schema(responses={204: None, **{n: ErrorSerializer for n in (400, 403, 429, 500, 503)}})
    def post(self, request):
        data = request.data
        form = self.serializer_class(data=data)
        if not isinstance(data, dict) or set(data) - set(form.fields):
            raise ValidationError({"body": ["Unexpected input."]})
        if AllowAny in self.permission_classes:
            reservation = services.limit(self.command + ".ip", request.META.get("REMOTE_ADDR", ""),
                                         services.ADDRESS_LIMIT)
        form.is_valid(raise_exception=True)
        fields = form.validated_data
        if "email" in fields:
            services.limit(self.command, fields["email"], 24 if self.command == "login" else 6)
        try:
            match self.command:
                case "login":
                    if not services.sign_in(request._request, **fields):
                        if getattr(request._request, "mfa_required", False):
                            return Response({"mfa": True}, status=403)
                        raise PermissionDenied()
                    services.release_successful_login(reservation)
                    response = Response(status=204)
                    response.set_signed_cookie("acadex_browser", services.browser_tag(request._request.user),
                        salt="login-alert", max_age=30*86400, secure=settings.SECURE,
                        httponly=True, samesite="Lax")
                    return response
                case "register":
                    services.register(**fields)
                case "resend" | "recover":
                    services.request_mail(**fields, purpose="verify" if self.command == "resend" else "reset")
                case "verify" | "reset":
                    services.redeem(**fields, purpose=self.command)
                case "review":
                    services.review(request, **fields)
                case "logout" | "logout-all":
                    services.end_session(request._request, self.command == "logout-all")
                case _:
                    raise PermissionDenied()
        except ObjectDoesNotExist:
            raise PermissionDenied() from None
        except DjangoError:
            raise ValidationError({"body": ["Check input and password strength."]}) from None
        return Response(status=204)


urlpatterns = [
    path("csrf/", CSRF.as_view()),
    path("mfa/start/", Factor.as_view()),
    path("mfa/confirm/", Factor.as_view(serializer_class=Confirm)),
]
for action, form in {
    "login": Login, "register": Registration, "resend": Address, "recover": Address,
    "verify": Redemption, "reset": Reset, "review": Review, "logout": Empty, "logout-all": Empty,
}.items():
    public = action in {"login", "register", "resend", "recover", "verify", "reset"}
    urlpatterns.append(path(action + "/", Command.as_view(
        command=action, serializer_class=form, permission_classes=[AllowAny if public else IsAuthenticated])))
