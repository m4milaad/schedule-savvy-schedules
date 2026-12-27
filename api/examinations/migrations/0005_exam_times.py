from django.db import migrations, models

# Saved exams had no time. The date sheet page showed these hours for every exam, so keep them.
FILL = """
UPDATE datesheets SET
    start_time = CASE WHEN extract(isodow FROM exam_date) = 5 THEN time '11:00' ELSE time '12:00' END,
    end_time = CASE WHEN extract(isodow FROM exam_date) = 5 THEN time '13:30' ELSE time '14:30' END
"""


class Migration(migrations.Migration):
    dependencies = [("examinations", "0004_examteacher_created_at_examteacher_updated_at_and_more")]
    operations = [
        migrations.AddField("datesheet", "start_time", models.TimeField(null=True)),
        migrations.AddField("datesheet", "end_time", models.TimeField(null=True)),
        migrations.RunSQL(FILL, migrations.RunSQL.noop),
    ]
