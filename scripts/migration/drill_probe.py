"""Executed via stdin by rehearsal.py only. No real identities or passwords."""
import concurrent.futures
import datetime
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import sys
import time
import urllib.request
import uuid

import django
django.setup()
from django.conf import settings
from django.db import connection, transaction
from accounts.models import User, Profile, Student, Department, Grant
from campus.catalog import compare
from campus import models as campus
from examinations.models import Venue, ExamTeacher, Teaching, VenueSubject, StudentCourse
from accounts.models import Teacher, School
from django.utils import timezone
from examinations.models import Course, Enrollment, Datesheet, Session

if (os.getenv("DRILL_SYNTHETIC") != "1" or settings.ENVIRONMENT != "development"
        or connection.settings_dict["HOST"] != "postgres19"):
    raise RuntimeError("Requires the disposable drill project")

SIZE = 20000
secret_file = Path("/tmp/drill-password")
step = sys.argv[1]
differences = compare(json.loads(Path("/baseline.json").read_text())["tables"])
if differences:
    raise RuntimeError(differences)


@transaction.atomic
def migrate():
    if User.objects.exists():
        raise RuntimeError("Expected an empty drill database")
    password = secrets.token_urlsafe(28)
    secret_file.write_text(password)
    secret_file.chmod(0o600)
    groups = Department.objects.bulk_create([Department(dept_name=f"Unit {i}") for i in range(40)])
    session = Session.objects.create(session_name="Synthetic", session_year=2040)
    courses = Course.objects.bulk_create([Course(course_code=f"QA{i}", course_name=f"Topic {i}",
        dept=groups[i//5], semester=1) for i in range(200)])
    Datesheet.objects.bulk_create([Datesheet(course=c, session=session,
        exam_date=datetime.date(2040, 1, 2+i%5)) for i,c in enumerate(courses)])
    with connection.cursor() as cur:
        cur.execute("""CREATE TEMP TABLE source_links AS
            SELECT n,gen_random_uuid() auth,gen_random_uuid() profile,gen_random_uuid() student
            FROM generate_series(1,%s) n""",[SIZE])
        cur.execute("SELECT * FROM source_links ORDER BY n")
        source = cur.fetchall()
    for start in range(0,SIZE,1000):
        users, profiles, students, grants, links = [], [], [], [], []
        for n,auth,profile,student in source[start:start+1000]:
            email = f"drill{n}@example.invalid"
            user = User(id=auth,username=email,email=email,verified_email=email)
            if n <= 48:
                user.set_password(password)
            else:
                user.set_unusable_password()
            users.append(user)
            dept = groups[n%40]
            profiles.append(Profile(id=profile,user_id=auth,full_name=f"Sample {n}",email=email,
                                    user_type="student",is_approved=True,dept=dept))
            grants.append(Grant(user_id=auth,role="student"))
            students.append(Student(student_id=student,profile_id=profile,dept=dept,
                                    student_name=f"Sample {n}",student_enrollment_no=f"QA{n}"))
            links.extend(Enrollment(student_id=student,course=c,is_active=True)
                         for c in courses[n%40*5:n%40*5+5])
        for model,rows in [(User,users),(Profile,profiles),(Grant,grants),(Student,students),(Enrollment,links)]:
            model.objects.bulk_create(rows,batch_size=1000)
    with connection.cursor() as cur:
        cur.execute("""SELECT count(*) FROM source_links l JOIN profiles p ON p.id=l.profile
            AND p.user_id=l.auth JOIN students s ON s.profile_id=p.id AND s.student_id=l.student
            JOIN accounts_user u ON u.id=l.auth JOIN user_roles r ON r.user_id=u.id
            WHERE p.dept_id=s.dept_id AND r.role='student'""")
        assert cur.fetchone()[0] == SIZE
    assert Enrollment.objects.count()==SIZE*5
    # Cross-module sample including all composite keys and an independently linked teacher.
    student = Student.objects.get(student_enrollment_no="QA1")
    unit = student.dept
    unit.school = School.objects.create(school_name="Sample")
    unit.save()
    auth_id, profile_id, teacher_id = (uuid.uuid4() for _ in range(3))
    auth = User.objects.create_user(id=auth_id, username="instructor",email="instructor@example.invalid")
    Grant.objects.create(user=auth,role="teacher")
    actor = Profile.objects.create(id=profile_id, user=auth,dept=unit,full_name="Teacher",
                                   user_type="teacher",is_approved=True)
    teacher = Teacher.objects.create(teacher_id=teacher_id,dept=unit,profile=actor)
    assert Teacher.objects.filter(pk=teacher_id,profile_id=profile_id,profile__user_id=auth_id).exists()
    course = courses[5]
    day = Datesheet.objects.get(course=course).exam_date
    room = Venue.objects.create(dept=unit,venue_name="Synthetic",rows_count=5,columns_count=6,joined_rows=[1,2])
    Teaching.objects.create(course=course,teacher=teacher)
    ExamTeacher.objects.create(session=session,venue=room,teacher=teacher)
    StudentCourse.objects.create(student=student,course=course,semester=1)
    VenueSubject.objects.create(venue=room,course=course,exam_date=day,students_count=1)
    campus.Seat.objects.create(student=student,course=course,venue=room,exam_date=day,row_number=1,column_number=1)
    campus.Attendance.objects.create(student=student,course=course,teacher=actor,attendance_date=day,status="present")
    campus.Mark.objects.create(student=student,course=course,teacher=actor,semester=1,total_marks=50)
    campus.Result.objects.create(enrollment_no="QA1",subject_code=course.course_code,programme="Test",semester=1,uploaded_by=auth)
    work=campus.Assignment.objects.create(teacher=actor,course=course,title="Example",due_date=day,max_marks=10)
    campus.Submission.objects.create(student=student,assignment=work,status="submitted")
    material=campus.Resource.objects.create(teacher=actor,course=course,title="Sample",resource_type="file")
    campus.Bookmark.objects.create(student=student,resource=material)
    notice=campus.Notice.objects.create(teacher=actor,target_course=course,title="Lab",content="Test",
                                         priority="normal",target_audience="students")
    campus.ReadReceipt.objects.create(student=student,notice=notice)
    book=campus.Book.objects.create(title="Test",author="Sample",total_copies=2,available_copies=1)
    campus.Loan.objects.create(student=student,book=book,issued_date=day,due_date=day,status="active")
    campus.Leave.objects.create(applicant=actor,applicant_type="teacher",start_date=day,end_date=day,
                                 leave_type="personal",reason="Test")
    campus.Announcement.objects.create(notification_details="Test",notification_path="/")
    campus.Notification.objects.create(user_id=auth_id,title="Test",message="Local only",type="info")
    campus.Device.objects.create(user=auth,token="local-synthetic-only")
    campus.Audit.objects.create(user_id=auth_id,user_type="teacher",action="insert",table_name="resources")
    campus.Holiday.objects.create(holiday_name="Example",holiday_date=datetime.date(2040,12,31))
    campus.RagDocument.objects.create(id="example",page_title="Test",source_url="https://example.invalid",
        chunk_index=0,content="Synthetic",content_hash="fixture",date_scraped=timezone.now(),
        embedding=json.dumps([1]+[0]*383))
    with connection.cursor() as cur:
        from psycopg import sql
        for table in json.loads(Path("/baseline.json").read_text())["tables"]:
            cur.execute(sql.SQL("SELECT 1 FROM {} LIMIT 1").format(sql.Identifier(table)))
            assert cur.fetchone(), table
    print("Nonempty rows verified across 34/34 source tables and teacher identity triple.")
    print("34-table catalog OK. Imported and reconciled", SIZE,"identity triples and", SIZE*5,"enrolments.")


def session(n):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def request(path,body=None,csrf=None):
        req = urllib.request.Request("http://127.0.0.1:8000/api/v1/"+path+"/",
            None if body is None else json.dumps(body).encode(),
            {"Content-Type":"application/json","X-CSRFToken":csrf or ""})
        with opener.open(req,timeout=30) as r:
            return json.loads(r.read() or b"{}")
    request("auth/login",dict(email=f"drill{n}@example.invalid",password=secret_file.read_text()),
            request("auth/csrf")["csrf"])
    token = request("auth/csrf")["csrf"]
    def cycle(i):
        start = time.perf_counter()
        endpoint = ["me","departments","examinations/schedule","portal/query"][i%4]
        if endpoint=="portal/query":
            response = request(endpoint,dict(table="student_enrollments",columns="course_id",op="select",filters=[]),token)
            assert len(response["data"])==5
        else:
            response = request(endpoint)
            assert response
        return (time.perf_counter()-start)*1000
    return cycle


if step=="import":
    migrate()
elif step=="load":
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as setup:
        clients=list(setup.map(session,range(1,49)))
    for concurrency, repeats in [(1,128),(16,128),(48,128)]:
        with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
            start=time.perf_counter()
            batches=list(pool.map(lambda client:[client(i) for i in range(repeats)],clients[:concurrency]))
        elapsed=time.perf_counter()-start
        ms=sorted(value for batch in batches for value in batch)
        print(concurrency,"authenticated clients,",len(ms),"requests,",round(len(ms)/elapsed,1),
              "req/s. p50/p95/p99 ms",*[round(ms[int(len(ms)*p)],1) for p in (.5,.95,.99)])
elif step=="verify":
    assert Student.objects.count()==SIZE and Enrollment.objects.count()==SIZE*5
    assert Student.objects.get(student_enrollment_no="QA1").student_name=="Sample 1"
    client=session(1)
    for i in range(4):
        client(i)
    print("Post-rollback catalog, roster, login and authenticated HTTP probes passed.")

