from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class SubscriptionPlan(TimeStampedModel):
    """Platform subscription tier definitions synced to Tenant subscriptions."""

    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=40, unique=True)
    monthly_price_label = models.CharField(max_length=40)
    max_employees = models.CharField(max_length=40)
    max_branches = models.CharField(max_length=40)
    max_employees_limit = models.PositiveIntegerField(default=10)
    max_branches_limit = models.PositiveIntegerField(default=1)
    enabled_features = models.JSONField(default=list, blank=True)
    highlights = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    is_mock_billing = models.BooleanField(default=True)

    class Meta:
        db_table = 'subscriptions_plan'
        ordering = ('max_employees_limit', 'name')

    def __str__(self) -> str:
        return f'{self.name} ({self.monthly_price_label})'


class TenantSubscription(TimeStampedModel):
    """Subscription entitlement binding between a Tenant workspace and a SubscriptionPlan."""

    class BillingStatus(models.TextChoices):
        ACTIVE_MOCK = 'active_mock', 'Active (Mock)'
        TRIAL_MOCK = 'trial_mock', 'Trial (Mock)'
        PAST_DUE_MOCK = 'past_due_mock', 'Past Due (Mock)'
        SUSPENDED = 'suspended', 'Suspended'

    class BillingCycle(models.TextChoices):
        MONTHLY = 'monthly', 'Monthly'
        ANNUAL = 'annual', 'Annual'

    tenant = models.OneToOneField(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='subscription',
    )
    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.PROTECT,
        related_name='tenant_subscriptions',
    )
    billing_status = models.CharField(
        max_length=24,
        choices=BillingStatus.choices,
        default=BillingStatus.ACTIVE_MOCK,
        db_index=True,
    )
    billing_cycle = models.CharField(
        max_length=16,
        choices=BillingCycle.choices,
        default=BillingCycle.MONTHLY,
    )
    seat_limit = models.PositiveIntegerField(default=10)
    branch_limit = models.PositiveIntegerField(default=1)
    renewal_date = models.DateField(default=timezone.localdate)
    is_mock_billing = models.BooleanField(default=True)

    class Meta:
        db_table = 'subscriptions_tenant_subscription'
        ordering = ('-created_at',)

    def __str__(self) -> str:
        return f'{self.tenant.name} -> {self.plan.name} ({self.billing_status})'


class PlatformIntegration(TimeStampedModel):
    """External integration status & non-secret configuration metadata."""

    class Category(models.TextChoices):
        MESSAGING = 'messaging', 'Messaging'
        BILLING = 'billing', 'Billing'
        ERP_SYNC = 'erp_sync', 'ERP Sync'

    class Status(models.TextChoices):
        MOCK_ACTIVE = 'mock_active', 'Mock Active'
        NOT_CONNECTED = 'not_connected', 'Not Connected'
        MAINTENANCE = 'maintenance', 'Maintenance'

    key = models.CharField(max_length=64, unique=True)
    name = models.CharField(max_length=140)
    category = models.CharField(max_length=24, choices=Category.choices)
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.MOCK_ACTIVE,
        db_index=True,
    )
    is_mock_integration = models.BooleanField(default=True)
    description = models.TextField(blank=True, default='')
    last_checked_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'subscriptions_platform_integration'
        ordering = ('key',)

    def __str__(self) -> str:
        return f'{self.name} ({self.status})'
