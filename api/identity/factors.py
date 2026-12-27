"""Account-bound MFA changes. No endpoint in this module grants a login session."""
import base64
import secrets
import time

from django.contrib.auth import logout
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from django_otp.plugins.otp_totp.models import TOTPDevice
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.access import resolve_profile
from accounts.models import Role, User
from foundation.common import PrivateResponse
from . import services
from .models import RecoveryCode, SetupPermit


class Start(serializers.Serializer):
    email = serializers.EmailField(max_length=150)
    password = serializers.CharField(max_length=256, trim_whitespace=False, write_only=True)
    proof = serializers.RegexField(r"^(?:[0-9]{6}|[A-Fa-f0-9]{32})$", required=False, write_only=True)
    mode = serializers.ChoiceField(choices=["setup", "replace", "recover", "codes", "invite"])


class Confirm(serializers.Serializer):
    otp = serializers.RegexField(r"^[0-9]{6}$", write_only=True)


class Result(serializers.Serializer):
    key = serializers.CharField(required=False)
    codes = serializers.ListField(child=serializers.CharField(), required=False)


def digest(user, code):
    return salted_hmac("mfa.recovery", f"{user.pk}:{code.upper()}", algorithm="sha256").hexdigest()


def permitted(user, value):
    """A one-time setup code from a super admin."""
    return SetupPermit.objects.filter(user=user, digest=value, expires__gt=timezone.now()).exists()


def issue(user, action):
    codes = [secrets.token_hex(16).upper() for _ in range(8)]
    RecoveryCode.objects.filter(user=user).delete()
    RecoveryCode.objects.bulk_create([RecoveryCode(user=user, digest=digest(user, code)) for code in codes])
    user.session_generation += 1
    user.save(update_fields=["session_generation"])
    services.event(user, action, user, alert=True)
    return {"codes": codes}


def key_for(pending):
    return salted_hmac("mfa.pending", pending["nonce"], algorithm="sha256").digest()[:20]


@transaction.atomic
def start(request, email, password, mode, proof=""):
    user = services.account(email)
    if not user:
        User().set_password(password)
        return None
    profile = resolve_profile(user) if user.check_password(password) and user.verified_email == email else None
    if not profile:
        services.denied(user)
        return None
    devices = list(TOTPDevice.objects.select_for_update().filter(user=user, confirmed=True))
    if mode == "setup":
        allowed = not devices and profile.user_type in (Role.STUDENT, Role.TEACHER)
    elif mode == "invite":
        allowed = permitted(user, digest(user, proof))
    elif mode == "recover":
        allowed = devices and RecoveryCode.objects.filter(user=user, digest=digest(user, proof)).exists()
    else:
        allowed = len(proof) == 6 and any(device.verify_token(proof) for device in devices)
    if not allowed:
        services.denied(user)
        return None  # commit failed OTP throttles and audit events
    if mode == "codes":
        return issue(user, "codes_rotated")
    pending = dict(user=str(user.pk), generation=user.session_generation, mode=mode,
                   expires=int(time.time())+300, nonce=secrets.token_hex(32),
                   devices=[d.pk for d in devices], role=profile.user_type,
                   auth=user.get_session_auth_hash())
    if mode in ("recover", "invite"):
        pending["recovery"] = digest(user, proof)
    request.session.cycle_key()
    request.session["factor_change"] = pending
    return {"key": base64.b32encode(key_for(pending)).decode()}


@transaction.atomic
def confirm(pending, otp):
    user = User.objects.select_for_update().filter(pk=pending["user"], is_active=True,
        session_generation=pending["generation"]).first()
    profile = resolve_profile(user) if user else None
    if (not profile or user.email != user.verified_email or profile.user_type != pending["role"]
            or user.get_session_auth_hash() != pending["auth"] or time.time() >= pending["expires"]):
        return None
    devices = TOTPDevice.objects.select_for_update().filter(user=user)
    if set(devices.filter(confirmed=True).values_list("pk", flat=True)) != set(pending["devices"]):
        return None
    recovering = pending["mode"] == "recover"
    if recovering and not RecoveryCode.objects.filter(user=user, digest=pending["recovery"]).exists():
        return None
    if pending["mode"] == "invite" and not permitted(user, pending["recovery"]):
        return None
    device = TOTPDevice.objects.create(user=user, name="Authenticator", confirmed=False,
                                       key=key_for(pending).hex())
    if not device.verify_token(otp):
        device.delete()
        services.denied(user)
        return None
    devices.exclude(pk=device.pk).delete()
    SetupPermit.objects.filter(user=user).delete()
    device.confirmed = True
    device.save(update_fields=["confirmed"])
    return issue(user, "mfa_recovered" if recovering else "mfa_changed")


@method_decorator(csrf_protect, name="dispatch")
class Factor(PrivateResponse, APIView):
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]
    serializer_class = Start

    @extend_schema(responses={200: Result}, description="Reauthenticate to manage MFA. Confirm setup within five minutes.")
    def post(self, request):
        services.limit("mfa.ip", request.META.get("REMOTE_ADDR", ""), services.ADDRESS_LIMIT)
        form = self.serializer_class(data=request.data)
        form.is_valid(raise_exception=True)
        if self.serializer_class is Start:
            email = form.validated_data["email"].lower()
            if request.user.is_authenticated:
                if request.user.email.lower() != email:
                    raise PermissionDenied()
            elif form.validated_data["mode"] not in ("recover", "invite"):
                raise PermissionDenied()
            services.limit("mfa.start", email)
            request.session.pop("factor_change", None)
            result = start(request, **{**form.validated_data, "email": email})
        else:
            pending = request.session.get("factor_change")
            if not pending or time.time() >= pending["expires"]:
                raise PermissionDenied()
            if pending["mode"] not in ("recover", "invite") and str(request.user.pk) != pending["user"]:
                raise PermissionDenied()
            services.limit("mfa.confirm", pending["user"])
            result = confirm(pending, form.validated_data["otp"])
        if result is None:
            raise PermissionDenied()
        if "codes" in result:
            logout(request._request)
        return Response(result)
