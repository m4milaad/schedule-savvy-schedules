"""A private, versioned award roll for each course. Only released rows reach student_marks."""
from decimal import Decimal
from uuid import UUID

from django.db import connection, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError

from accounts.models import Profile, Role
from examinations.models import Enrollment, Teaching
from .commands import check, inform
from .models import Audit, AwardRoll, Mark
from .planning import StalePlan


def require(condition, message):
    if not condition:
        raise ValidationError({"marks": [message]})


def number(value):
    require(type(value) in (float, int) and 0 <= value <= 100, "Use scores between 0 and 100.")
    result = Decimal(str(value))
    require(result.as_tuple().exponent >= -2, "Use at most two decimal places.")
    return result


def normalize(rows, roster, final):
    require(isinstance(rows, list) and rows, "Enter marks for the course.")
    seen, result, scheme = set(), [], None
    for entry in rows:
        student = UUID(entry["student_id"])
        check(student in roster and student not in seen)
        seen.add(student)
        parts = entry["component_marks"]
        require(isinstance(parts, list) and 1 <= len(parts) <= 50, "Choose assessment components.")
        cleaned, names, total, maximum, complete = [], set(), Decimal(0), Decimal(0), True
        for part in parts:
            name = part["name"].strip()
            limit = number(part["max"])
            require(0 < len(name) <= 100 and name.casefold() not in names and limit > 0,
                    "Use distinct component names and positive maximum marks.")
            names.add(name.casefold())
            maximum += limit
            score = part["marks"]
            if score is None:
                complete = False
            else:
                value = number(score)
                require(value <= limit, "A score exceeds its component maximum.")
                total += value
            cleaned.append(dict(name=name, max=float(limit), marks=score))
        shape = [(part["name"], part["max"]) for part in cleaned]
        require(scheme is None or scheme == shape, "Use one marking scheme for the roll.")
        scheme = shape
        require(complete or not final, "Complete every student's marks before submitting.")
        # Grades follow the percentage; below half of the subject's total is a fail.
        grade = next(g for cutoff, g in [(90,"A+"),(80,"A"),(70,"B+"),(60,"B"),(50,"C"),(0,"F")]
                     if total * 100 >= cutoff * maximum)
        result.append(dict(student_id=str(student), component_marks=cleaned,
                           total_marks=float(total) if complete else None, grade=grade if complete else None))
    require(seen == set(roster), "Enrolments changed. Reload the course before saving.")
    return result


def enrolled(course):
    return {s.pk: s for s in (e.student for e in Enrollment.objects.filter(
        course=course, is_active=True, student__dept_id=course.dept_id).select_related("student"))}


def describe(roll, details=True):
    data = dict(id=roll.pk, course_id=roll.course_id, course=roll.course.course_code,
                title=roll.course.course_name, teacher=roll.teacher.full_name,
                status=roll.status, revision=roll.revision, release_at=roll.release_at,
                released_at=roll.released_at, feedback=roll.feedback, count=len(roll.rows))
    if details:
        students = enrolled(roll.course)
        data["rows"] = [dict(row, name=s.student_name, enrollment=s.student_enrollment_no)
                        for row in roll.rows if (s := students.get(UUID(row["student_id"])))]
    return data


def read_roll(scope, params):
    if scope.teacher:
        course = scope.courses.get(pk=params["course"])
        roll = AwardRoll.objects.filter(course=course, teacher=scope.actor).first()
        return {"roll": describe(roll) if roll else None}
    check(scope.actor.user_type == Role.HOD)
    rolls = AwardRoll.objects.filter(course__dept_id=scope.dept, teacher__dept_id=scope.dept).exclude(
        status="draft").select_related("teacher", "course")
    if params.get("id"):
        return {"roll": describe(rolls.get(pk=params["id"]))}
    return {"rolls": [describe(r, False) for r in rolls.order_by("-updated_at")]}


def heads(dept):
    return Profile.objects.filter(dept_id=dept, user_type=Role.HOD, is_approved=True,
        user__grant__role=Role.HOD, user__is_active=True).values_list("user_id", flat=True)


def change_roll(scope, body):
    actor, op = scope.actor, body["operation"]
    if scope.teacher:
        check(op in ("save", "submit", "withdraw"))
        course = scope.courses.select_for_update(of=("self",)).get(pk=body["course"])
        roll = AwardRoll.objects.select_for_update().filter(course=course, teacher=actor).first()
        if roll is None:
            roll = AwardRoll(course=course, teacher=actor, semester=course.semester or 1)
        check(roll.teacher_id == actor.pk)
    else:
        check(actor.user_type == Role.HOD and op in ("approve", "return"))
        roll = AwardRoll.objects.select_for_update().get(pk=body["id"], course__dept_id=scope.dept)
        course = roll.course
        check(roll.teacher_id != actor.pk and roll.teacher.dept_id == scope.dept)
    if body.get("revision") != roll.revision:
        raise StalePlan("The award roll changed. Reload before continuing.")
    label = course.course_code
    if op in ("save", "submit"):
        check(roll.status in ("draft", "returned", "published"))
        roll.rows = normalize(body["rows"], enrolled(course), op == "submit")
        roll.semester = course.semester or 1
        roll.reviewer = roll.released_at = roll.release_at = None
        roll.status = "draft"
        if op == "submit":
            if body.get("release_at"):
                when = parse_datetime(body["release_at"])
                require(when and timezone.is_aware(when) and when > timezone.now(),
                        "Choose a future time or release after approval.")
                roll.release_at = when
            reviewers = list(heads(scope.dept))
            require(reviewers, "No active HOD is assigned to your department.")
            roll.status, roll.feedback = "pending", ""
            inform(reviewers, "Marks awaiting review", label, kind="marks")
    elif op == "withdraw":
        check(roll.status in ("pending", "approved"))
        roll.status, roll.reviewer, roll.release_at = "draft", None, None
        inform(heads(scope.dept), "Marks withdrawn", label, kind="marks")
    else:
        check(roll.status == "pending")
        roll.reviewer = actor
        if op == "approve":
            require(Teaching.objects.filter(course=course, teacher__profile=roll.teacher).exists(),
                    "The course assignment has changed.")
            require({UUID(row["student_id"]) for row in roll.rows} == set(enrolled(course)),
                    "Enrolments changed. Return the roll for correction.")
            roll.status = "approved"
        else:
            roll.feedback = body["feedback"].strip()
            require(0 < len(roll.feedback) <= 1000, "Include a reason for the teacher.")
            roll.status = "returned"
        inform([roll.teacher.user_id], "Marks " + roll.status, label, kind="marks")
    roll.revision += 1
    roll.save()
    Audit.objects.create(user_id=actor.user_id, user_type=actor.user_type, table_name="award_rolls",
                         action=op, record_id=roll.pk, description=f"{label} · revision {roll.revision}")
    return {"roll": describe(roll)}


@transaction.atomic
def release_one():
    now = timezone.now()
    due = AwardRoll.objects.select_related("reviewer", "teacher", "course")
    due = due.only("id", "status", "updated_at", "rows", "release_at", "revision", "semester",
                   "reviewer__id", "reviewer__user_id", "teacher__id", "teacher__dept_id",
                   "teacher__user_id", "teacher__is_approved", "course__course_code",
                   "course__dept_id", "course__semester")
    roll = due.select_for_update(of=("self",), skip_locked=True).filter(status="approved").filter(
        Q(release_at__isnull=True) | Q(release_at__lte=now)).order_by("updated_at").first()
    if not roll:
        return False
    course = roll.course
    roster = set(Enrollment.objects.filter(course=course, is_active=True,
        student__dept_id=course.dept_id).values_list("student_id", flat=True))
    valid = (roll.reviewer_id and roll.reviewer.user_id in heads(course.dept_id)
             and roll.teacher.is_approved and roll.teacher.dept_id == course.dept_id
             and roll.teacher.user.is_active and roll.teacher.user.grant_set.filter(role=Role.TEACHER).exists()
             and Teaching.objects.filter(course=course, teacher__profile=roll.teacher).exists()
             and roll.semester == (course.semester or 1)
             and roster == {UUID(row["student_id"]) for row in roll.rows})
    feedback = "Course, approval or enrolment changed. Review the current roster and resubmit."
    previous = {}
    if valid:
        # A null academic year is not unique in PostgreSQL. Lock the course
        # before splitting inserts and updates, and reject ambiguous history.
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                           [f"acadex:release:{course.pk}"])
        for mark in Mark.objects.select_for_update().filter(
            course=course, semester=roll.semester, academic_year=None, student_id__in=roster
        ):
            if mark.student_id in previous:
                # Return it. Raising would retry this roll first on every run and block the others.
                valid = False
                feedback = "A student has two saved marks for this course. Ask an administrator to remove one."
                break
            previous[mark.student_id] = mark
    if valid:
        new, changed = [], []
        for row in roll.rows:
            student_id = UUID(row["student_id"])
            mark = previous.get(student_id)
            if mark is None:
                mark = Mark(course=course, student_id=student_id, semester=roll.semester)
                new.append(mark)
            else:
                changed.append(mark)
            mark.teacher = roll.teacher
            mark.component_marks = row["component_marks"]
            mark.total_marks = row["total_marks"]
            mark.grade = row["grade"]
            mark.updated_at = now
        Mark.objects.bulk_create(new, batch_size=250)
        Mark.objects.bulk_update(changed, ["teacher", "component_marks", "total_marks", "grade", "updated_at"],
                                 batch_size=250)
        roll.status, roll.released_at = "published", now
        recipients = Profile.objects.filter(student__in=roster).values_list("user_id", flat=True)
        inform(recipients, "Marks published", course.course_code, kind="marks")
    else:
        roll.status = "returned"
        roll.feedback = feedback
    roll.revision += 1
    roll.save(update_fields=["status", "released_at", "revision", "feedback", "updated_at"])
    inform([roll.teacher.user_id, roll.reviewer.user_id], "Marks " + roll.status, course.course_code, kind="marks")
    Audit.objects.create(user_id=roll.reviewer.user_id, user_type=Role.HOD, table_name="award_rolls",
                         record_id=roll.pk, action=roll.status, description=f"Scheduled release · {course.course_code}")
    return True

