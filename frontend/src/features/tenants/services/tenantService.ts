import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { AppNotification } from '@/types/api';
import type {
  Branch,
  BranchPayload,
  CreateBusinessPayload,
  Tenant,
  UserBusinessMembership,
} from '@/types/tenant';

export interface CreateBusinessResponse {
  tenant: Tenant;
  membership: UserBusinessMembership;
}

export const tenantService = {
  async listMyBusinesses(): Promise<UserBusinessMembership[]> {
    return apiGet<UserBusinessMembership[]>(API_ENDPOINTS.tenants.list);
  },

  async createBusiness(payload: CreateBusinessPayload): Promise<CreateBusinessResponse> {
    return apiPost<CreateBusinessResponse, CreateBusinessPayload>(
      API_ENDPOINTS.tenants.create,
      payload,
    );
  },

  async getBusinessDetails(tenantId: string): Promise<Tenant> {
    return apiGet<Tenant>(API_ENDPOINTS.tenants.detail(tenantId));
  },

  async updateBusiness(tenantId: string, payload: Partial<Tenant>): Promise<Tenant> {
    return apiPatch<Tenant, Partial<Tenant>>(API_ENDPOINTS.tenants.update(tenantId), payload);
  },

  async listBranches(tenantId: string): Promise<Branch[]> {
    return apiGet<Branch[]>(API_ENDPOINTS.tenants.branches(tenantId));
  },

  async createBranch(tenantId: string, payload: BranchPayload): Promise<Branch> {
    return apiPost<Branch, BranchPayload>(API_ENDPOINTS.tenants.branches(tenantId), payload);
  },

  async updateBranch(
    tenantId: string,
    branchId: string,
    payload: Partial<BranchPayload>,
  ): Promise<Branch> {
    return apiPatch<Branch, Partial<BranchPayload>>(
      API_ENDPOINTS.tenants.branchDetail(tenantId, branchId),
      payload,
    );
  },

  async deleteBranch(tenantId: string, branchId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.tenants.branchDetail(tenantId, branchId));
  },

  async listNotifications(tenantId: string): Promise<AppNotification[]> {
    return apiGet<AppNotification[]>(API_ENDPOINTS.tenants.notifications(tenantId));
  },

  async markNotificationRead(tenantId: string, notificationId: string): Promise<void> {
    await apiPost(API_ENDPOINTS.tenants.markNotificationRead(tenantId, notificationId));
  },
};
