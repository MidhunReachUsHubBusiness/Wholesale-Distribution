"""
Multi-tenant core models: Tenant, Branch, BusinessMembership, and BusinessInvitation.
"""

import secrets

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone

from apps.accounts.models import hash_secret_token
from shared.utilities.models import TimeStampedModel


class Tenant(TimeStampedModel):
    """Independent wholesale & distribution organization workspace."""

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        PENDING_SETUP = 'pending_setup', 'Pending Setup'
        SUSPENDED = 'suspended', 'Suspended'

    class TaxRegime(models.TextChoices):
        REGULAR_GST = 'Regular GST', 'Regular GST'
        COMPOSITION = 'Composition Scheme', 'Composition Scheme'
        UNREGISTERED = 'Unregistered', 'Unregistered'
        VAT_INTERNATIONAL = 'VAT / International', 'VAT / International'

    class PlanTier(models.TextChoices):
        STARTER = 'Starter', 'Starter'
        GROWTH = 'Growth', 'Growth'
        ENTERPRISE = 'Enterprise', 'Enterprise'

    name = models.CharField(max_length=200)
    legal_name = models.CharField(max_length=220, blank=True, default='')
    slug = models.SlugField(max_length=160, unique=True)
    logo_file_id = models.UUIDField(null=True, blank=True)
    logo_url = models.CharField(max_length=1000, blank=True, default='')

    business_type = models.CharField(max_length=120, default='Wholesale Distributor')
    category = models.CharField(max_length=120, default='FMCG & Consumer Goods')
    description = models.TextField(blank=True, default='')

    email = models.EmailField(max_length=255)
    phone = models.CharField(max_length=40)
    website = models.CharField(max_length=300, blank=True, default='')
    contact_person = models.CharField(max_length=150)

    # Address fields (named without underscore before digits for exact camelCase parity)
    address_line1 = models.CharField(max_length=255)
    address_line2 = models.CharField(max_length=255, blank=True, default='')
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=100)
    country = models.CharField(max_length=100, default='India')
    postal_code = models.CharField(max_length=32)

    # Tax & Registration
    tax_registration_type = models.CharField(
        max_length=40,
        choices=TaxRegime.choices,
        default=TaxRegime.REGULAR_GST,
    )
    gstin = models.CharField(max_length=32, blank=True, default='')
    pan = models.CharField(max_length=20, blank=True, default='')
    registration_number = models.CharField(max_length=80, blank=True, default='')

    # Preferences
    currency = models.CharField(max_length=10, default='INR')
    timezone = models.CharField(max_length=64, default='Asia/Kolkata')
    financial_year_start = models.CharField(max_length=24, default='April')
    date_format = models.CharField(max_length=20, default='DD/MM/YYYY')
    time_format = models.CharField(max_length=10, default='12h')

    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    plan_name = models.CharField(
        max_length=24,
        choices=PlanTier.choices,
        default=PlanTier.STARTER,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='created_tenants',
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='owned_tenants',
    )

    class Meta:
        db_table = 'tenancy_tenant'
        ordering = ('-created_at',)

    def __str__(self) -> str:
        return f'{self.name} ({self.status})'


class Branch(TimeStampedModel):
    """Business branch / hub operating under a single Tenant."""

    class BranchType(models.TextChoices):
        HEAD_OFFICE = 'Head Office', 'Head Office'
        REGIONAL_HUB = 'Regional Hub', 'Regional Hub'
        DISTRIBUTION = 'Distribution Branch', 'Distribution Branch'
        SALES_OFFICE = 'Sales Office', 'Sales Office'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='branches',
    )
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=32)
    type = models.CharField(
        max_length=40,
        choices=BranchType.choices,
        default=BranchType.HEAD_OFFICE,
    )
    email = models.EmailField(max_length=255, blank=True, default='')
    phone = models.CharField(max_length=40, blank=True, default='')
    manager_name = models.CharField(max_length=150, blank=True, default='')
    address_line1 = models.CharField(max_length=255)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=100)
    country = models.CharField(max_length=100, default='India')
    postal_code = models.CharField(max_length=32)
    is_primary = models.BooleanField(default=False)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )

    class Meta:
        db_table = 'tenancy_branch'
        ordering = ('-is_primary', 'name')
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'code'],
                name='uq_tenancy_branch_tenant_code',
            ),
            models.UniqueConstraint(
                fields=['tenant'],
                condition=models.Q(is_primary=True),
                name='uq_tenancy_single_primary_branch_per_tenant',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.tenant.name} - {self.name} ({self.code})'


class BusinessInvitation(TimeStampedModel):
    """Email-targeted invitation granting workspace membership on acceptance."""

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        ACCEPTED = 'accepted', 'Accepted'
        REJECTED = 'rejected', 'Rejected'
        EXPIRED = 'expired', 'Expired'
        REVOKED = 'revoked', 'Revoked'

    class DeliveryStatus(models.TextChoices):
        PENDING = 'pending', 'Pending'
        SENT = 'sent', 'Email Sent'
        DEV_FALLBACK = 'dev_fallback', 'Dev Mode (Not Sent)'
        FAILED = 'failed', 'Delivery Failed'

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='invitations',
    )
    invitee_name = models.CharField(max_length=150)
    invitee_email = models.EmailField(max_length=255, db_index=True)
    invitee_phone = models.CharField(max_length=40, blank=True, default='')
    department = models.CharField(max_length=100, default='Operations')
    role = models.ForeignKey(
        'rbac.Role',
        on_delete=models.PROTECT,
        related_name='invitations',
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='sent_business_invitations',
    )
    message = models.TextField(blank=True, default='')
    # Stores a non-secret masked preview (e.g. INV-****A9F2); raw token is hashed in `token_hash`.
    invite_code = models.CharField(max_length=64, default='')
    token_hash = models.CharField(max_length=64, unique=True, db_index=True)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    delivery_status = models.CharField(
        max_length=20,
        choices=DeliveryStatus.choices,
        default=DeliveryStatus.PENDING,
        db_index=True,
    )
    delivery_error = models.CharField(max_length=255, blank=True, default='')
    last_sent_at = models.DateTimeField(null=True, blank=True)
    delivery_attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    accepted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='accepted_business_invitations',
    )

    class Meta:
        db_table = 'tenancy_business_invitation'
        ordering = ('-created_at',)

    @staticmethod
    def mask_token(raw_token: str) -> str:
        clean = str(raw_token or '').strip()
        suffix = clean[-4:] if len(clean) >= 4 else clean
        return f'INV-****{suffix}'

    @classmethod
    def build_token_pair(cls) -> tuple[str, str, str]:
        raw_token = f'INV-{secrets.token_urlsafe(24)}'
        return raw_token, hash_secret_token(raw_token), cls.mask_token(raw_token)

    @classmethod
    def find_by_raw_token(
        cls,
        raw_code: str,
        *,
        for_update: bool = False,
    ) -> 'BusinessInvitation | None':
        clean = str(raw_code or '').strip()
        if not clean or '****' in clean:
            return None
        qs = cls.objects.select_for_update() if for_update else cls.objects
        qs = qs.select_related('tenant', 'role', 'invited_by')
        invite = qs.filter(token_hash=hash_secret_token(clean)).first()
        if invite is None and clean != clean.upper():
            invite = qs.filter(token_hash=hash_secret_token(clean.upper())).first()
        return invite

    def save(self, *args, **kwargs):
        if not self.token_hash:
            candidate = str(self.invite_code or '').strip()
            if candidate and '****' not in candidate:
                raw_token = candidate
                self.token_hash = hash_secret_token(raw_token)
                self.invite_code = self.mask_token(raw_token)
            else:
                raw_token, token_hash, masked = self.build_token_pair()
                self.token_hash = token_hash
                self.invite_code = masked
            self._raw_invite_code = raw_token
        if not self.expires_at:
            expiry_days = int(getattr(settings, 'INVITATION_EXPIRY_DAYS', 7))
            self.expires_at = timezone.now() + timezone.timedelta(days=expiry_days)
        super().save(*args, **kwargs)

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    def clean(self) -> None:
        if self.role_id and self.role.tenant_id != self.tenant_id:
            raise ValidationError('Invitation role must belong to the target tenant.')


class BusinessMembership(TimeStampedModel):
    """Associates a User with a Business Tenant, assigned RBAC Role, and Employee profile."""

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='memberships',
    )
    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='memberships',
    )
    role = models.ForeignKey(
        'rbac.Role',
        on_delete=models.PROTECT,
        related_name='memberships',
    )
    branch = models.ForeignKey(
        Branch,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='memberships',
    )
    invitation = models.ForeignKey(
        BusinessInvitation,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='memberships',
    )
    department = models.CharField(max_length=100, default='Operations')
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    is_owner = models.BooleanField(default=False)
    joined_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'tenancy_business_membership'
        ordering = ('-is_owner', 'joined_at')
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'tenant'],
                name='uq_tenancy_membership_user_tenant',
            ),
        ]

    def clean(self) -> None:
        if self.role_id and self.role.tenant_id != self.tenant_id:
            raise ValidationError('Assigned role must belong to the same tenant.')
        if self.branch_id and self.branch.tenant_id != self.tenant_id:
            raise ValidationError('Assigned branch must belong to the same tenant.')

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f'{self.user.email} @ {self.tenant.name} ({self.role.name})'


class TenantNotificationPreference(TimeStampedModel):
    """Per-tenant notification routing & channel preferences."""

    tenant = models.OneToOneField(
        Tenant,
        on_delete=models.CASCADE,
        related_name='notification_preferences',
    )
    email_notifications = models.BooleanField(default=True)
    in_app_notifications = models.BooleanField(default=True)
    order_notifications = models.BooleanField(default=True)
    payment_notifications = models.BooleanField(default=True)
    employee_notifications = models.BooleanField(default=True)
    system_notifications = models.BooleanField(default=True)

    class Meta:
        db_table = 'tenancy_notification_preference'

    def __str__(self) -> str:
        return f'NotificationPreferences({self.tenant.name})'
