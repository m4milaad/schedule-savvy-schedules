"""Notification outboxes and daily clean-up. Never send grades or student details in mail."""
from datetime import timedelta
import json
import time
from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db import connection, transaction
from django.db.models import F, Func, JSONField, Q, Value
from django.utils import timezone

from accounts.models import User
from identity.services import drain
from .models import Device, Notification


def mark(rows, key, state):
    """Set one outbox state without touching the rest of the metadata."""
    return Notification.objects.filter(pk__in=rows).update(metadata=Func(
        F("metadata"), Value("{%s}" % key), Value('"%s"' % state),
        function="jsonb_set", output_field=JSONField()))


def readers():
    """People who may get ordinary update mail. A test system only writes to made-up addresses."""
    people = User.objects.filter(is_active=True, profile__email_updates=True, profile__is_approved=True)
    if settings.SECURE:
        return people.filter(verified_email=F("email")).exclude(email="")
    return people.filter(email__iendswith="@example.invalid")


def waiting_mail():
    # On a live server wait ten minutes, so a busy moment becomes one mail and not twenty.
    pause = timedelta(minutes=10) if settings.SECURE else timedelta(0)
    return Notification.objects.filter(metadata__local_mail="pending", created_at__lte=timezone.now() - pause)


@transaction.atomic
def deliver_alert(tried):
    """One mail to one person about everything unread that is waiting."""
    first = waiting_mail().select_for_update(skip_locked=True).exclude(
        user_id__in=tried).order_by("created_at").first()
    if not first:
        return False
    tried.append(first.user_id)
    rows = list(waiting_mail().select_for_update().filter(user_id=first.user_id).values_list("pk", "is_read"))
    count = sum(not read for _, read in rows)
    address = readers().filter(pk=first.user_id).values_list("email", flat=True).first()
    state = "skipped"
    if address and count:
        updates = "1 new update" if count == 1 else f"{count} new updates"
        if send_mail(f"Acadex: {updates}", f"You have {updates} in Acadex.\nOpen {settings.FRONTEND_URL}/ to read "
                     "them.\n\nTo stop these mails, turn off email updates in your Acadex profile.",
                     None, [address]) != 1:
            raise RuntimeError("Update mail failed")
        state = "sent"
    mark([pk for pk, _ in rows], "local_mail", state)
    return True


@shared_task(name="campus.flush_alerts", ignore_result=True)
def flush_alerts():
    if not settings.ALERT_MAIL:
        return
    # Discard mail nobody should get in bounded batches. The bell keeps the notification.
    old = Q(created_at__lt=timezone.now() - timedelta(days=1))
    with transaction.atomic():
        skip = list(waiting_mail().select_for_update(skip_locked=True)
                    .filter(old | ~Q(user_id__in=readers().values("pk")))
                    .order_by("created_at").values_list("pk", flat=True)[:5000])
        if skip:
            mark(skip, "local_mail", "skipped")
    drain(deliver_alert, 25)


@shared_task(name="campus.remind", ignore_result=True)
def remind():
    """Exams, exam duty, deadlines and books due tomorrow, and late books. Each is told once."""
    from .commands import outboxes
    from .live import invalidate
    with transaction.atomic(), connection.cursor() as cursor:
        cursor.execute("SELECT acadex_send_reminders(%s, %s::jsonb)",
                       [timezone.localdate(), json.dumps(outboxes())])
        invalidate({row[0] for row in cursor.fetchall()}, "refresh")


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
