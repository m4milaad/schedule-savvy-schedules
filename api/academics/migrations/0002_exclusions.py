from django.db import migrations


def install(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")
        schema_editor.execute("""
            ALTER TABLE academics_exam
            ADD CONSTRAINT room_overlap EXCLUDE USING gist
                (room WITH =, tstzrange(start, "end", '[)') WITH &&),
            ADD CONSTRAINT cohort_overlap EXCLUDE USING gist
                (department_id WITH =, semester WITH =, tstzrange(start, "end", '[)') WITH &&)
        """)


def uninstall(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("""
            ALTER TABLE academics_exam DROP CONSTRAINT room_overlap, DROP CONSTRAINT cohort_overlap
        """)


class Migration(migrations.Migration):
    dependencies = [("academics", "0001_initial")]
    operations = [migrations.RunPython(install, uninstall)]
