import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models import F, Q


class Department(models.Model):
    dept_id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    dept_name = models.CharField(max_length=180, unique=True)

    class Meta:
        ordering = ["dept_name"]


class User(AbstractUser):
    class Role(models.TextChoices):
        STUDENT = "student"
        TEACHER = "teacher"
        ADMIN = "admin"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    role = models.CharField(max_length=10, choices=Role, default=Role.STUDENT)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, null=True, blank=True)


class Exam(models.Model):
    department = models.ForeignKey(Department, on_delete=models.PROTECT)
    subject = models.CharField(max_length=160)
    semester = models.PositiveSmallIntegerField()
    room = models.CharField(max_length=80)
    start = models.DateTimeField()
    end = models.DateTimeField()
    created_by = models.ForeignKey(User, on_delete=models.PROTECT)

    class Meta:
        ordering = ["start", "pk"]
        indexes = [models.Index(fields=["department", "start"])]
        constraints = [
            models.CheckConstraint(condition=Q(end__gt=F("start")), name="positive_duration"),
            models.CheckConstraint(condition=Q(semester__gt=0), name="positive_semester"),
        ]
