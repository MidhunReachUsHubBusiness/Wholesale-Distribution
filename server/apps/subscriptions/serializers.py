from rest_framework import serializers

from apps.tenancy.models import BusinessMembership, Tenant

from .models import PlatformIntegration, SubscriptionPlan, TenantSubscription


class SubscriptionPlanSerializer(serializers.ModelSerializer):
    active_tenant_count = serializers.SerializerMethodField()

    class Meta:
        model = SubscriptionPlan
        fields = (
            'id',
            'name',
            'monthly_price_label',
            'max_employees',
            'max_branches',
            'max_employees_limit',
            'max_branches_limit',
            'enabled_features',
            'is_active',
            'is_mock_billing',
            'active_tenant_count',
            'highlights',
        )

    def get_active_tenant_count(self, obj: SubscriptionPlan) -> int:
        return Tenant.objects.filter(plan_name=obj.name).count()


class TenantSubscriptionSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(source='tenant.id', read_only=True)
    tenant_name = serializers.CharField(source='tenant.name', read_only=True)
    plan_id = serializers.UUIDField(source='plan.id', read_only=True)
    plan_name = serializers.CharField(source='plan.name', read_only=True)
    enabled_features = serializers.JSONField(source='plan.enabled_features', read_only=True)
    current_seats = serializers.SerializerMethodField()
    current_branches = serializers.SerializerMethodField()

    class Meta:
        model = TenantSubscription
        fields = (
            'id',
            'tenant_id',
            'tenant_name',
            'plan_id',
            'plan_name',
            'billing_status',
            'billing_cycle',
            'seat_limit',
            'branch_limit',
            'current_seats',
            'current_branches',
            'renewal_date',
            'enabled_features',
            'is_mock_billing',
            'updated_at',
        )

    def get_current_seats(self, obj: TenantSubscription) -> int:
        return BusinessMembership.objects.filter(
            tenant=obj.tenant,
            status=BusinessMembership.Status.ACTIVE,
        ).count()

    def get_current_branches(self, obj: TenantSubscription) -> int:
        return obj.tenant.branches.count()


class PlatformIntegrationSerializer(serializers.ModelSerializer):
    enabled_tenants_count = serializers.SerializerMethodField()

    class Meta:
        model = PlatformIntegration
        fields = (
            'key',
            'name',
            'category',
            'status',
            'is_mock_integration',
            'enabled_tenants_count',
            'description',
            'last_checked_at',
        )

    def get_enabled_tenants_count(self, obj: PlatformIntegration) -> int:
        if obj.status != PlatformIntegration.Status.MOCK_ACTIVE:
            return 0
        return Tenant.objects.filter(status=Tenant.Status.ACTIVE).count()


class PlatformBusinessStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Tenant.Status.choices)


class UpdatePlanSerializer(serializers.Serializer):
    monthly_price_label = serializers.CharField(max_length=40, required=False)
    max_employees_limit = serializers.IntegerField(min_value=1, max_value=100000, required=False)
    max_branches_limit = serializers.IntegerField(min_value=1, max_value=10000, required=False)
    enabled_features = serializers.ListField(child=serializers.CharField(max_length=64), required=False)
    is_active = serializers.BooleanField(required=False)


class UpdateTenantSubscriptionSerializer(serializers.Serializer):
    plan_name = serializers.ChoiceField(choices=Tenant.PlanTier.choices, required=False)
    billing_status = serializers.ChoiceField(choices=TenantSubscription.BillingStatus.choices, required=False)
    billing_cycle = serializers.ChoiceField(choices=TenantSubscription.BillingCycle.choices, required=False)


class UpdatePlatformIntegrationSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=PlatformIntegration.Status.choices)
