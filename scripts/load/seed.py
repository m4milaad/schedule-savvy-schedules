"""Generate local, password-disabled fixtures and one-hour Django sessions."""
import json
import os
import secrets
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.auth import SESSION_KEY, BACKEND_SESSION_KEY, HASH_SESSION_KEY
from django.contrib.sessions.backends.db import SessionStore
from django.contrib.sessions.models import Session
from django.db import connection, transaction
from django.utils import timezone
from accounts.models import User, Role, Grant, Department, Profile, Student
from examinations.models import Course, Teaching, Enrollment
from campus.models import Mark, Notification

if (os.environ.get("BENCH_PROJECT") != "acadexload" or settings.ENVIRONMENT != "development"
        or connection.settings_dict["HOST"] != "postgres19"):
    raise SystemExit("Only the dedicated acadexload database is supported.")

from accounts.models import Teacher

def person(index):
    email = f"bench{index}@load.invalid"
    obj = User(username=email, email=email, verified_email=email)
    obj.set_unusable_password()
    return obj

def seed():
    if User.objects.exists():
        if User.objects.exclude(email__endswith="@load.invalid").exists() or Student.objects.count() != 40000:
            raise SystemExit("Not an empty or complete test roster.")
        return
    for i in range(40):
        with transaction.atomic():
            dept = Department.objects.create(dept_name=f"Load faculty {i}")
            tutor = person(40000+i)
            tutor.save()
            prof = Profile.objects.create(user=tutor, full_name=f"Tutor {i}", dept=dept,
                                          user_type=Role.TEACHER, is_approved=True)
            Grant.objects.create(user=tutor, role=Role.TEACHER)
            teacher = Teacher.objects.create(profile=prof, teacher_name=prof.full_name, dept=dept)
            courses = [Course.objects.create(course_code=f"LOAD{i:02}-{k}", course_name=f"Unit {k}",
                       semester=5, dept=dept) for k in range(4)]
            Teaching.objects.bulk_create([Teaching(course=c, teacher=teacher) for c in courses])
            users = [person(1000*i+j) for j in range(1000)]
            User.objects.bulk_create(users)
            Grant.objects.bulk_create([Grant(user=u, role=Role.STUDENT) for u in users])
            profiles = Profile.objects.bulk_create([Profile(user=u, full_name=u.username, dept=dept,
                semester=5, user_type=Role.STUDENT, is_approved=True) for u in users])
            students = Student.objects.bulk_create([Student(profile=p, dept=dept,
                student_name=p.full_name, student_enrollment_no=f"B{i:02}{j:04}", semester=5)
                for j,p in enumerate(profiles)])
            Enrollment.objects.bulk_create([Enrollment(student=s, course=c, is_active=True)
                                            for s in students for c in courses],batch_size=1000)
            Mark.objects.bulk_create([Mark(student=s, course=c, teacher=prof, semester=5,
                total_marks=82, grade="A", component_marks=[{"name":"Test","max":100,"marks":82}])
                for s in students for c in courses],batch_size=1000)
            Notification.objects.bulk_create([Notification(user_id=u.pk, title="Marks published",
                message=courses[0].course_code, type="info", metadata={"kind":"marks"}) for u in users])
        if (i+1)%5 == 0:
            print("Students created", (i+1)*1000,flush=True)
    with connection.cursor() as cur:
        cur.execute("ANALYZE")

seed()
store = SessionStore()
expires = timezone.now() + timedelta(seconds=settings.SESSION_COOKIE_AGE)
path = Path("/clients/session.tmp")
with path.open("w", encoding="ascii") as out:
    sessions = []
    for s in Student.objects.select_related("profile__user").order_by("student_id").iterator(chunk_size=1000):
        u = s.profile.user
        key = secrets.token_hex(16)
        data = {SESSION_KEY:str(u.pk), BACKEND_SESSION_KEY:settings.AUTHENTICATION_BACKENDS[0],
                HASH_SESSION_KEY:u.get_session_auth_hash(), "generation":u.session_generation}
        sessions.append(Session(session_key=key,session_data=store.encode(data),expire_date=expires))
        out.write(f"{s.pk} {u.pk} {key}\n")
        if len(sessions)==1000:
            Session.objects.bulk_create(sessions)
            sessions.clear()
    Session.objects.bulk_create(sessions)
path.replace("/clients/ready")
print("Prepared 40000 synthetic sessions",flush=True)

