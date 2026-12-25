"""Check the Compose API role with synthetic records, then roll back every write."""
from uuid import uuid4

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction, DatabaseError
from django.utils import timezone

from accounts.models import Grant, Profile, Role, Student, User
from examinations.models import Enrollment
from campus.models import Assignment, Attendance, Device, Mark, Submission
from campus.scope import bind_actor


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, **options):
        if settings.ENVIRONMENT != "development" or connection.settings_dict["USER"] != "acadex_api":
            raise CommandError("Requires the isolated campus runtime.")
        with connection.cursor() as c:
            c.execute("SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user")
            if c.fetchone() != (False,):
                raise CommandError("API can bypass RLS")
        task = Assignment.objects.filter(teacher__user__email="teacher@example.invalid", is_active=True).first()
        if not task:
            raise CommandError("Run the synthetic campus seed first.")
        teacher = task.teacher.user_id
        students = []
        for _ in range(2):
            user = User.objects.create_user(username=str(uuid4()))
            Grant.objects.create(user=user, role=Role.STUDENT)
            p = Profile.objects.create(user=user, dept=task.course.dept, is_approved=True,
                                       full_name="Synthetic", user_type=Role.STUDENT)
            s = Student.objects.create(profile=p, dept=p.dept, student_enrollment_no=str(uuid4()))
            Enrollment.objects.create(course=task.course, student=s, is_active=True)
            students.append(s)
        first, other = students
        bind_actor(teacher)
        common = dict(teacher=task.teacher, student=first, course=task.course)
        try:
            with transaction.atomic():
                Mark.objects.create(**common, semester=1, academic_year="2026")
        except DatabaseError as exc:
            if getattr(exc.__cause__, "sqlstate", None) != "42501":
                raise
        else:
            raise CommandError("Teacher can bypass award-roll review")
        attendance = Attendance.objects.create(**common, attendance_date=timezone.localdate(), status="Present")
        bind_actor(first.profile.user_id)
        submission = Submission.objects.create(assignment=task, student=first)
        device = Device.objects.create(user=first.profile.user, token="local-"+str(uuid4()))
        academic = [attendance, submission]

        def verify(actor, expected):
            bind_actor(actor)
            actual = [type(row).objects.filter(pk=row.pk).exists() for row in [*academic, device]]
            if actual != expected:
                raise CommandError(f"Incorrect visibility {actual}")

        verify(first.profile.user_id, [True]*3)
        verify(other.profile.user_id, [False]*3)
        verify(teacher, [True, True, False])
        verify(uuid4(), [False]*3)
        transaction.set_rollback(True)
        self.stdout.write("Verified four protected tables and denied unreviewed marks. Rolled back.")
