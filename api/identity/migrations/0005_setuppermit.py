from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("identity", "0004_pending_alert_order")]
    operations = [
        migrations.CreateModel("SetupPermit", [
            ("user", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True,
                                          serialize=False, to=settings.AUTH_USER_MODEL)),
            ("digest", models.CharField(max_length=64)),
            ("expires", models.DateTimeField()),
            ("issuer", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="+",
                                         to=settings.AUTH_USER_MODEL)),
        ]),
    ]
