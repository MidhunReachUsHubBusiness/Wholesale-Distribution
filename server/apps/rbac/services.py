"""
RBAC service layer: catalog synchronization, system role provisioning, role CRUD,
duplication, and protected-owner-privilege enforcement.
"""

from django.db import transaction

from shared.exceptions import AppBaseException

from .catalog import (
    OWNER_PROTECTED_PERMISSIONS,
    PERMISSION_DEFINITIONS,
    SYSTEM_ROLE_TEMPLATES,
)
from .models import PermissionDefinition, Role, RolePermission


def ensure_permission_catalog_seeded() -> dict[str, PermissionDefinition]:
    """Idempotently ensure all PermissionDefinitions exist in PostgreSQL."""
    existing = {p.code: p for p in PermissionDefinition.objects.all()}
    to_create = []
    to_update = []

    for item in PERMISSION_DEFINITIONS:
        code = item['code']
        if code not in existing:
            to_create.append(PermissionDefinition(**item))
        else:
            perm = existing[code]
            changed = False
            for field in ('category', 'action', 'resource_id', 'resource_name', 'label', 'description', 'is_owner_protected'):
                if getattr(perm, field) != item[field]:
                    setattr(perm, field, item[field])
                    changed = True
            if changed:
                to_update.append(perm)

    if to_create:
        PermissionDefinition.objects.bulk_create(to_create, ignore_conflicts=True)
    if to_update:
        PermissionDefinition.objects.bulk_update(
            to_update,
            ['category', 'action', 'resource_id', 'resource_name', 'label', 'description', 'is_owner_protected'],
        )

    return {p.code: p for p in PermissionDefinition.objects.all()}


@transaction.atomic
def provision_default_roles_for_tenant(tenant) -> tuple[Role, list[Role]]:
    """Provision the 7 system roles and assign default permissions atomically."""
    perm_map = ensure_permission_catalog_seeded()
    created_roles: list[Role] = []
    owner_role: Role | None = None

    for template in SYSTEM_ROLE_TEMPLATES:
        role = Role.objects.create(
            tenant=tenant,
            name=template['name'],
            description=template['description'],
            is_system=True,
            is_owner_role=template['is_owner_role'],
            is_active=True,
        )
        links = [
            RolePermission(role=role, permission=perm_map[code])
            for code in template['permissions']
            if code in perm_map
        ]
        RolePermission.objects.bulk_create(links)
        created_roles.append(role)
        if role.is_owner_role:
            owner_role = role

    if owner_role is None:  # pragma: no cover
        raise AppBaseException('Default Business Owner role could not be provisioned.')
    return owner_role, created_roles


def get_role_permission_codes(role: Role) -> list[str]:
    return list(
        RolePermission.objects.filter(role=role)
        .select_related('permission')
        .order_by('permission__code')
        .values_list('permission__code', flat=True)
    )


@transaction.atomic
def set_role_permissions(role: Role, permission_codes: list[str]) -> Role:
    perm_map = ensure_permission_catalog_seeded()
    requested = list(dict.fromkeys(permission_codes))
    invalid = [c for c in requested if c not in perm_map]
    if invalid:
        raise AppBaseException(
            detail=f'Unknown permission code(s): {", ".join(invalid)}',
            code='INVALID_PERMISSION_CODE',
            status_code=400,
        )

    if role.is_owner_role:
        missing_protected = [c for c in OWNER_PROTECTED_PERMISSIONS if c not in requested]
        if missing_protected:
            raise AppBaseException(
                detail=(
                    'Protected Business Owner permissions cannot be removed: '
                    f'{", ".join(missing_protected[:5])}'
                ),
                code='OWNER_PROTECTED_PERMISSION',
                status_code=400,
            )

    RolePermission.objects.filter(role=role).delete()
    RolePermission.objects.bulk_create(
        [RolePermission(role=role, permission=perm_map[code]) for code in requested]
    )
    return role


@transaction.atomic
def create_custom_role(tenant, name: str, description: str, permissions: list[str] | None = None) -> Role:
    clean_name = name.strip()
    if Role.objects.filter(tenant=tenant, name__iexact=clean_name).exists():
        raise AppBaseException(
            detail='A role with this name already exists in this business.',
            code='ROLE_NAME_EXISTS',
            status_code=409,
        )
    role = Role.objects.create(
        tenant=tenant,
        name=clean_name,
        description=description.strip(),
        is_system=False,
        is_owner_role=False,
        is_active=True,
    )
    if permissions:
        set_role_permissions(role, permissions)
    return role


@transaction.atomic
def duplicate_role(source_role: Role) -> Role:
    base_name = f'{source_role.name} (Copy)'
    candidate = base_name
    counter = 2
    while Role.objects.filter(tenant=source_role.tenant, name__iexact=candidate).exists():
        candidate = f'{source_role.name} (Copy {counter})'
        counter += 1

    codes = get_role_permission_codes(source_role)
    cloned = Role.objects.create(
        tenant=source_role.tenant,
        name=candidate,
        description=source_role.description,
        is_system=False,
        is_owner_role=False,
        is_active=True,
    )
    set_role_permissions(cloned, codes)
    return cloned


def delete_role_safe(role: Role) -> None:
    if role.is_system or role.is_owner_role:
        raise AppBaseException(
            detail='System-protected roles cannot be deleted.',
            code='SYSTEM_ROLE_PROTECTED',
            status_code=400,
        )
    if role.memberships.exists():
        raise AppBaseException(
            detail='Cannot delete a role while employees are assigned to it.',
            code='ROLE_IN_USE',
            status_code=400,
        )
    role.delete()
