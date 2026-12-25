"""A teacher's course register is one authorized, atomic write."""
from datetime import date
from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from examinations.models import Enrollment
from .commands import audit, check, inform
from .models import Attendance


@transaction.atomic
def save_register(scope, values):
    check(scope.teacher)
    if not isinstance(values, list) or not 1 <= len(values) <= 2000:
        raise ValidationError("Choose between one and 2,000 attendance records.")
    course = scope.courses.get(pk=values[0]["course_id"])
    day = date.fromisoformat(values[0]["attendance_date"])
    requested = {}
    for item in values:
        student = UUID(item["student_id"])
        check(str(course.pk) == item["course_id"] and day.isoformat() == item["attendance_date"])
        if student in requested or item["status"] not in ("present", "absent", "late", "on_leave"):
            raise ValidationError("Check duplicate students and attendance statuses.")
        remarks = item.get("remarks")
        if remarks is not None and (not isinstance(remarks, str) or len(remarks) > 4000):
            raise ValidationError("Check attendance remarks.")
        requested[student] = item

    links = scope.rows(Enrollment).filter(course=course, is_active=True, student_id__in=requested)
    recipients = dict(links.select_for_update(of=("self",)).order_by("student_id").values_list(
        "student_id", "student__profile__user_id"))
    check(set(recipients) == set(requested))
    current = {row.student_id:row for row in Attendance.objects.select_for_update().filter(
        course=course, attendance_date=day, student_id__in=requested)}
    added, updated, before = [], [], {}
    now = timezone.now()
    for student, item in requested.items():
        record = current.get(student)
        if record is None:
            record = Attendance(student_id=student, course=course, teacher=scope.actor, attendance_date=day)
            added.append(record)
        else:
            check(record.teacher_id == scope.actor.pk)
            if record.status == item["status"] and record.remarks == item.get("remarks",record.remarks):
                continue
            before[str(student)] = record.status
            updated.append(record)
        record.status = item["status"]
        record.remarks = item.get("remarks", record.remarks)
        record.updated_at = now

    Attendance.objects.bulk_create(added, batch_size=250)
    Attendance.objects.bulk_update(updated, ["status","remarks","updated_at"],batch_size=250)
    changed = added + updated
    if changed:
        inform([recipients[r.student_id] for r in changed], "Attendance updated", course.course_code,
               kind="attendance")
        audit(scope, "attendance", "register", record=course.pk, old={"status": before} if before else None,
              new={"attendance_date": day, "status": {str(r.student_id): r.status for r in changed}})
    return {"data": [], "count": len(changed)}
