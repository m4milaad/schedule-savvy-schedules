from unittest import skipUnless
from unittest.mock import patch

from django.core.cache import cache
from django.db import IntegrityError, connection, transaction
from django.test import Client, TestCase

from .models import Department, Exam, User


class PortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.cs = Department.objects.create(dept_name="Computing")
        cls.math = Department.objects.create(dept_name="Math")
        cls.student = User.objects.create_user("student", password="test-secret", department=cls.cs)
        cls.admin = User.objects.create_user("admin", role="admin")
        cls.payload = dict(subject="Algorithms", semester=3, room="A1",
                           department=str(cls.cs.pk), start="2099-01-01T10:00Z", end="2099-01-01T12:00Z")

    def setUp(self):
        self.client.force_login(self.admin)

    def post(self, **changes):
        return self.client.post("/api/exams/", self.payload | changes, content_type="application/json")

    def test_csrf_and_logout(self):
        client = Client(enforce_csrf_checks=True)
        creds = {"username": "student", "password": "test-secret"}
        token = client.get("/api/session/").json()["csrf"]
        self.assertEqual(client.post("/api/login/", creds).status_code, 403)
        self.assertEqual(client.post("/api/login/", creds, HTTP_X_CSRFTOKEN=token).status_code, 204)
        session = client.get("/api/session/").json()
        self.assertEqual(session["profile"]["role"], "student")
        self.assertEqual(client.post("/api/logout/", HTTP_X_CSRFTOKEN=session["csrf"]).status_code, 204)
        self.assertEqual(client.get("/api/exams/").status_code, 403)

    def test_visibility(self):
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post(department=str(self.math.pk), room="B").status_code, 201)
        self.client.force_login(self.student)
        self.assertEqual(len(self.client.get("/api/exams/").json()), 1)
        self.assertEqual(len(self.client.get("/api/departments/").json()), 1)
        self.assertEqual(self.post().status_code, 403)

    def test_conflicts(self):
        self.assertEqual(self.post(end=self.payload["start"]).status_code, 400)
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post(room=" a1 ", semester=4).status_code, 409)
        self.assertEqual(self.post(room="B").status_code, 409)
        self.assertEqual(self.post(start=self.payload["end"], end="2099-01-01T13:00Z").status_code, 201)

    @skipUnless(connection.vendor == "postgresql", "PostgreSQL exclusions")
    def test_database_exclusions(self):
        self.assertEqual(self.post().status_code, 201)
        for changes in [{"room": "B"}, {"semester": 4}]:
            exam = Exam.objects.get()
            exam.pk = None
            with self.assertRaises(IntegrityError), transaction.atomic():
                for name, value in changes.items():
                    setattr(exam, name, value)
                exam.save()

    @patch("academics.views.httpx.post")
    def test_search_boundary(self, post):
        post.return_value.json.return_value = {"chunks": [{"text": "Example"}]}
        data = {"query": "room", "history": "private"}
        self.assertEqual(Client().post("/api/search/", data).status_code, 403)
        self.assertEqual(self.client.post("/api/search/", data).json(), ["Example"])
        post.assert_called_once_with("http://ai:8001/search", json={"query": "room"}, timeout=5)

    def test_department_cache(self):
        cache.delete("department-directory")
        self.addCleanup(cache.delete, "department-directory")
        self.assertEqual(len(self.client.get("/api/departments/").json()), 2)
        self.assertEqual(len(cache.get("department-directory")), 2)
