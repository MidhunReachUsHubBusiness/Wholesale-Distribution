from rest_framework import serializers

from .models import Role
from .services import get_role_permission_codes


class RoleSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()
    employee_count = serializers.SerializerMethodField()

    class Meta:
        model = Role
        fields = (
            'id',
            'tenant_id',
            'name',
            'description',
            'is_system',
            'is_owner_role',
            'is_active',
            'permissions',
            'employee_count',
            'created_at',
            'updated_at',
        )

    def get_permissions(self, obj: Role) -> list[str]:
        prefetched = getattr(obj, '_prefetched_objects_cache', {})
        if 'role_permissions' in prefetched:
            return sorted(rp.permission.code for rp in obj.role_permissions.all())
        return get_role_permission_codes(obj)

    def get_employee_count(self, obj: Role) -> int:
        return obj.memberships.count()


class CreateRoleSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    description = serializers.CharField(required=False, allow_blank=True, default='')
    permissions = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        default=list,
    )


class UpdateRoleSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    is_active = serializers.BooleanField(required=False)


class UpdateRolePermissionsSerializer(serializers.Serializer):
    role_id = serializers.UUIDField(required=False)
    permissions = serializers.ListField(
        child=serializers.CharField(max_length=100),
        allow_empty=True,
    )
