import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch } from '@/services/api/httpClient';
import type { User } from '@/types/auth';
import type {
  PlatformMetrics,
  PlatformSettings,
  PlatformTenantSummary,
  PlatformUserSummary,
  SubscriptionPlanOverview,
} from '@/types/superAdmin';
import type { Branch, BusinessStatus, Tenant } from '@/types/tenant';

export interface PlatformBusinessDetailResponse {
  tenant: Tenant;
  owner: User | null;
  branches: Branch[];
}

export const superAdminService = {
  async getMetrics(): Promise<PlatformMetrics> {
    return apiGet<PlatformMetrics>(API_ENDPOINTS.superAdmin.metrics);
  },

  async listBusinesses(): Promise<PlatformTenantSummary[]> {
    return apiGet<PlatformTenantSummary[]>(API_ENDPOINTS.superAdmin.businesses);
  },

  async getBusinessDetail(tenantId: string): Promise<PlatformBusinessDetailResponse> {
    return apiGet<PlatformBusinessDetailResponse>(
      API_ENDPOINTS.superAdmin.businessDetail(tenantId),
    );
  },

  async updateBusinessStatus(tenantId: string, status: BusinessStatus): Promise<Tenant> {
    return apiPatch<Tenant, { status: BusinessStatus }>(
      API_ENDPOINTS.superAdmin.updateBusinessStatus(tenantId),
      { status },
    );
  },

  async listUsers(): Promise<PlatformUserSummary[]> {
    return apiGet<PlatformUserSummary[]>(API_ENDPOINTS.superAdmin.users);
  },

  async listSubscriptions(): Promise<SubscriptionPlanOverview[]> {
    return apiGet<SubscriptionPlanOverview[]>(API_ENDPOINTS.superAdmin.subscriptions);
  },

  async getPlatformSettings(): Promise<PlatformSettings> {
    return apiGet<PlatformSettings>(API_ENDPOINTS.superAdmin.settings);
  },

  async updatePlatformSettings(payload: PlatformSettings): Promise<PlatformSettings> {
    return apiPatch<PlatformSettings, PlatformSettings>(
      API_ENDPOINTS.superAdmin.settings,
      payload,
    );
  },
};
