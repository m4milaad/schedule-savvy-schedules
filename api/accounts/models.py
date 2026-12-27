from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """The original authentication UUID is the account PK, never the profile key."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    verified_email = models.EmailField(blank=True)
    session_generation = models.PositiveBigIntegerField(default=0)

    class Meta(AbstractUser.Meta):
        constraints = [models.UniqueConstraint(
            models.functions.Lower("email"), condition=~models.Q(email=""),
            name="unique_account_email_ci",
        )]


class Role(models.TextChoices):
    STUDENT = "student"
    TEACHER = "teacher"
    HOD = "hod", "Head of Department"
    DEPARTMENT_ADMIN = "department_admin"
    ADMIN = "admin"


class School(models.Model):
    school_id = models.UUIDField(primary_key=True, default=uuid4)
    school_name = models.CharField()
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)

    class Meta:
        db_table = "schools"


class Department(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    school = models.ForeignKey(School, on_delete=models.PROTECT, null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    dept_id = models.UUIDField(primary_key=True, default=uuid4)
    dept_name = models.CharField()

    class Meta:
        db_table = "departments"


class Profile(models.Model):
    contact_no = models.CharField(null=True)
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    email = models.CharField(null=True)
    semester = models.IntegerField(null=True)
    theme_color = models.CharField(null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    id = models.UUIDField(primary_key=True, default=uuid4)
    user = models.OneToOneField(User, null=True, on_delete=models.PROTECT)
    dept = models.ForeignKey(Department, null=True, on_delete=models.PROTECT)
    full_name = models.CharField()
    user_type = models.CharField(choices=Role.choices)
    is_approved = models.BooleanField(null=True, default=False)
    email_updates = models.BooleanField(default=True)  # ordinary updates only, never security mail

    class Meta:
        db_table = "profiles"


class RoleField(models.CharField):
    def db_type(self, connection):
        return "app_role"


class Grant(models.Model):
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    id = models.UUIDField(primary_key=True, default=uuid4)
    user = models.ForeignKey(User, on_delete=models.PROTECT)
    role = RoleField(choices=Role.choices)

    class Meta:
        db_table = "user_roles"
        constraints = [models.UniqueConstraint(fields=["user", "role"], name="one_role_grant")]


class Student(models.Model):
    abc_id = models.TextField(null=True)
    contact_no = models.CharField(null=True)
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    semester = models.IntegerField(null=True)
    student_address = models.TextField(null=True)
    photo_url = models.TextField(null=True)  # printed on the hall ticket
    student_email = models.CharField(null=True)
    student_year = models.IntegerField(null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    student_name = models.CharField(default="")
    student_enrollment_no = models.CharField(default="")
    student_id = models.UUIDField(primary_key=True, default=uuid4)
    dept = models.ForeignKey(Department, null=True, on_delete=models.PROTECT)
    # Explicit reviewed mapping. An unmatched record remains inaccessible.
    profile = models.OneToOneField(Profile, null=True, on_delete=models.PROTECT)

    class Meta:
        db_table = "students"


class Teacher(models.Model):
    contact_no = models.CharField(null=True)
    created_at = models.DateTimeField(null=True, auto_now_add=True)
    designation = models.CharField(null=True)
    teacher_address = models.TextField(null=True)
    teacher_email = models.CharField(null=True)
    updated_at = models.DateTimeField(null=True, auto_now=True)
    teacher_name = models.CharField(default="")
    teacher_id = models.UUIDField(primary_key=True, default=uuid4)
    dept = models.ForeignKey(Department, null=True, on_delete=models.PROTECT)
    profile = models.OneToOneField(Profile, null=True, on_delete=models.PROTECT)

    class Meta:
        db_table = "teachers"
