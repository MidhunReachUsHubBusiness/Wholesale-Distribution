from django.contrib import admin

from .models import PlatformAuditLog


@admin.register(PlatformAuditLog)
class PlatformAuditLogAdmin(admin.ModelAdmin):
    list_display = ('event_type', 'actor_email', 'target_tenant_name', 'status', 'occurred_at')
    list_filter = ('status', 'event_type')
    search_fields = ('event_type', 'actor_email', 'target_tenant_name', 'summary')
    readonly_fields = ('id', 'created_at', 'updated_at', 'occurred_at')
