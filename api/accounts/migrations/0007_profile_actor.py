from django.db import migrations


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("accounts", "0006_hod_award_rolls")]
    operations = [
        migrations.RunSQL(
            "CREATE INDEX CONCURRENTLY IF NOT EXISTS profile_actor_approved "
            "ON profiles ((user_id::text)) WHERE is_approved",
            "DROP INDEX CONCURRENTLY IF EXISTS profile_actor_approved",
        )
    ]
