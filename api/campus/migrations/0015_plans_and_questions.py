import uuid

from django.db import migrations, models
import django.db.models.deletion

PROTECT = django.db.models.deletion.PROTECT


def record():
    return [("id", models.UUIDField(default=uuid.uuid4, primary_key=True, serialize=False)),
            ("created_at", models.DateTimeField(auto_now_add=True, null=True))]


# One statement, run by the worker, which cannot read these tables itself. A reminder's key makes it unique.
REMINDERS = """
CREATE FUNCTION acadex_send_reminders(today date, outbox jsonb) RETURNS SETOF uuid
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO user_notifications (id, user_id, title, message, type, metadata, is_read, created_at)
    SELECT gen_random_uuid(), p.user_id, due.title, due.message, 'info',
           outbox || jsonb_build_object('kind', 'reminder', 'reminder', due.key), false, now()
    FROM (
        SELECT s.profile_id AS person, 'Exam tomorrow' AS title,
               c.course_code || ' · ' || c.course_name
                   || coalesce(' · ' || to_char(d.start_time, 'FMHH12:MI AM'), '') AS message,
               'exam:' || d.course_id || ':' || d.exam_date AS key
        FROM datesheets d JOIN courses c ON c.course_id = d.course_id
            JOIN student_enrollments e ON e.course_id = c.course_id AND e.is_active
            JOIN students s ON s.student_id = e.student_id
        WHERE d.exam_date = today + 1
        UNION
        SELECT t.profile_id, 'Exam duty tomorrow', v.venue_name, 'duty:' || x.id || ':' || x.exam_date
        FROM exam_duties x JOIN teachers t ON t.teacher_id = x.teacher_id JOIN venues v ON v.venue_id = x.venue_id
        WHERE x.exam_date = today + 1
        UNION
        SELECT s.profile_id, 'Assignment due tomorrow', c.course_code || ' · ' || a.title,
               'assignment:' || a.id || ':' || a.due_date
        FROM assignments a JOIN courses c ON c.course_id = a.course_id
            JOIN student_enrollments e ON e.course_id = c.course_id AND e.is_active
            JOIN students s ON s.student_id = e.student_id
        WHERE a.due_date = today + 1 AND a.is_active AND NOT EXISTS (
            SELECT 1 FROM assignment_submissions w WHERE w.assignment_id = a.id AND w.student_id = s.student_id)
        UNION
        SELECT s.profile_id, CASE WHEN l.due_date < today THEN 'Library book late' ELSE 'Library book due tomorrow' END,
               b.title, CASE WHEN l.due_date < today THEN 'late:' ELSE 'book:' END || l.id || ':' || l.due_date
        FROM book_issues l JOIN library_books b ON b.id = l.book_id JOIN students s ON s.student_id = l.student_id
        WHERE l.returned_date IS NULL AND (l.due_date = today + 1 OR l.due_date < today)
    ) due
    JOIN profiles p ON p.id = due.person AND p.is_approved
    JOIN accounts_user u ON u.id = p.user_id AND u.is_active
    WHERE NOT EXISTS (SELECT 1 FROM user_notifications n
                      WHERE n.user_id = p.user_id AND n.metadata ->> 'reminder' = due.key)
    RETURNING user_id
$$;
REVOKE ALL ON FUNCTION acadex_send_reminders(date, jsonb) FROM PUBLIC;
"""

# The same clean-up as migration 0014, but a student's photo also counts as in use.
UPLOADS = """
CREATE OR REPLACE FUNCTION acadex_drop_unused_uploads(maximum integer) RETURNS TABLE (id uuid, stored boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    DELETE FROM campus_upload WHERE campus_upload.id IN (
        SELECT u.id FROM campus_upload u WHERE u.created < now() - interval '7 days'
            AND NOT EXISTS (SELECT 1 FROM resources r
                            WHERE rtrim(r.file_url, '/') = '/api/v1/portal/file/' || u.id)
            AND NOT EXISTS (SELECT 1 FROM assignments a
                            WHERE rtrim(a.file_url, '/') = '/api/v1/portal/file/' || u.id)
            AND NOT EXISTS (SELECT 1 FROM assignment_submissions s
                            WHERE rtrim(s.file_url, '/') = '/api/v1/portal/file/' || u.id)
            AND NOT EXISTS (SELECT 1 FROM students p
                            WHERE rtrim(p.photo_url, '/') = '/api/v1/portal/file/' || u.id)
        LIMIT maximum FOR UPDATE SKIP LOCKED)
    RETURNING campus_upload.id, campus_upload.content IS NULL
$$;
"""


class Migration(migrations.Migration):
    dependencies = [("campus", "0014_keeping_times"), ("accounts", "0008_photo_and_mail_choice"),
                    ("examinations", "0005_exam_times")]
    operations = [
        migrations.CreateModel("ExamDuty", [
            *record(),
            ("exam_date", models.DateField()),
            ("teacher", models.ForeignKey(on_delete=PROTECT, to="accounts.teacher")),
            ("venue", models.ForeignKey(on_delete=PROTECT, to="examinations.venue")),
        ], options={"db_table": "exam_duties", "unique_together": {("exam_date", "teacher")}}),
        migrations.CreateModel("ClassSlot", [
            *record(),
            ("weekday", models.PositiveSmallIntegerField()),
            ("start_time", models.TimeField()),
            ("end_time", models.TimeField()),
            ("room", models.CharField(max_length=80)),
            ("course", models.ForeignKey(on_delete=PROTECT, to="examinations.course")),
        ], options={"db_table": "class_slots"}),
        migrations.CreateModel("MarkQuery", [
            *record(),
            ("reason", models.TextField()),
            ("reply", models.TextField(null=True)),
            ("answered_at", models.DateTimeField(null=True)),
            ("answered_by", models.ForeignKey(null=True, on_delete=PROTECT, to="accounts.profile")),
            ("course", models.ForeignKey(on_delete=PROTECT, to="examinations.course")),
            ("student", models.ForeignKey(on_delete=PROTECT, to="accounts.student")),
        ], options={"db_table": "mark_queries"}),
        migrations.AddConstraint("markquery", models.UniqueConstraint(
            condition=models.Q(answered_at=None), fields=("student", "course"), name="one_open_mark_query")),
        migrations.RunSQL(REMINDERS, "DROP FUNCTION acadex_send_reminders(date, jsonb)"),
        migrations.RunSQL(UPLOADS, migrations.RunSQL.noop),
    ]
