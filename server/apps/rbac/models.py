"""
Database-driven RBAC models (`PermissionDefinition`, `Role`, `RolePermission`, `MembershipRole`).
"""

from django.db import models

from shared.utilities.models import TimeStampedModel


class PermissionDefinition(TimeStampedModel):
    """Canonical permission catalog synchronized with frontend `src/lib/permissions.ts`."""

    code = models.CharField(max_length=100, unique=True, db_index=True)
    category = models.CharField(max_length=50, db_index=True)
    action = models.CharField(max_length=20)
    resource_id = models.CharField(max_length=64)
    resource_name = models.CharField(max_length=120)
    label = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')
    is_owner_protected = models.BooleanField(default=False)

    class Meta:
        db_table = 'rbac_permission_definition'
        ordering = ('category', 'code')

    def __str__(self) -> str:
        return self.code


class Role(TimeStampedModel):
    """Tenant-scoped RBAC role (7 system roles + tenant custom roles)."""

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='roles',
    )
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True, default='')
    is_system = models.BooleanField(default=False)
    is_owner_role = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)

    permissions = models.ManyToManyField(
        PermissionDefinition,
        through='RolePermission',
        related_name='roles',
    )

    class Meta:
        db_table = 'rbac_role'
        ordering = ('-is_owner_role', '-is_system', 'name')
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name'],
                name='uq_rbac_role_tenant_name',
            ),
            models.UniqueConstraint(
                fields=['tenant'],
                condition=models.Q(is_owner_role=True),
                name='uq_rbac_single_owner_role_per_tenant',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.tenant.name}: {self.name}'


class RolePermission(TimeStampedModel):
    """Join table connecting a tenant Role to its granted PermissionDefinitions."""

    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name='role_permissions',
    )
    permission = models.ForeignKey(
        PermissionDefinition,
        on_delete=models.CASCADE,
        related_name='role_links',
    )

    class Meta:
        db_table = 'rbac_role_permission'
        constraints = [
            models.UniqueConstraint(
                fields=['role', 'permission'],
                name='uq_rbac_role_permission',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.role_id} -> {self.permission.code}'
