"""Read-side subset of the verified catalog. No publication or scheduling mutations."""
from uuid import uuid4

from django.db import models
from django.contrib.postgres.fields import ArrayField

from accounts.models import Department, Student, Teacher


class Session(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    last_date = models.DateField(null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    session_id = models.UUIDField(primary_key=True, default=uuid4)
    session_name = models.CharField()
    session_year = models.IntegerField()

    class Meta:
        db_table = "sessions"


class Course(models.Model):
    course_credits = models.IntegerField(null=True)
    course_type = models.CharField(null=True)
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    gap_days = models.IntegerField(null=True, default=2)
    program_type = models.CharField(null=True, default="B.Tech")
    course_id = models.UUIDField(primary_key=True, default=uuid4)
    dept = models.ForeignKey(Department, null=True, on_delete=models.PROTECT)
    course_code = models.CharField(unique=True)
    course_name = models.CharField()
    semester = models.IntegerField(null=True)

    class Meta:
        db_table = "courses"


class Venue(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    joined_rows = ArrayField(models.IntegerField(), null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    venue_address = models.TextField(null=True)
    venue_capacity = models.IntegerField(null=True)
    rows_count = models.IntegerField(null=True)
    columns_count = models.IntegerField(null=True)
    venue_id = models.UUIDField(primary_key=True, default=uuid4)
    dept = models.ForeignKey(Department, null=True, on_delete=models.PROTECT)
    venue_name = models.CharField()

    class Meta:
        db_table = "venues"


class Enrollment(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    enrollment_date = models.DateTimeField(null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    id = models.UUIDField(primary_key=True, default=uuid4)
    student = models.ForeignKey(Student, null=True, on_delete=models.PROTECT)
    course = models.ForeignKey(Course, null=True, on_delete=models.PROTECT)
    is_active = models.BooleanField(null=True)

    class Meta:
        db_table = "student_enrollments"
        constraints = [models.UniqueConstraint(fields=["student", "course"], name="one_enrollment")]


class Teaching(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    id = models.UUIDField(primary_key=True, default=uuid4)
    teacher = models.ForeignKey(Teacher, on_delete=models.PROTECT)
    course = models.ForeignKey(Course, on_delete=models.PROTECT)

    class Meta:
        db_table = "teacher_courses"
        constraints = [models.UniqueConstraint(fields=["teacher", "course"], name="one_teaching_link")]


class Datesheet(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    pk = models.CompositePrimaryKey("session_id", "exam_date", "course_id")
    session = models.ForeignKey(Session, on_delete=models.PROTECT)
    exam_date = models.DateField()
    start_time = models.TimeField(null=True)
    end_time = models.TimeField(null=True)
    course = models.ForeignKey(Course, on_delete=models.PROTECT)
    venue_assigned = models.ForeignKey(Venue, db_column="venue_assigned", null=True, on_delete=models.PROTECT)

    class Meta:
        db_table = "datesheets"
        indexes = [models.Index(fields=["exam_date", "course"])]


class ExamTeacher(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    pk = models.CompositePrimaryKey("session_id", "venue_id", "teacher_id")
    session = models.ForeignKey(Session, on_delete=models.PROTECT)
    venue = models.ForeignKey(Venue, on_delete=models.PROTECT)
    teacher = models.ForeignKey(Teacher, on_delete=models.PROTECT)

    class Meta:
        db_table = "exam_teachers"


class StudentCourse(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    grade = models.CharField(null=True)
    marks_obtained = models.IntegerField(null=True)
    max_marks = models.IntegerField(null=True)
    pk = models.CompositePrimaryKey("student_id", "course_id", "semester")
    student = models.ForeignKey(Student, on_delete=models.PROTECT)
    course = models.ForeignKey(Course, on_delete=models.PROTECT)
    semester = models.IntegerField()

    class Meta:
        db_table = "student_courses"


class VenueSubject(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    students_count = models.IntegerField(null=True)
    pk = models.CompositePrimaryKey("venue_id", "course_id", "exam_date")
    venue = models.ForeignKey(Venue, on_delete=models.PROTECT)
    course = models.ForeignKey(Course, on_delete=models.PROTECT)
    exam_date = models.DateField()

    class Meta:
        db_table = "venue_subjects"
