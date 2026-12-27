"""A person's own copy of their data, and closing a student account."""
from django.contrib.auth import logout
from django.db import connection
from django.db.models import Q
from django_otp.plugins.otp_totp.models import TOTPDevice

from accounts.models import Grant, Profile, Role, Student, Teacher
from examinations.models import Enrollment, Teaching
from identity.models import MailIntent, RecoveryCode, SecurityEvent
from identity.services import event
from .commands import audit, check
from .models import (Assignment, Attendance, Bookmark, Device, ExamDuty, Leave, LibraryRequest, Loan, Mark, MarkQuery, Notice,
                     Notification, ReadReceipt, Resource, Result, Seat, Submission, Upload)
from .queries import columns


def my_data(actor):
    """Every record about, or written by, the signed-in person."""
    sources = [(Profile, Q(pk=actor.pk)), (Leave, Q(applicant=actor)), (Notification, Q(user_id=actor.user_id))]
    if actor.user_type == Role.STUDENT:
        student = actor.student
        sources += [(Student, Q(pk=student.pk))]
        sources += [(model, Q(student=student)) for model in (
            Enrollment, Attendance, Mark, MarkQuery, Submission, Seat, Loan, LibraryRequest, Bookmark, ReadReceipt)]
        if student.student_enrollment_no:
            sources += [(Result, Q(enrollment_no=student.student_enrollment_no))]
    if actor.user_type == Role.TEACHER:
        sources += [(Teacher, Q(pk=actor.teacher.pk)), (Teaching, Q(teacher=actor.teacher)),
                    (ExamDuty, Q(teacher=actor.teacher))]
        sources += [(model, Q(teacher=actor)) for model in (Assignment, Resource, Notice)]
    data = {}
    for model, mine in sources:
        fields = columns(model)
        data[model._meta.db_table] = [dict(zip(fields, row)) for row in
                                      model.objects.filter(mine).order_by("pk").values_list(*fields.values())]
    data["files"] = [dict(name=name, url=f"/api/v1/portal/file/{pk}/")
                     for pk, name in Upload.objects.filter(owner=actor).order_by("pk").values_list("pk", "name")]
    data["account_activity"] = list(SecurityEvent.objects.filter(subject=actor.user_id)
                                    .order_by("created").values("action", "created"))
    return data


def close_account(request, scope, user):
    """Remove the sign-in and contact details. The university's academic record stays."""
    check(scope.student)
    actor, student = scope.actor, scope.actor.student
    for rows in (Notification.objects.filter(user_id=user.pk), Device.objects.filter(user=user),
                 RecoveryCode.objects.filter(user=user), TOTPDevice.objects.filter(user=user),
                 MailIntent.objects.filter(user=user), Grant.objects.filter(user=user)):
        rows.delete()
    Student.objects.filter(pk=student.pk).update(contact_no=None, student_address=None, photo_url=None, profile=None)
    Profile.objects.filter(pk=actor.pk).update(full_name="Closed account", email=None, contact_no=None,
                                               theme_color=None, is_approved=False)
    audit(scope, "students", "account_closed", record=student.pk)
    event(user, "account_closed", user)
    user.username, user.email, user.verified_email, user.is_active = f"closed-{user.pk}", "", "", False
    user.session_generation += 1
    user.set_unusable_password()
    user.save()
    logout(request)


def own_device(token):
    """Whoever holds a phone's token controls that phone. See the own_device policy in runtime_roles."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT set_config('acadex.device', %s, true)", [token])
    return Device.objects.filter(token=token)
