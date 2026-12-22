import type { BusinessStatus } from './tenant';

export interface PlatformMetrics {
  totalBusinesses: number;
  activeBusinesses: number;
  suspendedBusinesses: number;
  totalUsers: number;
  verifiedUsers: number;
  pendingOnboarding: number;
  totalAutomationExecutions?: number;
  totalDomainEvents?: number;
}

export interface PlatformTenantSummary {
  id: string;
  name: string;
  category: string;
  ownerName: string;
  ownerEmail: string;
  planName: 'Starter' | 'Growth' | 'Enterprise';
  status: BusinessStatus;
  employeeCount: number;
  branchCount: number;
  country: string;
  createdAt: string;
}

export interface PlatformUserSummary {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  isPlatformAdmin: boolean;
  emailVerified: boolean;
  status: 'active' | 'inactive' | 'suspended';
  businessCount: number;
  createdAt: string;
  lastLoginAt?: string;
}

export type PlatformFeatureKey =
  | 'inventory_batches'
  | 'fulfilment'
  | 'double_entry_accounting'
  | 'logistics'
  | 'automation'
  | 'analytics_executive'
  | 'analytics_forecasting'
  | 'custom_reports';

export interface SubscriptionPlanOverview {
  id: string;
  name: 'Starter' | 'Growth' | 'Enterprise';
  monthlyPriceLabel: string;
  maxEmployees: string;
  maxBranches: string;
  maxEmployeesLimit: number;
  maxBranchesLimit: number;
  enabledFeatures: PlatformFeatureKey[];
  isActive: boolean;
  /** Phase 6 mock plan definition only — no live payment gateway connected. */
  isMockBilling: true;
  activeTenantCount: number;
  highlights: string[];
}

export interface TenantSubscriptionRecord {
  id: string;
  tenantId: string;
  tenantName: string;
  planId: string;
  planName: 'Starter' | 'Growth' | 'Enterprise';
  billingStatus: 'active_mock' | 'trial_mock' | 'past_due_mock' | 'suspended';
  billingCycle: 'monthly' | 'annual';
  seatLimit: number;
  branchLimit: number;
  currentSeats: number;
  currentBranches: number;
  renewalDate: string;
  enabledFeatures: PlatformFeatureKey[];
  isMockBilling: true;
  updatedAt: string;
}

export interface PlatformTenantUsageRow {
  tenantId: string;
  tenantName: string;
  planName: 'Starter' | 'Growth' | 'Enterprise';
  status: BusinessStatus;
  currency: string;
  timezone: string;
  employeeCount: number;
  branchCount: number;
  warehouseCount: number;
  skuCount: number;
  salesOrderCount: number;
  purchaseOrderCount: number;
  invoiceCount: number;
  deliveryTaskCount: number;
  automationExecutionCount: number;
  communicationLogCount: number;
  domainEventCount: number;
  lastActivityAt: string;
}

export interface PlatformIntegrationItem {
  key: string;
  name: string;
  category: 'messaging' | 'billing' | 'erp_sync';
  status: 'mock_active' | 'not_connected' | 'maintenance';
  isMockIntegration: true;
  enabledTenantsCount: number;
  description: string;
  lastCheckedAt: string;
}

export interface PlatformAuditLogEntry {
  id: string;
  eventType: string;
  actorUserId: string;
  actorEmail: string;
  actorName: string;
  targetTenantId?: string;
  targetTenantName?: string;
  summary: string;
  status: 'success' | 'warning';
  occurredAt: string;
}

export interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  defaultTrialDays: number;
  allowSelfRegistration: boolean;
  requireEmailVerification: boolean;
  maintenanceMode: boolean;
  sessionTimeoutMinutes: number;
}
