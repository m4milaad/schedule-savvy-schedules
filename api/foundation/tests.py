import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID, uuid4

from django.apps import apps
from django.conf import settings
from django.db import DatabaseError, DataError, connection, transaction
from django.test import Client, TestCase
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIRequestFactory
from redis import Redis

from accounts.models import Department, Grant, Profile, Role, Student, Teacher, User
from accounts.views import Departments, Me
from examinations.models import Course, Datesheet, Enrollment, Session, Teaching, Venue
from examinations.views import Schedule
from foundation.access import AcademicAccess, visible

# Columns added after the original database. Everything else must still match it.
ADDED = {("profiles", "email_updates"), ("students", "photo_url"),
         ("datesheets", "start_time"), ("datesheets", "end_time")}
ME = "/api/v1/me/"
DEPTS = "/api/v1/departments/"
SCHEDULE = "/api/v1/examinations/schedule/"
HEALTH = "/api/v1/health/"


class MatrixClient(Client):
    """Seed authenticated sessions only in the existing permission matrix."""
    def _login(self, user, backend=None):
        super()._login(user, backend)
        user.email = user.verified_email = f"{user.pk}@example.invalid"
        user.save(update_fields=["email", "verified_email"])
        session = self.session
        session["generation"] = user.session_generation
        if user.username in (Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD):
            device, _ = TOTPDevice.objects.get_or_create(user=user, name="fixture")
            session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()


class AccessMatrix(TestCase):
    client_class = MatrixClient
    @classmethod
    def setUpTestData(cls):
        cls.a = Department.objects.create(dept_name="Computing")
        cls.b = Department.objects.create(dept_name="Mathematics")
        cls.session = Session.objects.create(session_name="Spring", session_year=2030)
        cls.venue = Venue.objects.create(dept=cls.a, venue_name="North")
        cls.other_venue = Venue.objects.create(dept=cls.b, venue_name="South")
        cls.people = {}
        for role in Role.values:
            user = User.objects.create_user(username=role)
            profile = Profile.objects.create(user=user, dept=cls.a if role != Role.ADMIN else None,
                                             full_name=role.title(), user_type=role, is_approved=True)
            Grant.objects.create(user=user, role=role)
            cls.people[role] = profile
        cls.student = Student.objects.create(profile=cls.people[Role.STUDENT], dept=cls.a)
        cls.teacher = Teacher.objects.create(profile=cls.people[Role.TEACHER], dept=cls.a)
        cls.papers = []
        for index, code in enumerate(["CS1", "CS2", "CS3", "MA1"]):
            dept = cls.b if code == "MA1" else cls.a
            course = Course.objects.create(course_code=code, course_name="Paper " + code, dept=dept)
            cls.papers.append(Datesheet.objects.create(session=cls.session, course=course,
                exam_date=date(2030, 3, index + 1),
                venue_assigned=cls.venue if code == "CS1" else cls.other_venue))
            if code in ("CS1", "CS2", "MA1"):
                Enrollment.objects.create(student=cls.student, course=course, is_active=code != "CS2")
            if code in ("CS2", "MA1"):
                Teaching.objects.create(teacher=cls.teacher, course=course)

    def test_list_and_individual_object_scope_for_each_role(self):
        matrix = {
            Role.HOD: set(), Role.STUDENT: {"CS1"}, Role.TEACHER: {"CS2"},
            Role.DEPARTMENT_ADMIN: {"CS1", "CS2", "CS3"},
            Role.ADMIN: {"CS1", "CS2", "CS3", "MA1"},
        }
        self.assertEqual(set(Role.values), set(matrix))
        for role, allowed in matrix.items():
            with self.subTest(role=role):
                profile = self.people[role]
                self.client.force_login(profile.user)
                depts = {self.a.pk, self.b.pk} if role == Role.ADMIN else {self.a.pk}
                response = self.client.get(DEPTS)
                self.assertEqual(response.status_code, 200)
                self.assertEqual({UUID(d["dept_id"]) for d in response.json()["results"]}, depts)
                response = self.client.get(SCHEDULE)
                self.assertEqual(response.status_code, 200)
                self.assertIn("no-store", response["Cache-Control"])
                self.assertEqual(response.json()["count"], len(allowed))
                self.assertEqual({p["course_code"] for p in response.json()["results"]}, allowed)
                for row in response.json()["results"]:
                    self.assertNotIn("student_id", row)
                    self.assertNotIn("seat", row)
                    if role != Role.ADMIN and row["course_code"] != "CS1":
                        self.assertIsNone(row["venue_name"])
                self.assertEqual(self.client.get(SCHEDULE, {"dept_id": self.b.pk}).json()["count"],
                                 int(role == Role.ADMIN))
                self.assertEqual(self.client.get(DEPTS, {"search": "Math"}).json()["count"],
                                 int(role == Role.ADMIN))
                request = APIRequestFactory().get(SCHEDULE)
                request.user = response.wsgi_request.user
                permission = AcademicAccess()
                self.assertTrue(permission.has_permission(request, Schedule()))
                for paper in self.papers:
                    self.assertEqual(permission.has_object_permission(request, Schedule(), paper),
                                     paper.course.course_code in allowed)
                for dept in (self.a, self.b):
                    self.assertEqual(permission.has_object_permission(request, Departments(), dept), dept.pk in depts)
                for person in self.people.values():
                    self.assertEqual(permission.has_object_permission(request, Me(), person), profile.pk == person.pk)

    def test_uuid_identity_shape(self):
        for role, profile in self.people.items():
            with self.subTest(role=role):
                self.client.force_login(profile.user)
                body = self.client.get(ME).json()
                self.assertEqual(body, {
                    "user_id": str(profile.user_id), "profile_id": str(profile.pk),
                    "full_name": profile.full_name, "role": role,
                    "dept_id": str(profile.dept_id) if profile.dept_id else None,
                    "student_id": str(self.student.pk) if role == Role.STUDENT else None,
                    "teacher_id": str(self.teacher.pk) if role == Role.TEACHER else None,
                })
                self.assertIsInstance(profile.user_id, UUID)
                self.assertNotEqual(profile.user_id, profile.pk)
        self.assertEqual(len({self.teacher.pk, self.teacher.profile.pk, self.teacher.profile.user_id,
                              self.student.pk, self.student.profile.pk, self.student.profile.user_id}), 6)

    def assert_denied(self):
        for path in (ME, DEPTS, SCHEDULE):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json()["error"]["code"], "access_denied")
            self.assertNotIn("results", response.json())

    def test_no_anonymous_or_header_identity(self):
        self.assert_denied()
        self.assertEqual(self.client.get(SCHEDULE, HTTP_X_USER_ID=str(self.people[Role.ADMIN].user_id),
                                         HTTP_X_ROLE="admin").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/schema/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/docs/").status_code, 403)

    def test_no_staff_or_superuser_bypass(self):
        self.client.force_login(User.objects.create_user(username="platform", is_staff=True, is_superuser=True))
        self.assert_denied()

    def test_revocation_immediate_for_all_roles(self):
        for role, profile in self.people.items():
            with self.subTest(role=role):
                self.client.force_login(profile.user)
                self.assertEqual(self.client.get(ME).status_code, 200)
                Profile.objects.filter(pk=profile.pk).update(is_approved=False)
                self.assert_denied()

    def test_missing_ambiguous_or_mismatched_grants(self):
        user = self.people[Role.STUDENT].user
        self.client.force_login(user)
        Grant.objects.create(user=user, role=Role.ADMIN)
        self.assert_denied()
        Grant.objects.filter(user=user, role=Role.STUDENT).delete()
        self.assert_denied()
        Grant.objects.filter(user=user).delete()
        self.assert_denied()

    def test_mismatched_and_missing_links(self):
        for link in (self.student, self.teacher):
            self.client.force_login(link.profile.user)
            link.dept = self.b
            link.save()
            self.assert_denied()
            link.profile = None
            link.save()
            self.assert_denied()

    def test_unapproved_unknown_and_unscoped_accounts(self):
        profile = self.people[Role.DEPARTMENT_ADMIN]
        self.client.force_login(profile.user)
        Profile.objects.filter(pk=profile.pk).update(is_approved=None)
        self.assert_denied()
        Profile.objects.filter(pk=profile.pk).update(is_approved=True, dept=None)
        self.assert_denied()
        Profile.objects.filter(pk=profile.pk).update(user_type="super_admin", dept=self.a)
        with self.assertRaises(DataError), transaction.atomic():
            Grant.objects.filter(user=profile.user).update(role="super_admin")
        self.assert_denied()

    def test_other_student_in_same_department_cannot_reuse_enrollment(self):
        user = User.objects.create_user(username="peer")
        profile = Profile.objects.create(user=user, dept=self.a, full_name="Peer",
                                         user_type=Role.STUDENT, is_approved=True)
        Student.objects.create(profile=profile, dept=self.a)
        Grant.objects.create(user=user, role=Role.STUDENT)
        self.client.force_login(user)
        self.assertEqual(self.client.get(SCHEDULE).json()["count"], 0)
        self.assertEqual(self.client.get(SCHEDULE, {"course_id": self.papers[0].course_id}).json()["count"], 0)
        self.assertEqual(self.client.get(ME, {"user_id": self.student.profile.user_id}).json()["profile_id"],
                         str(profile.pk))

    def test_deny_unknown_resource_and_inactive_session(self):
        user = self.people[Role.ADMIN].user
        request = SimpleNamespace(user=user, method="GET")
        self.assertFalse(AcademicAccess().has_permission(request, SimpleNamespace()))
        self.assertFalse(visible(self.people[Role.ADMIN], Grant.objects.all()).exists())
        self.client.force_login(user)
        user.is_active = False
        user.save()
        self.assert_denied()

    def test_real_django_session_and_read_only_routes(self):
        user = self.people[Role.TEACHER].user
        password = uuid4().hex
        user.set_password(password)
        user.save()
        self.assertFalse(self.client.login(username=user.username, password="wrong"))
        self.assertTrue(self.client.login(username=user.username, password=password))
        for path in (ME, DEPTS, SCHEDULE):
            self.assertEqual(self.client.get(path).status_code, 200)
            self.assertIn(self.client.post(path).status_code, (403, 405))
        self.client.logout()
        self.assert_denied()

    def test_pagination_filters_and_bad_input(self):
        self.client.force_login(self.people[Role.ADMIN].user)
        res = self.client.get(SCHEDULE, {"page_size": 1, "ordering": "-exam_date", "page": 2})
        self.assertEqual(res.json()["results"][0]["course_code"], "CS3")
        self.assertEqual(res.json()["count"], 4)
        self.assertEqual(self.client.get(SCHEDULE, {"date_from": "2030-03-02", "date_to": "2030-03-03",
                                                    "session_id": self.session.pk}).json()["count"], 2)
        self.assertEqual(self.client.get(SCHEDULE, {"session_id": uuid4()}).json()["count"], 0)
        for query in ("dept_id=bad", "date_from=2030-02-30", "date_from=2030-03-01&date_to=2029-01-01",
                      "page=0", "page_size=101", "ordering=role", "user_id=123", "page=1&page=2"):
            res = self.client.get(SCHEDULE + "?" + query)
            self.assertEqual(res.status_code, 400, query)
            self.assertEqual(res.json()["error"]["code"], "invalid_request")
        self.assertEqual(self.client.get(DEPTS + "?page=12").status_code, 404)

    def test_schedule_query_count_does_not_grow(self):
        self.client.force_login(self.people[Role.ADMIN].user)
        with CaptureQueriesContext(connection) as single:
            self.client.get(SCHEDULE, {"page_size": 1})
        with CaptureQueriesContext(connection) as many:
            response = self.client.get(SCHEDULE)
        self.assertEqual(len(response.json()["results"]), 4)
        self.assertEqual(len(single), len(many))
        self.assertLessEqual(len(many), 7)  # includes OTP device lookup

    def test_schema_and_errors(self):
        self.client.force_login(self.people[Role.ADMIN].user)
        doc = self.client.get("/api/v1/schema/?format=json").json()
        actions = "csrf login register verify resend recover reset logout logout-all review mfa/start mfa/confirm".split()
        self.assertEqual(set(doc["paths"]), {HEALTH, ME, DEPTS, SCHEDULE, "/api/v1/campus/",
                         "/api/v1/portal/{action}/", "/api/v1/portal/file/{id}/"} |
                         {f"/api/v1/auth/{action}/" for action in actions})
        self.assertEqual(self.client.get("/api/v1/docs/").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/seating/").json()["error"]["code"], "not_found")
        self.assertEqual(self.client.get("/api/login/").status_code, 404)
        with patch("foundation.access.resolve_profile", side_effect=DatabaseError("sensitive details")):
            response = self.client.get(ME)
            self.assertEqual(response.status_code, 503)
            self.assertNotIn(b"sensitive", response.content)

    def test_public_health(self):
        self.assertEqual(self.client.get(HEALTH).json(), {"status": "ok"})

    def test_redis_separation(self):
        cache = Redis.from_url(settings.CACHES["default"]["LOCATION"])
        broker = Redis.from_url(settings.BROKER_URL)
        self.assertNotEqual(cache.info("server")["run_id"], broker.info("server")["run_id"])
        self.assertEqual(cache.config_get("maxmemory-policy")["maxmemory-policy"], "allkeys-lfu")
        self.assertEqual(broker.config_get("maxmemory-policy")["maxmemory-policy"], "noeviction")
        self.assertEqual(int(cache.config_get("maxmemory")["maxmemory"]), 256 * 1024**2)
        self.assertEqual(int(broker.config_get("maxmemory")["maxmemory"]), 512 * 1024**2)
        self.assertTrue(broker.info("persistence")["aof_enabled"])

    def test_catalog_projection_and_composite_keys(self):
        baseline = json.loads(Path("/baseline.json").read_text())["tables"]
        models = [m for m in apps.get_models() if m._meta.app_label in ("accounts", "examinations") and m != User]
        composites = set()
        for model in models:
            table = model._meta.db_table
            spec = baseline[table]
            pk = [field.column for field in model._meta.pk_fields]
            self.assertEqual(pk, spec["primary"], table)
            if len(pk) > 1:
                composites.add(table)
            for field in model._meta.local_fields:
                if field.column is None or (table, field.column) in ADDED or field.column == "profile_id":
                    continue
                self.assertEqual(field.null, spec["columns"][field.column]["nullable"], field.column)
                if field.is_relation:
                    target = "auth.users.id" if field.related_model == User else (
                        f"public.{field.related_model._meta.db_table}.{field.target_field.column}")
                    self.assertEqual(target, spec["references"][field.column])
        self.assertEqual(composites, {"datesheets", "student_courses", "venue_subjects", "exam_teachers"})
        paper = self.papers[0]
        self.assertEqual(Datesheet.objects.get(pk=paper.pk), paper)
