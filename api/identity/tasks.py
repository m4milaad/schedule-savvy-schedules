from pathlib import Path

from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from .models import AttemptWindow, SecurityEvent
from .services import deliver_one


MESSAGES = {
    "repeated_failures": "Several unsuccessful attempts were made to access your account.",
    "unrecognized_browser": "Your account signed in from a browser we did not recognize.",
    "reset": "Your password was reset.",
    "password_changed": "Your password was changed.",
    "mfa_changed": "An authenticator was set up or replaced. Old recovery codes are invalid.",
    "mfa_recovered": "A recovery code was used to replace your authenticator.",
    "codes_rotated": "New recovery codes were generated. Old codes are invalid.",
}


@transaction.atomic
def send_alert(connection=None):
    if settings.SECURE or (settings.ENVIRONMENT == "development" and settings.EMAIL_HOST != "mailpit"):
        return False  # external mail transport has not been provisioned
    notice = (SecurityEvent.objects.select_for_update(skip_locked=True, of=("self",))
              .filter(alert_pending=True).select_related("subject").order_by("created").first())
    if not notice:
        return False
    user = notice.subject
    if user.is_active and user.email and user.email == user.verified_email:
        message = (f"{MESSAGES[notice.action]}\nTime (UTC) {notice.created.isoformat()}\n"
                   "If this wasn't you, open Acadex directly, reset your password and contact your administrator. "
                   "Never share verification or recovery codes.")
        if send_mail("Acadex security alert", message, None, [user.email], connection=connection) != 1:
            raise RuntimeError("Security alert delivery failed")
    notice.alert_pending = False
    notice.save(update_fields=["alert_pending"])
    return True


@shared_task(name="identity.flush_mail", ignore_result=True)
def flush_mail():
    for _ in range(25):
        if not deliver_one():
            break
    if settings.ENVIRONMENT == "development":
        Path("/tmp/mail-cycle").touch()


@shared_task(name="identity.security_mail", ignore_result=True)
def security_mail():
    """Bounded local delivery. Each alert is locked and committed independently."""
    from django.core.mail import get_connection
    if settings.SECURE or (settings.ENVIRONMENT == "development" and settings.EMAIL_HOST != "mailpit"):
        return
    if SecurityEvent.objects.filter(alert_pending=True).exists():
        with get_connection() as connection:
            for _ in range(100):
                if not send_alert(connection):
                    break
    if settings.ENVIRONMENT == "development":
        Path("/tmp/security-cycle").touch()


@shared_task(name="identity.expire_throttles", ignore_result=True)
def expire_throttles():
    AttemptWindow.objects.filter(expires__lte=timezone.now()).delete()
