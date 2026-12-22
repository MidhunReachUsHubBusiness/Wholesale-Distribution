import type { BusinessStatus } from './tenant';

export interface PlatformMetrics {
  totalBusinesses: number;
  activeBusinesses: number;
  suspendedBusinesses: number;
  totalUsers: number;
  verifiedUsers: number;
  pendingOnboarding: number;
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

export interface SubscriptionPlanOverview {
  id: string;
  name: 'Starter' | 'Growth' | 'Enterprise';
  monthlyPriceLabel: string;
  maxEmployees: string;
  maxBranches: string;
  activeTenantCount: number;
  highlights: string[];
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
