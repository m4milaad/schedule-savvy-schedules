"""Existing installations must preserve the attachment key alongside their recovery material."""
from django.db import migrations


def encrypt_existing(apps, schema_editor):
    from campus.file_crypto import seal
    rows = apps.get_model("campus", "Upload").objects.using(schema_editor.connection.alias)
    for upload in rows.select_for_update().iterator(chunk_size=1):
        upload.content = seal(upload, bytes(upload.content))
        upload.save(update_fields=["content"])


class Migration(migrations.Migration):
    dependencies = [("campus", "0004_announcement_ragdocument")]
    operations = [migrations.RunPython(encrypt_existing)]
