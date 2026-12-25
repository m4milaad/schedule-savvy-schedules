from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("campus","0009_notification_pending_mail")]
    operations = [
        migrations.AlterField(model_name="upload", name="content", field=models.BinaryField(null=True)),
    ]
