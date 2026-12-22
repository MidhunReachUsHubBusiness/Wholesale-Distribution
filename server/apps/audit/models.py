from django.conf import settings
from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class PlatformAuditLog(TimeStampedModel):
    """Immutable append-only SaaS platform & governance audit trail."""

    class Status(models.TextChoices):
        SUCCESS = 'success', 'Success'
        WARNING = 'warning', 'Warning'

    event_type = models.CharField(max_length=120, db_index=True)
    actor_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='platform_audit_logs',
    )
    actor_email = models.EmailField(max_length=255, blank=True, default='')
    actor_name = models.CharField(max_length=180, blank=True, default='')
    target_tenant_id = models.UUIDField(null=True, blank=True, db_index=True)
    target_tenant_name = models.CharField(max_length=200, blank=True, default='')
    summary = models.TextField()
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.SUCCESS,
        db_index=True,
    )
    metadata = models.JSONField(default=dict, blank=True)
    occurred_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'audit_platform_log'
        ordering = ('-occurred_at',)

    def __str__(self) -> str:
        return f'{self.event_type} ({self.status})'
