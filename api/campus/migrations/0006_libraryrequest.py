import django.db.models.deletion
import uuid
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0005_native_role'),
        ('campus', '0005_encrypt_attachments'),
    ]

    operations = [
        migrations.CreateModel(
            name='LibraryRequest',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, primary_key=True, serialize=False)),
                ('created_at', models.DateTimeField(auto_now_add=True, null=True)),
                ('operation', models.CharField(max_length=12)),
                ('decision', models.CharField(default='pending', max_length=12)),
                ('decided_at', models.DateTimeField(null=True)),
                ('book', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='campus.book')),
                ('loan', models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, to='campus.loan')),
                ('reviewer', models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, to='accounts.profile')),
                ('student', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='accounts.student')),
            ],
            options={
                'constraints': [models.UniqueConstraint(condition=models.Q(('decision', 'pending')), fields=('student', 'book'), name='one_pending_library_request')],
            },
        ),
    ]
