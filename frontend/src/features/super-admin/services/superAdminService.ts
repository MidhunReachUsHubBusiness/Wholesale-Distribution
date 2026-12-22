import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch } from '@/services/api/httpClient';
import type { User } from '@/types/auth';
import type {
  PlatformAuditLogEntry,
  PlatformIntegrationItem,
  PlatformMetrics,
  PlatformSettings,
  PlatformTenantSummary,
  PlatformTenantUsageRow,
  PlatformUserSummary,
  SubscriptionPlanOverview,
  TenantSubscriptionRecord,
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

  async listPlans(): Promise<SubscriptionPlanOverview[]> {
    return apiGet<SubscriptionPlanOverview[]>(API_ENDPOINTS.superAdmin.plans);
  },

  async updatePlan(
    planId: string,
    payload: Partial<
      Pick<
        SubscriptionPlanOverview,
        'monthlyPriceLabel' | 'maxEmployeesLimit' | 'maxBranchesLimit' | 'enabledFeatures' | 'isActive'
      >
    >,
  ): Promise<SubscriptionPlanOverview> {
    return apiPatch(API_ENDPOINTS.superAdmin.planDetail(planId), payload);
  },

  async listTenantSubscriptions(): Promise<TenantSubscriptionRecord[]> {
    return apiGet<TenantSubscriptionRecord[]>(API_ENDPOINTS.superAdmin.tenantSubscriptions);
  },

  async updateTenantSubscription(
    tenantId: string,
    payload: Partial<Pick<TenantSubscriptionRecord, 'planName' | 'billingStatus' | 'billingCycle'>>,
  ): Promise<TenantSubscriptionRecord> {
    return apiPatch(API_ENDPOINTS.superAdmin.tenantSubscriptionDetail(tenantId), payload);
  },

  async listUsageMonitoring(): Promise<PlatformTenantUsageRow[]> {
    return apiGet<PlatformTenantUsageRow[]>(API_ENDPOINTS.superAdmin.usage);
  },

  async listIntegrations(): Promise<PlatformIntegrationItem[]> {
    return apiGet<PlatformIntegrationItem[]>(API_ENDPOINTS.superAdmin.integrations);
  },

  async updateIntegration(
    key: string,
    payload: Partial<Pick<PlatformIntegrationItem, 'status'>>,
  ): Promise<PlatformIntegrationItem> {
    return apiPatch(API_ENDPOINTS.superAdmin.integrationDetail(key), payload);
  },

  async listAuditLogs(params?: { search?: string; status?: string }): Promise<PlatformAuditLogEntry[]> {
    return apiGet<PlatformAuditLogEntry[]>(API_ENDPOINTS.superAdmin.auditLogs, { params });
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
