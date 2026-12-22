import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { CreateRolePayload, Role, UpdateRolePayload } from '@/types/rbac';

export const roleService = {
  async list(tenantId: string): Promise<Role[]> {
    return apiGet<Role[]>(API_ENDPOINTS.roles.list(tenantId));
  },

  async create(tenantId: string, payload: CreateRolePayload): Promise<Role> {
    return apiPost<Role, CreateRolePayload>(API_ENDPOINTS.roles.create(tenantId), payload);
  },

  async update(tenantId: string, roleId: string, payload: UpdateRolePayload): Promise<Role> {
    return apiPatch<Role, UpdateRolePayload>(
      API_ENDPOINTS.roles.update(tenantId, roleId),
      payload,
    );
  },

  async duplicate(tenantId: string, roleId: string): Promise<Role> {
    return apiPost<Role>(API_ENDPOINTS.roles.duplicate(tenantId, roleId));
  },

  async remove(tenantId: string, roleId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.roles.delete(tenantId, roleId));
  },
};
