from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("campus", "0002_audit_holiday_notification_assignment_file_url_and_more")]
    operations = [
        migrations.AlterField(
            model_name="leave", name="reviewed_by",
            field=models.ForeignKey(db_column="reviewed_by", null=True, on_delete=django.db.models.deletion.PROTECT,
                                    related_name="decisions", to="accounts.profile"),
        ),
        migrations.RenameField(model_name="notice", old_name="target_dept_id", new_name="target_dept"),
        migrations.AlterField(
            model_name="notice", name="target_dept",
            field=models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, to="accounts.department"),
        ),
    ]
