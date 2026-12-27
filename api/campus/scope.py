"""Explicit data access policy for the original React client."""
from functools import cached_property
from django.db import connection
from django.db.models import Q

from rest_framework.exceptions import PermissionDenied

from accounts.models import Department, Grant, Profile, Role, School, Student, Teacher
from examinations.models import Course, Datesheet, Enrollment, Session, Teaching, Venue
from .models import (Assignment, Attendance, Audit, Book, Bookmark, ClassSlot, ExamDuty, Holiday, Leave, Loan,
                     Mark, Notice, Notification, ReadReceipt, Resource, Result, Seat, Submission)

MODELS = {model._meta.db_table: model for model in (
    Department, Grant, Profile, School, Student, Teacher, Course, Datesheet, Enrollment, Session,
    Teaching, Venue, Assignment, Attendance, Audit, Book, Bookmark, Holiday, Leave, Loan,
    Mark, Notice, Notification, ReadReceipt, Resource, Result, Seat, Submission, ClassSlot, ExamDuty)}
CATALOG = {School, Holiday, Session, Book}
DIRECTORY = {Department, Course, Student, Teacher, Venue, Enrollment, Teaching}
PLANS = {ClassSlot, ExamDuty}


def bind_actor(user_id):
    """Set the RLS subject only for the calling transaction."""
    if not connection.in_atomic_block:
        raise RuntimeError("Campus operations require a transaction")
    with connection.cursor() as cursor:
        cursor.execute("SELECT set_config('acadex.actor', %s, true)", [str(user_id)])


class Scope:
    def __init__(self, actor):
        self.actor = actor
        self.admin = actor.user_type == Role.ADMIN
        self.manager = self.admin or actor.user_type == Role.DEPARTMENT_ADMIN
        self.teacher = actor.user_type == Role.TEACHER
        self.student = actor.user_type == Role.STUDENT
        self.head = actor.user_type == Role.HOD
        self.dept = actor.dept_id

    @cached_property
    def courses(self):
        # Lazily build a request-local queryset. Its membership is evaluated by PostgreSQL.
        courses = Course.objects.all()
        if not self.admin:
            courses = courses.filter(dept_id=self.dept)
        if self.teacher:
            courses = courses.filter(teaching__teacher=self.actor.teacher)
        if self.student:
            courses = courses.filter(enrollment__student=self.actor.student, enrollment__is_active=True)
        return courses

    def review_assignment(self, assignment_id):
        """Teachers may review their own assignments in courses they still teach."""
        if not self.teacher:
            raise PermissionDenied()
        task = self.rows(Assignment).filter(pk=assignment_id).first()
        if not task:
            raise PermissionDenied()
        return task

    def missing_students(self, task):
        if not self.teacher or task.teacher_id != self.actor.pk:
            raise PermissionDenied()
        # Active membership of this taught course already satisfies the teacher roster rule.
        enrolled = Enrollment.objects.filter(course_id=task.course_id, course__in=self.courses, is_active=True)
        submitted = Submission.objects.filter(assignment=task).values("student_id")
        return Student.objects.filter(dept_id=self.dept, pk__in=enrolled.values("student_id")).exclude(
            pk__in=submitted).order_by("student_name", "student_enrollment_no", "pk")

    def rows(self, model):
        a = self.actor
        rows = model.objects.all()
        if self.head and model not in (Profile, Grant, Notification, Department, Leave, Notice):
            return rows.none()
        if model is Notification:
            return rows.filter(user_id=a.user_id)
        if model in CATALOG or self.admin:
            return rows
        if model is Department:
            return rows.filter(pk=self.dept)
        if model is Course:
            if self.student:
                return rows.filter(dept_id=self.dept)
            return self.courses
        if model is Profile:
            if self.manager:
                return rows.filter(dept_id=self.dept).exclude(user_type=Role.ADMIN)
            if self.teacher:
                return rows.filter(Q(pk=a.pk) | Q(dept_id=self.dept, student__in=self.rows(Student)))
            if self.head:
                return rows.filter(Q(pk=a.pk) | Q(dept_id=self.dept, user_type=Role.TEACHER))
            return rows.filter(pk=a.pk)
        if model is Grant:
            return rows.filter(user_id=a.user_id)
        if model is Venue:
            return rows.filter(dept_id=self.dept)
        if model is Teacher:
            return rows.filter(dept_id=self.dept) if self.manager else rows.filter(profile=a)
        if model is Student:
            rows = rows.filter(dept_id=self.dept)
            if self.student:
                return rows.filter(pk=a.student.pk)
            if self.teacher:
                taught = Enrollment.objects.filter(course__in=self.courses, is_active=True)
                return rows.filter(pk__in=taught.values("student_id"))
            return rows
        if model is Teaching:
            return rows.filter(course__in=self.courses, teacher__in=self.rows(Teacher))
        if model in (Enrollment, Mark, Attendance, Seat):
            if self.student and model is Enrollment:
                return rows.filter(student=a.student, course__dept_id=self.dept)
            rows = rows.filter(course__in=self.courses, student__in=self.rows(Student))
            return rows.filter(venue__dept_id=self.dept) if model is Seat else rows
        if model in (Datesheet, ClassSlot):
            return rows.filter(course__in=self.courses)
        if model is ExamDuty:
            return rows.filter(teacher__in=self.rows(Teacher)) if self.manager or self.teacher else rows.none()
        if model in (Resource, Assignment):
            rows = rows.filter(course__in=self.courses)
            if self.student:
                return rows.filter(is_active=True)
            return rows.filter(teacher=a) if self.teacher else rows
        if model is Submission:
            return rows.filter(assignment__in=self.rows(Assignment), student__in=self.rows(Student))
        if model is Notice:
            if self.manager or self.head:
                return rows.filter(teacher__dept_id=self.dept)
            # A super admin belongs to no department. Theirs may be for one department or for all.
            office = Q(teacher__user_type=Role.ADMIN)
            here = Q(target_dept_id=self.dept) | office & Q(target_dept=None)
            sent = rows.filter(Q(teacher__dept_id=self.dept) | office, is_active=True)
            if self.teacher:
                return rows.filter(Q(teacher=a) | Q(pk__in=sent.filter(
                    here, target_audience__in=("teachers", "everyone")).values("pk")))
            semester = a.semester or a.student.semester
            return sent.exclude(target_audience="teachers").filter(
                Q(target_course__in=self.courses) | Q(target_course=None) & here
            ).filter(Q(target_semester=None) | Q(target_semester=semester))
        if model is Leave:
            return rows.filter(applicant__in=self.rows(Profile))
        if model in (Bookmark, ReadReceipt, Loan):
            if self.student:
                return rows.filter(student=a.student)
            if self.manager:
                return rows.filter(student__dept_id=self.dept)
        if model is Result:
            rows = rows.filter(enrollment_no__in=self.rows(Student).exclude(
                student_enrollment_no="").values("student_enrollment_no"))
            if self.teacher:
                return rows.filter(uploaded_by=a.user)
            return rows
        return rows.none()

    def identity(self, column, value):
        # Older components pass profiles.id for the signed-in student's academic FK.
        if self.student and column == "student_id" and str(value) == str(self.actor.pk):
            return str(self.actor.student.pk)
        return value

    def allow_write(self, model, op):
        if self.student and model is Enrollment and op in ("insert", "update"):
            return
        if model is Notification and op in ("update", "delete"):
            return
        if model is Profile and op == "update":
            return
        if model is Audit and op == "insert":
            return
        if self.admin and model in CATALOG:
            return
        if (self.head or self.actor.user_type == Role.DEPARTMENT_ADMIN) and model is Leave and op == "update":
            return
        if (self.head or self.manager) and model is Notice:
            return
        if self.manager and model in DIRECTORY | PLANS | {Session, Holiday}:
            if not self.admin and model in {Department, Session, Holiday} and op != "insert":
                raise PermissionDenied()
            if not self.admin and model in {Department, Holiday}:
                raise PermissionDenied()
            return
        if self.student and (model in {Bookmark, ReadReceipt} or
                model in {Leave, Submission} and op in ("insert", "update", "delete") or
                model in {Student, Notice, Resource} and op == "update"):
            return
        if self.teacher and (model in {Assignment, Attendance, Resource, Result, Notice, Leave}
                             or model in {Teacher, Submission} and op == "update"):
            return
        raise PermissionDenied()
