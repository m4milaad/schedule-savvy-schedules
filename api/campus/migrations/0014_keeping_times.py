from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations, models
import django.utils.timezone

# The worker may run these two functions. It cannot delete anything newer than the times written here.
FUNCTIONS = """
CREATE FUNCTION acadex_expire_records() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    DELETE FROM user_notifications WHERE created_at < now() - interval '1 year';
    DELETE FROM identity_securityevent WHERE created < now() - interval '1 year' AND NOT alert_pending;
    DELETE FROM identity_mailintent WHERE created < now() - interval '30 days';
    DELETE FROM audit_logs WHERE created_at < now() - interval '3 years';
    DELETE FROM django_session WHERE expire_date < now();
$$;
REVOKE ALL ON FUNCTION acadex_expire_records() FROM PUBLIC;
CREATE FUNCTION acadex_drop_unused_uploads(maximum integer) RETURNS TABLE (id uuid, stored boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    DELETE FROM campus_upload WHERE campus_upload.id IN (
        SELECT u.id FROM campus_upload u WHERE u.created < now() - interval '7 days'
            AND NOT EXISTS (SELECT 1 FROM resources r
                            WHERE rtrim(r.file_url, '/') = '/api/v1/portal/file/' || u.id)
            AND NOT EXISTS (SELECT 1 FROM assignments a
                            WHERE rtrim(a.file_url, '/') = '/api/v1/portal/file/' || u.id)
            AND NOT EXISTS (SELECT 1 FROM assignment_submissions s
                            WHERE rtrim(s.file_url, '/') = '/api/v1/portal/file/' || u.id)
        LIMIT maximum FOR UPDATE SKIP LOCKED)
    RETURNING campus_upload.id, campus_upload.content IS NULL
$$;
REVOKE ALL ON FUNCTION acadex_drop_unused_uploads(integer) FROM PUBLIC;
"""


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("campus", "0013_enrolment_lock"), ("identity", "0004_pending_alert_order"),
                    ("sessions", "0001_initial")]
    operations = [
        migrations.AddField("upload", "size", models.BigIntegerField(default=0)),
        migrations.AddField("upload", "created", models.DateTimeField(auto_now_add=True,
                            default=django.utils.timezone.now), preserve_default=False),
        migrations.RunSQL("UPDATE campus_upload SET size = octet_length(content) WHERE content IS NOT NULL",
                          migrations.RunSQL.noop),
        AddIndexConcurrently("notification", models.Index(
            fields=["created_at"], condition=models.Q(metadata__push="pending"), name="notification_pending_push")),
        migrations.RunSQL(FUNCTIONS, "DROP FUNCTION acadex_expire_records(); "
                                     "DROP FUNCTION acadex_drop_unused_uploads(integer)"),
    ]
