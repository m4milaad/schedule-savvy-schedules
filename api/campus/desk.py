"""Staff desks: sign-up approval, library, authenticator help, promotion, exam and class planning."""
from datetime import timedelta
import secrets

from django.conf import settings
from django.db.models import Q
from django.db.models.functions import Coalesce
from django.utils import timezone

from accounts.models import Profile, Role, Student, Teacher, User
from examinations.models import Course, Datesheet, Enrollment, Teaching
from identity.factors import digest
from identity.models import SetupPermit
from identity.services import event
from .commands import approval, audit, check, inform
from .models import Book, ClassSlot, LibraryRequest, Loan
from .student_life import late_fee, student_life
from .workspace import Workspace, require

FINAL_SEMESTERS = (8, 12)  # B.Tech ends at 8. M.Tech is stored as 9 to 12.


def waiting(scope):
    """New accounts this person may decide on. Only a super admin decides on staff administrators."""
    check(scope.manager)
    roles = [Role.STUDENT, Role.TEACHER] + [Role.DEPARTMENT_ADMIN] * scope.admin
    return scope.rows(Profile).filter(is_approved=False, user_type__in=roles, user__is_active=True,
                                      user__grant__isnull=True)


def signups(request, scope, params):
    people = list(waiting(scope).select_related("user", "dept").order_by("created_at", "pk")[:200])
    records = set()
    for model, field in ((Student, "student_email"), (Teacher, "teacher_email")):
        records |= {(dept, (email or "").lower()) for dept, email in model.objects.filter(
            profile=None, dept_id__in={p.dept_id for p in people}).values_list("dept_id", field)}
    return {"data": [dict(id=p.pk, name=p.full_name, email=p.user.email, role=p.user_type,
        department=p.dept.dept_name if p.dept else None, created=p.created_at,
        verified=p.user.email == p.user.verified_email,
        record=(p.dept_id, p.user.email.lower()) in records) for p in people]}


def decide_signup(request, scope, body):
    person = waiting(scope).select_for_update(of=("self",)).get(pk=body["id"])
    decision = body["decision"]
    check(decision in ("approve", "reject"))
    user = person.user
    if decision == "approve":
        require(user.email == user.verified_email, "This person has not confirmed their email address yet.")
        if person.user_type == Role.TEACHER and not Teacher.objects.filter(
                dept_id=person.dept_id, profile=None, teacher_email__iexact=user.email).exists():
            Teacher.objects.create(dept_id=person.dept_id, teacher_name=person.full_name, teacher_email=user.email)
        approval(request, scope, person, True)
        inform([user.pk], "Account approved", "Your campus account is ready.", kind="account")
    else:
        user.is_active = False
        user.session_generation += 1
        user.save(update_fields=["is_active", "session_generation"])
        event(user, "reject", scope.actor.user)
    audit(scope, "profiles", decision, record=person.pk, new={"name": person.full_name, "role": person.user_type})
    return {}


def library(request, scope, params):
    today = timezone.localdate()
    if scope.student:
        loans = scope.rows(Loan).filter(returned_date=None)
        return {"rate": settings.LIBRARY_LATE_FEE, "fees": {str(l.pk): late_fee(l, today) for l in loans}}
    check(scope.manager)
    loans = scope.rows(Loan).select_related("book", "student")
    recent = loans.exclude(returned_date=None).order_by("-returned_date", "-issued_date")[:100]
    return {"rate": settings.LIBRARY_LATE_FEE,
            "books": list(Book.objects.order_by("title").values(
                "id", "title", "author", "total_copies", "available_copies")),
            "loans": [dict(id=l.pk, title=l.book.title, student=l.student.student_name,
                           enrollment=l.student.student_enrollment_no, issued=l.issued_date, due=l.due_date,
                           returned=l.returned_date, renewed=l.renewed_count or 0, fee=late_fee(l, today))
                      for l in [*loans.filter(returned_date=None).order_by("due_date", "pk"), *recent]]}


def library_action(request, scope, body):
    """Run one counter action through the same rules as an online request."""
    check(scope.manager)
    command, values = body["command"], dict(body["values"])
    check(command in ("book", "issue", "return", "renew"))
    dept, loan, student, book = scope.dept, None, None, None
    if command == "issue":
        number = str(values.pop("enrollment", "")).strip()
        student = scope.rows(Student).filter(student_enrollment_no__iexact=number).first() if number else None
        require(student, "No student has this enrolment number.")
        dept, book = student.dept_id, values["book"]
        values["student"] = str(student.pk)
    elif command != "book":
        loan = scope.rows(Loan).select_related("student", "book").get(pk=values["loan"], returned_date=None)
        dept, student, book = loan.student.dept_id, loan.student, loan.book_id
    desk = Workspace(scope.actor, dept, command)
    student_life(desk)
    desk.execute(values)
    if student:
        # The counter already did what the student had asked for online.
        LibraryRequest.objects.filter(student=student, book_id=book, decision="pending").update(
            decision="approve", reviewer=scope.actor, decided_at=timezone.now())
    audit(scope, "book_issues" if student else "library_books", command, record=loan and loan.pk,
          new={"enrollment": student.student_enrollment_no, "book": str(book)} if student else values)
    return {}


def setup_code(request, scope, body):
    """Let one person set up a new authenticator. Their present one keeps working until they finish."""
    check(scope.admin)
    require(request.user.otp_device.verify_token(str(body["otp"])),
            "Your authenticator code is wrong or already used. Wait for the next one.")
    target = User.objects.select_for_update().filter(email__iexact=str(body["email"]).strip(), is_active=True,
        profile__is_approved=True).exclude(pk=scope.actor.user_id).first()
    require(target and target.email == target.verified_email,
            "No approved account with a confirmed email uses this address.")
    code = secrets.token_hex(16).upper()
    expires = timezone.now() + timedelta(hours=1)
    SetupPermit.objects.update_or_create(user=target, defaults=dict(
        issuer=scope.actor.user, digest=digest(target, code), expires=expires))
    event(target, "setup_code", scope.actor.user, alert=True)
    audit(scope, "authenticators", "setup_code", record=target.pk)
    return {"code": code, "expires": expires}


def promote(request, scope, body):
    """Move chosen students up one semester. Their courses and results stay as they are."""
    check(scope.manager and isinstance(body["students"], list) and 0 < len(body["students"]) <= 2000)
    semester = body["semester"]
    check(type(semester) is int and 1 <= semester <= 12)
    require(semester not in FINAL_SEMESTERS, "This is the final semester.")
    wanted = {str(pk) for pk in body["students"]}
    rows = scope.rows(Student).filter(pk__in=wanted).alias(
        level=Coalesce("profile__semester", "semester")).filter(level=semester)
    found = {str(pk) for pk in rows.values_list("pk", flat=True)}
    require(found == wanted, "Some students are no longer in this semester. Reload the list.")
    chosen = Student.objects.select_for_update().filter(pk__in=found)
    users = list(chosen.exclude(profile=None).values_list("profile__user_id", flat=True))
    Profile.objects.filter(student__in=found).update(semester=semester + 1)
    chosen.update(semester=semester + 1)
    inform(users, "New semester", f"You are now in semester {semester + 1}. Choose your courses.", kind="semester")
    audit(scope, "students", "promote", old={"semester": semester},
          new={"semester": semester + 1, "students": sorted(found)})
    return {"count": len(found)}


def check_slot(slot):
    """A class may not share its time with another class of the same teacher, students or room."""
    require(slot.weekday in range(7) and slot.start_time and slot.end_time and slot.start_time < slot.end_time,
            "A class must end after it starts.")
    slot.room = (slot.room or "").strip()
    require(0 < len(slot.room) <= 80, "Enter the room.")
    # One planner per department at a time, so two saves cannot both miss the clash.
    Course.objects.select_for_update().filter(dept_id=slot.course.dept_id).order_by("pk").first()
    same_time = ClassSlot.objects.filter(weekday=slot.weekday, start_time__lt=slot.end_time,
                                         end_time__gt=slot.start_time).exclude(pk=slot.pk)
    teachers = Teaching.objects.filter(course=slot.course).values("teacher_id")
    students = Enrollment.objects.filter(course=slot.course, is_active=True).values("student_id")
    clash = same_time.filter(
        Q(course=slot.course) | Q(course__dept_id=slot.course.dept_id, room__iexact=slot.room)
        | Q(course__teaching__teacher__in=teachers)
        | Q(course__enrollment__student__in=students, course__enrollment__is_active=True)
    ).select_related("course").first()
    require(not clash, clash and f"This clashes with {clash.course.course_code} at "
            f"{clash.start_time:%H:%M}: same room, teacher or students.")


def check_duty(duty):
    require(Datesheet.objects.filter(exam_date=duty.exam_date, course__dept_id=duty.venue.dept_id).exists(),
            "This department has no exam on that day.")


def tell_duty(duty, state):
    if duty.teacher.profile_id:
        inform([duty.teacher.profile.user_id], "Exam duty " + state,
               f"{duty.exam_date} · {duty.venue.venue_name}", kind="duty")
