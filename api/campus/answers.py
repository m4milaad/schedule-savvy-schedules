"""NeMoX answers about the signed-in person. Read from their own scope. Nothing goes to the help service."""
import re
from datetime import timedelta

from django.db.models import Count
from django.utils import timezone

from examinations.models import Datesheet
from .models import Assignment, Attendance, ClassSlot, Leave, Loan, Mark, Submission
from .reports import ATTENDED, MINIMUM, exams, percent
from .student_life import late_fee

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
# "How do I..." asks for help with the app, not for the person's own records.
HOW_TO = re.compile(r"\b(how|where) (do|can|to|should|would|does)\b|\bwhat (is|does) (a|an|the) (award|hall)\b")
PERSONAL = re.compile(r"\b(my|mine|me|i|am|today|tomorrow|next|upcoming|pending|due)\b")
TOPICS = (("exam", r"\b(exams?|papers?|date ?sheet|seats?|duty|duties)\b"),
          ("attendance", r"\b(attendance|absent|absences|missed|75)\b"),
          ("assignment", r"\b(assignments?|homework|deadlines?|submissions?|submit)\b"),
          ("library", r"\b(library|books?|loans?|late fee|fine)\b"),
          ("marks", r"\b(marks?|grades?|scores?|results?)\b"),
          ("leave", r"\bleaves?\b"),
          ("class", r"\b(class|classes|timetable|lectures?|schedule)\b"))


def topic(question):
    text = question.lower()
    if HOW_TO.search(text) or not PERSONAL.search(text):
        return None
    return next((name for name, words in TOPICS if re.search(words, text)), None)


def day(value):
    return f"{value:%A}, {value.day} {value:%B}"


def hour(value):
    return f"{value:%I:%M %p}".lstrip("0")


def next_exam(scope):
    today = timezone.localdate()
    if scope.manager:
        paper = scope.rows(Datesheet).filter(exam_date__gte=today).select_related("course").order_by("exam_date").first()
        return (f"The next exam is {paper.course.course_code} on {day(paper.exam_date)}." if paper
                else "No exams are planned.")
    plan = exams(None, scope, {})
    lines = []
    for paper in [p for p in plan["papers"] if p["date"] >= today][:3]:
        line = f"{paper['name']} ({paper['code']}): {day(paper['date'])}"
        line += f" at {hour(paper['start'])}" if paper["start"] else ", time not set yet"
        line += f", {paper['venue']}" if paper["venue"] else ""
        lines.append(line + (f", seat {paper['seat']}" if paper["seat"] else "") + ".")
    text = "Your next exams:\n" + "\n".join(lines) if lines else "You have no exams planned."
    duties = [d for d in plan.get("duties", []) if d["date"] >= today]
    if duties:
        text += "\nYour exam duty: " + "; ".join(f"{day(d['date'])} in {d['venue']}" for d in duties[:3]) + "."
    return text


def attendance(scope):
    if not scope.student:
        return None
    rows = scope.rows(Attendance).values("course__course_code").annotate(
        held=Count("pk"), attended=ATTENDED).order_by("course__course_code")
    if not rows:
        return "No attendance has been recorded for you yet."
    lines = [f"{r['course__course_code']}: {percent(r['attended'], r['held'])}% ({r['attended']} of {r['held']} classes)"
             + (f", below {MINIMUM}%" if r["attended"] * 100 < r["held"] * MINIMUM else "") for r in rows]
    return "Your attendance:\n" + "\n".join(lines)


def classes(scope, question):
    if not (scope.student or scope.teacher):
        return None
    when = timezone.localdate() + timedelta(days="tomorrow" in question.lower())
    rows = scope.rows(ClassSlot).filter(weekday=when.weekday()).select_related("course").order_by("start_time")
    lines = [f"{hour(s.start_time)} to {hour(s.end_time)}: {s.course.course_name}, {s.room}" for s in rows]
    return (f"Your classes on {DAYS[when.weekday()]}:\n" + "\n".join(lines) if lines
            else f"You have no classes on {DAYS[when.weekday()]}.")


def assignments(scope):
    if scope.teacher:
        count = scope.rows(Submission).filter(marks_obtained=None).count()
        return f"{count} submission{'' if count == 1 else 's'} waiting for your marks."
    if not scope.student:
        return None
    done = Submission.objects.filter(student=scope.actor.student).values("assignment_id")
    rows = scope.rows(Assignment).filter(due_date__gte=timezone.localdate()).exclude(pk__in=done).select_related(
        "course").order_by("due_date")[:5]
    lines = [f"{a.title} ({a.course.course_code}): due {day(a.due_date)}" for a in rows]
    return "Still to submit:\n" + "\n".join(lines) if lines else "You have nothing left to submit."


def library(scope):
    if not scope.student:
        return None
    today = timezone.localdate()
    lines = []
    for loan in scope.rows(Loan).filter(returned_date=None).select_related("book").order_by("due_date"):
        fee = late_fee(loan, today)
        lines.append(f"{loan.book.title}: due {day(loan.due_date)}" + (f", late fee ₹{fee}" if fee else ""))
    return "Your library books:\n" + "\n".join(lines) if lines else "You have no library books on loan."


def marks(scope):
    if not scope.student:
        return None
    rows = scope.rows(Mark).exclude(grade=None).select_related("course").order_by("course__course_code")
    lines = [f"{m.course.course_code}: {m.total_marks:g}, grade {m.grade}" for m in rows]
    return "Your released marks:\n" + "\n".join(lines) if lines else "No marks have been released to you yet."


def leave(scope):
    if not (scope.student or scope.teacher):
        return None
    row = Leave.objects.filter(applicant=scope.actor).order_by("-created_at").first()
    return (f"Your latest leave request, {day(row.start_date)} to {day(row.end_date)}, is {row.status.lower()}."
            if row else "You have not asked for leave.")


def personal(scope, question):
    match topic(question):
        case "exam": return next_exam(scope)
        case "attendance": return attendance(scope)
        case "class": return classes(scope, question)
        case "assignment": return assignments(scope)
        case "library": return library(scope)
        case "marks": return marks(scope)
        case "leave": return leave(scope)
    return None
