from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations, models


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("campus", "0011_submission_file_lookup")]
    operations = [
        AddIndexConcurrently(
            model_name="notification",
            index=models.Index(fields=["user_id", "-created_at", "id"], name="notification_recent"),
        ),
    ]
