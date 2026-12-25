"""Development SMTP notification outbox. Never send grades or student details in mail."""
from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction

from accounts.models import User
from identity.services import drain
from .models import Notification


@transaction.atomic
def deliver_alert(tried):
    event = Notification.objects.select_for_update(skip_locked=True).filter(
        metadata__local_mail="pending").exclude(pk__in=tried).order_by("created_at").first()
    if not event:
        return False
    tried.append(event.pk)
    recipient = User.objects.filter(pk=event.user_id, is_active=True,
        email__iendswith="@example.invalid").values_list("email", flat=True).first()
    state = "skipped"
    if recipient:
        if send_mail("Acadex update", f"Open {settings.LOCAL_FRONTEND_URL}/ to review your notifications.",
                     None, [recipient]) != 1:
            raise RuntimeError("Local delivery failed")
        state = "sent"
    event.metadata["local_mail"] = state
    event.save(update_fields=["metadata"])
    return True


@shared_task(name="campus.flush_alerts", ignore_result=True)
def flush_alerts():
    if settings.ENVIRONMENT not in ("development", "test") or settings.SECURE:
        return
    if settings.ENVIRONMENT == "development" and settings.EMAIL_HOST != "mailpit":
        return
    # Discard ineligible *email* work in bounded batches, preserving in-app alerts.
    from django.db.models import F, Func, JSONField, Value
    eligible = User.objects.filter(is_active=True, email__iendswith="@example.invalid")
    with transaction.atomic():
        skip = list(Notification.objects.select_for_update(skip_locked=True)
                    .filter(metadata__local_mail="pending").exclude(user_id__in=eligible.values("pk"))
                    .order_by("created_at").values_list("pk", flat=True)[:5000])
        if skip:
            Notification.objects.filter(pk__in=skip).update(metadata=Func(
                F("metadata"), Value("{local_mail}"), Value('"skipped"'),
                function="jsonb_set", output_field=JSONField()))
    drain(deliver_alert, 25)


@shared_task(name="campus.release_marks", ignore_result=True)
def release_marks():
    from .award_rolls import release_one
    for _ in range(20):
        if not release_one():
            break
