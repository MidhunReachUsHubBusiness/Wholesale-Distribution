from django.conf import settings
from django.db import models

from shared.utilities.models import TimeStampedModel


class Notification(TimeStampedModel):
    """In-app notification scoped to a tenant workspace and optional target roles/users."""

    class Category(models.TextChoices):
        SYSTEM = 'system', 'System'
        EMPLOYEE = 'employee', 'Employee'
        ROLE = 'role', 'Role'
        BUSINESS = 'business', 'Business'
        LOGISTICS = 'logistics', 'Logistics'
        ORDER = 'order', 'Order'
        PAYMENT = 'payment', 'Payment'
        AUTOMATION = 'automation', 'Automation'

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='notifications',
    )
    target_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='targeted_notifications',
    )
    title = models.CharField(max_length=200)
    description = models.TextField()
    category = models.CharField(
        max_length=24,
        choices=Category.choices,
        default=Category.SYSTEM,
        db_index=True,
    )
    read = models.BooleanField(default=False, db_index=True)
    action_url = models.CharField(max_length=300, blank=True, default='')
    target_role_names = models.JSONField(default=list, blank=True)
    source_event_type = models.CharField(max_length=100, blank=True, default='', db_index=True)
    source_event_id = models.CharField(max_length=100, blank=True, default='', db_index=True)

    class Meta:
        db_table = 'notifications_notification'
        ordering = ('-created_at',)
        indexes = [
            models.Index(fields=['tenant', 'read', '-created_at'], name='idx_notif_tenant_read'),
        ]

    def __str__(self) -> str:
        return f'{self.tenant_id}: {self.title}'
