from datetime import timedelta
from threading import BoundedSemaphore
from django.contrib.auth.hashers import verify_password
from urllib.parse import urlencode

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from django.contrib.auth import login, logout
from django.contrib.auth.password_validation import validate_password
from django.core import signing
from django.core.mail import send_mail
from django.db import IntegrityError, transaction, connection
from django.db.models.functions import Lower
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django_otp import login as otp_login
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.exceptions import PermissionDenied, Throttled

from accounts.models import Department, Grant, Profile, Role, Student, Teacher, User
from accounts.access import resolve_profile
from .models import AttemptWindow, MailIntent, SecurityEvent

LIFETIME = timedelta(minutes=20)
# Per ten minutes. A whole campus can share one public address; accounts have their own lower limits.
ADDRESS_LIMIT = 600


def event(user, action, actor=None, *, alert=False):
    SecurityEvent.objects.create(subject=user, actor=actor, action=action, alert_pending=alert)


def denied(user):
    now = timezone.now()
    recent = SecurityEvent.objects.filter(subject=user, created__gte=now-timedelta(minutes=10))
    event(user, "login_denied")
    if (recent.filter(action="login_denied").count() >= 3
            and not recent.filter(action="repeated_failures").exists()):
        event(user, "repeated_failures", alert=True)


def limit(action, identifier, maximum=6):
    key = salted_hmac("identity." + action, identifier, algorithm="sha256").hexdigest()
    # A single atomic upsert prevents lost increments without serializing
    # subsequent password verification on the per-address counter.
    now = timezone.now()
    with connection.cursor() as cursor:
        cursor.execute("""
            INSERT INTO identity_attemptwindow AS w (key, expires, attempts)
            VALUES (%s, %s, 1)
            ON CONFLICT (key) DO UPDATE SET
              attempts = CASE WHEN w.expires <= %s THEN 1 ELSE w.attempts + 1 END,
              expires = CASE WHEN w.expires <= %s THEN EXCLUDED.expires ELSE w.expires END
            WHERE w.expires <= %s OR w.attempts < %s RETURNING expires
        """, [key, now + timedelta(minutes=10), now, now, now, maximum])
        admitted = cursor.fetchone()
    if not admitted:
        expiry = AttemptWindow.objects.filter(pk=key).values_list("expires", flat=True).first()
        raise Throttled(wait=max(1, ((expiry or now)-now).total_seconds()))


    return key, admitted[0]


def release_successful_login(reservation):
    """Only return this completed login's IP slot in its original ten-minute window."""
    from django.db.models import F
    key, expires = reservation
    AttemptWindow.objects.filter(pk=key, expires=expires, attempts__gt=0).update(attempts=F("attempts")-1)


def active_accounts(email):
    # Match the predicate of unique_account_email_ci.
    return User.objects.exclude(email="").alias(address=Lower("email")).filter(
        address=email, is_active=True)


def account(email):
    return active_accounts(email).select_for_update().first()


def queue(user, purpose):
    MailIntent.objects.filter(user=user, purpose=purpose, closed=None).update(closed=timezone.now())
    MailIntent.objects.create(user=user, purpose=purpose)


@transaction.atomic
def register(email, password, full_name, role, department):
    dept = Department.objects.get(pk=department)
    user = User(username=email, email=email)
    validate_password(password, user)
    user.set_password(password)
    try:
        with transaction.atomic():
            user.save(force_insert=True)
    except IntegrityError:
        if User.objects.filter(email__iexact=email).exists() or User.objects.filter(username=email).exists():
            return
        raise
    Profile.objects.create(user=user, dept=dept, user_type=role, full_name=full_name)
    event(user, "registered")
    queue(user, "verify")


@transaction.atomic
def request_mail(email, purpose):
    user = account(email)
    if user and (user.verified_email == user.email) == (purpose == "reset"):
        queue(user, purpose)


def signer(user, purpose):
    return signing.TimestampSigner(salt="acadex." + purpose + "." + user.get_session_auth_hash()
                                        + "." + user.email)


def drain(step, maximum):
    """Run step(tried) until nothing is left. A failing row is retried next run, after the rows behind it.

    shortcut: `maximum` rows that always fail would still fill a run, add a retry time if that happens.
    """
    tried, failure = [], None
    for _ in range(maximum):
        try:
            if not step(tried):
                break
        except (RuntimeError, OSError) as error:  # includes SMTP errors
            failure = error
    if failure:
        raise failure


@transaction.atomic
def deliver_one(tried=None):
    if settings.SECURE and not settings.EMAIL_HOST:
        raise ImproperlyConfigured("Set SMTP_HOST")
    now = timezone.now()
    intent = (MailIntent.objects.select_for_update(skip_locked=True, of=("self",))
              .select_related("user").filter(sent=None, closed=None, created__gt=now-LIFETIME,
                                            user__is_active=True).exclude(pk__in=tried or [])
              .order_by("created").first())
    if not intent:
        return False
    if tried is not None:
        tried.append(intent.pk)
    token = signer(intent.user, intent.purpose).sign(str(intent.pk))
    if settings.ENVIRONMENT != "test":
        page = "reset-password" if intent.purpose == "reset" else "email-verified"
        fragment = urlencode({"email": intent.user.email, "code": token})
        token = f"{settings.FRONTEND_URL}/{page}#{fragment}"
    subject = "Reset your Acadex password" if intent.purpose == "reset" else "Confirm your Acadex email address"
    if send_mail(subject, token, None, [intent.user.email]) != 1:
        raise RuntimeError("Undelivered mail")
    intent.sent = now
    intent.save(update_fields=["sent"])
    return True


@transaction.atomic
def redeem(email, token, purpose, password=None):
    user = account(email)
    if not user:
        raise PermissionDenied()
    try:
        pk = signer(user, purpose).unsign(token, max_age=LIFETIME)
    except signing.BadSignature:
        raise PermissionDenied() from None
    now = timezone.now()
    intent = MailIntent.objects.select_for_update().filter(
        pk=pk, user=user, purpose=purpose, created__gt=now-LIFETIME, sent__isnull=False,
        closed=None).first()
    if not intent:
        raise PermissionDenied()
    if purpose == "reset":
        if user.verified_email != email:
            raise PermissionDenied()
        validate_password(password, user)
        user.set_password(password)
        user.session_generation += 1
    else:
        user.verified_email = user.email
    user.save()
    intent.closed = now
    intent.save(update_fields=["closed"])
    event(user, purpose, alert=purpose == "reset")


# One memory-intensive Argon2 check per process leaves room for uploads and API reads.
password_slots = BoundedSemaphore(1)


def sign_in(request, email, password, otp=None):
    key = salted_hmac("login.failures", email, algorithm="sha256").hexdigest()
    now = timezone.now()
    blocked = AttemptWindow.objects.filter(pk=key, blocked_until__gt=now).values_list("blocked_until", flat=True).first()
    if blocked:
        raise Throttled(wait=(blocked-now).total_seconds())
    snapshot = active_accounts(email).only("pk", "password", "session_generation").first()
    if connection.settings_dict["OPTIONS"].get("pool") and not connection.in_atomic_block:
        connection.close()
    if not password_slots.acquire(timeout=8):
        raise Throttled(wait=2)
    try:
        if snapshot is None:
            User().set_password(password)
            valid, upgrade = False, False
        else:
            valid, upgrade = verify_password(password, snapshot.password)
        replacement = None
        if valid and upgrade:
            from django.contrib.auth.hashers import make_password
            replacement = make_password(password)
    finally:
        password_slots.release()
    return _finish_login(request, email, otp, snapshot, valid, replacement)


@transaction.atomic
def _finish_login(request, email, otp, snapshot, valid, replacement):
    # Use the same sequence for unknown addresses. Do not extend a blocked window.
    key = salted_hmac("login.failures", email, algorithm="sha256").hexdigest()
    now = timezone.now()
    state, _ = AttemptWindow.objects.select_for_update().get_or_create(
        key=key, defaults={"expires": now + timedelta(minutes=10)})
    if state.blocked_until and state.blocked_until > now:
        raise Throttled(wait=(state.blocked_until - now).total_seconds())
    if state.expires <= now:
        state.attempts = 0
    ok = _authenticate(request, email, otp, snapshot, valid, replacement)
    if ok:
        state.delete()
    elif not getattr(request, "mfa_required", False):
        state.attempts += 1
        state.expires = now + timedelta(minutes=10)
        if state.attempts >= 3:
            delay = (5, 30, 120, 600)[min(3, state.attempts-3)]
            state.blocked_until = now + timedelta(seconds=delay)
        state.save()
    return ok


def _authenticate(request, email, otp, snapshot, valid, replacement):
    user = account(email)
    if not user:
        return False
    # A password reset, revocation or account replacement while hashing
    # must invalidate the result, even if the previous password was correct.
    unchanged = (snapshot and user.pk == snapshot.pk and user.password == snapshot.password
                 and user.session_generation == snapshot.session_generation)
    profile = resolve_profile(user) if unchanged and valid and user.verified_email == user.email else None
    if profile and replacement:
        user.password = replacement
        user.save(update_fields=["password"])
    device = None
    if profile:
        devices = list(TOTPDevice.objects.select_for_update().filter(user=user, confirmed=True))
        if devices or profile.user_type in (Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD):
            device = next((d for d in devices if otp and d.verify_token(otp)), None)
            if not device:
                if devices and not otp:
                    request.mfa_required = True
                profile = None
    if not profile:
        if not getattr(request, "mfa_required", False):
            denied(user)
        return False  # commit device throttling
    logout(request)
    login(request, user)
    request.session["generation"] = user.session_generation
    if device:
        otp_login(request, device)
    event(user, "login", user)
    if request.get_signed_cookie("acadex_browser", default="", salt="login-alert",
                                 max_age=30*86400) != browser_tag(user):
        event(user, "unrecognized_browser", user, alert=True)
    return True


def browser_tag(user):
    # Used for notification suppression only. Never used to authorize requests.
    return salted_hmac("browser", f"{user.pk}:{user.session_generation}", algorithm="sha256").hexdigest()


@transaction.atomic
def end_session(request, everywhere=False):
    user = User.objects.select_for_update().get(pk=request.user.pk)
    if everywhere:
        user.session_generation += 1
        user.save(update_fields=["session_generation"])
    event(user, "logout_all" if everywhere else "logout", user)
    logout(request)


@transaction.atomic
def review(request, profile_id, decision, record_id=None):
    actor = User.objects.select_for_update().get(pk=request.user.pk, is_active=True)
    scope = resolve_profile(actor)
    if (not scope or scope.user_type not in (Role.ADMIN, Role.DEPARTMENT_ADMIN)
            or not request.user.is_verified() or not request.user.otp_device.confirmed
            or actor.session_generation != request.session.get("generation")):
        raise PermissionDenied()
    candidates = Profile.objects.filter(user_type__in=[Role.STUDENT, Role.TEACHER],
                                        is_approved=False, user__is_active=True)
    if scope.user_type == Role.DEPARTMENT_ADMIN:
        candidates = candidates.filter(dept_id=scope.dept_id)
    target = candidates.select_related("user").select_for_update(of=("self", "user")).get(pk=profile_id)
    user = target.user
    if (not user.email or user.verified_email != user.email or not target.dept_id
            or user.pk == actor.pk or Grant.objects.filter(user=user).exists()
            or hasattr(target, "student") or hasattr(target, "teacher")):
        raise PermissionDenied()
    if decision == "approve":
        model = Student if target.user_type == Role.STUDENT else Teacher
        record = model.objects.select_for_update().get(pk=record_id, dept_id=target.dept_id, profile=None)
        record.profile = target
        record.save(update_fields=["profile"])
        Grant.objects.create(user=user, role=target.user_type)
        target.is_approved = True
        target.save(update_fields=["is_approved"])
    else:
        user.is_active = False
        user.session_generation += 1
        user.save(update_fields=["is_active", "session_generation"])
    event(user, decision, actor)
