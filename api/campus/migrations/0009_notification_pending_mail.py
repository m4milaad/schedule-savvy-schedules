from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations, models


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("campus", "0008_teacher_roll_scope")]
    operations = [
        AddIndexConcurrently(
            model_name="notification",
            index=models.Index(
                fields=["created_at"], condition=models.Q(metadata__local_mail="pending"),
                name="notification_pending_mail",
            ),
        ),
    ]
