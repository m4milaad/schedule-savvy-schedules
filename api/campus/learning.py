from django import forms
from django.core.validators import URLValidator

from .models import Assignment, Attendance, Mark, Notice, Resource, Submission
from .workspace import choice, date, number, options, require, text


def link():
    return forms.URLField(max_length=1000, validators=[URLValidator(schemes=["https"])],
                          assume_scheme="https")


def learning(w):
    attendance = Attendance.objects.filter(course__in=w.courses, student__dept=w.dept)
    marks = Mark.objects.filter(course__in=w.courses, student__dept=w.dept)
    assignments = Assignment.objects.filter(course__in=w.courses).order_by("due_date")
    submissions = Submission.objects.filter(assignment__in=assignments, student__dept=w.dept)
    if w.student:
        attendance = attendance.filter(student=w.actor.student)
        marks = marks.filter(student=w.actor.student)
        submissions = submissions.filter(student=w.actor.student)
    if w.teacher:
        assignments = assignments.filter(teacher=w.actor)
        submissions = submissions.filter(assignment__teacher=w.actor)
    w.table("Attendance", "Class register", "Date|Course|Student|Attendance",
        attendance.order_by("-attendance_date").values_list(
            "attendance_date", "course__course_code", "student__student_name", "status"))
    w.table("Results", "Published marks", "Course|Student|Year|Marks|Grade",
        marks.order_by("-academic_year").values_list(
            "course__course_code", "student__student_name", "academic_year", "total_marks", "grade"))
    w.table("Assignments", "Coursework", "Due|Course|Assignment|Instructions|Maximum",
        assignments.values_list("due_date", "course__course_code", "title", "description", "max_marks"))
    w.table("Assignments", "Submissions", "Assignment|Student|Work|Marks|Feedback",
        submissions.values_list("assignment__title", "student__student_name", "file_url", "marks_obtained", "feedback"))
    w.table("Resources", "Study materials", "Course|Title|Link",
        Resource.objects.filter(course__in=w.courses).values_list("course__course_code", "title", "file_url"))
    w.table("Notices", "Course notices", "Course|Subject|Message|From",
        Notice.objects.filter(target_course__in=w.courses).order_by("-created_at").values_list(
            "target_course__course_code", "title", "content", "teacher__full_name"))
    if w.student:
        def submit(assignment, work):
            from .commands import notify_submission
            submission = Submission.objects.create(student=w.actor.student, assignment=assignment, file_url=work,
                                                   status="submitted")
            notify_submission(submission, True)
        w.add("Assignments", "submit", "Submit work",
              submit,
              assignment=choice(assignments.filter(is_active=True, due_date__gte=w.today).exclude(
                  submission__student=w.actor.student), lambda a: a.title),
              work=link())
    if not w.teacher:
        return

    def record(enrollment, day, status):
        require(day <= w.today, "Choose today or a past date.")
        from .changes import student_update
        row, _ = Attendance.objects.update_or_create(course=enrollment.course, student=enrollment.student,
            attendance_date=day, defaults={"status": status, "teacher": w.actor})
        student_update(row)

    def assign(course, title, instructions, due, maximum):
        require(due >= w.today, "The deadline has passed.")
        from .commands import inform, recipients
        Assignment.objects.create(teacher=w.actor, course=course, title=title,
                                  description=instructions, due_date=due, max_marks=maximum)
        inform(recipients([course.pk]), "Assignment", title, kind="Assignment")

    def grade_work(submission, score, feedback):
        from .commands import publish_grade
        row = submissions.select_for_update().get(pk=submission.pk)
        require(row.updated_at == submission.updated_at, "Submission changed. Please review it again.")
        publish_grade(row, score, feedback)

    w.add("Attendance", "attendance", "Record attendance", record, enrollment=w.enrollment_field(),
          day=date(initial=w.today), status=options("Present", "Absent"))
    w.add("Assignments", "assign", "Set assignment", assign, course=w.course_field(),
          title=text(max_length=150), instructions=text(max_length=2000), due=date(),
          maximum=number(min_value=1, max_value=10000, initial=100))
    w.add("Assignments", "grade", "Grade submission", grade_work,
          submission=choice(submissions.select_related("student", "assignment"),
              lambda s: s.assignment.title + " · " + s.student.student_enrollment_no),
          score=forms.DecimalField(min_value=0, decimal_places=2), feedback=text(max_length=1000))
    w.add("Resources", "resource", "Share material",
          lambda course, title, url: Resource.objects.create(teacher=w.actor, course=course, title=title,
              resource_type="link", file_url=url), course=w.course_field(), title=text(max_length=150), url=link())
    w.add("Notices", "notice", "Post notice",
          lambda course, title, message: Notice.objects.create(teacher=w.actor, target_course=course,
              title=title, content=message, target_audience="students", priority="normal"),
          course=w.course_field(), title=text(max_length=150), message=text(max_length=2000))
