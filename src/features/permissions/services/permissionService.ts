import type {
  PermissionCategoryMeta,
  PermissionCode,
  PermissionResourceRow,
} from '@/lib/permissions';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch } from '@/services/api/httpClient';
import type { Role, UpdateRolePermissionsPayload } from '@/types/rbac';

export interface PermissionCatalogResponse {
  categories: PermissionCategoryMeta[];
  rows: PermissionResourceRow[];
  allCodes: PermissionCode[];
  ownerProtectedCodes: PermissionCode[];
}

export const permissionService = {
  async getCatalog(tenantId: string): Promise<PermissionCatalogResponse> {
    return apiGet<PermissionCatalogResponse>(API_ENDPOINTS.roles.permissions(tenantId));
  },

  async updateRolePermissions(
    tenantId: string,
    payload: UpdateRolePermissionsPayload,
  ): Promise<Role> {
    return apiPatch<Role, UpdateRolePermissionsPayload>(
      API_ENDPOINTS.roles.rolePermissions(tenantId, payload.roleId),
      payload,
    );
  },
};
