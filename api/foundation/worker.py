"""Private identity queue. No credentials or student data in broker messages."""
from celery import Celery
from celery.schedules import crontab
from django.conf import settings

app = Celery("acadex", broker=settings.BROKER_URL, include=["identity.tasks", "campus.tasks"])
app.conf.update(
    # Periodic tasks drain durable database outboxes. No local SQLite state is required.
    beat_scheduler="celery.beat:Scheduler",
    timezone=settings.TIME_ZONE,
    task_default_queue="identity",
    accept_content=["json"],
    task_serializer="json",
    task_ignore_result=True,
    worker_prefetch_multiplier=1,
    task_soft_time_limit=90,
    task_time_limit=120,
    worker_enable_remote_control=False,
    worker_max_tasks_per_child=500,
    beat_schedule={
        "release-marks": {"task": "campus.release_marks", "schedule": 15, "options": {"expires": 15}},
        "flush-alerts": {"task": "campus.flush_alerts", "schedule": 20, "options": {"expires": 20}},
        "flush-mail": {
            "task": "identity.flush_mail", "schedule": 5,
            "options": {"expires": 30},
        },
        **{f"security-mail-{i}": {
            "task": "identity.security_mail", "schedule": 5,
            "options": {"expires": 5, "queue": "security"},
        } for i in range(2)},
        "send-push": {"task": "campus.send_push", "schedule": 10, "options": {"expires": 10, "queue": "security"}},
        # Hourly, so a server that was off in the morning still reminds people that day.
        "remind": {"task": "campus.remind", "schedule": crontab(minute=0, hour="8-20"), "options": {"expires": 3000}},
        "clean-up": {"task": "campus.clean_up", "schedule": crontab(hour=3, minute=15), "options": {"expires": 7200}},
        "expire-throttles": {
            "task": "identity.expire_throttles", "schedule": 3600,
            "options": {"expires": 3600},
        },
    },
)
