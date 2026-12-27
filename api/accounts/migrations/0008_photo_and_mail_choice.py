from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0007_profile_actor")]
    operations = [
        migrations.AddField("profile", "email_updates", models.BooleanField(default=True)),
        migrations.AddField("student", "photo_url", models.TextField(null=True)),
    ]
