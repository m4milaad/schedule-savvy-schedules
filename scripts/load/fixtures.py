"""Synthetic-only fixtures. Executed by the isolated migration service."""
import json
import os
import secrets
from datetime import timedelta
from pathlib import Path
from django.conf import settings
from django.contrib.auth import SESSION_KEY, BACKEND_SESSION_KEY, HASH_SESSION_KEY
from django.contrib.auth.hashers import make_password
from django.contrib.sessions.backends.db import SessionStore
from django.db import transaction, connection
from django.utils import timezone
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice
from accounts.models import User, Role, Grant, Profile, Student, Teacher
from campus.models import Assignment, AwardRoll, Mark, Attendance, Notification, Upload, Submission
from examinations.models import Course

if (os.environ.get("BENCH_PROJECT") != "acadexload" or settings.ENVIRONMENT != "development"
        or connection.settings_dict["HOST"] != "postgres19"
        or User.objects.exclude(email__endswith="@load.invalid").exists()
        or Student.objects.count() != 40000 or Teacher.objects.count() != 40):
    raise RuntimeError("Dedicated synthetic roster required")

action = os.environ.get("FIXTURE")
directory = Path("/clients")
secret = directory / "temporary"
students = User.objects.filter(profile__user_type=Role.STUDENT)
if action == "enable":
    if students.exclude(password__startswith="!").exists():
        raise RuntimeError("Unexpected active passwords")
    password = secrets.token_urlsafe(32)
    secret.write_text(password)
    print("Prepared synthetic logins", students.update(password=make_password(password)))
elif action == "disable":
    print("Disabled synthetic logins", students.update(password=make_password(None)))
    secret.unlink(missing_ok=True)


def staff_session(user, device=None):
    session = SessionStore()
    session.update({SESSION_KEY:str(user.pk), BACKEND_SESSION_KEY:settings.AUTHENTICATION_BACKENDS[0],
                    HASH_SESSION_KEY:user.get_session_auth_hash(), "generation":user.session_generation})
    if device:
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
    session.create()
    return session.session_key


if action == "staff":
    faculty = []
    with transaction.atomic():
        for i in range(40):
            course = Course.objects.get(course_code=f"LOAD{i:02}-0")
            teacher = Teacher.objects.get(dept=course.dept).profile
            address = f"head{i}@load.invalid"
            head, new = User.objects.get_or_create(username=address, defaults=dict(email=address, verified_email=address))
            if new:
                head.set_unusable_password()
                head.save()
                Profile.objects.create(user=head, user_type=Role.HOD, is_approved=True, dept=course.dept,
                                       full_name=f"Department head {i}")
                Grant.objects.create(user=head, role=Role.HOD)
            device, _ = TOTPDevice.objects.get_or_create(user=head, name="fixture")
            task, _ = Assignment.objects.get_or_create(course=course, teacher=teacher, title="Load exercise",
                defaults=dict(max_marks=100,due_date=timezone.localdate()+timedelta(days=7)))
            roll = AwardRoll.objects.filter(course=course,teacher=teacher).first()
            day = timezone.localdate()
            faculty.append(dict(teacher=staff_session(teacher.user),hod=staff_session(head,device),
                course=str(course.pk),task=str(task.pk),day=str(day),revision=roll.revision if roll else 0,
                ids=list(map(str,Student.objects.filter(dept=course.dept).order_by("student_id")
                             .values_list("pk",flat=True)))))
    (directory/"faculty").write_text(json.dumps(faculty))
    print("Teacher/HOD pairs",len(faculty))
if action == "check":
    from django.db.models import F, Count
    marks = Mark.objects.filter(course__course_code__endswith="-0",total_marks__in=(91,92),grade="A+",
                                student__dept_id=F("course__dept_id"))
    attendance = Attendance.objects.filter(student__dept_id=F("course__dept_id"),status="present")
    submitted = Submission.objects.filter(student__dept_id=F("assignment__course__dept_id"),status="submitted")
    from django.db.models import Min, Max
    publication = AwardRoll.objects.filter(status="published").aggregate(
        scheduled=Min("release_at"), first=Min("released_at"), last=Max("updated_at"))
    times = {key:value.isoformat() if value else None for key,value in publication.items()}
    print(json.dumps(dict(revised=marks.filter(total_marks=92).count(),times=times,published=AwardRoll.objects.filter(status="published",reviewer__user_type=Role.HOD).count(),
        approved=AwardRoll.objects.filter(status="approved").count(),marks=marks.values("student").distinct().count(),
        attendance=attendance.values("student").distinct().count(),uploads=Upload.objects.count(),
        submissions=submitted.values("student").distinct().count(),
        alerts=list(Notification.objects.values("title").annotate(n=Count("id")).order_by("title")))))


if action == "files":
    from campus.file_crypto import unseal
    links = {u:(p,s) for u,p,s in Submission.objects.filter(status="submitted").values_list(
        "file_url","student__profile_id","student_id")}
    verified = 0
    for upload in Upload.objects.iterator(chunk_size=250):
        owner, student = links[f"/api/v1/portal/file/{upload.pk}/"]
        assert owner == upload.owner_id
        assert unseal(upload) == (str(student)+chr(10)).encode().ljust(4096,b"x")
        verified += 1
    print(json.dumps(dict(verified=verified,unique_files=len(links))))

if action in ("pdf","pdfpilot"):
    title = "Cooling lab " + secrets.token_hex(6)
    tasks = []
    for i in range(40):
        course = Course.objects.get(course_code=f"LOAD{i:02}-0")
        task = Assignment.objects.create(course=course, teacher=Teacher.objects.get(dept=course.dept).profile,
            title=title,max_marks=100,due_date=timezone.localdate()+timedelta(days=7))
        tasks.append(str(task.pk))
    (directory/"pdf-tasks").write_text(json.dumps(tasks))
    print("Prepared synthetic classes",len(tasks))
if action in ("pdfcheck","pdfexternal"):
    from django.db.models import F
    tasks = json.loads((directory/"pdf-tasks").read_text())
    rows = Submission.objects.filter(assignment_id__in=tasks,status="submitted",
        student__dept_id=F("assignment__course__dept_id"))
    expected = {url:(p,int(email[5:].split("@")[0])) for url,p,email in rows.values_list(
        "file_url","student__profile_id","student__profile__user__email")}
    counts = dict(records=rows.count(),students=rows.values("student_id").distinct().count(),
        files=len(expected),departments=rows.values("assignment__course__dept_id").distinct().count())
    if action=="pdfexternal":
        from uuid import UUID
        ids = {UUID(url.rstrip("/").split("/")[-1]):owner for url,(owner,_) in expected.items()}
        counts["external"] = sum(ids[pk] == owner for pk,owner in Upload.objects.filter(
            id__in=ids,content__isnull=True).values_list("pk","owner_id").iterator())
    print(json.dumps(counts))
if action=="pdfcleanup":
    for i in range(0,40000,5000):
        for suffix in ("",".pending"):
            (directory/f"batch-{i}{suffix}").unlink(missing_ok=True)
    (directory/"pdf-tasks").unlink(missing_ok=True)
    print("Temporary test material cleared")
