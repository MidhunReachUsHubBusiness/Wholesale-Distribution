"""
Base permission architecture blueprints for SaaS Platform Admin vs Business Tenant RBAC.

Concrete membership and role lookups will attach cleanly when `apps.accounts`
and `apps.tenancy` are implemented after Task 01 review.
"""

from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView


class IsPlatformSuperAdmin(BasePermission):
    """Permits access strictly to verified SaaS platform administrators."""

    message = 'Platform administrator privileges are required.'

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and getattr(user, 'is_platform_admin', False) is True
        )


class HasTenantContextHeader(BasePermission):
    """Ensures tenant-scoped API endpoints include a valid tenant context."""

    message = 'A valid tenant context (path or X-Tenant-ID) is required.'

    def has_permission(self, request: Request, view: APIView) -> bool:
        tenant_id = view.kwargs.get('tenant_id') or request.headers.get('X-Tenant-ID')
        return bool(tenant_id and str(tenant_id).strip())


class TenantRbacPermissionBlueprint(BasePermission):
    """
    Foundation base class for tenant RBAC enforcement:
    subclasses / future views specify `required_permissions = ('module.action',)`.
    """

    required_permissions: tuple[str, ...] = ()

    def has_permission(self, request: Request, view: APIView) -> bool:
        return bool(request.user and request.user.is_authenticated)
