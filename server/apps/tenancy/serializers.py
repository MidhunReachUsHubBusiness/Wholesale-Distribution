import re

from rest_framework import serializers

from apps.rbac.services import get_role_permission_codes

from .models import (
    Branch,
    BusinessInvitation,
    BusinessMembership,
    Tenant,
    TenantNotificationPreference,
)

_GSTIN_RE = re.compile(r'^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
_PAN_RE = re.compile(r'^[A-Z]{5}\d{4}[A-Z]$')
_PHONE_RE = re.compile(r'^[0-9+\-\s()]{7,32}$')

DATE_FORMAT_CHOICES = (
    ('DD/MM/YYYY', 'DD/MM/YYYY'),
    ('MM/DD/YYYY', 'MM/DD/YYYY'),
    ('YYYY-MM-DD', 'YYYY-MM-DD'),
    ('DD MMM YYYY', 'DD MMM YYYY'),
)
TIME_FORMAT_CHOICES = (('12h', '12h'), ('24h', '24h'))


def _validate_logo_value(value: str) -> str:
    clean = str(value or '').strip()
    if not clean:
        return ''
    if clean.lower().startswith('data:'):
        raise serializers.ValidationError(
            'Base64 data URLs are prohibited in logoUrl; upload via Supabase Storage instead.'
        )
    if not (clean.startswith('https://') or clean.startswith('http://') or clean.startswith('tenants/')):
        raise serializers.ValidationError(
            'logoUrl must be an HTTP(S) URL or a verified tenant storage path.'
        )
    return clean


def _validate_website_value(value: str) -> str:
    clean = str(value or '').strip()
    if not clean:
        return ''
    if not (clean.startswith('https://') or clean.startswith('http://')):
        raise serializers.ValidationError('Website must start with http:// or https://.')
    return clean


class UserBusinessMembershipSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(source='tenant.id', read_only=True)
    tenant_name = serializers.CharField(source='tenant.name', read_only=True)
    tenant_logo_url = serializers.CharField(source='tenant.logo_url', read_only=True)
    tenant_category = serializers.CharField(source='tenant.category', read_only=True)
    tenant_status = serializers.CharField(source='tenant.status', read_only=True)
    role_id = serializers.UUIDField(source='role.id', read_only=True)
    role_name = serializers.CharField(source='role.name', read_only=True)
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = BusinessMembership
        fields = (
            'tenant_id',
            'tenant_name',
            'tenant_logo_url',
            'tenant_category',
            'tenant_status',
            'role_id',
            'role_name',
            'permissions',
            'is_owner',
            'joined_at',
        )

    def get_permissions(self, obj: BusinessMembership) -> list[str]:
        prefetched = getattr(obj.role, '_prefetched_objects_cache', {})
        if 'role_permissions' in prefetched:
            return sorted(rp.permission.code for rp in obj.role.role_permissions.all())
        return get_role_permission_codes(obj.role)


class TenantAddressSerializer(serializers.Serializer):
    address_line1 = serializers.CharField()
    address_line2 = serializers.CharField(required=False, allow_blank=True)
    city = serializers.CharField()
    state = serializers.CharField()
    country = serializers.CharField()
    postal_code = serializers.CharField()


class TenantRegistrationSerializer(serializers.Serializer):
    gstin = serializers.CharField(required=False, allow_blank=True)
    pan = serializers.CharField(required=False, allow_blank=True)
    registration_number = serializers.CharField(required=False, allow_blank=True)
    tax_registration_type = serializers.ChoiceField(choices=Tenant.TaxRegime.choices)


class TenantPreferencesSerializer(serializers.Serializer):
    currency = serializers.CharField()
    timezone = serializers.CharField()
    financial_year_start = serializers.CharField()
    date_format = serializers.ChoiceField(choices=DATE_FORMAT_CHOICES)
    time_format = serializers.ChoiceField(choices=TIME_FORMAT_CHOICES)


class TenantSerializer(serializers.ModelSerializer):
    address = serializers.SerializerMethodField()
    registration = serializers.SerializerMethodField()
    preferences = serializers.SerializerMethodField()
    employee_count = serializers.SerializerMethodField()
    branch_count = serializers.SerializerMethodField()

    class Meta:
        model = Tenant
        fields = (
            'id',
            'name',
            'legal_name',
            'slug',
            'logo_url',
            'business_type',
            'category',
            'description',
            'email',
            'phone',
            'website',
            'contact_person',
            'status',
            'address',
            'registration',
            'preferences',
            'owner_id',
            'plan_name',
            'employee_count',
            'branch_count',
            'created_at',
        )

    def get_address(self, obj: Tenant) -> dict:
        return {
            'address_line1': obj.address_line1,
            'address_line2': obj.address_line2,
            'city': obj.city,
            'state': obj.state,
            'country': obj.country,
            'postal_code': obj.postal_code,
        }

    def get_registration(self, obj: Tenant) -> dict:
        return {
            'gstin': obj.gstin,
            'pan': obj.pan,
            'registration_number': obj.registration_number,
            'tax_registration_type': obj.tax_registration_type,
        }

    def get_preferences(self, obj: Tenant) -> dict:
        return {
            'currency': obj.currency,
            'timezone': obj.timezone,
            'financial_year_start': obj.financial_year_start,
            'date_format': obj.date_format,
            'time_format': obj.time_format,
        }

    def get_employee_count(self, obj: Tenant) -> int:
        return obj.memberships.filter(status=BusinessMembership.Status.ACTIVE).count()

    def get_branch_count(self, obj: Tenant) -> int:
        return obj.branches.count()


class CreateTenantSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    legal_name = serializers.CharField(max_length=220, required=False, allow_blank=True)
    business_type = serializers.CharField(max_length=120, default='Wholesale Distributor')
    category = serializers.CharField(max_length=120, default='FMCG & Consumer Goods')
    description = serializers.CharField(required=False, allow_blank=True, default='')
    logo_url = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')

    email = serializers.EmailField()
    phone = serializers.CharField(max_length=40)
    website = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')
    contact_person = serializers.CharField(max_length=150)

    address_line1 = serializers.CharField(max_length=255)
    address_line2 = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=100)
    state = serializers.CharField(max_length=100)
    country = serializers.CharField(max_length=100, default='India')
    postal_code = serializers.CharField(max_length=32)

    tax_registration_type = serializers.ChoiceField(
        choices=Tenant.TaxRegime.choices,
        default=Tenant.TaxRegime.REGULAR_GST,
    )
    gstin = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    pan = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    registration_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')

    currency = serializers.CharField(max_length=10, default='INR')
    timezone = serializers.CharField(max_length=64, default='Asia/Kolkata')
    financial_year_start = serializers.CharField(max_length=24, default='April')
    date_format = serializers.ChoiceField(choices=DATE_FORMAT_CHOICES, default='DD/MM/YYYY')
    time_format = serializers.ChoiceField(choices=TIME_FORMAT_CHOICES, default='12h')

    def validate_logo_url(self, value: str) -> str:
        return _validate_logo_value(value)

    def validate_website(self, value: str) -> str:
        return _validate_website_value(value)

    def validate_phone(self, value: str) -> str:
        clean = str(value or '').strip()
        if not _PHONE_RE.match(clean):
            raise serializers.ValidationError('Enter a valid phone number.')
        return clean

    def validate(self, attrs: dict) -> dict:
        gstin = str(attrs.get('gstin') or '').strip().upper()
        pan = str(attrs.get('pan') or '').strip().upper()
        tax_regime = attrs.get('tax_registration_type')

        if gstin and not _GSTIN_RE.match(gstin):
            raise serializers.ValidationError({'gstin': 'Invalid 15-character GSTIN format.'})
        if pan and not _PAN_RE.match(pan):
            raise serializers.ValidationError({'pan': 'Invalid 10-character PAN format.'})
        if tax_regime in (Tenant.TaxRegime.UNREGISTERED, Tenant.TaxRegime.VAT_INTERNATIONAL) and gstin:
            raise serializers.ValidationError(
                {'gstin': f'GSTIN cannot be supplied under tax regime "{tax_regime}".'}
            )
        attrs['gstin'] = gstin
        attrs['pan'] = pan
        return attrs


class UpdateTenantSerializer(serializers.Serializer):
    """
    Strictly validated PATCH serializer for Tenant details.
    Supports flat or nested (`address`, `registration`, `preferences`) request payloads
    while rejecting protected platform fields and Base64 image data URIs.
    """

    PROTECTED_FIELDS = frozenset({'id', 'owner', 'owner_id', 'created_by', 'created_by_id', 'plan_name', 'slug'})

    name = serializers.CharField(max_length=200, required=False)
    legal_name = serializers.CharField(max_length=220, required=False, allow_blank=True)
    logo_url = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    business_type = serializers.CharField(max_length=120, required=False)
    category = serializers.CharField(max_length=120, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(max_length=40, required=False)
    website = serializers.CharField(max_length=300, required=False, allow_blank=True)
    contact_person = serializers.CharField(max_length=150, required=False)
    status = serializers.ChoiceField(choices=Tenant.Status.choices, required=False)

    address_line1 = serializers.CharField(max_length=255, required=False)
    address_line2 = serializers.CharField(max_length=255, required=False, allow_blank=True)
    city = serializers.CharField(max_length=100, required=False)
    state = serializers.CharField(max_length=100, required=False)
    country = serializers.CharField(max_length=100, required=False)
    postal_code = serializers.CharField(max_length=32, required=False)

    tax_registration_type = serializers.ChoiceField(choices=Tenant.TaxRegime.choices, required=False)
    gstin = serializers.CharField(max_length=32, required=False, allow_blank=True)
    pan = serializers.CharField(max_length=20, required=False, allow_blank=True)
    registration_number = serializers.CharField(max_length=80, required=False, allow_blank=True)

    currency = serializers.CharField(max_length=10, required=False)
    timezone = serializers.CharField(max_length=64, required=False)
    financial_year_start = serializers.CharField(max_length=24, required=False)
    date_format = serializers.ChoiceField(choices=DATE_FORMAT_CHOICES, required=False)
    time_format = serializers.ChoiceField(choices=TIME_FORMAT_CHOICES, required=False)

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            return super().to_internal_value(data)

        forbidden = [k for k in data.keys() if k in self.PROTECTED_FIELDS]
        if forbidden:
            raise serializers.ValidationError(
                {f: 'This field cannot be modified from the tenant workspace endpoint.' for f in forbidden}
            )

        flattened = dict(data)
        for nested_key in ('address', 'registration', 'preferences'):
            nested_val = flattened.pop(nested_key, None)
            if isinstance(nested_val, dict):
                for k, v in nested_val.items():
                    flattened.setdefault(k, v)
            elif nested_val is not None:
                raise serializers.ValidationError({nested_key: 'Expected an object.'})

        unknown = set(flattened.keys()) - set(self.fields.keys())
        if unknown:
            raise serializers.ValidationError(
                {k: 'Unsupported tenant update field.' for k in sorted(unknown)}
            )
        return super().to_internal_value(flattened)

    def validate_logo_url(self, value: str) -> str:
        return _validate_logo_value(value)

    def validate_website(self, value: str) -> str:
        return _validate_website_value(value)

    def validate_phone(self, value: str) -> str:
        clean = str(value or '').strip()
        if not _PHONE_RE.match(clean):
            raise serializers.ValidationError('Enter a valid phone number.')
        return clean

    def validate_currency(self, value: str) -> str:
        clean = str(value or '').strip().upper()
        if len(clean) != 3 or not clean.isalpha():
            raise serializers.ValidationError('Currency must be a 3-letter ISO code (e.g. INR, USD).')
        return clean

    def validate_status(self, value: str) -> str:
        tenant: Tenant | None = self.instance
        if value == Tenant.Status.SUSPENDED:
            raise serializers.ValidationError(
                'Tenants cannot suspend themselves; only SaaS platform admins may suspend workspaces.'
            )
        if tenant is not None and tenant.status == Tenant.Status.SUSPENDED:
            raise serializers.ValidationError('Suspended workspaces can only be reactivated by platform admin.')
        return value

    def validate(self, attrs: dict) -> dict:
        tenant: Tenant | None = self.instance
        effective_regime = attrs.get(
            'tax_registration_type',
            tenant.tax_registration_type if tenant else Tenant.TaxRegime.REGULAR_GST,
        )
        effective_gstin = str(
            attrs.get('gstin', tenant.gstin if tenant else '') or ''
        ).strip().upper()
        effective_pan = str(
            attrs.get('pan', tenant.pan if tenant else '') or ''
        ).strip().upper()

        if 'gstin' in attrs:
            attrs['gstin'] = effective_gstin
        if 'pan' in attrs:
            attrs['pan'] = effective_pan

        if effective_gstin and not _GSTIN_RE.match(effective_gstin):
            raise serializers.ValidationError({'gstin': 'Invalid 15-character GSTIN format.'})
        if effective_pan and not _PAN_RE.match(effective_pan):
            raise serializers.ValidationError({'pan': 'Invalid 10-character PAN format.'})
        if (
            effective_regime in (Tenant.TaxRegime.UNREGISTERED, Tenant.TaxRegime.VAT_INTERNATIONAL)
            and effective_gstin
        ):
            raise serializers.ValidationError(
                {'gstin': f'GSTIN is incompatible with tax regime "{effective_regime}".'}
            )
        return attrs


class BranchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = (
            'id',
            'tenant_id',
            'name',
            'code',
            'type',
            'email',
            'phone',
            'manager_name',
            'address_line1',
            'city',
            'state',
            'country',
            'postal_code',
            'is_primary',
            'status',
            'created_at',
        )


class BranchWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    code = serializers.CharField(max_length=32)
    type = serializers.ChoiceField(choices=Branch.BranchType.choices, default=Branch.BranchType.DISTRIBUTION)
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    manager_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    address_line1 = serializers.CharField(max_length=255)
    city = serializers.CharField(max_length=100)
    state = serializers.CharField(max_length=100)
    country = serializers.CharField(max_length=100, default='India')
    postal_code = serializers.CharField(max_length=32)
    is_primary = serializers.BooleanField(default=False)
    status = serializers.ChoiceField(choices=Branch.Status.choices, default=Branch.Status.ACTIVE)


class EmployeeSerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(source='user.id', read_only=True)
    full_name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    phone = serializers.CharField(source='user.phone', read_only=True)
    avatar_url = serializers.CharField(source='user.avatar_url', read_only=True)
    role_id = serializers.UUIDField(source='role.id', read_only=True)
    role_name = serializers.CharField(source='role.name', read_only=True)
    branch_name = serializers.SerializerMethodField()
    date_joined = serializers.DateTimeField(source='joined_at', read_only=True)

    class Meta:
        model = BusinessMembership
        fields = (
            'id',
            'tenant_id',
            'user_id',
            'full_name',
            'email',
            'phone',
            'avatar_url',
            'role_id',
            'role_name',
            'department',
            'branch_name',
            'status',
            'is_owner',
            'date_joined',
        )

    def get_full_name(self, obj: BusinessMembership) -> str:
        return obj.user.full_name

    def get_branch_name(self, obj: BusinessMembership) -> str | None:
        return obj.branch.name if obj.branch else None


class UpdateEmployeeSerializer(serializers.Serializer):
    """
    Compatible with frontend `UpdateEmployeePayload` (`fullName`, `phone`, `department`, `roleId`, `branchName`).
    Strictly forbids editing email, password, status, or platform flags from employee updates.
    """

    PROTECTED_FIELDS = frozenset({'email', 'password', 'is_platform_admin', 'is_owner', 'status', 'user', 'user_id'})

    full_name = serializers.CharField(max_length=255, required=False)
    first_name = serializers.CharField(max_length=150, required=False)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True)
    department = serializers.CharField(max_length=100, required=False)
    role_id = serializers.UUIDField(required=False)
    branch_id = serializers.UUIDField(required=False, allow_null=True)
    branch_name = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def to_internal_value(self, data):
        if isinstance(data, dict):
            forbidden = [k for k in data.keys() if k in self.PROTECTED_FIELDS]
            if forbidden:
                raise serializers.ValidationError(
                    {f: 'Protected identity/status fields cannot be edited via employee update.' for f in forbidden}
                )
        return super().to_internal_value(data)

    def validate_phone(self, value: str) -> str:
        clean = str(value or '').strip()
        if clean and not _PHONE_RE.match(clean):
            raise serializers.ValidationError('Enter a valid phone number.')
        return clean

    def validate(self, attrs: dict) -> dict:
        if 'full_name' in attrs:
            raw_full = str(attrs['full_name'] or '').strip()
            if not raw_full:
                raise serializers.ValidationError({'full_name': 'Employee full name cannot be empty.'})
            parts = raw_full.split(None, 1)
            attrs['first_name'] = parts[0]
            attrs['last_name'] = parts[1] if len(parts) > 1 else ''
        elif 'first_name' in attrs and not str(attrs['first_name'] or '').strip():
            raise serializers.ValidationError({'first_name': 'First name cannot be empty.'})
        return attrs


class EmployeeStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=BusinessMembership.Status.choices)


class InvitationSerializer(serializers.ModelSerializer):
    tenant_name = serializers.CharField(source='tenant.name', read_only=True)
    tenant_category = serializers.CharField(source='tenant.category', read_only=True)
    role_id = serializers.UUIDField(source='role.id', read_only=True)
    role_name = serializers.CharField(source='role.name', read_only=True)
    invited_by_name = serializers.SerializerMethodField()
    invited_by_email = serializers.EmailField(source='invited_by.email', read_only=True)
    join_link = serializers.SerializerMethodField()
    delivery_message = serializers.SerializerMethodField()

    class Meta:
        model = BusinessInvitation
        fields = (
            'id',
            'tenant_id',
            'tenant_name',
            'tenant_category',
            'invitee_name',
            'invitee_email',
            'invitee_phone',
            'department',
            'role_id',
            'role_name',
            'invited_by_name',
            'invited_by_email',
            'message',
            'invite_code',
            'status',
            'delivery_status',
            'delivery_error',
            'last_sent_at',
            'delivery_attempts',
            'delivery_message',
            'join_link',
            'expires_at',
            'created_at',
        )

    def get_invited_by_name(self, obj: BusinessInvitation) -> str:
        return obj.invited_by.full_name

    def get_join_link(self, obj: BusinessInvitation) -> str | None:
        # Only populated transiently in dev-fallback create/resend responses for authorized callers.
        return self.context.get('join_link')

    def get_delivery_message(self, obj: BusinessInvitation) -> str | None:
        explicit = self.context.get('delivery_message')
        if explicit is not None:
            return explicit
        if obj.delivery_status == BusinessInvitation.DeliveryStatus.SENT:
            return f'Invitation email sent to {obj.invitee_email}.'
        if obj.delivery_status == BusinessInvitation.DeliveryStatus.DEV_FALLBACK:
            return 'Created in development mode without SMTP; email was not sent.'
        if obj.delivery_status == BusinessInvitation.DeliveryStatus.FAILED:
            return obj.delivery_error or 'Email delivery failed.'
        return None


class CreateInvitationSerializer(serializers.Serializer):
    invitee_name = serializers.CharField(max_length=150)
    invitee_email = serializers.EmailField()
    invitee_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    department = serializers.CharField(max_length=100, default='Operations')
    role_id = serializers.UUIDField()
    message = serializers.CharField(required=False, allow_blank=True, default='')

    def validate_invitee_email(self, value: str) -> str:
        return value.strip().lower()


def build_business_settings_payload(tenant: Tenant, prefs: TenantNotificationPreference) -> dict:
    return {
        'tenant_id': tenant.id,
        'general': {
            'name': tenant.name,
            'logo_url': tenant.logo_url or '',
            'description': tenant.description or '',
            'category': tenant.category,
            'email': tenant.email,
            'phone': tenant.phone,
            'website': tenant.website or '',
        },
        'address': {
            'address_line1': tenant.address_line1,
            'address_line2': tenant.address_line2 or '',
            'city': tenant.city,
            'state': tenant.state,
            'country': tenant.country,
            'postal_code': tenant.postal_code,
        },
        'registration': {
            'gstin': tenant.gstin or '',
            'pan': tenant.pan or '',
            'registration_number': tenant.registration_number or '',
            'tax_registration_type': tenant.tax_registration_type,
        },
        'regional': {
            'currency': tenant.currency,
            'timezone': tenant.timezone,
            'financial_year_start': tenant.financial_year_start,
            'date_format': tenant.date_format,
            'time_format': tenant.time_format,
        },
        'notifications': {
            'email_notifications': prefs.email_notifications,
            'in_app_notifications': prefs.in_app_notifications,
            'order_notifications': prefs.order_notifications,
            'payment_notifications': prefs.payment_notifications,
            'employee_notifications': prefs.employee_notifications,
            'system_notifications': prefs.system_notifications,
        },
    }


class UpdateSettingsGeneralSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    logo_url = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    description = serializers.CharField(required=False, allow_blank=True, default='')
    category = serializers.CharField(max_length=120)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=40)
    website = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')

    def validate_logo_url(self, value: str) -> str:
        return _validate_logo_value(value)

    def validate_website(self, value: str) -> str:
        return _validate_website_value(value)

    def validate_phone(self, value: str) -> str:
        clean = str(value or '').strip()
        if not _PHONE_RE.match(clean):
            raise serializers.ValidationError('Enter a valid phone number.')
        return clean


class UpdateSettingsAddressSerializer(serializers.Serializer):
    address_line1 = serializers.CharField(max_length=255)
    address_line2 = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=100)
    state = serializers.CharField(max_length=100)
    country = serializers.CharField(max_length=100)
    postal_code = serializers.CharField(max_length=32)


class UpdateSettingsTaxSerializer(serializers.Serializer):
    tax_registration_type = serializers.ChoiceField(choices=Tenant.TaxRegime.choices)
    gstin = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    pan = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    registration_number = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')

    def validate(self, attrs: dict) -> dict:
        gstin = str(attrs.get('gstin') or '').strip().upper()
        pan = str(attrs.get('pan') or '').strip().upper()
        tax_regime = attrs.get('tax_registration_type')
        if gstin and not _GSTIN_RE.match(gstin):
            raise serializers.ValidationError({'gstin': 'Invalid 15-character GSTIN format.'})
        if pan and not _PAN_RE.match(pan):
            raise serializers.ValidationError({'pan': 'Invalid 10-character PAN format.'})
        if tax_regime in (Tenant.TaxRegime.UNREGISTERED, Tenant.TaxRegime.VAT_INTERNATIONAL) and gstin:
            raise serializers.ValidationError(
                {'gstin': f'GSTIN is incompatible with tax regime "{tax_regime}".'}
            )
        attrs['gstin'] = gstin
        attrs['pan'] = pan
        return attrs


class UpdateSettingsRegionalSerializer(serializers.Serializer):
    currency = serializers.CharField(max_length=10)
    timezone = serializers.CharField(max_length=64)
    financial_year_start = serializers.CharField(max_length=24)
    date_format = serializers.ChoiceField(choices=DATE_FORMAT_CHOICES)
    time_format = serializers.ChoiceField(choices=TIME_FORMAT_CHOICES)

    def validate_currency(self, value: str) -> str:
        clean = str(value or '').strip().upper()
        if len(clean) != 3 or not clean.isalpha():
            raise serializers.ValidationError('Currency must be a 3-letter ISO code (e.g. INR, USD).')
        return clean


class UpdateSettingsNotificationsSerializer(serializers.Serializer):
    email_notifications = serializers.BooleanField()
    in_app_notifications = serializers.BooleanField()
    order_notifications = serializers.BooleanField()
    payment_notifications = serializers.BooleanField()
    employee_notifications = serializers.BooleanField()
    system_notifications = serializers.BooleanField()


class BusinessSettingsSerializer(serializers.Serializer):
    tenant_id = serializers.UUIDField()
    general = UpdateSettingsGeneralSerializer()
    address = TenantAddressSerializer()
    registration = TenantRegistrationSerializer()
    regional = TenantPreferencesSerializer()
    notifications = UpdateSettingsNotificationsSerializer()
