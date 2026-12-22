from django.contrib import admin

from .models import PlatformIntegration, SubscriptionPlan, TenantSubscription


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(admin.ModelAdmin):
    list_display = ('name', 'monthly_price_label', 'max_employees_limit', 'max_branches_limit', 'is_active')
    list_filter = ('is_active', 'is_mock_billing')


@admin.register(TenantSubscription)
class TenantSubscriptionAdmin(admin.ModelAdmin):
    list_display = ('tenant', 'plan', 'billing_status', 'billing_cycle', 'renewal_date')
    list_filter = ('billing_status', 'billing_cycle')


@admin.register(PlatformIntegration)
class PlatformIntegrationAdmin(admin.ModelAdmin):
    list_display = ('key', 'name', 'category', 'status', 'is_mock_integration', 'last_checked_at')
    list_filter = ('category', 'status')
