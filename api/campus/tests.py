from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from datetime import date
from threading import Barrier
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core import mail
from django.db import close_old_connections, connections, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from accounts.models import Department, Grant, Profile, Role, Student, Teacher, User
from examinations.models import Course, Datesheet, Enrollment, Session, Teaching, Venue
from foundation.tests import MatrixClient
from .models import Assignment, Attendance, History, Mark, Seat, Submission
from .planning import StalePlan
from .rpc import save_plan
from .scope import Scope
from identity.services import deliver_one
from .catalog import compare


class DatabaseContract(TestCase):
    def test_all_baseline_columns_identifiers_and_references(self):
        tables = json.loads(Path("/baseline.json").read_text())["tables"]
        self.assertEqual(len(tables),34)
        differences = compare(tables)
        self.assertFalse(differences, "\n".join(differences))

URL = "/api/v1/portal/"


def roster(test):
    test.a = Department.objects.create(dept_name="A")
    test.b = Department.objects.create(dept_name="B")
    test.course = Course.objects.create(dept=test.a, semester=1, course_code="CS1", course_name="Data")
    test.other = Course.objects.create(dept=test.b, semester=1, course_code="XX", course_name="Forbidden")
    test.people = {}
    for role in Role.values:
        user = User.objects.create_user(username=role)
        Grant.objects.create(user=user, role=role)
        test.people[role] = Profile.objects.create(user=user, user_type=role, full_name=role, is_approved=True,
                                                   dept=test.a if role != Role.ADMIN else None)
    test.student = Student.objects.create(dept=test.a, profile=test.people["student"],
                                         student_name="Sample", student_enrollment_no="S1")
    test.teacher = Teacher.objects.create(dept=test.a, profile=test.people["teacher"])
    Teaching.objects.create(teacher=test.teacher, course=test.course)
    test.link = Enrollment.objects.create(course=test.course, student=test.student, is_active=True)
    test.day = date(2031, 2, 3)
    test.room = Venue.objects.create(dept=test.a, venue_name="R", rows_count=2, columns_count=3)
    test.session = Session.objects.create(session_year=2031, session_name="Unit")
    Datesheet.objects.create(session=test.session, course=test.course, exam_date=test.day, venue_assigned=test.room)
    test.plan = [dict(venue_id=str(test.room.pk), course_id=str(test.course.pk),
                 student_id=str(test.student.pk), row_number=1, column_number=1, seat_label="R1C1")]


class ReactTests(TestCase):
    client_class = MatrixClient

    def setUp(self):
        roster(self)

    def test_register_respects_scope_and_retries(self):
        from .models import Notification
        item = dict(course_id=self.course.pk, student_id=self.student.pk,
                    attendance_date=self.day, status="present")
        self.login("student")
        self.query("attendance", "register", [item], code=403)
        self.login("teacher")
        self.query("attendance", "register", [item, dict(item, student_id=uuid4())], code=403)
        self.assertFalse(Attendance.objects.exists())
        self.query("attendance", "register", [item])
        self.query("attendance", "register", [item])
        self.assertEqual(Notification.objects.count(), 1)
        self.query("attendance", "register", [dict(item, status="late")])
        self.assertEqual(Attendance.objects.get().status, "late")
        self.assertEqual(Notification.objects.count(), 2)

    def test_course_notifications_follow_recipient_and_rollback(self):
        from .models import Notification
        self.login("department_admin")
        row = Teaching.objects.get(teacher=self.teacher)
        self.query("teacher_courses", "delete", filters=[["eq", "id", row.pk]])
        notification = Notification.objects.get()
        self.assertEqual(notification.user_id, self.teacher.profile.user_id)
        self.assertEqual(notification.title, "Course removed")
        data = dict(teacher_id=self.teacher.pk, course_id=self.course.pk)
        self.query("teacher_courses", "insert", [data, dict(data, course_id=self.other.pk)], code=403)
        self.assertEqual(Notification.objects.count(), 1)
        self.query("teacher_courses", "insert", data)
        self.login("teacher")
        self.assertEqual({n["title"] for n in self.query("user_notifications")}, {"Course assigned", "Course removed"})
        self.login("student")
        self.assertEqual(self.query("user_notifications"), [])

    def test_enrolment_noop_does_not_generate_an_alert(self):
        from .models import Notification
        Datesheet.objects.all().delete()  # enrolment is open
        self.login("student")
        for value in (True, False, False, True):
            self.query("student_enrollments", "update", dict(is_active=value), [["eq","id",self.link.pk]])
        self.assertEqual(Notification.objects.filter(user_id=self.people["student"].user_id).count(), 2)

    def test_audit_history_cannot_be_cleared(self):
        self.login("admin")
        self.query("audit_logs", "delete", filters=[["gte","created_at","1970-01-01"]], code=403)

    def test_attachment_envelope_is_bound_to_the_record(self):
        from cryptography.exceptions import InvalidTag
        from .file_crypto import seal, unseal
        from .models import Upload
        item = Upload(name="private.txt", owner=self.teacher.profile)
        item.content = seal(item, b"private content")
        self.assertNotIn(b"private content", item.content)
        self.assertEqual(unseal(item), b"private content")
        item.name = "renamed.txt"
        with self.assertRaises(InvalidTag):
            unseal(item)
        item.name = "private.txt"
        item.content = item.content[:-1]+bytes([item.content[-1]^1])
        with self.assertRaises(InvalidTag):
            unseal(item)

    def test_assignment_upload_is_atomic_and_scoped(self):
        from .models import Upload
        from datetime import timedelta
        self.login("student")
        task = Assignment.objects.create(course=self.course, teacher=self.teacher.profile,
            title="Lab", due_date=timezone.localdate(), max_marks=5)

        def submit(**kwargs):
            return self.client.post(URL+"upload/", {
                "file": SimpleUploadedFile("notes.txt", b"answer"),
                "assignment_id":str(task.pk), **kwargs})

        self.assertEqual(submit(assignment_id=str(uuid4())).status_code,403)
        self.assertEqual(submit(submission_id=str(uuid4())).status_code,403)
        self.assertFalse(Upload.objects.exists())
        from unittest.mock import patch
        from .object_store import StorageUnavailable
        from .file_crypto import unseal
        with self.settings(OBJECT_SECRET="test"), patch("campus.object_store.app_client"):
            with patch("campus.object_store.store", side_effect=StorageUnavailable()):
                self.assertEqual(submit().status_code, 503)
            self.assertFalse(Upload.objects.exists())
            self.assertFalse(Submission.objects.exists())
            with patch("campus.object_store.store") as store:
                result = submit()
            item = Upload.objects.get()
            self.assertIsNone(item.content)
            with patch("campus.object_store.download", return_value=store.call_args.args[2]):
                self.assertEqual(unseal(item), b"answer")
        self.assertEqual(result.status_code,200)
        self.assertEqual(Submission.objects.get().file_url,result.json()["url"])
        self.assertEqual(submit().status_code,400)
        task.due_date -= timedelta(days=1)
        task.save()
        self.assertEqual(submit(submission_id=result.json()["submission_id"]).status_code,403)
        self.assertEqual(Upload.objects.count(),1)
        self.assertEqual(Submission.objects.count(),1)

    def test_structurally_invalid_or_attached_pdf_is_rejected(self):
        from .uploads import classroom_pdf
        from io import BytesIO
        import pikepdf
        self.assertFalse(classroom_pdf(b"%PDF-1.7\n%%EOF"))
        output = BytesIO()
        with pikepdf.Pdf.new() as doc:
            doc.add_blank_page()
            doc.attachments["notes.txt"] = b"other content"
            doc.save(output)
        self.assertFalse(classroom_pdf(output.getvalue()))

    def test_invalid_uploads_are_not_saved(self):
        from .models import Upload
        self.login("teacher")
        for name, data in [("notes.pdf", b"plain text"), ("x.html", b"<html>"),
                           ("x.docx", b"broken archive"), ("x.txt", b"\x00"),
                           ("answer.pdf", b"%PDF-1.4\n/JavaScript\n%%EOF")]:
            result = self.client.post(URL+"upload/", {"file": SimpleUploadedFile(name, data)})
            self.assertEqual(result.status_code, 400)
        self.assertFalse(Upload.objects.exists())

    def login(self, role):
        self.client.force_login(self.people[role].user)

    def query(self, table, op="select", values=None, filters=(), columns="*", code=200, **kwargs):
        res = self.client.post(URL+"query/", dict(table=table, op=op, values=values, columns=columns,
            filters=filters, returning=True, **kwargs), content_type="application/json")
        self.assertEqual(res.status_code, code, res.content[:250])
        return res.json().get("data")

    def test_ai_requires_session_and_shares_budget_across_routes(self):
        from unittest.mock import patch
        from identity.services import limit
        ask = {"query": "Where is the schedule?", "role": "admin", "user_id": "ignored"}
        def post(path, body):
            return self.client.post(path, body, content_type="application/json").status_code
        with patch("campus.portal.call", return_value={"chunks": [], "mode": "test"}) as inference:
            self.assertEqual(post(URL+"chat/", ask), 403)
            inference.assert_not_called()
            self.login("student")
            for _ in range(39):
                limit("assistant", str(self.people["student"].user_id), 40)
            self.assertEqual(post(URL+"chat/", ask), 200)
            inference.assert_called_once_with("help", {"query": ask["query"]})
            self.assertEqual(post("/api/v1/campus/", {"action": "help", "values": ask}), 429)

    def test_alert_delivery_is_synthetic_and_redacted(self):
        from .commands import inform
        from .tasks import flush_alerts
        student = self.people["student"].user
        student.email = "student@example.invalid"
        student.save()
        inform([student.pk, self.people["teacher"].user_id], "Private subject", "Private grade")
        flush_alerts()
        flush_alerts()
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [student.email])
        self.assertNotIn("Private", mail.outbox[0].body + mail.outbox[0].subject)

    def test_emulated_device_is_private_and_unlinkable(self):
        from .commands import inform
        token = "local-" + str(uuid4())

        def rpc(method):
            return self.client.post(URL+"rpc/", {"method": method, "args": {"p_token": token}},
                                    content_type="application/json").status_code

        def feed():
            return self.client.get(URL+"push/", HTTP_X_ACADEX_DEVICE=token)

        self.assertEqual(feed().status_code, 403)
        self.login("student")
        uid = self.people["student"].user_id
        inform([uid], "Before registration", "Old")
        self.assertEqual(rpc("register_device_token"), 200)
        inform([uid], "Assignment", "Due")
        inform([self.people["teacher"].user_id], "Private", "Staff")
        self.assertEqual([m["title"] for m in feed().json()["messages"]], ["Assignment"])
        self.login("teacher")
        self.assertEqual(feed().status_code, 403)
        # A shared phone moves to whoever signed in last.
        self.assertEqual(rpc("register_device_token"), 200)
        self.login("student")
        self.assertEqual(feed().status_code, 403)
        self.assertEqual(rpc("register_device_token"), 200)
        self.assertEqual(rpc("unregister_device_token"), 200)
        self.assertEqual(feed().status_code, 403)

    def test_read_scopes_and_nested_joins(self):
        self.query("seat_assignments", code=403)
        for role in Role.values:
            self.login(role)
            if role == Role.HOD:
                self.query("courses",code=403)
                continue
            rows = self.query("courses", columns="course_code,departments:dept_id(dept_name)")
            self.assertEqual(len(rows), 2 if role == Role.ADMIN else 1)
            rows = self.query("student_enrollments", columns="*, courses!inner(course_name,departments(dept_name))")
            self.assertEqual(rows[0]["courses"]["departments"]["dept_name"], "A")
            self.assertEqual(self.client.get("/api/v1/campus/").status_code, 200)
            self.query("profiles", columns="user_id,password", code=403)
            self.query("profiles", filters=[["eq","user__password","x"]], code=403)
        self.login("student")
        self.assertEqual(self.query("students", filters=[["eq","student_id",self.people["student"].pk]])[0]
                         ["student_id"], str(self.student.pk))
        self.query("profiles","update",{"is_approved": True},[["eq","id",self.people["student"].pk]],code=403)
        self.query("user_roles","insert",dict(role="admin",user_id=self.people["student"].user_id),code=403)

    def test_directory_and_cross_department_denial(self):
        self.login("department_admin")
        row = self.query("courses", "insert", dict(course_code="A2", course_name="Basic", dept_id=self.a.pk))[0]
        self.assertEqual(row["dept_id"], str(self.a.pk))
        self.query("courses","insert",dict(course_code="B2", course_name="Basic", dept_id=self.b.pk),code=403)
        self.assertEqual(self.query("courses","delete",filters=[["eq","course_id",self.other.pk]]),[])
        self.assertTrue(Course.objects.filter(pk=self.other.pk).exists())
        self.query("student_enrollments","insert",dict(course_id=self.other.pk,student_id=self.student.pk),code=403)

    def test_teacher_to_student(self):
        from .award_rolls import release_one
        from .models import AwardRoll, Notification
        def change(role, code=200, **data):
            self.login(role)
            res = self.client.post(URL+"award-rolls/", data, content_type="application/json")
            self.assertEqual(res.status_code, code, res.content[:200])
            return res.json().get("roll")
        self.login("teacher")
        item = dict(teacher_id=self.teacher.profile_id, student_id=self.student.pk, course_id=self.course.pk)
        self.query("attendance","insert",dict(item, attendance_date=self.day, status="present"))
        self.query("student_marks","upsert",[dict(item, id=uuid4(), semester=1, grade="A",total_marks=82)],code=403)
        rows = [dict(student_id=self.student.pk, component_marks=[dict(name="Test",max=100,marks=72)])]
        args = dict(course=self.course.pk,rows=rows)
        roll = change("teacher",operation="save",revision=0,**args)
        self.assertFalse(Mark.objects.exists())
        self.assertEqual(change("teacher",operation="submit",revision=1,**args)["status"], "pending")
        self.assertFalse(release_one())
        self.login("student")
        self.assertEqual(self.query("student_marks"),[])
        self.assertEqual(self.query("attendance")[0]["status"], "present")
        self.assertEqual(self.client.get(URL+"award-rolls/").status_code,403)
        for role in ("student","department_admin","admin","teacher"):
            change(role,403,operation="approve",id=roll["id"],revision=2)
        self.login("hod")
        self.assertEqual(self.client.get(URL+"award-rolls/",{"id":roll["id"]}).json()["roll"]["rows"][0]["grade"],"B+")
        change("hod",operation="return",id=roll["id"],revision=2,feedback="Verify the test score")
        from django.utils import timezone
        from datetime import timedelta
        later = timezone.now()+timedelta(hours=1)
        change("teacher",operation="submit",revision=3,release_at=later.isoformat(),**args)
        change("hod",409,operation="approve",id=roll["id"],revision=2)
        change("hod",operation="approve",id=roll["id"],revision=4)
        self.assertFalse(release_one())
        self.assertFalse(Mark.objects.exists())
        AwardRoll.objects.update(release_at=timezone.now()-timedelta(seconds=1))
        self.assertTrue(release_one())
        self.assertFalse(release_one())
        self.login("student")
        self.assertEqual(self.query("student_marks")[0]["total_marks"],72)
        self.assertEqual(Notification.objects.filter(title="Marks published",user_id=self.people["student"].user_id).count(),1)
        self.query("student_marks","insert",item,code=403)
        change("teacher",operation="save",revision=6,**args)
        self.assertEqual(Mark.objects.get().total_marks,72)

    def test_hod_boundary_and_revoked_enrolment(self):
        from .award_rolls import release_one
        from .models import AwardRoll
        def change(role, expected=200, **data):
            self.login(role)
            res = self.client.post(URL+"award-rolls/", data, content_type="application/json")
            self.assertEqual(res.status_code, expected, res.content[:200])
            return res.json().get("roll")
        row = dict(student_id=self.student.pk, component_marks=[dict(name="Exam",max=100,marks=None)])
        args = dict(course=self.course.pk,rows=[row],revision=0,operation="submit")
        change("teacher",400,**args)
        row["component_marks"][0]["marks"] = 104
        change("teacher",400,**args)
        row["component_marks"][0]["marks"] = 65
        change("teacher",403,**dict(args,course=self.other.pk))
        roll = change("teacher",**args)
        head = self.people["hod"]
        head.dept = self.b
        head.save()
        decision = dict(id=roll["id"],revision=1,operation="approve")
        change("hod",403,**decision)
        self.assertEqual(self.client.get(URL+"award-rolls/").json()["rolls"],[])
        head.dept = self.a
        head.save()
        change("hod",**decision)
        self.link.is_active = False
        self.link.save()
        self.assertTrue(release_one())
        self.assertFalse(Mark.objects.exists())
        self.assertEqual(AwardRoll.objects.get().status,"returned")

    def test_individual_students_only_receive_their_own_marks(self):
        from .award_rolls import release_one
        from .models import Notification
        user = User.objects.create_user(username="second")
        Grant.objects.create(user=user,role=Role.STUDENT)
        profile = Profile.objects.create(user=user,user_type=Role.STUDENT,full_name="Second",is_approved=True,dept=self.a)
        other = Student.objects.create(dept=self.a,profile=profile,student_name="Second",student_enrollment_no="S2")
        Enrollment.objects.create(course=self.course,student=other,is_active=True)
        rows = [dict(student_id=s.pk,component_marks=[dict(name="Test",max=100,marks=n)])
                for s,n in [(self.student,65),(other,98)]]
        self.login("teacher")
        response = self.client.post(URL+"award-rolls/",dict(operation="submit",course=self.course.pk,
            revision=0,rows=rows),content_type="application/json")
        self.assertEqual(response.status_code,200)
        self.login("hod")
        response = self.client.post(URL+"award-rolls/",dict(operation="approve",
            id=response.json()["roll"]["id"],revision=1),content_type="application/json")
        self.assertEqual(response.status_code,200)
        self.assertTrue(release_one())
        for learner,score in [(self.student,65),(other,98)]:
            self.client.force_login(learner.profile.user)
            self.assertEqual([r["total_marks"] for r in self.query("student_marks")],[score])
            self.assertEqual(Notification.objects.filter(user_id=learner.profile.user_id,title="Marks published").count(),1)

    def test_catalog_registration_and_reactivation(self):
        elective = Course.objects.create(dept=self.a, semester=1, course_code="CS2", course_name="Elective")
        self.login("student")
        self.assertEqual(len(self.query("courses")), 2)
        payload = dict(student_id=self.student.profile_id, course_id=elective.pk, is_active=True)
        self.query("student_enrollments","insert",payload)
        self.query("student_enrollments","insert",dict(payload,course_id=self.other.pk),code=403)
        row = Enrollment.objects.get(course=elective)
        for active in (False, True):
            self.query("student_enrollments","update",{"is_active":active},[["eq","id",row.pk]])
            row.refresh_from_db()
            self.assertEqual(row.is_active, active)

    def test_datesheet_normalization_move_and_failed_replacement(self):
        self.login("admin")
        self.course.course_code = "BTCS-100"
        self.course.save()
        venue = Venue.objects.create(dept=self.a, venue_name="New")
        args = dict(p_session_id=self.session.pk, p_venue_id=venue.pk,
                    p_exams=[{"course_code":"BT-100","exam_date":"2031-02-04"}])
        def save():
            return self.client.post(URL+"rpc/",dict(method="save_datesheet",args=args),content_type="application/json")
        self.assertEqual(save().status_code, 200)
        self.assertEqual(Datesheet.objects.get().venue_assigned_id,self.room.pk)
        args["p_exams"][0]["course_code"]="missing"
        self.assertEqual(save().status_code,400)
        self.assertEqual(Datesheet.objects.get().exam_date,date(2031,2,4))
        args["p_exams"]=[]
        self.assertEqual(save().status_code,200)
        self.assertFalse(Datesheet.objects.exists())

    def test_datesheet_covers_both_merged_codes(self):
        self.login("admin")
        for code in ("BT-7", "BTCS-7"):
            Course.objects.create(dept=self.a, semester=1, course_code=code, course_name=code)
        args = dict(p_session_id=self.session.pk, p_venue_id=self.room.pk,
                    p_exams=[{"course_code": "BT-7", "exam_date": "2031-02-05"}])
        response = self.client.post(URL+"rpc/", dict(method="save_datesheet", args=args), content_type="application/json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(Datesheet.objects.values_list("course__course_code", "exam_date")),
                         {("BT-7", date(2031, 2, 5)), ("BTCS-7", date(2031, 2, 5))})

    def test_students_cannot_change_a_locked_roster(self):
        from .models import AwardRoll
        def switch(active, code):
            self.query("student_enrollments", "update", {"is_active": active}, [["eq", "id", self.link.pk]], code=code)
        self.login("student")
        switch(False, 400)  # exam date published
        elective = Course.objects.create(dept=self.a, semester=1, course_code="CS3", course_name="Late")
        Datesheet.objects.create(session=self.session, course=elective, exam_date=self.day)
        self.query("student_enrollments", "insert",
                   dict(student_id=self.student.profile_id, course_id=elective.pk, is_active=True), code=400)
        Datesheet.objects.all().delete()
        self.login("teacher")
        rows = [dict(student_id=str(self.student.pk), component_marks=[dict(name="Exam", max=100, marks=65)])]
        response = self.client.post(URL+"award-rolls/", dict(operation="submit", course=str(self.course.pk),
                                    revision=0, rows=rows), content_type="application/json")
        self.assertEqual(response.status_code, 200)
        roll = AwardRoll.objects.get()
        self.login("student")
        switch(False, 400)
        self.login("admin")
        switch(False, 200)
        self.login("student")
        # Released after the exam: next term's enrolment is open without any manual step.
        Datesheet.objects.create(session=self.session, course=self.course, exam_date=date(2020, 1, 1))
        roll.status, roll.released_at = "published", timezone.now()
        roll.save()
        switch(True, 200)

    def test_students_cannot_write_or_read_others_records(self):
        second = User.objects.create_user(username="second")
        Grant.objects.create(user=second, role=Role.STUDENT)
        profile = Profile.objects.create(user=second, user_type=Role.STUDENT, full_name="Second", is_approved=True, dept=self.a)
        other = Student.objects.create(dept=self.a, profile=profile, student_name="Second", student_enrollment_no="S2")
        Enrollment.objects.create(course=self.course, student=other, is_active=True)
        Seat.objects.create(venue=self.room, course=self.course, student=other, exam_date=self.day,
                            row_number=1, column_number=2, seat_label="R1C2")
        me, course = self.people["student"], str(self.course.pk)
        self.login("student")
        for table, values in {
            "student_marks": dict(student_id=me.pk, course_id=course, teacher_id=me.pk, semester=1, total_marks=100),
            "attendance": dict(student_id=me.pk, course_id=course, teacher_id=me.pk,
                               attendance_date="2031-01-01", status="present"),
            "notices": dict(teacher_id=me.pk, title="Fake", content="Fake"),
        }.items():
            with self.subTest(table):
                self.query(table, "insert", values, code=403)
        for number in ("S2", "s2"):
            self.query("students", "update", {"student_enrollment_no": number},
                       [["eq", "student_id", self.student.pk]], code=403)
        self.assertEqual(self.query("seat_assignments"), [])

    def test_half_of_the_subject_total_passes(self):
        from .award_rolls import normalize
        def grade(marks, maximum):
            half = maximum / 2
            row = dict(student_id=str(self.student.pk), component_marks=[
                dict(name="Test", max=half, marks=min(marks, half)), dict(name="Viva", max=half, marks=max(marks-half, 0))])
            return normalize([row], {self.student.pk: None}, True)[0]["grade"]
        self.assertEqual([grade(40,80), grade(39.5,80), grade(72,80), grade(50,100), grade(49,100)],
                         ["C","F","A+","C","F"])

    def test_duplicate_marks_do_not_block_other_releases(self):
        from .award_rolls import release_one
        from .models import AwardRoll
        second = Course.objects.create(dept=self.a, semester=1, course_code="CS4", course_name="Next")
        Teaching.objects.create(teacher=self.teacher, course=second)
        Enrollment.objects.create(course=second, student=self.student, is_active=True)
        for _ in range(2):
            Mark.objects.create(course=self.course, student=self.student, teacher=self.people["teacher"], semester=1)
        rows = [dict(student_id=str(self.student.pk), component_marks=[], total_marks=70, grade="A")]
        for course in (self.course, second):
            AwardRoll.objects.create(course=course, teacher=self.people["teacher"], reviewer=self.people["hod"],
                                     semester=1, rows=rows, status="approved")
        self.assertTrue(release_one())
        self.assertTrue(release_one())
        first = AwardRoll.objects.get(course=self.course)
        self.assertEqual(first.status, "returned")
        self.assertIn("two saved marks", first.feedback)
        self.assertEqual(AwardRoll.objects.get(course=second).status, "published")

    def test_coursework_files_and_submission(self):
        self.login("teacher")
        file = self.client.post(URL+"upload/", {"file": SimpleUploadedFile("problem.txt", b"study")})
        path = file.json()["url"]
        task = self.query("assignments", "insert", dict(title="Data", course_id=self.course.pk,
            teacher_id=self.teacher.profile_id, due_date=timezone.localdate(), max_marks=20, file_url=path))[0]
        review_url = URL+"submissions/?assignment="+str(task["id"])
        other = Student.objects.create(dept=self.b, student_name="Outside", student_enrollment_no="B1")
        Enrollment.objects.create(course=self.other, student=other, is_active=True)
        self.assertEqual(self.client.get(review_url).json()["missing"], [{"name":"Sample","enrollment":"S1"}])
        self.link.is_active = False
        self.link.save()
        self.assertEqual(self.client.get(review_url).json()["missing"], [])
        self.link.is_active = True
        self.link.save()
        self.login("student")
        self.assertEqual(self.client.get(path).content, b"study")
        work = self.client.post(URL+"upload/", {"file": SimpleUploadedFile("answer.txt", b"my answer")}).json()["url"]
        submission = self.query("assignment_submissions","insert",dict(assignment_id=task["id"],
            student_id=self.people["student"].pk, file_url=work,status="submitted"))[0]
        from .models import Notification
        alerts = Notification.objects.filter(metadata__kind="submission")
        self.assertEqual(alerts.get().user_id, self.teacher.profile.user_id)
        self.assertEqual(alerts.get().metadata["assignment_id"], str(task["id"]))
        url = URL+"submissions/?assignment="+str(task["id"])
        self.assertEqual(self.client.get(url).status_code, 403)
        import io
        import pikepdf
        output = io.BytesIO()
        with pikepdf.Pdf.new() as document:
            document.add_blank_page()
            document.save(output)
        data = output.getvalue()
        revision = self.client.post(URL+"upload/", {"file": SimpleUploadedFile("revision.pdf", data),
            "assignment_id": str(task["id"]), "submission_id": str(submission["id"])})
        self.assertEqual(revision.status_code, 200, revision.content[:100])
        new = revision.json()["url"]
        self.assertEqual(alerts.count(), 2)
        self.assertTrue(alerts.filter(title="Assignment resubmitted").exists())
        self.login("teacher")
        self.assertEqual(self.client.get(work).status_code, 403)
        self.assertEqual(self.client.get(new).content, data)
        self.assertEqual(self.client.get(new+"?preview=1")["Content-Type"], "application/pdf")
        self.assertEqual(self.client.get(url).json()["missing"], [])
        self.assertEqual(self.client.get(url+"&page=-1").status_code,400)
        self.assertEqual(self.client.get(url+"&view=other").status_code,400)
        page = self.client.get(url+"&view=ungraded&page=9").json()
        self.assertEqual(page["totals"], dict(submitted=1, ungraded=1, missing=0))
        self.assertEqual(page["page"],1)
        self.assertEqual(self.client.get(url+"&view=missing").json()["data"], [])
        item, = page["data"]
        self.assertEqual((item["name"],item["filename"],item["url"]), ("Sample","revision.pdf",new))
        grade = dict(id=item["id"], version=item["version"], marks="18.5", feedback="Clear diagram")
        def publish(**changes):
            return self.client.post(URL+"grade/", {**grade, **changes}, content_type="application/json").status_code
        self.assertEqual(publish(marks="21"),400)
        self.assertEqual(publish(marks="-1"),400)
        self.assertEqual(publish(version="stale"),409)
        self.assertEqual(publish(),200)
        self.assertEqual(publish(),409)
        notice = Notification.objects.get(metadata__kind="grade")
        self.assertEqual(notice.user_id, self.student.profile.user_id)
        self.assertNotIn("Clear diagram",notice.message)
        self.assertNotIn("18.5",notice.message)
        self.login("student")
        self.assertEqual(publish(),403)
        saved, = self.query("assignment_submissions")
        self.assertEqual((saved["status"],float(saved["marks_obtained"]),saved["feedback"]),
                         ("graded",18.5,"Clear diagram"))
        self.query("assignment_submissions","update",dict(file_url=work),[["eq","id",item["id"]]],code=403)
        self.query("assignment_submissions","delete",filters=[["eq","id",item["id"]]],code=403)
        self.login("teacher")
        self.assertEqual(len(self.query("assignment_submissions")), 1)
        other = User.objects.create_user(username="second")
        p = Profile.objects.create(user=other, user_type=Role.TEACHER, full_name="Other", dept=self.a, is_approved=True)
        Grant.objects.create(user=other, role=Role.TEACHER)
        Teaching.objects.create(teacher=Teacher.objects.create(profile=p, dept=self.a), course=self.course)
        self.client.force_login(other)
        self.assertEqual(publish(),403)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.get(new).status_code, 403)
        self.assertEqual(self.query("user_notifications"), [])
        self.client.logout()
        self.assertEqual(self.client.get(new).status_code, 403)

    def test_only_admin_provisions_hod_and_no_teacher_access(self):
        account = dict(email="newhead@example.invalid", password=uuid4().hex,
                       full_name="Department head", department=self.a.pk, role="hod")
        def create():
            return self.client.post(URL+"register/", account, content_type="application/json")
        self.login("department_admin")
        self.assertEqual(create().status_code,403)
        self.login("admin")
        self.assertEqual(create().status_code,200)
        profile = Profile.objects.get(user__email=account["email"])
        self.assertEqual((profile.dept_id, profile.user_type), (self.a.pk, Role.HOD))
        self.assertEqual(list(Grant.objects.filter(user=profile.user).values_list("role",flat=True)), ["hod"])
        self.client.force_login(profile.user)
        self.assertEqual(self.client.get(URL+"award-rolls/").status_code,403)  # No second factor.
        self.login("hod")
        self.query("student_marks",code=403)
        self.assertEqual(self.client.get("/api/v1/campus/").status_code,403)

    def test_original_signup_and_admin_review(self):
        email = "newteacher@example.invalid"
        account = dict(email=email, password=uuid4().hex, full_name="Test Instructor",
                       department=self.a.pk, role="teacher")
        def send(path, fields):
            return self.client.post("/api/v1/"+path, fields, content_type="application/json")
        self.assertEqual(send("portal/register/",dict(account,role="hod")).status_code, 403)
        self.assertEqual(send("portal/register/",dict(account,role="admin")).status_code, 403)
        self.assertEqual(send("portal/register/",account).status_code, 200)
        user = User.objects.get(email=email)
        self.assertFalse(Grant.objects.filter(user=user).exists())
        self.assertTrue(deliver_one())
        self.assertEqual(send("auth/verify/", dict(token=mail.outbox[-1].body,email=email)).status_code,204)
        self.login("admin")
        roles = self.query("user_roles",filters=[["eq","role","teacher"]],columns="user_id, role")
        self.assertIn(str(user.pk), [r["user_id"] for r in roles])
        self.query("profiles","update",{"is_approved": True},[["eq","user_id",user.pk]],code=400)
        teacher = Teacher.objects.create(dept=self.a, teacher_name="Test Instructor", teacher_email=email)
        self.query("profiles","update",{"is_approved": True},[["eq","user_id",user.pk]])
        teacher.refresh_from_db()
        self.assertEqual(teacher.profile_id,user.profile.pk)
        self.client.logout()
        self.assertEqual(send("auth/login/",dict(email=email,password=account["password"])).status_code,204)
        self.assertEqual(self.query("teachers",filters=[["eq","teacher_id",user.profile.pk]])[0]
                         ["teacher_id"],str(teacher.pk))

    def test_notices_resources_and_private_links(self):
        self.login("teacher")
        notice = self.query("notices","insert",dict(title="New class",content="Test",priority="normal",
            target_audience="all_students",target_dept_id=self.a.pk,target_course_id=None))[0]
        resource = self.query("resources","insert",dict(course_id=self.course.pk,resource_type="link",
            file_url="https://example.invalid/class", title="Class"))[0]
        self.login("student")
        notice_data = self.query("notices",columns="*,profiles:teacher_id(full_name,user_type)")
        self.assertEqual(notice_data[0]["profiles"]["full_name"], "teacher")
        self.query("student_notice_reads","insert",dict(student_id=self.student.profile_id,notice_id=notice["id"]))
        self.query("resource_bookmarks","insert",dict(student_id=self.student.profile_id,resource_id=resource["id"]))
        self.assertEqual(len(self.query("resource_bookmarks")),1)
        self.query("notices","update",dict(title="Forged"),[["eq","id",notice["id"]]],code=403)

    def test_exam_import_and_library_history(self):
        self.login("teacher")
        item = dict(enrollment_no="S1", semester=1, programme="B.Tech", subject_code="CS1",
                    cia_marks=20, ese_marks=55, total_marks=75, batch_id=uuid4(),
                    uploaded_by=self.teacher.profile_id)
        self.query("ese_results","insert",[item])
        self.query("ese_results","insert",[dict(item,enrollment_no="unrelated")], code=403)
        self.login("admin")
        book = self.query("library_books","insert",dict(title="Systems",author="Demo",
                                                       total_copies=1,available_copies=1))[0]
        res = self.client.post("/api/v1/campus/?department="+str(self.a.pk),
            dict(action="issue",values=dict(book=book["id"],student=str(self.student.pk),
                due="2099-01-01")),content_type="application/json")
        self.assertEqual(res.status_code,200)
        self.login("student")
        self.assertEqual(self.query("ese_results",filters=[["ilike","enrollment_no","s1"]])[0]["total_marks"],75)
        loan = self.query("book_issues",columns="*,library_books:book_id(title,author)")[0]
        self.assertEqual(loan["library_books"]["title"],"Systems")
        self.assertFalse(self.query("library_books",filters=[["gt","available_copies",0]]))

    def test_library_requests_are_scoped_and_do_not_change_stock(self):
        from .models import Book, Notification
        self.login("student")
        book = Book.objects.create(title="Test", author="Synthetic", total_copies=1, available_copies=1)
        for _ in range(2):
            response = self.client.post(URL+"library/", dict(operation="Request", id=book.pk),
                                        content_type="application/json")
            self.assertEqual(response.status_code, 200)
        self.assertEqual(Notification.objects.get().user_id, self.people["department_admin"].user_id)
        book.refresh_from_db()
        self.assertEqual(book.available_copies, 1)
        self.login("teacher")
        self.assertEqual(self.client.post(URL+"library/", dict(operation="Request", id=book.pk),
            content_type="application/json").status_code, 403)

    def test_department_library_decision_and_student_receipt(self):
        from .models import Book, Loan, Notification, LibraryRequest
        book = Book.objects.create(title="Test", author="Synthetic", total_copies=1, available_copies=1)
        self.login("student")
        def post(action, **payload):
            return self.client.post(URL+action+"/", payload, content_type="application/json")
        self.assertEqual(post("library", operation="Request", id=book.pk).status_code, 200)
        pk = LibraryRequest.objects.get().pk
        self.assertEqual(self.client.get(URL+"library-requests/").status_code, 403)
        self.login("teacher")
        self.assertEqual(post("library-requests", id=pk, decision="reject").status_code, 403)
        self.login("department_admin")
        self.assertEqual(len(self.client.get(URL+"library-requests/").json()["data"]), 1)
        from datetime import timedelta
        for operation in ("Request", "Renew", "Return"):
            if operation != "Request":
                self.login("student")
                self.assertEqual(post("library", operation=operation, id=Loan.objects.get().pk).status_code, 200)
                pk = LibraryRequest.objects.get(decision="pending").pk
                self.login("department_admin")
            due = timezone.localdate()+timedelta(days=30 if operation=="Renew" else 14)
            self.assertEqual(post("library-requests", id=pk, decision="approve", due=due).status_code, 200)
            self.assertEqual(post("library-requests", id=pk, decision="approve", due=due).status_code, 403)
            book.refresh_from_db()
            self.assertEqual(book.available_copies, int(operation=="Return"))
        self.assertEqual(Notification.objects.filter(user_id=self.people["student"].user_id).count(), 3)

    def test_teacher_leave_review(self):
        self.login("teacher")
        item = self.query("leave_applications","insert",dict(start_date=self.day, end_date=self.day,
            leave_type="personal",reason="Private reason"))[0]
        self.login("department_admin")
        alert, = self.query("user_notifications")
        self.assertNotIn("Private reason",alert["message"])
        self.query("leave_applications","update",dict(status="approved"),[["eq","id",item["id"]]])
        self.login("teacher")
        self.assertEqual(self.query("leave_applications")[0]["status"],"approved")
        self.assertEqual(self.query("user_notifications")[0]["title"],"Leave decision")

    def test_hod_reviews_only_department_teacher_leave(self):
        def apply(role):
            self.login(role)
            return self.query("leave_applications","insert",dict(start_date=self.day, end_date=self.day,
                leave_type="personal", reason="Private reason"))[0]["id"]
        def decide(pk, status, code=200):
            return self.query("leave_applications","update",dict(status=status),[["eq","id",pk]],code=code)
        teacher, student = self.people["teacher"], self.people["student"]
        first, second, own = apply("teacher"), apply("teacher"), apply("student")
        self.login("hod")
        self.assertEqual({a["title"] for a in self.query("user_notifications")}, {"New leave request"})
        self.assertEqual({r["id"] for r in self.query("leave_applications")}, {first, second})
        self.assertEqual({p["id"] for p in self.query("profiles")}, {str(teacher.pk), str(self.people["hod"].pk)})
        self.assertEqual([d["dept_id"] for d in self.query("departments")], [str(self.a.pk)])
        decide(first, "approved")
        decide(second, "rejected")
        self.assertEqual(decide(own, "approved"), [])
        decide(second, "approved", 403)  # Already decided.
        self.query("leave_applications","delete",filters=[["eq","id",first]],code=403)
        self.query("profiles","update",{"full_name": "Changed"},[["eq","id",teacher.pk]],code=403)
        self.query("profiles","update",{"is_approved": False},[["eq","id",teacher.pk]],code=403)
        self.query("profiles","update",{"full_name": "Dr. Head"},[["eq","id",self.people["hod"].pk]])
        self.login("teacher")
        self.assertEqual({r["id"]: r["status"] for r in self.query("leave_applications") if r["id"] != own},
                         {first: "approved", second: "rejected"})
        # A teacher in another department stays out of reach.
        Teacher.objects.filter(pk=self.teacher.pk).update(dept=self.b)
        Profile.objects.filter(pk=teacher.pk).update(dept=self.b)
        self.login("hod")
        self.assertEqual(self.query("leave_applications"), [])
        self.assertEqual(decide(first, "revoked"), [])

    def test_legacy_sheets(self):
        def send(data, name="input.csv"):
            return self.client.post(URL+"sheet/", {"file": SimpleUploadedFile(name,data)})
        self.login("student")
        self.assertEqual(send(b"title\nExample").status_code,403)
        self.login("admin")
        response = send(b'code,name\n001,"A, B"')
        self.assertEqual(response.json()["data"],[{"code":"001","name":"A, B"}])
        self.assertEqual(send(b"a,a\n1,2").status_code,400)
        self.assertEqual(send(b"bad format","invalid.xls").status_code,400)

    def test_leave_request_and_review(self):
        self.login("student")
        item = self.query("leave_applications","insert",dict(applicant_id=self.people["student"].pk,
            applicant_type="student", start_date=self.day,end_date=self.day,leave_type="medical",reason="Test"))[0]
        self.login("teacher")
        self.query("leave_applications","update",dict(status="approved"),[["eq","id",item["id"]]])
        self.login("student")
        self.assertEqual(self.query("leave_applications")[0]["status"], "approved")
        self.login("teacher")
        self.query("leave_applications", "update", dict(status="revoked"), [["eq","id",item["id"]]])
        self.login("student")
        self.assertEqual(self.query("leave_applications")[0]["status"], "revoked")

    def test_publish_replay_and_anonymous_access(self):
        self.login("department_admin")
        payload = dict(method="save_seating",args=dict(p_exam_date=self.day,p_seats=self.plan),revisions={})
        def post():
            return self.client.post(URL+"rpc/", payload, content_type="application/json").status_code
        self.assertEqual(post(), 200)
        self.assertEqual(post(), 409)
        payload["revisions"] = {str(self.a.pk): 1}
        payload["args"]["p_seats"] = self.plan*2
        self.assertEqual(post(), 400)
        self.assertEqual(History.objects.count(), 1)
        ident = Seat.objects.get().pk
        payload["args"]["p_seats"] = [dict(self.plan[0], column_number=2, seat_label="R1C2")]
        self.assertEqual(post(),200)
        self.assertEqual(Seat.objects.get().pk,ident)
        self.login("student")
        self.assertEqual(self.query("seat_assignments")[0]["seat_label"], "R1C2")
        self.assertEqual(post(), 403)
        self.client.logout()
        self.assertEqual(post(), 403)
        self.query("seat_assignments", code=403)
        self.login("department_admin")
        filters=[["eq","exam_date",self.day]]
        self.query("seat_assignments","delete",filters=filters,revisions={str(self.a.pk):1},code=409)
        self.query("seat_assignments","delete",filters=filters,revisions={str(self.a.pk):2})
        self.assertFalse(Seat.objects.exists())
        self.assertEqual(History.objects.count(),3)


class DailyWork(TestCase):
    """Approval, library desk, timetable, exam duty, reports, questions, reminders and personal answers."""
    client_class = MatrixClient
    login, query = ReactTests.login, ReactTests.query

    def setUp(self):
        roster(self)

    def post(self, action, code=200, **body):
        res = self.client.post(f"{URL}{action}/", body, content_type="application/json")
        self.assertEqual(res.status_code, code, res.content[:300])
        return res.json()

    def fetch(self, action, code=200, **params):
        res = self.client.get(f"{URL}{action}/", params)
        self.assertEqual(res.status_code, code, res.content[:300])
        return res.json()

    def newcomer(self, role, dept, email, verified=True):
        user = User.objects.create_user(username=email, email=email, verified_email=email if verified else "")
        return Profile.objects.create(user=user, user_type=role, full_name="New " + role, dept=dept, email=email)

    def test_department_approves_its_own_new_students_and_teachers(self):
        pupil = self.newcomer("student", self.a, "s@example.invalid")
        Student.objects.create(dept=self.a, student_name="N", student_enrollment_no="S9", student_email="S@example.invalid")
        tutor = self.newcomer("teacher", self.a, "t@example.invalid")
        unverified = self.newcomer("teacher", self.a, "u@example.invalid", verified=False)
        elsewhere = self.newcomer("teacher", self.b, "b@example.invalid")
        clerk = self.newcomer("department_admin", self.a, "d@example.invalid")
        self.login("teacher")
        self.fetch("approvals", 403)
        self.login("department_admin")
        found = {r["id"]: r for r in self.fetch("approvals")["data"]}
        self.assertEqual(set(found), {str(p.pk) for p in (pupil, tutor, unverified)})
        self.assertTrue(found[str(pupil.pk)]["record"])
        self.assertFalse(found[str(unverified.pk)]["verified"])
        self.post("approvals", id=pupil.pk, decision="approve")
        self.post("approvals", id=tutor.pk, decision="approve")
        self.post("approvals", 400, id=unverified.pk, decision="approve")
        self.post("approvals", id=unverified.pk, decision="reject")
        self.post("approvals", 403, id=elsewhere.pk, decision="approve")
        self.post("approvals", 403, id=clerk.pk, decision="approve")
        self.assertEqual(Student.objects.get(student_enrollment_no="S9").profile_id, pupil.pk)
        self.assertEqual(Teacher.objects.get(profile=tutor).dept_id, self.a.pk)
        self.assertEqual(self.fetch("approvals")["data"], [])
        unverified.user.refresh_from_db()
        self.assertFalse(unverified.user.is_active)
        self.login("admin")
        self.post("approvals", id=clerk.pk, decision="approve")
        self.assertTrue(Grant.objects.filter(user=clerk.user, role="department_admin").exists())

    def test_library_desk_and_late_fee(self):
        from datetime import timedelta
        from .models import Loan
        self.login("student")
        self.post("library-desk", 403, command="book", values={})
        self.login("department_admin")
        self.post("library-desk", command="book", values=dict(title="Systems", author="Demo", copies=2))
        book = self.fetch("library-desk")["books"][0]["id"]
        today = timezone.localdate()
        issue = dict(book=book, enrollment="s1", due=str(today + timedelta(days=7)))
        self.post("library-desk", 400, command="issue", values=dict(issue, enrollment="nobody"))
        self.post("library-desk", command="issue", values=issue)
        self.post("library-desk", 400, command="issue", values=issue)
        loan = Loan.objects.get()
        Loan.objects.update(due_date=today - timedelta(days=3))
        self.assertEqual(self.fetch("library-desk")["loans"][0]["fee"], 3)
        self.login("student")
        self.assertEqual(self.fetch("library-desk")["fees"], {str(loan.pk): 3})
        self.login("department_admin")
        # A renewal keeps what is already owed and starts no second count.
        self.post("library-desk", command="renew", values=dict(loan=str(loan.pk), due=str(today + timedelta(days=5))))
        self.post("library-desk", command="return", values=dict(loan=str(loan.pk)))
        loan.refresh_from_db()
        self.assertEqual((loan.late_fee, loan.book.available_copies), (3, 2))

    def test_timetable_refuses_a_clash(self):
        second = Course.objects.create(dept=self.a, semester=1, course_code="CS2", course_name="Nets")
        slot = dict(course_id=self.course.pk, weekday=0, start_time="09:00", end_time="10:00", room="R1")
        self.login("teacher")
        self.query("class_slots", "insert", slot, code=403)
        self.login("department_admin")
        self.query("class_slots", "insert", slot)
        self.query("class_slots", "insert", dict(slot, course_id=self.other.pk), code=403)
        self.query("class_slots", "insert", dict(slot, course_id=second.pk, room="r1"), code=400)
        self.query("class_slots", "insert", dict(slot, course_id=second.pk, start_time="11:00"), code=400)
        self.query("class_slots", "insert", dict(slot, course_id=second.pk, start_time="10:00", end_time="11:00"))
        Enrollment.objects.create(course=second, student=self.student, is_active=True)
        self.query("class_slots", "insert", dict(slot, course_id=second.pk, room="R2"), code=400)
        self.login("student")
        rows = self.query("class_slots", columns="*,courses:course_id(course_code)")
        self.assertEqual({r["courses"]["course_code"] for r in rows}, {"CS1", "CS2"})
        self.login("teacher")
        self.assertEqual(len(self.query("class_slots")), 1)

    def test_exam_times_duty_and_hall_ticket(self):
        from .models import ExamDuty, Notification
        self.login("department_admin")
        duty = dict(exam_date=self.day, venue_id=self.room.pk, teacher_id=self.teacher.pk)
        self.query("exam_duties", "insert", dict(duty, exam_date="2031-02-04"), code=400)
        self.query("exam_duties", "insert", duty)
        self.query("exam_duties", "insert", duty, code=400)
        paper = dict(course_code="CS1", exam_date=str(self.day), start_time="09:30", end_time="12:30")
        def save(code=200, **changes):
            self.post("rpc", code, method="save_datesheet", args=dict(p_session_id=self.session.pk,
                      p_venue_id=self.room.pk, p_exams=[dict(paper, **changes)]))
        save(400, end_time="09:00")
        save()
        Seat.objects.create(venue=self.room, student=self.student, course=self.course, exam_date=self.day,
                            row_number=1, column_number=1, seat_label="R1C1")
        save(start_time="10:00")  # A new time does not disturb the seats.
        self.login("student")
        ticket = self.fetch("exams")
        self.assertEqual([(p["start"], p["seat"], p["venue"]) for p in ticket["papers"]], [("10:00:00", "R1C1", "R")])
        self.assertEqual(ticket["student"]["enrollment"], "S1")
        self.login("teacher")
        self.assertEqual([(d["venue"], d["end"]) for d in self.fetch("exams")["duties"]], [("R", "12:30:00")])
        self.query("exam_duties", "delete", filters=[["eq", "exam_date", self.day]], code=403)
        Seat.objects.all().delete()
        self.login("department_admin")
        save(exam_date="2031-02-05")
        self.assertFalse(ExamDuty.objects.exists())  # No exam is left on that day.
        self.assertTrue(Notification.objects.filter(title="Exam duty cancelled").exists())

    def test_attendance_report_leave_and_department_overview(self):
        from .models import Leave
        for offset, status in enumerate(("present", "late", "absent")):
            Attendance.objects.create(student=self.student, course=self.course, teacher=self.teacher.profile,
                                      attendance_date=date(2031, 2, 3 + offset), status=status)
        Leave.objects.create(applicant=self.student.profile, applicant_type="student", start_date="2031-02-05",
                             end_date="2031-02-06", leave_type="medical", reason="x", status="approved")
        self.login("teacher")
        report = self.fetch("attendance-report", course=self.course.pk, month="2031-02")
        self.assertEqual((report["students"][0]["percent"], len(report["days"])), (66.7, 3))
        self.fetch("attendance-report", 403, course=self.other.pk, month="2031-02")
        leave = lambda day: self.fetch("on-leave", course=self.course.pk, date=day)["students"]
        self.assertEqual((leave("2031-02-06"), leave("2031-02-07")), ([str(self.student.pk)], []))
        self.fetch("overview", 403)
        self.login("hod")
        view = self.fetch("overview")
        self.assertEqual((view["low"][0]["enrollment"], view["attendance"], view["students"]), ("S1", 66.7, 1))
        self.assertEqual([c["code"] for c in view["courses"]], ["CS1"])
        self.fetch("attendance-report", 403, course=self.course.pk, month="2031-02")

    def test_promotion_moves_only_the_listed_semester(self):
        Student.objects.update(semester=8)
        self.login("department_admin")
        self.post("promote", 400, semester=8, students=[str(self.student.pk)])
        Student.objects.update(semester=3)
        self.post("promote", 400, semester=2, students=[str(self.student.pk)])
        self.post("promote", semester=3, students=[str(self.student.pk)])
        self.student.refresh_from_db()
        self.assertEqual((self.student.semester, Profile.objects.get(student=self.student).semester), (4, 4))
        self.post("promote", 400, semester=3, students=[str(self.student.pk)])
        self.login("teacher")
        self.post("promote", 403, semester=4, students=[str(self.student.pk)])

    def test_notices_from_the_office(self):
        def write(code=200, **values):
            return self.query("notices", "insert", dict(title="T", content="C", priority="normal", **values), code=code)
        def titles(role):
            self.login(role)
            return len(self.query("notices"))
        self.login("hod")
        write(403, target_audience="all_students", target_dept_id=self.b.pk)
        write(403, target_audience="all_students")
        own = write(target_audience="teachers", target_dept_id=self.a.pk)[0]["id"]
        self.assertEqual((titles("student"), titles("teacher")), (0, 1))
        self.query("notices", "delete", filters=[["eq", "id", own]], code=403)
        self.query("notices", "update", {"title": "Changed"}, [["eq", "id", own]], code=403)
        self.login("admin")
        write(target_audience="everyone")
        write(target_audience="all_students", target_dept_id=self.b.pk)
        self.assertEqual((titles("student"), titles("teacher")), (1, 2))
        self.login("hod")
        self.query("notices", "update", {"is_active": False}, [["eq", "id", own]])
        self.assertEqual(titles("teacher"), 1)

    def test_mark_question_reaches_the_teacher_once(self):
        self.login("student")
        ask = dict(course=str(self.course.pk), reason="Question three was not counted.")
        self.post("mark-queries", 400, **ask)
        Mark.objects.create(student=self.student, course=self.course, teacher=self.teacher.profile, semester=1,
                            total_marks=40, grade="F")
        self.post("mark-queries", **ask)
        self.post("mark-queries", 400, **ask)
        self.login("teacher")
        row, = self.fetch("mark-queries")["data"]
        self.post("mark-queries", id=row["id"], reply="Checked. The marks are right.")
        self.post("mark-queries", 403, id=row["id"], reply="Again")
        self.login("student")
        self.assertIn("right", self.fetch("mark-queries")["data"][0]["reply"])
        self.login("hod")
        self.fetch("mark-queries", 403)

    def test_reminders_are_sent_once(self):
        from datetime import timedelta
        from .models import Notification
        from .tasks import remind
        tomorrow = timezone.localdate() + timedelta(days=1)
        Datesheet.objects.all().update(exam_date=tomorrow)
        work = Assignment.objects.create(course=self.course, teacher=self.teacher.profile, title="Essay",
                                         due_date=tomorrow, max_marks=10)
        done = Assignment.objects.create(course=self.course, teacher=self.teacher.profile, title="Done",
                                         due_date=tomorrow, max_marks=10)
        Submission.objects.create(assignment=done, student=self.student, file_url="x")
        for _ in range(2):
            remind()
        self.assertEqual(set(Notification.objects.values_list("title", "message")), {
            ("Exam tomorrow", "CS1 · Data"), ("Assignment due tomorrow", f"CS1 · {work.title}")})

    def test_update_mail_is_one_message_and_optional(self):
        from .commands import inform
        from .tasks import flush_alerts
        user = self.people["student"].user
        User.objects.filter(pk=user.pk).update(email="student@example.invalid")
        for _ in range(3):
            inform([user.pk], "Private", "Private")
        flush_alerts()
        flush_alerts()
        self.assertEqual([m.subject for m in mail.outbox], ["Acadex: 3 new updates"])
        Profile.objects.filter(user=user).update(email_updates=False)
        inform([user.pk], "Private", "Private")
        flush_alerts()
        self.assertEqual(len(mail.outbox), 1)

    def test_personal_questions_never_reach_the_help_service(self):
        from unittest.mock import patch
        from .answers import topic
        self.assertEqual([topic(q) for q in ("When is my next exam?", "How do I see my marks?", "What is a datesheet",
            "my attendance", "Do I have classes today?", "Is my leave approved")],
            ["exam", None, None, "attendance", "class", "leave"])
        self.login("student")
        with patch("campus.portal.call", side_effect=AssertionError) as service:
            for question in ("When is my next exam?", "my attendance", "classes tomorrow for me", "my marks",
                             "my library books", "is my leave approved", "my pending assignments"):
                self.assertEqual(self.post("chat", query=question)["mode"], "personal")
            self.assertIn("Data (CS1): Monday, 3 February", self.post("chat", query="my next exam")["answer"])
            service.assert_not_called()

    def test_a_photo_must_be_the_students_own_picture(self):
        from .models import Upload
        mine = Upload.objects.create(name="me.jpg", owner=self.student.profile)
        theirs = Upload.objects.create(name="me.jpg", owner=self.teacher.profile)
        self.login("student")
        def save(upload, code=200):
            self.query("students", "update", dict(photo_url=f"/api/v1/portal/file/{upload.pk}/"),
                       [["eq", "student_id", self.student.pk]], code=code)
        save(theirs, 403)
        save(mine)
        self.assertTrue(self.fetch("exams")["student"]["photo"].endswith(f"{mine.pk}/"))

    def test_one_time_authenticator_setup(self):
        import base64
        from django.test import Client
        from django_otp.oath import TOTP
        from django_otp.plugins.otp_totp.models import TOTPDevice
        import time
        def otp(key):
            clock = TOTP(key)
            clock.time = time.time()
            return f"{clock.token():06d}"
        password = uuid4().hex
        head = self.people["hod"].user
        head.email = head.verified_email = "head@example.invalid"
        head.set_password(password)
        head.save()
        self.login("department_admin")
        self.post("setup-code", 403, email=head.email, otp="000000")
        self.login("admin")
        device = TOTPDevice.objects.get(user=self.people["admin"].user)
        self.post("setup-code", 400, email=head.email, otp="000000")
        TOTPDevice.objects.filter(pk=device.pk).update(throttling_failure_count=0, throttling_failure_timestamp=None)
        code = self.post("setup-code", email=head.email, otp=otp(device.bin_key))["code"]
        phone = Client()
        def factor(step, expected=200, **body):
            res = phone.post(f"/api/v1/auth/mfa/{step}/", body, content_type="application/json")
            self.assertEqual(res.status_code, expected, res.content[:200])
            return res.json()
        start = dict(email=head.email, password=password, mode="invite")
        factor("start", 403, **dict(start, mode="setup"))
        factor("start", 403, **start, proof="A" * 32)
        key = base64.b32decode(factor("start", **start, proof=code)["key"])
        self.assertEqual(len(factor("confirm", otp=otp(key))["codes"]), 8)
        self.assertEqual(TOTPDevice.objects.filter(user=head).count(), 1)
        factor("start", 403, **start, proof=code)  # It works once.


class ConcurrentSeating(TransactionTestCase):
    def test_same_revision_has_one_winner(self):
        roster(self)
        start = Barrier(2, timeout=10)
        def attempt():
            close_old_connections()
            try:
                start.wait()
                with transaction.atomic():
                    save_plan(Scope(self.people["department_admin"]), self.day, self.plan, {})
                return "committed"
            except StalePlan:
                return "stale"
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda i: attempt(), range(2)))
        self.assertCountEqual(results, ["committed", "stale"])
        self.assertEqual(Seat.objects.count(), 1)
        self.assertEqual(History.objects.count(), 1)


class PersonalData(TestCase):
    client_class = MatrixClient
    login, query = ReactTests.login, ReactTests.query

    def setUp(self):
        roster(self)

    def post(self, action, body):
        return self.client.post(f"{URL}{action}/", body, content_type="application/json")

    def test_audit_log_says_what_changed_but_hides_contact_details(self):
        from .models import Audit
        self.login("admin")
        self.query("courses", "update", {"course_name": "Data Science"},
                   [["eq", "course_id", str(self.course.pk)]])
        entry = Audit.objects.get(table_name="courses")
        self.assertEqual((entry.record_id, entry.action, entry.old_data, entry.new_data),
                         (self.course.pk, "UPDATE", {"course_name": "Data"}, {"course_name": "Data Science"}))
        self.query("students", "update", {"contact_no": "5550100"}, [["eq", "student_id", str(self.student.pk)]])
        entry = Audit.objects.get(table_name="students")
        self.assertEqual(entry.new_data, {"contact_no": "(hidden)"})

    def test_export_holds_only_my_records(self):
        self.assertEqual(self.client.get(URL + "export/").status_code, 403)
        other = Student.objects.create(dept=self.a, student_name="Other", student_enrollment_no="S2")
        Enrollment.objects.create(course=self.course, student=other, is_active=True)
        self.login("student")
        data = self.client.get(URL + "export/").json()
        self.assertEqual([r["student_id"] for r in data["students"]], [str(self.student.pk)])
        self.assertEqual([r["student_id"] for r in data["student_enrollments"]], [str(self.student.pk)])
        self.login("teacher")
        self.assertNotIn("students", self.client.get(URL + "export/").json())

    def test_closing_an_account_keeps_the_academic_record(self):
        user = self.people["student"].user
        user.set_password("a long test password")
        user.save()
        self.login("teacher")
        self.assertEqual(self.post("close", {"current_password": "x"}).status_code, 403)
        self.login("student")
        self.assertEqual(self.post("close", {"current_password": "wrong"}).status_code, 403)
        self.assertEqual(self.post("close", {"current_password": "a long test password"}).status_code, 200)
        user.refresh_from_db()
        self.student.refresh_from_db()
        self.assertEqual((user.is_active, user.email, self.student.profile_id), (False, "", None))
        self.assertTrue(Enrollment.objects.filter(student=self.student).exists())
        self.assertIsNone(self.client.get(URL + "session/").json()["session"])

    def test_photo_details_are_removed_and_space_is_limited(self):
        from io import BytesIO
        from unittest.mock import patch
        from PIL import Image
        from .file_crypto import unseal
        from .models import Upload
        exif = Image.Exif()
        exif[0x0112], exif[0x010F] = 6, "Secret camera"
        exif.get_ifd(0x8825)[1] = "N"
        self.login("teacher")
        for ext, kind in (("jpg", "JPEG"), ("png", "PNG"), ("webp", "WEBP")):
            photo = BytesIO()
            Image.new("RGB", (40, 20), "red").save(photo, kind, exif=exif)
            self.assertIn(b"Secret camera", photo.getvalue())
            sent = self.client.post(URL + "upload/", {"file": SimpleUploadedFile("p." + ext, photo.getvalue())})
            self.assertEqual(sent.status_code, 200, sent.content)
            data = unseal(Upload.objects.get(name="p." + ext))
            self.assertNotIn(b"Secret camera", data)
            with Image.open(BytesIO(data)) as image:
                self.assertEqual((image.size, len(image.getexif())), ((20, 40), 0))
        with patch.dict("campus.portal.QUOTA_MB", {"teacher": 0}):
            full = self.client.post(URL + "upload/", {"file": SimpleUploadedFile("n.txt", b"x")})
            self.assertEqual(full.status_code, 400)

    def test_old_records_and_unused_files_are_deleted(self):
        from datetime import timedelta
        from unittest.mock import patch
        from .models import Audit, Notification, Resource, Upload
        from .tasks import clean_up
        long_ago = timezone.now() - timedelta(days=4 * 365)
        owner = self.teacher.profile
        used, unused, fresh = (Upload.objects.create(name=n, owner=owner) for n in ("used", "unused", "fresh"))
        Resource.objects.create(teacher=owner, course=self.course, title="R", resource_type="pdf",
                                file_url=f"/api/v1/portal/file/{used.pk}/")
        Upload.objects.exclude(pk=fresh.pk).update(created=long_ago)
        for when in (long_ago, timezone.now()):
            row = Notification.objects.create(user_id=owner.user_id, title="T", message="M", type="info")
            Notification.objects.filter(pk=row.pk).update(created_at=when)
            row = Audit.objects.create(user_id=owner.user_id, user_type="teacher", action="x", table_name="x")
            Audit.objects.filter(pk=row.pk).update(created_at=when)
        with self.settings(CLEANER_SECRET="test"), patch("campus.object_store.client"), \
                patch("campus.object_store.remove") as remove:
            clean_up()
        self.assertEqual(set(Upload.objects.values_list("name", flat=True)), {"used", "fresh"})
        self.assertEqual([c.args[1] for c in remove.call_args_list], [unused.pk])
        self.assertEqual((Notification.objects.count(), Audit.objects.count()), (1, 1))

    def test_phone_notifications(self):
        from unittest.mock import patch
        from . import push
        from .commands import inform
        from .models import Device, Notification
        from .tasks import send_push
        student, teacher, admin = (self.people[r].user for r in ("student", "teacher", "admin"))
        Device.objects.create(token="good", user=student)
        Device.objects.create(token="removed", user=teacher)
        answers = {"good": push.Unavailable("busy"), "removed": "gone"}

        def states():
            return {n.user_id: n.metadata["push"] for n in Notification.objects.all()}
        with self.settings(PUSH=True, FCM_SERVICE_ACCOUNT="{}"), patch("campus.push.access_token"), \
                patch("campus.push.send", side_effect=lambda note, token, _: self.answer(answers[token])):
            inform([student.pk, teacher.pk, admin.pk], "Marks published", "CS1")
            send_push()
            self.assertEqual(states(), {student.pk: "pending", teacher.pk: "sent", admin.pk: "skipped"})
            self.assertEqual(list(Device.objects.values_list("token", flat=True)), ["good"])
            answers["good"] = "sent"
            send_push()
            self.assertEqual(states()[student.pk], "sent")

    @staticmethod
    def answer(result):
        if isinstance(result, Exception):
            raise result
        return result

    def test_firebase_request(self):
        import json as j
        from types import SimpleNamespace as Reply
        from unittest.mock import patch
        from cryptography.hazmat.primitives import serialization as s
        from cryptography.hazmat.primitives.asymmetric import rsa
        from . import push
        from .models import Notification
        key = rsa.generate_private_key(65537, 2048).private_bytes(
            s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption()).decode()
        note = Notification(title="T", message="M", type="info")
        replies = [Reply(status=200, json=lambda: {"access_token": "bearer", "expires_in": 3600}),
                   Reply(status=200), Reply(status=404), Reply(status=503)]
        push.account.cache_clear()
        push._token["expires"] = 0
        self.addCleanup(push.account.cache_clear)
        with self.settings(FCM_SERVICE_ACCOUNT=j.dumps(dict(project_id="p", client_email="e", private_key=key))), \
                patch.object(push.http, "request", side_effect=replies) as request, \
                patch("campus.push.ThreadPoolExecutor") as pool:
            pool.return_value.__enter__.return_value.map = map
            sent, gone, busy = push.send_all([(note, "a"), (note, "b"), (note, "c")])
        self.assertEqual((sent, gone), ("sent", "gone"))
        self.assertIsInstance(busy, push.Unavailable)
        call = request.call_args_list[1]
        self.assertEqual(call.args[1], "https://fcm.googleapis.com/v1/projects/p/messages:send")
        self.assertEqual(j.loads(call.kwargs["body"])["message"]["token"], "a")
        push._token["expires"] = 0

    def test_first_admin_only_once(self):
        from django.core.management import CommandError, call_command
        from unittest.mock import patch
        with patch("sys.stdin.isatty", return_value=True), patch("sys.stdout.isatty", return_value=True):
            with self.assertRaisesMessage(CommandError, "already exists"):
                call_command("first_admin")
