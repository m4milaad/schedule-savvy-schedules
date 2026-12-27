from uuid import uuid4

from django.db import models

from accounts.models import User


class SecurityEvent(models.Model):
    alert_pending = models.BooleanField(default=False, db_index=True)
    actor = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="+")
    subject = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    action = models.CharField(max_length=40)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["created"], condition=models.Q(alert_pending=True),
                                name="security_pending_order")]


class RecoveryCode(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    digest = models.CharField(max_length=64, unique=True)


class SetupPermit(models.Model):
    """A super admin lets one person set up a new authenticator, once and for a short time."""
    user = models.OneToOneField(User, primary_key=True, on_delete=models.CASCADE)
    issuer = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    digest = models.CharField(max_length=64)
    expires = models.DateTimeField()


class MailIntent(models.Model):
    """Transactional outbox. Only the signed form of the ID is a valid token."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT)
    purpose = models.CharField(choices=[("verify", "Verify"), ("reset", "Reset")])
    created = models.DateTimeField(auto_now_add=True)
    sent = models.DateTimeField(null=True)
    closed = models.DateTimeField(null=True)


class AttemptWindow(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    expires = models.DateTimeField(db_index=True)
    attempts = models.PositiveIntegerField(default=0)
    blocked_until = models.DateTimeField(null=True)
