import type { PermissionCode } from '@/lib/permissions';

export interface Role {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  isSystem: boolean;
  isOwnerRole: boolean;
  permissions: PermissionCode[];
  employeeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRolePayload {
  name: string;
  description: string;
  permissions?: PermissionCode[];
}

export interface UpdateRolePayload {
  name: string;
  description: string;
}

export interface UpdateRolePermissionsPayload {
  roleId: string;
  permissions: PermissionCode[];
}
