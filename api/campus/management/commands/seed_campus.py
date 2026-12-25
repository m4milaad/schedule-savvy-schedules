"""Idempotent synthetic roster. No credentials in command arguments or output."""
import base64
import json
import os
import sys
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django_otp.plugins.otp_totp.models import TOTPDevice

from accounts.models import Department, Grant, Profile, Role, Student, Teacher, User
from examinations.models import Course, Datesheet, Enrollment, Session, Teaching, Venue
from campus.models import Assignment, Book, Notice


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, **kwargs):
        if (settings.ENVIRONMENT != "development" or os.getenv("CAMPUS_LOCAL") != "1"
                or settings.DATABASES["default"]["NAME"] != "acadex_m2"):
            raise CommandError("Only the isolated campus database supports this command.")
        accounts = json.load(sys.stdin)
        dept, _ = Department.objects.get_or_create(dept_name="Computer Science")
        other, _ = Department.objects.get_or_create(dept_name="Mathematics")
        people = {}
        for role, name in [(Role.HOD, "Sara Mir"), (Role.ADMIN, "Nadia Hassan"), (Role.DEPARTMENT_ADMIN, "Rehan Shah"),
                           (Role.TEACHER, "Amina Dar"), (Role.STUDENT, "Samir Khan")]:
            address = role + "@example.invalid"
            info = accounts[role]
            user = User.objects.filter(username=address).first()
            if user:
                if not check_password(info["password"], user.password):
                    raise CommandError("Existing account differs. Restore the original local credentials.")
                people[role] = user.profile
                continue
            user = User.objects.create_user(username=address, email=address, verified_email=address,
                                            password=info["password"])
            people[role] = Profile.objects.create(user=user, full_name=name, is_approved=True,
                user_type=role, dept=None if role == Role.ADMIN else dept)
            Grant.objects.create(user=user, role=role)
            if role in (Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD):
                TOTPDevice.objects.create(user=user, name="Synthetic", confirmed=True,
                                          key=base64.b32decode(info["authenticator"]).hex())
        student, _ = Student.objects.get_or_create(dept=dept, student_enrollment_no="CS-001",
            defaults={"student_name": people[Role.STUDENT].full_name, "profile": people[Role.STUDENT]})
        teacher, _ = Teacher.objects.get_or_create(dept=dept, profile=people[Role.TEACHER],
            defaults={"teacher_name": people[Role.TEACHER].full_name})
        for profile in people.values():
            Profile.objects.filter(pk=profile.pk, email=None).update(email=profile.user.email)
        Student.objects.filter(pk=student.pk, student_email=None).update(student_email=people[Role.STUDENT].user.email, semester=5)
        Student.objects.filter(pk=student.pk, abc_id=None, contact_no=None, student_address=None).update(
            abc_id="000000000001", contact_no="0000000000", student_address="Synthetic campus, Room 1")
        Profile.objects.filter(pk=student.profile_id, semester=None).update(semester=5)
        Teacher.objects.filter(pk=teacher.pk, teacher_email=None).update(teacher_email=people[Role.TEACHER].user.email)
        Venue.objects.get_or_create(dept=dept, venue_name="Seminar Hall", defaults=dict(rows_count=6, columns_count=8))
        Venue.objects.filter(dept=dept, venue_capacity=None, venue_name="Seminar Hall").update(venue_capacity=48)
        today = timezone.localdate()
        session, _ = Session.objects.get_or_create(session_year=today.year, session_name="Autumn practicals")
        for index, title in enumerate(["Database Systems", "Computer Networks", "Operating Systems"]):
            c, created = Course.objects.get_or_create(course_code=f"CS30{index+1}",
                defaults=dict(dept=dept, semester=5, course_name=title))
            if created:
                Enrollment.objects.create(student=student, course=c, is_active=True)
                Teaching.objects.create(teacher=teacher, course=c)
            if created and index == 0:
                exam = today + timedelta(days=7-today.weekday())
                Datesheet.objects.create(course=c, exam_date=exam, session=session)
                Notice.objects.create(teacher=teacher.profile, target_course=c, title="Practical exam",
                    content="Bring your university ID and laboratory notebook.", priority="normal",
                    target_audience="students")
                Assignment.objects.create(teacher=teacher.profile, course=c, title="Design a library schema",
                    description="Submit an entity relationship diagram and explain your primary keys.",
                    max_marks=20, due_date=today+timedelta(days=10))
        elective, created = Course.objects.get_or_create(course_code="CS304", defaults=dict(
            dept=dept, semester=5, course_name="Software Engineering", course_credits=4))
        if created:
            Teaching.objects.create(teacher=teacher, course=elective)
            Enrollment.objects.create(student=student, course=elective, is_active=True)
        Book.objects.get_or_create(title="Computer Networks", author="Andrew S. Tanenbaum",
            defaults={"available_copies": 4, "total_copies": 4})
        self.stdout.write("Synthetic roster ready.")
