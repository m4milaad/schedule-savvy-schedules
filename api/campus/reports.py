"""Read-only summaries, exam and class plans, and questions about marks."""
from datetime import date

from django.db.models import Count, Q
from django.utils import timezone

from examinations.models import Datesheet, Enrollment, Teaching
from .commands import audit, check, inform
from .models import Attendance, AwardRoll, ExamDuty, Leave, Mark, MarkQuery, Seat
from .workspace import require

MINIMUM = 75  # percent of classes
ATTENDED = Count("pk", filter=Q(status__in=("present", "late")))


def percent(part, whole):
    return round(part * 100 / whole, 1) if whole else None


def attendance(request, scope, params):
    check(scope.teacher or scope.manager)
    course = scope.courses.get(pk=params["course"])
    first = date.fromisoformat(params["month"] + "-01")
    links = Enrollment.objects.filter(course=course, is_active=True, student__dept_id=course.dept_id)
    records = Attendance.objects.filter(course=course, student__in=links.values("student_id"))
    totals = {r["student_id"]: r for r in records.values("student_id").annotate(held=Count("pk"), attended=ATTENDED)}
    days, sheet = set(), {}
    for student, day, status in records.filter(attendance_date__year=first.year, attendance_date__month=first.month
                                               ).values_list("student_id", "attendance_date", "status"):
        days.add(day)
        sheet.setdefault(student, {})[day.isoformat()] = status
    students = []
    for pk, name, number in links.order_by("student__student_enrollment_no").values_list(
            "student_id", "student__student_name", "student__student_enrollment_no"):
        total = totals.get(pk, {"held": 0, "attended": 0})
        students.append(dict(id=pk, name=name, enrollment=number, held=total["held"], attended=total["attended"],
                             percent=percent(total["attended"], total["held"]), days=sheet.get(pk, {})))
    return {"course": course.course_code, "title": course.course_name, "minimum": MINIMUM,
            "days": sorted(days), "students": students}


def on_leave(request, scope, params):
    """Students of this course whose approved leave covers the day."""
    check(scope.teacher)
    course, day = scope.courses.get(pk=params["course"]), date.fromisoformat(params["date"])
    return {"students": list(Enrollment.objects.filter(
        course=course, is_active=True, student__profile__in=Leave.objects.filter(
            applicant_type="student", status__iexact="approved", start_date__lte=day, end_date__gte=day
        ).values("applicant_id")).values_list("student_id", flat=True))}


def overview(request, scope, params):
    """A department at a glance, for its head and its administrators."""
    check(scope.head or scope.manager and scope.dept)
    courses = {c.pk: dict(code=c.course_code, name=c.course_name, semester=c.semester, teachers=[], students=0,
                          attendance=None, passed=0, failed=0)
               for c in scope.courses.order_by("semester", "course_code")}
    for course, name in Teaching.objects.filter(course__in=courses).values_list("course_id", "teacher__teacher_name"):
        courses[course]["teachers"].append(name)
    links = Enrollment.objects.filter(course__in=courses, is_active=True, student__dept_id=scope.dept)
    for course, count in links.values_list("course_id").annotate(Count("pk")):
        courses[course]["students"] = count
    records = Attendance.objects.filter(course__in=courses, student__dept_id=scope.dept)
    held = attended = 0
    for row in records.values("course_id").annotate(held=Count("pk"), attended=ATTENDED):
        courses[row["course_id"]]["attendance"] = percent(row["attended"], row["held"])
        held, attended = held + row["held"], attended + row["attended"]
    for row in Mark.objects.filter(course__in=courses, student__dept_id=scope.dept).exclude(grade=None).values(
            "course_id").annotate(failed=Count("pk", filter=Q(grade="F")), total=Count("pk")):
        courses[row["course_id"]].update(failed=row["failed"], passed=row["total"] - row["failed"])
    low = [dict(name=r["student__student_name"], enrollment=r["student__student_enrollment_no"],
                course=courses[r["course_id"]]["code"], percent=percent(r["attended"], r["held"]))
           for r in records.values("student__student_name", "student__student_enrollment_no", "student_id", "course_id")
           .annotate(held=Count("pk"), attended=ATTENDED) if r["attended"] * 100 < r["held"] * MINIMUM]
    low.sort(key=lambda r: (r["percent"], r["enrollment"]))
    return {"minimum": MINIMUM, "courses": list(courses.values()), "low": low[:200], "low_count": len(low),
            "students": links.values("student_id").distinct().count(), "attendance": percent(attended, held),
            "pending_rolls": AwardRoll.objects.filter(course__in=courses, status="pending").count() if scope.head else None}


def papers(scope):
    rows = scope.rows(Datesheet).select_related("course", "session", "venue_assigned").order_by(
        "exam_date", "start_time", "course__course_code")
    return [dict(date=p.exam_date, start=p.start_time, end=p.end_time, course_id=p.course_id,
                 code=p.course.course_code, name=p.course.course_name, semester=p.course.semester,
                 session=p.session.session_name, year=p.session.session_year,
                 venue=p.venue_assigned.venue_name if p.venue_assigned else None, seat=None) for p in rows]


def exams(request, scope, params):
    check(scope.student or scope.teacher)
    plan = papers(scope)
    if scope.teacher:
        duties = ExamDuty.objects.filter(teacher=scope.actor.teacher).select_related("venue").order_by("exam_date")
        times = {}
        for day, start, end in Datesheet.objects.filter(course__dept_id=scope.dept, exam_date__in=duties.values(
                "exam_date")).exclude(start_time=None).values_list("exam_date", "start_time", "end_time"):
            low, high = times.get(day, (start, end))
            times[day] = min(low, start), max(high, end)
        return {"papers": plan, "duties": [dict(id=d.pk, date=d.exam_date, venue=d.venue.venue_name,
                start=times.get(d.exam_date, (None, None))[0], end=times.get(d.exam_date, (None, None))[1])
                for d in duties]}
    student = scope.actor.student
    seats = {(s.exam_date, s.course_id): s for s in Seat.objects.filter(student=student).select_related("venue")}
    for paper in plan:
        seat = seats.get((paper["date"], paper["course_id"]))
        if seat:
            paper.update(venue=seat.venue.venue_name, seat=seat.seat_label)
    return {"papers": plan, "student": dict(name=student.student_name, enrollment=student.student_enrollment_no,
            department=student.dept.dept_name, semester=scope.actor.semester or student.semester,
            photo=student.photo_url)}


def mark_queries(request, scope, params):
    check(scope.student or scope.teacher)
    rows = MarkQuery.objects.select_related("student", "course").order_by("answered_at", "-created_at")
    rows = (rows.filter(student=scope.actor.student) if scope.student else
            rows.filter(course__in=scope.courses, student__dept_id=scope.dept))
    return {"data": [dict(id=q.pk, course=q.course.course_code, course_id=q.course_id, title=q.course.course_name,
                          student=q.student.student_name, enrollment=q.student.student_enrollment_no,
                          reason=q.reason, reply=q.reply, created=q.created_at, answered=q.answered_at)
                     for q in rows[:200]]}


def ask_mark(request, scope, body):
    if scope.student:
        reason = body["reason"].strip()
        require(10 <= len(reason) <= 1000, "Say what looks wrong, in 10 to 1000 characters.")
        mark = scope.rows(Mark).filter(course=body["course"]).select_related("teacher", "course").first()
        require(mark, "There are no released marks for this course.")
        require(not MarkQuery.objects.filter(student=scope.actor.student, course=mark.course, answered_at=None).exists(),
                "Your earlier question about this course is still open.")
        row = MarkQuery.objects.create(student=scope.actor.student, course=mark.course, reason=reason)
        inform(Teaching.objects.filter(course=mark.course).values_list("teacher__profile__user_id", flat=True),
               "Marks question", f"{mark.course.course_code} · A student asked for a check.", kind="mark_query")
        audit(scope, "mark_queries", "ask", record=row.pk, new={"course": mark.course.course_code})
        return {}
    check(scope.teacher)
    reply = body["reply"].strip()
    require(0 < len(reply) <= 1000, "Write a reply of up to 1000 characters.")
    row = MarkQuery.objects.select_for_update(of=("self",)).select_related("course", "student__profile").get(
        pk=body["id"], course__in=scope.courses, student__dept_id=scope.dept, answered_at=None)
    row.reply, row.answered_by, row.answered_at = reply, scope.actor, timezone.now()
    row.save()
    if row.student.profile_id:
        inform([row.student.profile.user_id], "Marks question answered", row.course.course_code, kind="mark_query")
    audit(scope, "mark_queries", "answer", record=row.pk, new={"course": row.course.course_code})
    return {}
