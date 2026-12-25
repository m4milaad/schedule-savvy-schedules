from django.db import migrations

# Students cannot read award rolls or unpublished marks. This returns only yes or no.
LOCK = """
CREATE FUNCTION acadex_enrolment_locked(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM award_rolls
                   WHERE course_id = target AND status IN ('submitted', 'approved'))
        OR EXISTS (SELECT 1 FROM datesheets d WHERE d.course_id = target AND NOT EXISTS (
            SELECT 1 FROM award_rolls r WHERE r.course_id = target AND r.status = 'published'
                AND r.released_at::date >= d.exam_date))
$$;
REVOKE ALL ON FUNCTION acadex_enrolment_locked(uuid) FROM PUBLIC;
"""


class Migration(migrations.Migration):
    dependencies = [("campus", "0012_recent_notifications")]
    operations = [migrations.RunSQL(LOCK, "DROP FUNCTION acadex_enrolment_locked(uuid)")]
