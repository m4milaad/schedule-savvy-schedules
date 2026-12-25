import json
from datetime import date as day
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from django.core.exceptions import ValidationError
from django.db import transaction
from rest_framework.exceptions import APIException

from examinations.models import Datesheet, Session, Venue
from .models import History, Publication, Seat
from .workspace import choice, date, number, require, text


class StalePlan(APIException):
    status_code = 409
    default_detail = "The seating plan changed. Refresh and review."


class Unavailable(APIException):
    status_code = 503


def call(service, data):
    urls = {"seats": "http://planner:8002/seats", "schedule": "http://planner:8002/schedule",
            "help": "http://ai:8001/search"}
    req = Request(urls[service], json.dumps(data, default=str).encode(), {"Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=8) as response:
            return json.load(response)
    except HTTPError as error:
        if error.code == 422:
            raise ValidationError("No complete plan. Check exam dates, gaps and room capacity.") from None
        raise Unavailable() from None
    except (OSError, ValueError):
        raise Unavailable() from None


def cohort(w, courses):
    return w.links.filter(course__in=courses)


def schedule(w, session, start, end, holidays):
    require(0 <= (end - start).days <= 366, "Choose a date range within one year.")
    try:
        exclusions = [day.fromisoformat(d.strip()) for d in holidays.split(",") if d.strip()]
    except ValueError:
        raise ValidationError("Separate holiday dates with commas. Use YYYY-MM-DD.") from None
    selected = list(w.courses)
    require(selected, "Add courses first.")
    require(not Datesheet.objects.filter(session=session, course__in=selected).exists(),
            "This session already has exams. Choose a new session.")
    roster = {}
    for link in cohort(w, selected):
        roster.setdefault(str(link.student_id), []).append(link.course.course_code)
    payload = [dict(id=str(c.pk), course_id=c.pk, course_code=c.course_code, course_name=c.course_name,
                    teacher_name=None, dept_name=w.dept.dept_name, semester=c.semester,
                    program_type=c.program_type, gap_days=c.gap_days, teacher_id="") for c in selected]
    result = call("schedule", dict(start=start, end=end, holidays=exclusions, courses=payload, roster=roster))
    remaining = {str(c.pk): c for c in selected}
    rows = []
    for entry in result:
        ids = entry["id"].split("_") if entry["id"].startswith("merged_") else [entry["id"]]
        exam_date = day.fromisoformat(entry["exam_date"])
        require(start <= exam_date <= end and exam_date.weekday() < 5 and exam_date not in exclusions,
                "Invalid date from planner.")
        for pk in ids:
            if pk in remaining:
                rows.append(Datesheet(session=session, exam_date=exam_date, course=remaining.pop(pk)))
    require(not remaining, "Incomplete schedule.")
    require(not Datesheet.objects.filter(course__dept=w.dept, exam_date__in=[r.exam_date for r in rows]).exists(),
            "Another session already uses these dates. Review the existing schedule.")
    Datesheet.objects.bulk_create(rows)


@transaction.atomic
def publish(w, exam_date, revision):
    scope, _ = Publication.objects.select_for_update().get_or_create(dept=w.dept, exam_date=exam_date)
    if scope.revision != revision:
        raise StalePlan()
    courses = w.courses.filter(datesheet__exam_date=exam_date)
    venues = list(Venue.objects.filter(dept=w.dept).order_by("venue_name", "pk").values(
        "venue_id", "venue_name", "rows_count", "columns_count", "dept_id"))
    seats = [dict(student_id=str(link.student_id), course_id=str(link.course_id),
                  course_code=link.course.course_code, dept_id=w.dept.pk) for link in cohort(w, courses)]
    require(seats and venues, "Check the exam date, enrolments and available rooms.")
    expected = {(s["student_id"], s["course_id"]) for s in seats}
    require(len({s["student_id"] for s in seats}) == len(seats), "A student has overlapping papers.")
    rooms = {str(v["venue_id"]): v for v in venues}
    plan = call("seats", {"students": seats, "venues": venues})
    require(len(plan) == len(seats) and {(p["student_id"], p["course_id"]) for p in plan} == expected,
            "Incomplete seating plan.")
    for seat in plan:
        room = rooms.get(seat["venue_id"])
        require(room and 1 <= seat["row_number"] <= (room["rows_count"] or 4)
                and 1 <= seat["column_number"] <= (room["columns_count"] or 6), "Invalid room assignment.")
    Seat.objects.filter(exam_date=exam_date, venue__dept=w.dept).delete()
    Seat.objects.bulk_create([Seat(exam_date=exam_date, **s) for s in plan])
    scope.revision += 1
    scope.save()
    History.objects.create(actor=w.actor, publication=scope, revision=scope.revision, plan=plan)


def examinations(w):
    exams = Datesheet.objects.filter(course__in=w.courses).order_by("exam_date", "course__course_code")
    w.table("Exams", "Examination schedule", "Date|Session|Course|Paper",
            exams.values_list("exam_date", "session__session_name", "course__course_code", "course__course_name"))
    seats = Seat.objects.filter(course__in=w.courses, student__dept=w.dept, venue__dept=w.dept)
    if w.student:
        seats = seats.filter(student=w.actor.student)
    w.table("Seating", "Published seats", "Date|Room|Seat|Course|Student",
        seats.order_by("exam_date", "venue__venue_name", "row_number", "column_number").values_list(
            "exam_date", "venue__venue_name", "seat_label", "course__course_code", "student__student_name"))
    if not w.manager:
        return
    w.table("Exams", "Exam rooms", "Room|Rows|Columns",
            Venue.objects.filter(dept=w.dept).values_list("venue_name", "rows_count", "columns_count"))
    w.add("Exams", "session", "Create session",
          lambda name, year: Session.objects.create(session_name=name, session_year=year),
          name=text(max_length=70), year=number(initial=w.today.year, min_value=1900, max_value=2200))
    w.add("Exams", "schedule", "Schedule all department courses",
          lambda **data: schedule(w, **data), session=choice(Session.objects.all(),
            lambda s: f"{s.session_name} · {s.session_year}"), start=date(), end=date(),
          holidays=text(label="Holidays (YYYY-MM-DD, comma separated)", required=False, max_length=5000))
    w.table("Seating", "Publication history", "Date|Revision|Published by|Published at",
        History.objects.filter(publication__dept=w.dept).order_by("-created").values_list(
            "publication__exam_date", "revision", "actor__full_name", "created"))
    w.add("Seating", "publish", "Publish seating", lambda **data: publish(w, **data),
          exam_date=date(), revision=number(label="Current revision (0 for first publication)", min_value=0, initial=0))
