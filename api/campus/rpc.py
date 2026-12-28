from datetime import date, time
from django.core.exceptions import ValidationError
from django.db.models import F

from accounts.models import Department, Student
from examinations.models import Datesheet, Enrollment, Session, Venue
from .commands import audit, check, inform, exam_recipients
from .personal import own_device
from .models import Device, ExamDuty, History, Publication, Seat
from .planning import StalePlan
from .queries import revisions


def save_plan(scope, day, seats, versions):
    check(isinstance(versions, dict) and isinstance(seats, list) and seats)
    fields = {"venue_id", "course_id", "student_id", "row_number", "column_number", "seat_label"}
    rooms = {str(v.pk): v for v in scope.rows(Venue)}
    groups = {}
    for item in seats:
        check(set(item) == fields)
        room = rooms[item["venue_id"]]
        check(room.dept_id and 1 <= item["row_number"] <= (room.rows_count or 4)
              and 1 <= item["column_number"] <= (room.columns_count or 6))
        check(item["seat_label"] == f'R{item["row_number"]}C{item["column_number"]}')
        groups.setdefault(room.dept_id, []).append(item)
    for dept, plan in sorted(groups.items()):
        scope_row, _ = Publication.objects.select_for_update().get_or_create(dept_id=dept, exam_date=day)
        if versions.get(str(dept), 0) != scope_row.revision:
            raise StalePlan()
        required = {(str(s), str(c)) for s, c in Enrollment.objects.filter(student__dept_id=dept,
            is_active=True, course__dept_id=dept, course__datesheet__exam_date=day
        ).values_list("student_id", "course_id")}
        if len(plan) != len(required) or required != {(p["student_id"], p["course_id"]) for p in plan}:
            raise ValidationError("The seating plan must cover the complete current department roster.")
        before = {str(s.student_id): (str(s.venue_id), s.row_number, s.column_number, str(s.course_id))
                  for s in Seat.objects.filter(venue__dept_id=dept, exam_date=day)}
        changed = [p["student_id"] for p in plan if before.get(p["student_id"]) !=
                   (p["venue_id"], p["row_number"], p["column_number"], p["course_id"])]
        # Keep unchanged assignments intact. Temporarily vacate the changed positions
        # inside this transaction so a swap satisfies immediate unique constraints.
        current = Seat.objects.filter(venue__dept_id=dept, exam_date=day)
        current.exclude(student_id__in=[s["student_id"] for s in plan]).delete()
        current.filter(student_id__in=changed).update(row_number=-F("row_number"))
        for item in plan:
            if item["student_id"] in changed:
                Seat.objects.update_or_create(student_id=item["student_id"], exam_date=day,
                    venue__dept_id=dept, defaults=item)
        scope_row.revision += 1
        scope_row.save()
        History.objects.create(actor=scope.actor, publication=scope_row, revision=scope_row.revision, plan=plan)
        inform(Student.objects.filter(pk__in=changed).values_list("profile__user_id", flat=True),
               "Seat assignment", f"Review your seat for {day}.", kind="seat")
    return {"data": None, "day": day, "revisions": revisions(scope, day)}


def clear_seats(scope, body):
    check(scope.manager and len(body["filters"]) == 1)
    op, key, value = body["filters"][0]
    check(op == "eq" and key == "exam_date" and isinstance(body.get("revisions"), dict))
    day = date.fromisoformat(value)
    departments = list(scope.rows(Department).select_for_update().order_by("pk"))
    for dept in departments:
        plan = Publication.objects.select_for_update().filter(dept=dept, exam_date=day).first()
        if not plan:
            continue
        if body["revisions"].get(str(dept.pk)) != plan.revision:
            raise StalePlan()
        current = Seat.objects.filter(venue__dept=dept, exam_date=day)
        if current.exists():
            inform(current.values_list("student__profile__user_id", flat=True),
                   "Seat assignment withdrawn", f"Your seating plan for {day} was withdrawn.", kind="seat")
            current.delete()
            plan.revision += 1
            plan.save()
            History.objects.create(actor=scope.actor, publication=plan, revision=plan.revision, plan=[])
    audit(scope, "seat_assignments", "clear", old={"exam_date": day})
    return {"data": [], "day": value, "revisions": revisions(scope, day)}


def paper_times(item):
    start, end = (time.fromisoformat(item[key]) if item.get(key) else None for key in ("start_time", "end_time"))
    if (start is None) != (end is None) or start and start >= end:
        raise ValidationError("An exam must end after it starts.")
    return date.fromisoformat(item["exam_date"]), start, end


def clear_duties(days, departments):
    """Exam duty ends with the last paper of that day."""
    from .desk import tell_duty
    for duty in ExamDuty.objects.filter(exam_date__in=days, venue__dept__in=departments).select_related(
            "venue", "teacher__profile"):
        if not Datesheet.objects.filter(exam_date=duty.exam_date, course__dept_id=duty.venue.dept_id).exists():
            tell_duty(duty, "cancelled")
            duty.delete()


def save_dates(scope, args):
    # Preserve the behaviour of 20261102010000_save_schedule_in_place.sql,
    # limited to the caller's departments.
    session = Session.objects.select_for_update().get(pk=args["p_session_id"])
    venue = scope.rows(Venue).get(pk=args["p_venue_id"])
    check(isinstance(args["p_exams"], list))
    skipped, wanted = [], {}
    for item in args["p_exams"]:
        code = item["course_code"]
        # The scheduler merges BT- and BTCS- into one paper, so both courses sit it on that day.
        codes = {code, code.replace("BT-", "BTCS-", 1)} if code.startswith("BT-") else {code}
        courses = scope.courses.filter(course_code__in=codes)
        if not courses:
            skipped.append(code)
        for course in courses:
            wanted.setdefault(course.pk, paper_times(item))
    if skipped and not wanted:
        raise ValidationError("None of the selected papers matched a course.")
    current = Datesheet.objects.select_for_update().filter(session=session, course__in=scope.courses)
    before, after = {}, {}
    for row in current:
        target, start, end = wanted.pop(row.course_id, None) or (None, None, None)
        if start is None:
            start, end = row.start_time, row.end_time
        if (row.exam_date, row.start_time, row.end_time) == (target, start, end):
            continue
        if row.exam_date != target and Seat.objects.filter(course_id=row.course_id, exam_date=row.exam_date).exists():
            raise ValidationError("Clear the published seats before rescheduling this paper.")
        course = row.course
        before[course.course_code], after[course.course_code] = row.exam_date, target
        if target:
            Datesheet.objects.filter(pk=row.pk).update(exam_date=target, start_time=start, end_time=end)
        else:
            row.delete()
        inform(exam_recipients(course.pk), "Exam schedule", f"{course.course_code} · {target or 'cancelled'}" +
               (f", {start:%H:%M}" if target and start else ""), kind="seat")
    for course_id, (day, start, end) in wanted.items():
        Datesheet.objects.create(session=session, course_id=course_id, exam_date=day, start_time=start, end_time=end,
                                 venue_assigned=venue)
        after[scope.courses.get(pk=course_id).course_code] = day
        inform(exam_recipients(course_id), "Exam schedule", f"Exam scheduled for {day}" + (f", {start:%H:%M}." if start else "."),
               kind="seat")
    clear_duties(set(before.values()), scope.rows(Department))
    audit(scope, "datesheets", "publish", record=session.pk, old=before or None, new=after or None)
    return {"data": skipped}


def rpc(scope, body):
    method, args = body["method"], body["args"]
    if method == "get_exam_schedule_data":
        return {"data": list(scope.rows(Datesheet).order_by("exam_date").values("exam_date", "start_time", "end_time",
            course_code=F("course__course_code"), course_name=F("course__course_name"),
            session_name=F("session__session_name"), venue_name=F("venue_assigned__venue_name")))}
    if method in ("register_device_token", "unregister_device_token"):
        token = args["p_token"]
        check(isinstance(token, str) and 0 < len(token) <= 4096)
        if method == "register_device_token":
            # A shared phone belongs to whoever signed in last.
            own_device(token).exclude(user=scope.actor.user).delete()
            Device.objects.get_or_create(token=token, defaults={"user": scope.actor.user})
        else:
            Device.objects.filter(user=scope.actor.user, token=token).delete()
        return {"data": None}
    check(scope.manager)
    list(scope.rows(Department).select_for_update().order_by("pk"))
    if method == "save_datesheet":
        return save_dates(scope, args)
    check(method == "save_seating")
    audit(scope, "seat_assignments", "publish",
          new={"exam_date": args["p_exam_date"], "seats": len(args["p_seats"])})
    return save_plan(scope, date.fromisoformat(args["p_exam_date"]), args["p_seats"], body.get("revisions"))
