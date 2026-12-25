from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations, models


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("identity", "0003_login_cooldown")]
    operations = [
        AddIndexConcurrently(
            model_name="securityevent",
            index=models.Index(fields=["created"], condition=models.Q(alert_pending=True), name="security_pending_order"),
        ),
    ]
