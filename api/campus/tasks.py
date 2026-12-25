"""Notification outboxes and daily clean-up. Never send grades or student details in mail."""
from datetime import timedelta
import time
from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db import connection, transaction
from django.db.models import F, Func, JSONField, Value
from django.utils import timezone

from accounts.models import User
from identity.services import drain
from .models import Device, Notification


def mark(rows, key, state):
    """Set one outbox state without touching the rest of the metadata."""
    return Notification.objects.filter(pk__in=rows).update(metadata=Func(
        F("metadata"), Value("{%s}" % key), Value('"%s"' % state),
        function="jsonb_set", output_field=JSONField()))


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
        if send_mail("Acadex update", f"Open {settings.FRONTEND_URL}/ to review your notifications.",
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
    if not settings.ALERT_MAIL:
        return
    # Discard ineligible *email* work in bounded batches, preserving in-app alerts.
    eligible = User.objects.filter(is_active=True, email__iendswith="@example.invalid")
    with transaction.atomic():
        skip = list(Notification.objects.select_for_update(skip_locked=True)
                    .filter(metadata__local_mail="pending").exclude(user_id__in=eligible.values("pk"))
                    .order_by("created_at").values_list("pk", flat=True)[:5000])
        if skip:
            mark(skip, "local_mail", "skipped")
    drain(deliver_alert, 25)


@shared_task(name="campus.release_marks", ignore_result=True)
def release_marks():
    from .award_rolls import release_one
    for _ in range(20):
        if not release_one():
            break


@shared_task(name="campus.send_push", ignore_result=True)
def send_push():
    """Send waiting notifications to phones. Runs of this task never overlap."""
    if not settings.FCM_SERVICE_ACCOUNT:
        return
    from . import push
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute("SELECT pg_try_advisory_xact_lock(hashtextextended('acadex:push', 0))")
        if not cursor.fetchone()[0]:
            return
        phones = Device.objects.exclude(token__startswith="local-")  # emulator tokens
        waiting = Notification.objects.filter(metadata__push="pending")
        old = waiting.filter(created_at__lt=timezone.now() - timedelta(days=1))
        # Most people have no phone linked. Clear theirs first, in bounded batches.
        for rows in (old, waiting.exclude(user_id__in=phones.values("user_id"))):
            mark(list(rows.order_by("created_at").values_list("pk", flat=True)[:20000]), "push", "skipped")
        stop = time.monotonic() + 40
        while time.monotonic() < stop:
            notes = list(waiting.filter(user_id__in=phones.values("user_id")).order_by("created_at")[:200])
            if not notes:
                return
            tokens = {}
            for user, token in phones.filter(user__in={n.user_id for n in notes}).values_list("user_id", "token"):
                tokens.setdefault(user, []).append(token)
            jobs = [(note, token) for note in notes for token in tokens.get(note.user_id, [])]
            results = push.send_all(jobs)
            gone = {token for (_, token), result in zip(jobs, results) if result == "gone"}
            retry = {note.pk for (note, _), result in zip(jobs, results) if isinstance(result, Exception)}
            Device.objects.filter(token__in=gone).delete()
            mark([n.pk for n in notes if n.pk not in retry], "push", "sent")
            if retry:
                return  # the next run tries again


@shared_task(name="campus.clean_up", ignore_result=True)
def clean_up():
    """Delete what has passed its keeping time. The periods are in migration 0014."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT acadex_expire_records()")
    if not settings.CLEANER_SECRET:
        return
    from .object_store import client, remove
    while True:
        # Rows and files go together: if the file store fails, the rows come back for the next run.
        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute("SELECT id, stored FROM acadex_drop_unused_uploads(200)")
            rows = cursor.fetchall()
            for pk, stored in rows:
                if stored:
                    remove(client("acadex-cleaner", settings.CLEANER_SECRET), pk)
        if len(rows) < 200:
            return
