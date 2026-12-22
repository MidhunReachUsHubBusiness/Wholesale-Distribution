from rest_framework import serializers

from apps.rbac.services import get_role_permission_codes

from .models import Branch, BusinessInvitation, BusinessMembership, Tenant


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
    date_format = serializers.CharField(max_length=20, default='DD/MM/YYYY')
    time_format = serializers.CharField(max_length=10, default='12h')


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
    department = serializers.CharField(max_length=100, required=False)
    role_id = serializers.UUIDField(required=False)
    branch_id = serializers.UUIDField(required=False, allow_null=True)
    branch_name = serializers.CharField(max_length=150, required=False, allow_blank=True)


class EmployeeStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=BusinessMembership.Status.choices)


class InvitationSerializer(serializers.ModelSerializer):
    tenant_name = serializers.CharField(source='tenant.name', read_only=True)
    tenant_category = serializers.CharField(source='tenant.category', read_only=True)
    role_id = serializers.UUIDField(source='role.id', read_only=True)
    role_name = serializers.CharField(source='role.name', read_only=True)
    invited_by_name = serializers.SerializerMethodField()
    invited_by_email = serializers.EmailField(source='invited_by.email', read_only=True)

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
            'expires_at',
            'created_at',
        )

    def get_invited_by_name(self, obj: BusinessInvitation) -> str:
        return obj.invited_by.full_name


class CreateInvitationSerializer(serializers.Serializer):
    invitee_name = serializers.CharField(max_length=150)
    invitee_email = serializers.EmailField()
    invitee_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    department = serializers.CharField(max_length=100, default='Operations')
    role_id = serializers.UUIDField()
    message = serializers.CharField(required=False, allow_blank=True, default='')
