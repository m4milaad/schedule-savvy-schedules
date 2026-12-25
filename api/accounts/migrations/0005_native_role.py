from django.db import migrations
from accounts.models import RoleField


class Migration(migrations.Migration):
    dependencies = [("accounts", "0004_school_department_created_at_department_updated_at_and_more")]
    operations = [
        migrations.RunSQL(
            "CREATE TYPE app_role AS ENUM ('student', 'teacher', 'department_admin', 'admin')",
            "DROP TYPE app_role",
        ),
        migrations.SeparateDatabaseAndState(
            database_operations=[migrations.RunSQL(
                "ALTER TABLE user_roles ALTER COLUMN role TYPE app_role USING role::text::app_role",
                "ALTER TABLE user_roles ALTER COLUMN role TYPE varchar USING role::text",
            )],
            state_operations=[migrations.AlterField(
                model_name="grant", name="role",
                field=RoleField(choices=[("student","Student"), ("teacher","Teacher"),
                                        ("department_admin","Department Admin"), ("admin","Admin")]),
            )],
        ),
    ]
