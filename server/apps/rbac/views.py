from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission

from .catalog import (
    ALL_PERMISSION_CODES,
    OWNER_PROTECTED_PERMISSIONS,
    PERMISSION_CATEGORIES,
    PERMISSION_MATRIX_ROWS,
)
from .models import Role
from .serializers import (
    CreateRoleSerializer,
    RoleSerializer,
    UpdateRolePermissionsSerializer,
    UpdateRoleSerializer,
)
from .services import (
    create_custom_role,
    delete_role_safe,
    duplicate_role,
    set_role_permissions,
)


def _get_tenant_role_or_404(tenant, role_id) -> Role:
    role = (
        Role.objects.prefetch_related('role_permissions__permission')
        .filter(id=role_id, tenant=tenant)
        .first()
    )
    if role is None:
        raise AppBaseException('Role not found in this business.', code='ROLE_NOT_FOUND', status_code=404)
    return role


class RoleListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('roles.view',),
        'POST': ('roles.create',),
    }

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_list',
        responses={200: RoleSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        roles = (
            Role.objects.filter(tenant=request.tenant)
            .prefetch_related('role_permissions__permission')
            .order_by('-is_owner_role', '-is_system', 'name')
        )
        return Response(RoleSerializer(roles, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_create',
        request=CreateRoleSerializer,
        responses={201: RoleSerializer},
    )
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateRoleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = create_custom_role(
            tenant=request.tenant,
            name=serializer.validated_data['name'],
            description=serializer.validated_data.get('description', ''),
            permissions=serializer.validated_data.get('permissions', []),
        )
        role = _get_tenant_role_or_404(request.tenant, role.id)
        return Response(RoleSerializer(role).data, status=status.HTTP_201_CREATED)


class RoleDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {
        'GET': ('roles.view',),
        'PATCH': ('roles.update',),
        'DELETE': ('roles.delete',),
    }

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_retrieve',
        responses={200: RoleSerializer},
    )
    def get(self, request: Request, tenant_id: str, role_id: str) -> Response:
        role = _get_tenant_role_or_404(request.tenant, role_id)
        return Response(RoleSerializer(role).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_partial_update',
        request=UpdateRoleSerializer,
        responses={200: RoleSerializer},
    )
    def patch(self, request: Request, tenant_id: str, role_id: str) -> Response:
        role = _get_tenant_role_or_404(request.tenant, role_id)
        serializer = UpdateRoleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if 'name' in data:
            new_name = data['name'].strip()
            if role.is_owner_role and new_name != role.name:
                raise AppBaseException(
                    'Business Owner system role name cannot be altered.',
                    code='OWNER_ROLE_PROTECTED',
                    status_code=400,
                )
            if (
                Role.objects.filter(tenant=request.tenant, name__iexact=new_name)
                .exclude(id=role.id)
                .exists()
            ):
                raise AppBaseException(
                    'Another role with this name already exists.',
                    code='ROLE_NAME_EXISTS',
                    status_code=409,
                )
            role.name = new_name

        if 'description' in data:
            role.description = data['description'].strip()

        if 'is_active' in data:
            if (role.is_owner_role or role.is_system) and not data['is_active']:
                raise AppBaseException(
                    'System-protected roles cannot be deactivated.',
                    code='SYSTEM_ROLE_PROTECTED',
                    status_code=400,
                )
            role.is_active = data['is_active']

        role.save()
        role = _get_tenant_role_or_404(request.tenant, role.id)
        return Response(RoleSerializer(role).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_destroy',
        request=None,
        responses={
            200: inline_serializer(
                'RoleDeleteResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    def delete(self, request: Request, tenant_id: str, role_id: str) -> Response:
        role = _get_tenant_role_or_404(request.tenant, role_id)
        delete_role_safe(role)
        return Response({'success': True}, status=status.HTTP_200_OK)


class RoleDuplicateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('roles.create',)

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_duplicate',
        request=None,
        responses={201: RoleSerializer},
    )
    def post(self, request: Request, tenant_id: str, role_id: str) -> Response:
        source_role = _get_tenant_role_or_404(request.tenant, role_id)
        cloned = duplicate_role(source_role)
        cloned = _get_tenant_role_or_404(request.tenant, cloned.id)
        return Response(RoleSerializer(cloned).data, status=status.HTTP_201_CREATED)


class RolePermissionsUpdateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('roles.assign_permissions',)

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_roles_permissions_update',
        request=UpdateRolePermissionsSerializer,
        responses={200: RoleSerializer},
    )
    def patch(self, request: Request, tenant_id: str, role_id: str) -> Response:
        role = _get_tenant_role_or_404(request.tenant, role_id)
        serializer = UpdateRolePermissionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        set_role_permissions(role, serializer.validated_data['permissions'])
        role = _get_tenant_role_or_404(request.tenant, role.id)
        return Response(RoleSerializer(role).data, status=status.HTTP_200_OK)


class PermissionCatalogView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('roles.view',)

    @extend_schema(
        tags=['RBAC'],
        operation_id='tenants_permissions_catalog',
        responses={
            200: inline_serializer(
                'PermissionCatalogResponse',
                fields={
                    'categories': drf_serializers.ListField(child=drf_serializers.DictField()),
                    'rows': drf_serializers.ListField(child=drf_serializers.DictField()),
                    'all_codes': drf_serializers.ListField(child=drf_serializers.CharField()),
                    'owner_protected_codes': drf_serializers.ListField(
                        child=drf_serializers.CharField()
                    ),
                },
            )
        },
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(
            {
                'categories': PERMISSION_CATEGORIES,
                'rows': PERMISSION_MATRIX_ROWS,
                'all_codes': list(ALL_PERMISSION_CODES),
                'owner_protected_codes': list(OWNER_PROTECTED_PERMISSIONS),
            },
            status=status.HTTP_200_OK,
        )
