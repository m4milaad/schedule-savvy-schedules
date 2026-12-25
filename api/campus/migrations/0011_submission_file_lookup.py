from django.contrib.postgres.indexes import HashIndex
from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("campus", "0010_object_storage")]
    operations = [
        AddIndexConcurrently(
            model_name="submission",
            index=HashIndex(fields=["file_url"], name="submission_file_lookup"),
        ),
    ]
