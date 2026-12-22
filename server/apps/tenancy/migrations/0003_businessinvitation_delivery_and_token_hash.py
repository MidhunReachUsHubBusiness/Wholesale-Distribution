# Generated manually for additive invitation delivery & token hashing fields

import hashlib
import secrets

from django.db import migrations, models


def backfill_invitation_token_hashes(apps, schema_editor):
    BusinessInvitation = apps.get_model('tenancy', 'BusinessInvitation')
    for inv in BusinessInvitation.objects.all().iterator():
        raw = str(inv.invite_code or '').strip()
        if not raw or '****' in raw:
            raw = f'INV-{secrets.token_urlsafe(24)}'
        inv.token_hash = hashlib.sha256(raw.encode('utf-8')).hexdigest()
        suffix = raw[-4:] if len(raw) >= 4 else raw
        inv.invite_code = f'INV-****{suffix}'
        inv.save(update_fields=['token_hash', 'invite_code'])


class Migration(migrations.Migration):

    dependencies = [
        ('tenancy', '0002_tenantnotificationpreference'),
    ]

    operations = [
        migrations.AddField(
            model_name='businessinvitation',
            name='delivery_attempts',
            field=models.PositiveSmallIntegerField(default=0),
        ),
        migrations.AddField(
            model_name='businessinvitation',
            name='delivery_error',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.AddField(
            model_name='businessinvitation',
            name='delivery_status',
            field=models.CharField(
                choices=[
                    ('pending', 'Pending'),
                    ('sent', 'Email Sent'),
                    ('dev_fallback', 'Dev Mode (Not Sent)'),
                    ('failed', 'Delivery Failed'),
                ],
                db_index=True,
                default='pending',
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name='businessinvitation',
            name='last_sent_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='businessinvitation',
            name='token_hash',
            field=models.CharField(max_length=64, null=True),
        ),
        migrations.AlterField(
            model_name='businessinvitation',
            name='invite_code',
            field=models.CharField(default='', max_length=64),
        ),
        migrations.RunPython(backfill_invitation_token_hashes, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='businessinvitation',
            name='token_hash',
            field=models.CharField(db_index=True, max_length=64, unique=True),
        ),
    ]
