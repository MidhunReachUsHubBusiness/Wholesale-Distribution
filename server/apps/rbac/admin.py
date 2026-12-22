from django.contrib import admin

from .models import PermissionDefinition, Role, RolePermission


@admin.register(PermissionDefinition)
class PermissionDefinitionAdmin(admin.ModelAdmin):
    list_display = ('code', 'category', 'action', 'label', 'is_owner_protected')
    list_filter = ('category', 'is_owner_protected')
    search_fields = ('code', 'label', 'resource_name')


class RolePermissionInline(admin.TabularInline):
    model = RolePermission
    extra = 0


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ('name', 'tenant', 'is_system', 'is_owner_role', 'is_active', 'created_at')
    list_filter = ('is_system', 'is_owner_role', 'is_active')
    search_fields = ('name', 'tenant__name')
    inlines = (RolePermissionInline,)
