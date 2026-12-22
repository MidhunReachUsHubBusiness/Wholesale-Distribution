from django.contrib import admin

from .models import (
    Branch,
    BusinessInvitation,
    BusinessMembership,
    Tenant,
    TenantNotificationPreference,
)


@admin.register(Tenant)
class TenantAdmin(admin.ModelAdmin):
    list_display = ('name', 'slug', 'owner', 'status', 'plan_name', 'currency', 'created_at')
    list_filter = ('status', 'plan_name', 'tax_registration_type', 'country')
    search_fields = ('name', 'legal_name', 'slug', 'email', 'gstin', 'owner__email')
    readonly_fields = ('id', 'created_at', 'updated_at')


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = ('name', 'code', 'tenant', 'type', 'city', 'is_primary', 'status')
    list_filter = ('type', 'is_primary', 'status')
    search_fields = ('name', 'code', 'tenant__name', 'city')


@admin.register(BusinessMembership)
class BusinessMembershipAdmin(admin.ModelAdmin):
    list_display = ('user', 'tenant', 'role', 'department', 'is_owner', 'status', 'joined_at')
    list_filter = ('is_owner', 'status', 'department')
    search_fields = ('user__email', 'user__first_name', 'user__last_name', 'tenant__name')


@admin.register(BusinessInvitation)
class BusinessInvitationAdmin(admin.ModelAdmin):
    list_display = (
        'invitee_email',
        'tenant',
        'role',
        'status',
        'delivery_status',
        'invite_code',
        'expires_at',
    )
    list_filter = ('status', 'delivery_status')
    search_fields = ('invitee_email', 'invite_code', 'tenant__name')
    readonly_fields = ('token_hash', 'invite_code', 'last_sent_at', 'delivery_attempts', 'created_at', 'updated_at')


@admin.register(TenantNotificationPreference)
class TenantNotificationPreferenceAdmin(admin.ModelAdmin):
    list_display = (
        'tenant',
        'email_notifications',
        'in_app_notifications',
        'order_notifications',
        'payment_notifications',
    )
