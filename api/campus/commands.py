import json

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.serializers.json import DjangoJSONEncoder
from django.core.validators import URLValidator
from django.db import connection
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from accounts.models import Grant, Profile, Role, Student, Teacher, User
from examinations.models import Enrollment, Teaching
from .changes import membership, membership_changed, leave_requested, student_update
from identity.services import review
from .models import (Assignment, Attendance, Audit, Bookmark, ClassSlot, ExamDuty, Holiday, Leave, Mark, Notice, Notification,
                     ReadReceipt, Resource, Result, Submission, Upload)
from .queries import columns
from .scope import DIRECTORY, MODELS
from .live import wake, invalidate


def check(condition):
    if not condition:
        raise PermissionDenied()


def only(values, allowed):
    check(set(values).issubset(allowed))


def outboxes():
    """Where a new notification still has to go. The worker decides who really gets mail."""
    return {"local_mail": "pending", **({"push": "pending"} if settings.PUSH else {})}


def inform(users, title, message, **metadata):
    outbox = outboxes()
    events = Notification.objects.bulk_create([
        Notification(user_id=uid, title=title, message=message, type="info", metadata={**metadata, **outbox})
        for uid in set(users) if uid
    ])
    wake(events)


def notify_submission(row, created):
    assignment = row.assignment
    inform([assignment.teacher.user_id],
           "Assignment submitted" if created else "Assignment resubmitted",
           f"{assignment.course.course_code} · {assignment.title}",
           kind="submission", assignment_id=str(assignment.pk), submission_id=str(row.pk))


def publish_grade(row, marks, feedback):
    from rest_framework import serializers
    score = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=0,
                                     max_value=row.assignment.max_marks).run_validation(marks)
    if not isinstance(feedback, str) or len(feedback) > 1000:
        raise ValidationError("Feedback may contain up to 1000 characters.")
    if row.status == "graded" and row.marks_obtained == score and row.feedback == feedback.strip():
        return
    check(row.student.profile_id)
    row.marks_obtained, row.feedback, row.status = score, feedback.strip(), "graded"
    row.save(update_fields=["marks_obtained", "feedback", "status", "updated_at"])
    inform([row.student.profile.user_id], "Assignment graded",
           f"{row.assignment.course.course_code} · {row.assignment.title}",
           kind="grade", assignment_id=str(row.assignment_id))


def recipients(courses):
    return Enrollment.objects.filter(course__in=courses, is_active=True).values_list(
        "student__profile__user_id", flat=True)


def exam_recipients(course_id):
    students = set(recipients([course_id]))
    teachers = Teaching.objects.filter(course_id=course_id).values_list("teacher__profile__user_id", flat=True)
    return students.union(teachers) - {None}


def holiday_notice(row, action):
    users = Profile.objects.filter(is_approved=True, user__is_active=True)
    inform(users.values_list("user_id", flat=True), "Holiday " + action,
           f"{row.holiday_date} · {row.holiday_name}", kind="holiday")


def audience(row):
    if not isinstance(row, Notice):
        return set(recipients([row.course_id])) - {None}
    if row.target_course_id:
        return set(recipients([row.target_course_id])) - {None}
    everywhere = Q() if row.target_dept_id is None and row.teacher.user_type == Role.ADMIN else Q(
        dept_id=row.target_dept_id)
    teachers = set()
    if row.target_audience in ("teachers", "everyone"):
        teachers = set(Teacher.objects.filter(everywhere, profile__is_approved=True).values_list(
            "profile__user_id", flat=True))
        if row.target_audience == "teachers":
            return teachers
    students = Student.objects.filter(everywhere, profile__is_approved=True)
    if row.target_semester:
        from django.db.models.functions import Coalesce
        students = students.alias(level=Coalesce("profile__semester","semester")).filter(level=row.target_semester)
    return teachers | set(students.values_list("profile__user_id", flat=True))


# The audit log says that these changed, never the value.
PRIVATE = {"contact_no", "contact_info", "student_address", "teacher_address", "abc_id"}
# Reading and bookmarking are not worth a full record each.
MINOR = (Notification, Bookmark, ReadReceipt)


def audit_row(scope, table, action, record=None, old=None, new=None):
    def plain(values):
        if values is None:
            return None
        values = {k: "(hidden)" if k in PRIVATE and v else v for k, v in values.items()}
        return json.loads(json.dumps(values, cls=DjangoJSONEncoder))
    return Audit(user_id=scope.actor.user_id, user_type=scope.actor.user_type, table_name=table, action=action,
                 description=f"{action} · {table}", record_id=record, old_data=plain(old), new_data=plain(new))


def audit(scope, table, action, record=None, old=None, new=None):
    audit_row(scope, table, action, record, old, new).save(force_insert=True)


def stored(row):
    return {column: getattr(row, name) for column, name in columns(type(row)).items()}


def difference(before, after):
    changed = [k for k in after if after[k] != before[k] and k != "updated_at"]
    return {k: before[k] for k in changed}, {k: after[k] for k in changed}


def approval(request, scope, profile, approved):
    check(scope.manager and profile.pk != scope.actor.pk and isinstance(approved, bool))
    user = User.objects.select_for_update().get(pk=profile.user_id)
    check(user.is_active and user.email and user.verified_email == user.email)
    check(scope.admin or profile.user_type in (Role.STUDENT, Role.TEACHER))
    if approved and profile.user_type in (Role.ADMIN, Role.DEPARTMENT_ADMIN):
        check(scope.admin and profile.user_type == Role.DEPARTMENT_ADMIN)
        Grant.objects.get_or_create(user=user, role=profile.user_type)
    if approved and not Grant.objects.filter(user=user).exists():
        if profile.user_type == Role.TEACHER:
            records = Teacher.objects.filter(dept=profile.dept, profile=None, teacher_email__iexact=user.email)
        elif profile.user_type == Role.STUDENT:
            records = Student.objects.filter(dept=profile.dept, profile=None, student_email__iexact=user.email)
        else:
            raise PermissionDenied()
        if records.count() != 1:
            raise ValidationError("Identify one unlinked department record with the verified address before approval.")
        review(request, profile.pk, "approve", records.get().pk)
    else:
        profile.is_approved = approved
        profile.save(update_fields=["is_approved"])
        user.session_generation += 1
        user.save(update_fields=["session_generation"])


def enrolment_open(course_id):
    """From the published exam date until marks are released, only administrators change the roster."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT acadex_enrolment_locked(%s)", [course_id])
        if cursor.fetchone()[0]:
            raise ValidationError("Enrolment is closed for this course. Contact your department.")


def validate(scope, model, row, values, creating):
    a = scope.actor
    if model is Enrollment and scope.student:
        only(values, {"is_active", "course_id", "student_id"} if creating else {"is_active"})
        check(isinstance(values.get("is_active"), bool))
        if creating:
            check(scope.identity("student_id", values.get("student_id")) == str(a.student.pk))
            check(values.get("course_id"))
        if creating or values["is_active"] != row.is_active:
            enrolment_open(values["course_id"] if creating else row.course_id)
    elif model in DIRECTORY and not scope.manager:
        only(values, {"abc_id", "student_address", "student_email", "contact_no", "student_enrollment_no", "photo_url"}
             if scope.student else {"teacher_name", "teacher_address", "teacher_email", "contact_no",
                                    "designation", "dept_id"})
        check(row.profile_id == a.pk)
        if model is Student and "student_enrollment_no" in values:
            check(values["student_enrollment_no"] == row.student_enrollment_no)
    if model is Profile:
        check(row.pk == a.pk)
        only(values, {"full_name", "contact_no", "theme_color", "semester", "email", "dept_id", "email_updates"})
        if "dept_id" in values:
            check(str(row.dept_id) == str(values["dept_id"]))
        if "email" in values:
            check(isinstance(values["email"], str) and values["email"].lower() == a.user.email.lower())
    if model is Notification:
        only(values, {"is_read"})
    if model in (Assignment, Resource, Notice, Attendance):
        if scope.student:
            only(values, {"views_count"} if model is Notice else {"download_count", "view_count"})
            for k in values:
                values[k] = (getattr(row, k) or 0)+1
        else:
            check((scope.teacher or model is Notice) and (creating or row.teacher_id == a.pk))
            values["teacher_id"] = a.pk
    if model is Submission:
        if scope.student:
            only(values, {"assignment_id", "student_id", "file_url", "submission_date", "status"})
            check(values.get("file_url") and (creating or "assignment_id" not in values))
            check(row.marks_obtained is None and row.status != "graded")
            values["submission_date"] = timezone.now()
            values.update(student_id=a.student.pk, status="submitted")
        else:
            raise PermissionDenied()  # teacher grading requires the reviewed revision
    if model in (Bookmark, ReadReceipt):
        values["student_id"] = a.student.pk
    if model is Leave:
        if creating:
            only(values, {"applicant_id", "applicant_type", "start_date", "end_date", "reason",
                          "contact_info", "status", "leave_type"})
            values.update(applicant_id=a.pk, applicant_type=a.user_type, status="pending")
        else:
            check(row.applicant_id != a.pk and (
                (scope.teacher and row.applicant_type == "student") or
                (scope.head and row.applicant_type == "teacher" and row.applicant.dept_id == scope.dept) or
                (a.user_type == Role.DEPARTMENT_ADMIN and row.applicant_type in ("teacher", "student")
                 and row.applicant.dept_id == scope.dept)))
            only(values, {"status", "reviewed_by", "reviewed_at", "review_remarks"})
            check((row.status == "pending" and values.get("status") in ("approved", "rejected"))
                  or (row.status == "approved" and values.get("status") == "revoked"
                      and row.reviewed_by_id == a.pk))
            values.update(reviewed_by=a.pk, reviewed_at=timezone.now())
    if model is Result:
        values["uploaded_by"] = a.user_id
        check(scope.rows(Student).filter(student_enrollment_no=values.get("enrollment_no")).exists())
    if model is Notice and not scope.student and not scope.admin:
        check(not values.get("target_dept_id") or str(values["target_dept_id"]) == str(scope.dept))
        check(scope.teacher or "is_active" in values and len(values) == 2 or values.get("target_dept_id"))
    if model is Student and "photo_url" in values:
        # Only a picture this student uploaded. It must be a JPEG or PNG to print.
        url, prefix = values["photo_url"], "/api/v1/portal/file/"
        check(scope.student and isinstance(url, str) and url.startswith(prefix))
        check(Upload.objects.filter(pk=url[len(prefix):].strip("/"), owner=a, name__iregex=r"\.(jpe?g|png)$").exists())
    if model is Student and "student_enrollment_no" in values:
        number = values["student_enrollment_no"]
        if not number or Student.objects.filter(student_enrollment_no__iexact=number).exclude(pk=row.pk).exists():
            raise ValidationError("A unique enrolment number is required.")
    if values.get("file_url"):
        url = values["file_url"]
        prefix = "/api/v1/portal/file/"
        if url.startswith("https://") and model is Resource:
            URLValidator(schemes=["https"])(url)
        elif not creating and url == row.file_url:
            pass
        else:
            check(url.startswith(prefix) and Upload.objects.filter(pk=url[len(prefix):].strip("/"), owner=a).exists())

    fields = columns(model)
    for key, value in values.items():
        if key in ("created_at", "updated_at"):
            continue
        check(key in fields)
        field = model._meta.get_field(fields[key])
        check(not field.primary_key)
        value = scope.identity(key, value)
        if field.is_relation and value is not None:
            if field.related_model in MODELS.values():
                check(scope.rows(field.related_model).filter(pk=value).exists())
            else:
                check(model is Result and key == "uploaded_by")
        if field.is_relation and value is None and key == "dept_id" and not scope.admin:
            raise PermissionDenied()
        setattr(row, field.attname, field.to_python(value))
    if model in DIRECTORY and not scope.admin and hasattr(row, "dept_id"):
        if creating and not row.dept_id:
            row.dept_id = scope.dept
        check(row.dept_id == scope.dept)
    if model in (Teaching, Enrollment):
        person = row.teacher if model is Teaching else row.student
        check(person and row.course_id and person.dept_id == row.course.dept_id)
    if model is Attendance:
        check(scope.rows(Enrollment).filter(student_id=row.student_id, course_id=row.course_id, is_active=True).exists())
    if model is Submission and scope.student:
        check(scope.rows(Assignment).filter(pk=row.assignment_id, due_date__gte=timezone.localdate()).exists())
    if model is Leave:
        check(row.start_date <= row.end_date)
    if model is ClassSlot:
        from .desk import check_slot
        check_slot(row)
    if model is ExamDuty:
        from .desk import check_duty
        check_duty(row)


def write(request, scope, model, body, rows):
    op = body["op"]
    check(op in ("insert", "update", "delete"))
    if model is Grant and op == "delete":
        check(scope.admin and {f[1] for f in body["filters"] if f[0]=="eq"} == {"user_id","role"})
        for grant in rows.select_for_update():
            check(grant.user_id != scope.actor.user_id)
            user = User.objects.select_for_update().get(pk=grant.user_id)
            Profile.objects.filter(user=user).update(is_approved=False)
            user.session_generation += 1
            user.is_active = False
            user.save()
            grant.delete()
            audit(scope, "user_roles", "revoke", record=user.pk, old={"role": grant.role})
        return []
    table, trail = model._meta.db_table, []
    detailed = model not in MINOR and not (scope.student and model in (Notice, Resource))
    check(model is not Mark)  # Only the approved release job writes student_marks.
    scope.allow_write(model, op)
    if model is Audit:
        check(op == "insert")
        audit(scope, "client", "client_error")
        return []
    if op in ("update", "delete"):
        check(body.get("filters"))
        records = list(model.objects.select_for_update().filter(pk__in=rows.values("pk")))
        if op == "delete":
            for row in records:
                if model is Notice:
                    check(row.teacher_id == scope.actor.pk)
                if model is ExamDuty:
                    from .desk import tell_duty
                    tell_duty(row, "cancelled")
                if model in (Assignment, Notice, Resource):
                    affected = audience(row)
                    inform(affected, model.__name__ + " removed", row.title, kind=model.__name__)
                    invalidate(affected, model.__name__)
                if model is Holiday:
                    holiday_notice(row, "removed")
                if model in (Teaching, Enrollment):
                    membership_changed(membership(row), None)
                if model in (Attendance, Result):
                    student_update(row, removed=True)
                if model is Leave:
                    check(row.applicant_id == scope.actor.pk and row.status == "pending")
                    leave_requested(row, withdrawn=True)
                if model is Submission:
                    check(scope.student and row.student_id == scope.actor.student.pk and row.marks_obtained is None)
                    inform([row.assignment.teacher.user_id], "Submission withdrawn",
                           row.assignment.title, kind="submission", assignment_id=str(row.assignment_id))
                if model in (Student, Teacher):
                    check(not row.profile_id)
                if detailed:
                    trail.append(audit_row(scope, table, "DELETE", row.pk, old=stored(row)))
                row.delete()
            Audit.objects.bulk_create(trail or [audit_row(scope, table, op)], batch_size=500)
            return []
        targets = [(row, body["values"], False) for row in records]
    else:
        values = body["values"]
        targets = [(model(), item, True) for item in (values if isinstance(values, list) else [values])]
    result = []
    for row, raw, creating in targets:
        values = dict(raw)
        if model is Profile and set(values) == {"is_approved"}:
            trail.append(audit_row(scope, table, "UPDATE", row.pk, {"is_approved": row.is_approved}, values))
            approval(request, scope, row, values["is_approved"])
            if values["is_approved"]:
                inform([row.user_id], "Account approved", "Your campus account is ready.", kind="account")
            continue
        previous = row.file_url if model is Submission else None
        broadcast = model in (Assignment, Resource, Notice) and not scope.student
        before = audience(row) if broadcast and not creating else set()
        old_membership = membership(row) if not creating else None
        original = None if creating else stored(row)
        validate(scope, model, row, values, creating)
        changed = creating or stored(row) != original
        row.save(force_insert=creating)
        if detailed and changed:
            old, new = (None, stored(row)) if creating else difference(original, stored(row))
            trail.append(audit_row(scope, table, "INSERT" if creating else "UPDATE", row.pk, old, new))
        if model in (Assignment, Submission) and row.file_url and row.file_url != previous:
            from django.conf import settings
            prefix = "/api/v1/portal/file/"
            if settings.OBJECT_SECRET and row.file_url.startswith(prefix):
                from .object_store import move_to_objects
                legacy = Upload.objects.select_for_update().filter(
                    pk=row.file_url[len(prefix):].strip("/"), content__isnull=False).first()
                if legacy:
                    move_to_objects(legacy)
        result.append(row)
        if not changed:
            continue
        if model is Holiday:
            holiday_notice(row, "added" if creating else "updated")
        if model in (Teaching, Enrollment):
            membership_changed(old_membership, membership(row))
        if model is Submission and scope.student and previous != row.file_url:
            notify_submission(row, creating)
        if broadcast:
            current = audience(row)
            if creating:
                inform(current, model.__name__, row.title, kind=model.__name__)
            else:
                inform(current, model.__name__ + " updated", row.title, kind=model.__name__)
                inform(before - current, model.__name__ + " removed", "Your course materials have changed.", kind=model.__name__)
                invalidate(before | current, model.__name__)
        if model is ExamDuty:
            from .desk import tell_duty
            tell_duty(row, "assigned" if creating else "changed")
        if model in (Attendance, Result):
            student_update(row)
        if model is Leave and creating:
            leave_requested(row)
        if model is Leave and not creating:
            inform([row.applicant.user_id], "Leave decision", row.status, kind="leave")
    Audit.objects.bulk_create(trail or [audit_row(scope, table, op)], batch_size=500)
    return result
