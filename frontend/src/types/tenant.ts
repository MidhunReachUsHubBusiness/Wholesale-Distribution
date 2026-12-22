import type { PermissionCode } from '@/lib/permissions';

export type BusinessStatus = 'active' | 'pending_setup' | 'suspended';

export type BusinessType =
  | 'Wholesale Distributor'
  | 'Manufacturer & Distributor'
  | 'Regional Stockist'
  | 'Import / Export Trading'
  | 'B2B Cash & Carry';

export interface BusinessAddress {
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
}

export interface BusinessRegistration {
  gstin?: string;
  pan?: string;
  registrationNumber?: string;
  taxRegistrationType: 'Regular GST' | 'Composition Scheme' | 'Unregistered' | 'VAT / International';
}

export interface BusinessPreferences {
  currency: string;
  timezone: string;
  financialYearStart: string;
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
  timeFormat: '12h' | '24h';
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
  businessType: BusinessType;
  category: string;
  description: string;
  email: string;
  phone: string;
  website?: string;
  contactPerson: string;
  status: BusinessStatus;
  address: BusinessAddress;
  registration: BusinessRegistration;
  preferences: BusinessPreferences;
  ownerId: string;
  planName: 'Starter' | 'Growth' | 'Enterprise';
  employeeCount: number;
  branchCount: number;
  createdAt: string;
}

export interface UserBusinessMembership {
  tenantId: string;
  tenantName: string;
  tenantLogoUrl?: string;
  tenantCategory: string;
  tenantStatus: BusinessStatus;
  roleId: string;
  roleName: string;
  permissions: PermissionCode[];
  isOwner: boolean;
  joinedAt: string;
}

export interface Branch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  type: 'Head Office' | 'Regional Hub' | 'Distribution Branch' | 'Sales Office';
  email: string;
  phone: string;
  managerName: string;
  addressLine1: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  isPrimary: boolean;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface CreateBusinessPayload {
  // Step 1
  name: string;
  businessType: BusinessType;
  category: string;
  description: string;
  logoUrl?: string;
  // Step 2
  email: string;
  phone: string;
  website?: string;
  contactPerson: string;
  // Step 3
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  // Step 4
  gstin?: string;
  pan?: string;
  registrationNumber?: string;
  // Step 5
  currency: string;
  timezone: string;
  financialYearStart: string;
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
}

export interface BranchPayload {
  name: string;
  code: string;
  type: Branch['type'];
  email: string;
  phone: string;
  managerName: string;
  addressLine1: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  isPrimary: boolean;
  status: 'active' | 'inactive';
}
