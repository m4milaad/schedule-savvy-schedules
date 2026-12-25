from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("identity", "0002_security")]
    operations = [
        migrations.AddField(model_name="attemptwindow", name="blocked_until",
                            field=models.DateTimeField(null=True)),
    ]
