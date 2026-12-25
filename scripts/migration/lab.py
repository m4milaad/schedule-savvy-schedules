"""Synthetic-only PG/ORM probes. No configurable DSN, production imports or application tables."""
import json
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import django
import psycopg
import rest_framework
from django.conf import settings

DB = dict(host="fixture-db", dbname="acadex_fixture", user="postgres")
settings.configure(
    DATABASES={"default": {"ENGINE": "django.db.backends.postgresql", "HOST": DB["host"],
                           "NAME": DB["dbname"], "USER": DB["user"]}},
    INSTALLED_APPS=[], SECRET_KEY="synthetic-lab-only",
)
django.setup()
from django.db import connection, models
from rest_framework import serializers
from identities import fixture, resolve, uid

TABLES = json.loads(Path("/baseline.json").read_text())["tables"]


def composite_probe(table, spec):
    # Exercise the exact key types/order, without creating application models or live routes.
    keys = spec["primary"]
    fields = {"uuid": (models.UUIDField, serializers.UUIDField, uid(99)),
              "date": (models.DateField, serializers.DateField, date(2030, 3, 1)),
              "int4": (models.IntegerField, serializers.IntegerField, 2)}
    types = {key: fields[spec["columns"][key]["type"]] for key in keys}
    meta = type("Meta", (), {"app_label": "lab", "db_table": "probe_" + table})
    model = type(table.title(), (models.Model,), {
        "__module__": __name__, "Meta": meta, "pk": models.CompositePrimaryKey(*keys),
        **{key: values[0]() for key, values in types.items()},
    })
    serializer = type("Key", (serializers.Serializer,), {
        key: values[1]() for key, values in types.items()
    })
    with connection.schema_editor() as editor:
        editor.create_model(model)
    values = {key: values[2] for key, values in types.items()}
    obj = model.objects.create(**values)
    wire = json.loads(json.dumps(serializer(obj).data))
    parsed = serializer(data=wire)
    parsed.is_valid(raise_exception=True)
    key = tuple(parsed.validated_data[k] for k in keys)
    assert model.objects.get(pk=key).pk == tuple(values.values())
    assert not serializer(data={}).is_valid()
    assert model.objects.filter(pk=key).count() == 1


class Probes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = psycopg.connect(**DB, autocommit=True)
        cls.addClassCleanup(cls.db.close)
        cls.db.execute("CREATE EXTENSION vector")
        cls.db.execute("CREATE EXTENSION btree_gist")
        print("Server", cls.db.info.server_version, "Django", django.get_version(),
              "DRF", rest_framework.VERSION, "psycopg", psycopg.__version__)
        print(cls.db.execute("SELECT extname,extversion FROM pg_extension").fetchall())
        cls.db.execute("""
            CREATE TABLE seat_assignments (
                exam_date date NOT NULL, student_id uuid NOT NULL, venue_id uuid NOT NULL,
                course_id uuid NOT NULL, row_number integer NOT NULL, column_number integer NOT NULL,
                seat_label text,
                CONSTRAINT one_student UNIQUE(exam_date,student_id),
                CONSTRAINT one_seat UNIQUE(exam_date,venue_id,row_number,column_number))
        """)
        marker = "CREATE OR REPLACE FUNCTION public.save_seating("
        source = Path("/saves.sql").read_text(encoding="utf8")
        cls.db.execute(marker + source.split(marker)[1].split("$$;")[0] + "$$;")

    def test_catalog_and_extensions(self):
        self.db.execute("CREATE TEMP TABLE corpus (embedding vector(384))")
        self.db.execute("CREATE INDEX ON corpus USING hnsw (embedding vector_cosine_ops)")
        self.db.execute("CREATE TEMP TABLE slots (room uuid, span tstzrange, EXCLUDE USING gist (room WITH =, span WITH &&))")
        catalog = self.db.execute(Path("catalog.sql").read_text()).fetchone()[0]
        self.assertEqual(len([i for i in catalog["indexes"] if i["table"] == "seat_assignments" and i["unique"]]), 2)

    def test_composites(self):
        probes = [t for t in TABLES if len(TABLES[t]["primary"]) > 1]
        self.assertEqual(len(probes), 4)
        for table in probes:
            with self.subTest(table=table):
                composite_probe(table, TABLES[table])

    def test_synthetic_replay_and_scope(self):
        # Proposed read projection only. No claim about effective legacy RLS.
        self.db.execute("""
            CREATE TEMP TABLE identity_map (
                auth uuid PRIMARY KEY, profile uuid UNIQUE, student uuid UNIQUE,
                teacher uuid UNIQUE, department uuid, role text, state text);
            CREATE TEMP TABLE enrollment_probe (
                student uuid REFERENCES identity_map(student),
                teacher uuid REFERENCES identity_map(teacher),
                course uuid, PRIMARY KEY(student,course));
            CREATE TEMP TABLE schedule_probe (
                course uuid PRIMARY KEY, paper text, exam_date date)
        """)
        for attempt in range(2):
            with self.db.transaction():
                inserted = 0
                for p, student, teacher, state in resolve(**fixture()):
                    self.assertIn(state, {"mapped", "pending", "revoked"})
                    inserted += self.db.execute(
                        "INSERT INTO identity_map VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(auth) DO NOTHING",
                        (p.auth, p.profile, student, teacher, p.department, p.role, state)).rowcount
                self.assertEqual(inserted, 7 if not attempt else 0)
                self.db.execute("INSERT INTO enrollment_probe VALUES (%s,%s,%s) ON CONFLICT DO NOTHING",
                                (uid(101), uid(203), uid(301)))
                self.db.execute("INSERT INTO schedule_probe VALUES (%s,'BTCS-101','2030-03-01') ON CONFLICT DO NOTHING",
                                (uid(301),))
        def schedule(actor):
            return self.db.execute("""
                SELECT s.paper FROM identity_map a
                JOIN enrollment_probe e ON true
                JOIN identity_map owner ON owner.student=e.student
                JOIN schedule_probe s ON s.course=e.course
                WHERE a.auth=%s AND a.state='mapped' AND (
                    a.student=e.student OR a.teacher=e.teacher OR
                    (a.role='department_admin' AND a.department=owner.department) OR a.role='admin')
            """, (uid(actor),)).fetchall()
        for actor in (1, 3, 6):
            self.assertEqual(schedule(actor), [("BTCS-101",)])
        for actor in (2, 4, 5, 7, 99):
            self.assertEqual(schedule(actor), [])

    @staticmethod
    def plan(*entries):
        return json.dumps([dict(student_id=str(uid(student)), course_id=str(uid(30)),
                               venue_id=str(uid(20)), row_number=row, column_number=1,
                               seat_label=str(row)) for student, row in entries])

    def test_swap_replay_and_atomic_rejection(self):
        day = date(2030, 3, 4)
        def publish(*entries):
            self.db.execute("SELECT save_seating(%s,%s)", (day, self.plan(*entries)))
        publish((1, 1), (2, 2))
        publish((1, 2), (2, 1))
        publish((1, 2), (2, 1))
        with self.assertRaises(psycopg.errors.UniqueViolation):
            publish((3, 1), (4, 1))
        rows = self.db.execute("SELECT student_id,row_number FROM seat_assignments WHERE exam_date=%s ORDER BY student_id", (day,))
        self.assertEqual(rows.fetchall(), [(uid(1), 2), (uid(2), 1)])

    def test_independent_full_plans_can_merge(self):
        # Characterization only. Both writers start from an empty date.
        day = date(2030, 3, 5)
        with psycopg.connect(**DB) as first, psycopg.connect(**DB) as second:
            for db, n in [(first, 1), (second, 2)]:
                db.execute("SET LOCAL statement_timeout = '5s'")
                db.execute("SELECT save_seating(%s,%s)", (day, self.plan((n, n))))
        count = self.db.execute("SELECT count(*) FROM seat_assignments WHERE exam_date=%s", (day,)).fetchone()[0]
        self.assertEqual(count, 2, "Review baseline if publishing becomes serialized")

    def race(self, day, other_student, other_row, expected):
        sql = "SELECT save_seating(%s,%s)"
        with psycopg.connect(**DB) as first, psycopg.connect(**DB) as second:
            first.execute(sql, (day, self.plan((1, 1))))
            second.execute("SET LOCAL statement_timeout = '8s'")
            with ThreadPoolExecutor(1) as pool:
                pending = pool.submit(second.execute, sql, (day, self.plan((other_student, other_row))))
                try:
                    deadline = time.monotonic() + 4
                    while time.monotonic() < deadline:
                        if self.db.execute("SELECT %s = ANY(pg_blocking_pids(%s))",
                                           (first.info.backend_pid, second.info.backend_pid)).fetchone()[0]:
                            break
                        time.sleep(0.02)
                    else:
                        self.fail("Second connection did not block on the first writer")
                finally:
                    first.commit()
                with self.assertRaises(psycopg.errors.UniqueViolation) as failure:
                    pending.result(timeout=5)
                self.assertEqual(failure.exception.diag.constraint_name, expected)
                second.rollback()
            self.assertEqual(first.execute("SELECT count(*) FROM seat_assignments WHERE exam_date=%s", (day,)).fetchone()[0], 1)

    def test_same_student_different_seats(self):
        self.race(date(2030, 3, 2), 1, 2, "one_student")

    def test_same_seat_different_students(self):
        self.race(date(2030, 3, 3), 2, 1, "one_seat")


if __name__ == "__main__":
    unittest.main(verbosity=2)
