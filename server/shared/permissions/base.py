"""
Centralized SaaS Super Admin & Multi-Tenant RBAC DRF Permission Classes.

Strict security invariants:
- Never trust frontend UI guards (`PermissionGuard` / `SuperAdminGuard`).
- Always verify URL `{tenant_id}`, `X-Tenant-ID` consistency, active `BusinessMembership`,
  active `Tenant` status, and active `Role` permissions on the backend.
- `is_platform_admin` NEVER grants implicit access to tenant business records.
"""

from uuid import UUID

from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView

from apps.rbac.services import get_role_permission_codes
from apps.tenancy.models import BusinessMembership, Tenant


class IsPlatformSuperAdmin(BasePermission):
    """Permits access strictly to verified SaaS platform super administrators."""

    code = 'PLATFORM_ADMIN_REQUIRED'
    message = 'Access restricted to SaaS platform administrators.'

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and getattr(user, 'is_active', False)
            and getattr(user, 'status', 'active') == 'active'
            and getattr(user, 'is_platform_admin', False) is True
        )


def _deny(code: str, detail: str) -> None:
    exc = PermissionDenied(detail=detail, code=code)
    setattr(exc, 'error_code', code)
    raise exc


class HasActiveTenantMembership(BasePermission):
    """
    Validates tenant isolation on `/tenants/{tenant_id}/...` endpoints:
    1. Authenticated active user (`status == 'active'`).
    2. Valid UUID `{tenant_id}` in URL kwargs.
    3. `X-Tenant-ID` header matches URL `{tenant_id}` if supplied.
    4. Active `BusinessMembership` connecting user -> tenant with an active `Role`.
    5. Non-suspended `Tenant` status.
    """

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        if not user or not user.is_authenticated:
            return False

        if not getattr(user, 'is_active', False) or getattr(user, 'status', 'active') != 'active':
            _deny('ACCOUNT_SUSPENDED', 'Your platform account is not active.')

        url_tenant_id = view.kwargs.get('tenant_id')
        if not url_tenant_id:
            _deny('TENANT_CONTEXT_REQUIRED', 'Missing tenant identifier in request path.')

        try:
            normalized_uuid = str(UUID(str(url_tenant_id)))
        except ValueError:
            _deny('TENANT_ACCESS_DENIED', 'Invalid tenant context.')

        header_tenant_id = request.headers.get('X-Tenant-ID')
        if header_tenant_id and str(header_tenant_id).strip() != normalized_uuid:
            _deny(
                'TENANT_HEADER_MISMATCH',
                'X-Tenant-ID header does not match the requested workspace.',
            )

        membership = (
            BusinessMembership.objects.select_related('tenant', 'role', 'branch')
            .filter(
                user=user,
                tenant_id=normalized_uuid,
                status=BusinessMembership.Status.ACTIVE,
            )
            .first()
        )
        if membership is None:
            _deny(
                'TENANT_ACCESS_DENIED',
                'You do not have active membership in this business.',
            )

        if membership.tenant.status == Tenant.Status.SUSPENDED:
            _deny(
                'TENANT_SUSPENDED',
                'This business workspace is currently suspended by the platform owner.',
            )

        if not membership.role.is_active:
            _deny(
                'ROLE_INACTIVE',
                'Your assigned role in this business is currently inactive.',
            )

        request.tenant = membership.tenant
        request.membership = membership
        request.tenant_permissions = set(get_role_permission_codes(membership.role))
        return True


class HasTenantPermission(HasActiveTenantMembership):
    """
    Enforces required permission codes after `HasActiveTenantMembership` succeeds.
    Views may define:
      - `required_permissions`: tuple[str, ...] or method-keyed dict {'GET': (...), 'POST': (...)}
      - `require_all_permissions`: bool (defaults to False -> any-of semantics matching PermissionGuard)
    """

    def has_permission(self, request: Request, view: APIView) -> bool:
        if not super().has_permission(request, view):
            return False

        raw_req = getattr(view, 'required_permissions', ())
        if isinstance(raw_req, dict):
            required = tuple(raw_req.get(request.method, ()))
        else:
            required = tuple(raw_req)

        if not required:
            return True

        granted: set[str] = getattr(request, 'tenant_permissions', set())
        require_all = bool(getattr(view, 'require_all_permissions', False))

        if require_all:
            ok = all(code in granted for code in required)
        else:
            ok = any(code in granted for code in required)

        if not ok:
            _deny(
                'PERMISSION_DENIED',
                f'Missing required permission: {", ".join(required)}',
            )
        return True


# Backwards-compatible alias kept for foundational tests
HasTenantContextHeader = HasActiveTenantMembership
TenantRbacPermissionBlueprint = HasTenantPermission
