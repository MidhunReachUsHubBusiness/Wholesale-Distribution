import {
  ALL_PERMISSION_CODES,
  OWNER_PROTECTED_PERMISSIONS,
  type PermissionCode,
} from '@/lib/permissions';
import type { AppNotification } from '@/types/api';
import type { User } from '@/types/auth';
import type { Employee } from '@/types/employee';
import type { Invitation } from '@/types/invitation';
import type { Role } from '@/types/rbac';
import type { BusinessSettings } from '@/types/settings';
import type { PlatformSettings, SubscriptionPlanOverview } from '@/types/superAdmin';
import type { Branch, Tenant, UserBusinessMembership } from '@/types/tenant';
import {
  createPhase2SeedData,
  type Phase2DatabaseSlice,
} from './phase2Seed';
import {
  createPhase3SeedData,
  type Phase3DatabaseSlice,
} from './phase3Seed';
import {
  createEmptyPhase4Slice,
  seedInitialAccountingState,
  type Phase4DatabaseSlice,
} from './phase4Seed';
import {
  createEmptyPhase5Slice,
  seedInitialPhase5State,
  type Phase5DatabaseSlice,
} from './phase5Seed';
import {
  createEmptyPhase6Slice,
  seedInitialPhase6State,
  type Phase6DatabaseSlice,
} from './phase6Seed';

export interface MockCredentialRecord {
  userId: string;
  email: string;
  password: string;
}

export interface MockDatabaseState
  extends Phase2DatabaseSlice,
    Phase3DatabaseSlice,
    Phase4DatabaseSlice,
    Phase5DatabaseSlice,
    Phase6DatabaseSlice {
  users: User[];
  credentials: MockCredentialRecord[];
  activeUserId: string | null;
  pendingVerificationEmail: string | null;
  verificationCodes: Record<string, string>;
  resetTokens: Record<string, string>;
  tenants: Tenant[];
  branches: Branch[];
  roles: Role[];
  employees: Employee[];
  invitations: Invitation[];
  settingsByTenant: Record<string, BusinessSettings>;
  notifications: AppNotification[];
  platformSettings: PlatformSettings;
  subscriptionPlans: SubscriptionPlanOverview[];
}

const SESSION_UID_KEY = 'vantix_mock_session_uid';

export function buildDefaultRolesForTenant(tenantId: string, nowIso: string): Role[] {
  return [
    {
      id: `role-${tenantId}-owner`,
      tenantId,
      name: 'Business Owner',
      description: 'Full administrative control over company profile, team, roles, and settings.',
      isSystem: true,
      isOwnerRole: true,
      permissions: [...ALL_PERMISSION_CODES],
      employeeCount: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `role-${tenantId}-manager`,
      tenantId,
      name: 'Business Manager',
      description: 'Manages daily branch operations, team members, catalogue, partners, warehouses, and inventory.',
      isSystem: true,
      isOwnerRole: false,
      permissions: [
        'business.view',
        'business.update',
        'branches.view',
        'branches.create',
        'branches.update',
        'branches.manage',
        'employees.view',
        'employees.create',
        'employees.update',
        'employees.deactivate',
        'invitations.view',
        'invitations.create',
        'invitations.revoke',
        'roles.view',
        'settings.view',
        'settings.update',
        'products.view',
        'products.create',
        'products.update',
        'products.delete',
        'products.export',
        'suppliers.view',
        'suppliers.create',
        'suppliers.update',
        'suppliers.delete',
        'suppliers.export',
        'customers.view',
        'customers.create',
        'customers.update',
        'customers.delete',
        'customers.export',
        'warehouses.view',
        'warehouses.create',
        'warehouses.update',
        'warehouses.manage_locations',
        'inventory.view',
        'inventory.adjust',
        'inventory.transfer',
        'inventory.approve_transfer',
        'inventory.view_movements',
        'inventory.manage_batches',
        'inventory.create_requisition',
        'purchases.view',
        'purchases.create_requisition',
        'purchases.approve_requisition',
        'purchases.manage_quotations',
        'purchases.create_order',
        'purchases.approve_order',
        'purchases.send_order',
        'purchases.receive_goods',
        'purchases.manage_bills',
        'purchases.record_payments',
        'sales.view',
        'sales.create_quotation',
        'sales.approve_discount',
        'sales.create_order',
        'sales.confirm_order',
        'sales.cancel_order',
        'sales.manage_invoices',
        'sales.record_payments',
        'fulfilment.view',
        'fulfilment.assign_picking',
        'fulfilment.perform_picking',
        'fulfilment.manage_packing',
        'fulfilment.prepare_dispatch',
        'fulfilment.dispatch_orders',
        'returns.view',
        'returns.create',
        'returns.approve',
        'returns.inspect',
        'returns.process',
        'returns.manage_replacements',
        'finance.view',
        'finance.view_journals',
        'finance.create_journal',
        'finance.post_journal',
        'finance.view_periods',
        'finance.view_subledgers',
        'finance.view_expenses',
        'finance.manage_expenses',
        'finance.approve_expenses',
        'finance.view_reports',
        'finance.export_reports',
        'finance.view_tax_reports',
        'logistics.view',
        'logistics.assign_driver',
        'logistics.update_delivery',
        'logistics.manage_routes',
        'communications.view',
        'communications.send',
        'communications.manage_providers',
        'automation.view',
        'automation.manage_rules',
        'automation.retry_execution',
        'analytics.view_executive',
        'analytics.view_forecasting',
        'analytics.build_reports',
        'analytics.export_reports',
        'analytics.view_insights',
      ],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `role-${tenantId}-sales`,
      tenantId,
      name: 'Sales Executive',
      description: 'Handles product catalogue, B2B customer accounts, quotations, and sales orders.',
      isSystem: true,
      isOwnerRole: false,
      permissions: [
        'business.view',
        'branches.view',
        'employees.view',
        'products.view',
        'products.export',
        'customers.view',
        'customers.create',
        'customers.update',
        'customers.export',
        'inventory.view',
        'sales.view',
        'sales.create_quotation',
        'sales.create_order',
        'sales.confirm_order',
        'returns.view',
        'returns.create',
        'returns.manage_replacements',
        'logistics.view',
        'communications.view',
        'communications.send',
        'automation.view',
        'analytics.view_executive',
        'analytics.view_insights',
      ],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `role-${tenantId}-purchase`,
      tenantId,
      name: 'Purchase Manager',
      description: 'Oversees requisitions, supplier quotations, purchase orders, and receiving visibility.',
      isSystem: true,
      isOwnerRole: false,
      permissions: [
        'business.view',
        'branches.view',
        'employees.view',
        'products.view',
        'products.create',
        'products.update',
        'products.export',
        'suppliers.view',
        'suppliers.create',
        'suppliers.update',
        'suppliers.export',
        'warehouses.view',
        'inventory.view',
        'inventory.view_movements',
        'inventory.create_requisition',
        'purchases.view',
        'purchases.create_requisition',
        'purchases.approve_requisition',
        'purchases.manage_quotations',
        'purchases.create_order',
        'purchases.send_order',
        'purchases.receive_goods',
        'purchases.manage_bills',
        'returns.view',
        'returns.create',
        'logistics.view',
        'communications.view',
        'communications.send',
        'automation.view',
        'analytics.view_executive',
        'analytics.view_forecasting',
      ],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `role-${tenantId}-warehouse`,
      tenantId,
      name: 'Warehouse Manager',
      description: 'Directs warehouses, bins, GRN receiving, picking, packing, dispatch, and return inspections.',
      isSystem: true,
      isOwnerRole: false,
      permissions: [
        'business.view',
        'branches.view',
        'branches.manage',
        'employees.view',
        'products.view',
        'suppliers.view',
        'warehouses.view',
        'warehouses.create',
        'warehouses.update',
        'warehouses.manage_locations',
        'inventory.view',
        'inventory.adjust',
        'inventory.transfer',
        'inventory.approve_transfer',
        'inventory.view_movements',
        'inventory.manage_batches',
        'inventory.create_requisition',
        'purchases.view',
        'purchases.receive_goods',
        'fulfilment.view',
        'fulfilment.assign_picking',
        'fulfilment.perform_picking',
        'fulfilment.manage_packing',
        'fulfilment.prepare_dispatch',
        'fulfilment.dispatch_orders',
        'returns.view',
        'returns.inspect',
        'returns.process',
        'logistics.view',
        'logistics.assign_driver',
        'logistics.update_delivery',
        'logistics.manage_routes',
        'communications.view',
        'automation.view',
        'analytics.view_executive',
        'analytics.view_forecasting',
      ],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `role-${tenantId}-accountant`,
      tenantId,
      name: 'Accountant',
      description: 'Manages sales invoices, purchase bills, payment collections, credit/debit notes, and tax records.',
      isSystem: true,
      isOwnerRole: false,
      permissions: [
        'business.view',
        'branches.view',
        'employees.view',
        'settings.view',
        'products.view',
        'products.export',
        'suppliers.view',
        'suppliers.export',
        'customers.view',
        'customers.export',
        'inventory.view',
        'inventory.view_movements',
        'purchases.view',
        'purchases.manage_bills',
        'purchases.record_payments',
        'sales.view',
        'sales.manage_invoices',
        'sales.record_payments',
        'returns.view',
        'finance.view',
        'finance.manage_accounts',
        'finance.view_journals',
        'finance.create_journal',
        'finance.post_journal',
        'finance.reverse_journal',
        'finance.view_periods',
        'finance.manage_periods',
        'finance.view_subledgers',
        'finance.manage_bank_accounts',
        'finance.reconcile',
        'finance.view_expenses',
        'finance.manage_expenses',
        'finance.approve_expenses',
        'finance.view_reports',
        'finance.export_reports',
        'finance.view_tax_reports',
        'communications.view',
        'communications.send',
        'automation.view',
        'analytics.view_executive',
        'analytics.build_reports',
        'analytics.export_reports',
      ],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `role-${tenantId}-delivery`,
      tenantId,
      name: 'Delivery Staff',
      description: 'Executes assigned dispatch runs and delivery confirmation handoffs.',
      isSystem: true,
      isOwnerRole: false,
      permissions: [
        'business.view',
        'branches.view',
        'fulfilment.view',
        'fulfilment.dispatch_orders',
        'logistics.view',
        'logistics.update_delivery',
        'communications.view',
      ],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

function createInitialState(): MockDatabaseState {
  const now = '2026-10-15T09:00:00.000Z';

  const users: User[] = [
    {
      id: 'user-owner-1',
      fullName: 'Aarav Mehta',
      email: 'aarav@apexwholesale.in',
      phone: '+91 98201 44510',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2025-11-04T10:00:00.000Z',
      lastLoginAt: '2026-12-21T08:15:00.000Z',
    },
    {
      id: 'user-admin-1',
      fullName: 'Elena Vance',
      email: 'admin@vantix.io',
      phone: '+1 (415) 890-2211',
      emailVerified: true,
      isPlatformAdmin: true,
      status: 'active',
      createdAt: '2025-01-12T08:00:00.000Z',
      lastLoginAt: '2026-12-22T05:30:00.000Z',
    },
    {
      id: 'user-sales-1',
      fullName: 'Rohan Kapoor',
      email: 'rohan@apexwholesale.in',
      phone: '+91 98190 77421',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-01-18T11:30:00.000Z',
      lastLoginAt: '2026-12-20T14:10:00.000Z',
    },
    {
      id: 'user-unverified-1',
      fullName: 'Priya Nair',
      email: 'priya@newdistro.com',
      phone: '+91 97400 33120',
      emailVerified: false,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-12-18T09:00:00.000Z',
    },
    {
      id: 'user-emp-2',
      fullName: 'Neha Deshmukh',
      email: 'neha@apexwholesale.in',
      phone: '+91 98230 11224',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-02-02T09:00:00.000Z',
    },
    {
      id: 'user-emp-3',
      fullName: 'Karan Malhotra',
      email: 'karan@apexwholesale.in',
      phone: '+91 98111 66780',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-03-11T09:00:00.000Z',
    },
    {
      id: 'user-emp-4',
      fullName: 'Sneha Iyer',
      email: 'sneha@apexwholesale.in',
      phone: '+91 99002 55312',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-04-08T09:00:00.000Z',
    },
    {
      id: 'user-emp-5',
      fullName: 'Vikram Singh',
      email: 'vikram@horizonbuild.in',
      phone: '+91 98450 22319',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-01-05T09:00:00.000Z',
    },
    {
      id: 'user-emp-6',
      fullName: 'Deepak Joshi',
      email: 'deepak@apexwholesale.in',
      phone: '+91 97654 19823',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-05-14T09:00:00.000Z',
    },
    {
      id: 'user-emp-7',
      fullName: 'Ananya Chatterjee',
      email: 'ananya@apexwholesale.in',
      phone: '+91 98301 74125',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'inactive',
      createdAt: '2026-06-01T09:00:00.000Z',
    },
    {
      id: 'user-emp-8',
      fullName: 'Imran Qureshi',
      email: 'imran@apexwholesale.in',
      phone: '+91 98220 98112',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-07-19T09:00:00.000Z',
    },
    {
      id: 'user-emp-9',
      fullName: 'Meera Krishnan',
      email: 'meera@metropharma.in',
      phone: '+91 98801 45219',
      emailVerified: true,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: '2026-02-20T09:00:00.000Z',
    },
  ];

  const credentials: MockCredentialRecord[] = [
    { userId: 'user-owner-1', email: 'aarav@apexwholesale.in', password: 'Password@123' },
    { userId: 'user-admin-1', email: 'admin@vantix.io', password: 'Admin@123' },
    { userId: 'user-sales-1', email: 'rohan@apexwholesale.in', password: 'Password@123' },
    { userId: 'user-unverified-1', email: 'priya@newdistro.com', password: 'Password@123' },
    { userId: 'user-emp-2', email: 'neha@apexwholesale.in', password: 'Password@123' },
    { userId: 'user-emp-9', email: 'meera@metropharma.in', password: 'Password@123' },
  ];

  const tenants: Tenant[] = [
    {
      id: 'tenant-1',
      name: 'Apex FMCG Distributors Pvt Ltd',
      slug: 'apex-fmcg-distributors',
      businessType: 'Wholesale Distributor',
      category: 'FMCG & Consumer Goods',
      description:
        'Regional wholesale distribution house supplying packaged foods, beverages, and personal care across Western India.',
      email: 'operations@apexwholesale.in',
      phone: '+91 22 4890 1200',
      website: 'https://apexwholesale.in',
      contactPerson: 'Aarav Mehta',
      status: 'active',
      address: {
        addressLine1: 'Plot 42, MIDC Logistics Park, Andheri East',
        addressLine2: 'Phase II, Near Saki Naka Hub',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        postalCode: '400093',
      },
      registration: {
        gstin: '27AABCA1234F1Z5',
        pan: 'AABCA1234F',
        registrationNumber: 'U51909MH2020PTC341290',
        taxRegistrationType: 'Regular GST',
      },
      preferences: {
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        financialYearStart: 'April',
        dateFormat: 'DD/MM/YYYY',
        timeFormat: '12h',
      },
      ownerId: 'user-owner-1',
      planName: 'Enterprise',
      employeeCount: 8,
      branchCount: 2,
      createdAt: '2025-11-04T10:15:00.000Z',
    },
    {
      id: 'tenant-2',
      name: 'Metro Pharma & Surgical Supply',
      slug: 'metro-pharma-surgical',
      businessType: 'Regional Stockist',
      category: 'Pharmaceuticals & Healthcare',
      description:
        'Authorized cold-chain and medical consumables stockist serving multi-specialty clinics and retail pharmacies.',
      email: 'desk@metropharma.in',
      phone: '+91 80 4123 8900',
      website: 'https://metropharma.in',
      contactPerson: 'Meera Krishnan',
      status: 'active',
      address: {
        addressLine1: '18 Industrial Estate, Peenya Stage III',
        addressLine2: 'Block C',
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        postalCode: '560058',
      },
      registration: {
        gstin: '29AABCM8812K1Z2',
        pan: 'AABCM8812K',
        registrationNumber: 'KA-BLR-2021-9811',
        taxRegistrationType: 'Regular GST',
      },
      preferences: {
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        financialYearStart: 'April',
        dateFormat: 'DD MMM YYYY',
        timeFormat: '24h',
      },
      ownerId: 'user-emp-9',
      planName: 'Growth',
      employeeCount: 3,
      branchCount: 1,
      createdAt: '2026-02-20T09:30:00.000Z',
    },
    {
      id: 'tenant-3',
      name: 'Horizon Building Materials Co.',
      slug: 'horizon-building-materials',
      businessType: 'B2B Cash & Carry',
      category: 'Hardware & Construction',
      description:
        'Bulk supplier of electrical conduits, industrial fasteners, and commercial plumbing hardware.',
      email: 'contact@horizonbuild.in',
      phone: '+91 11 4501 3300',
      website: 'https://horizonbuild.in',
      contactPerson: 'Vikram Singh',
      status: 'active',
      address: {
        addressLine1: 'Sector 18, Okhla Industrial Area',
        city: 'New Delhi',
        state: 'Delhi',
        country: 'India',
        postalCode: '110020',
      },
      registration: {
        gstin: '07AABCH7721Q1Z9',
        pan: 'AABCH7721Q',
        registrationNumber: 'DL-2023-44012',
        taxRegistrationType: 'Regular GST',
      },
      preferences: {
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        financialYearStart: 'April',
        dateFormat: 'DD/MM/YYYY',
        timeFormat: '12h',
      },
      ownerId: 'user-emp-5',
      planName: 'Starter',
      employeeCount: 2,
      branchCount: 1,
      createdAt: '2026-03-14T12:00:00.000Z',
    },
  ];

  const branches: Branch[] = [
    {
      id: 'branch-1',
      tenantId: 'tenant-1',
      name: 'Mumbai Central Hub',
      code: 'BOM-HQ',
      type: 'Head Office',
      email: 'mumbai@apexwholesale.in',
      phone: '+91 22 4890 1200',
      managerName: 'Neha Deshmukh',
      addressLine1: 'Plot 42, MIDC Logistics Park, Andheri East',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      postalCode: '400093',
      isPrimary: true,
      status: 'active',
      createdAt: '2025-11-04T10:15:00.000Z',
    },
    {
      id: 'branch-2',
      tenantId: 'tenant-1',
      name: 'Pune West Distribution Depot',
      code: 'PNQ-02',
      type: 'Distribution Branch',
      email: 'pune@apexwholesale.in',
      phone: '+91 20 6712 4400',
      managerName: 'Karan Malhotra',
      addressLine1: 'Gate 9, Chakan Industrial Corridor',
      city: 'Pune',
      state: 'Maharashtra',
      country: 'India',
      postalCode: '410501',
      isPrimary: false,
      status: 'active',
      createdAt: '2026-01-22T10:15:00.000Z',
    },
    {
      id: 'branch-3',
      tenantId: 'tenant-2',
      name: 'Bengaluru Cold-Chain HQ',
      code: 'BLR-HQ',
      type: 'Head Office',
      email: 'blr@metropharma.in',
      phone: '+91 80 4123 8900',
      managerName: 'Meera Krishnan',
      addressLine1: '18 Industrial Estate, Peenya Stage III',
      city: 'Bengaluru',
      state: 'Karnataka',
      country: 'India',
      postalCode: '560058',
      isPrimary: true,
      status: 'active',
      createdAt: '2026-02-20T09:30:00.000Z',
    },
    {
      id: 'branch-4',
      tenantId: 'tenant-3',
      name: 'Okhla Main Yard',
      code: 'DEL-HQ',
      type: 'Head Office',
      email: 'delhi@horizonbuild.in',
      phone: '+91 11 4501 3300',
      managerName: 'Vikram Singh',
      addressLine1: 'Sector 18, Okhla Industrial Area',
      city: 'New Delhi',
      state: 'Delhi',
      country: 'India',
      postalCode: '110020',
      isPrimary: true,
      status: 'active',
      createdAt: '2026-03-14T12:00:00.000Z',
    },
  ];

  const roles: Role[] = [
    ...buildDefaultRolesForTenant('tenant-1', now),
    ...buildDefaultRolesForTenant('tenant-2', now),
    ...buildDefaultRolesForTenant('tenant-3', now),
  ];

  const employees: Employee[] = [
    {
      id: 'emp-1',
      tenantId: 'tenant-1',
      userId: 'user-owner-1',
      fullName: 'Aarav Mehta',
      email: 'aarav@apexwholesale.in',
      phone: '+91 98201 44510',
      roleId: 'role-tenant-1-owner',
      roleName: 'Business Owner',
      department: 'Executive',
      branchName: 'Mumbai Central Hub',
      status: 'active',
      isOwner: true,
      dateJoined: '2025-11-04T10:15:00.000Z',
    },
    {
      id: 'emp-2',
      tenantId: 'tenant-1',
      userId: 'user-emp-2',
      fullName: 'Neha Deshmukh',
      email: 'neha@apexwholesale.in',
      phone: '+91 98230 11224',
      roleId: 'role-tenant-1-manager',
      roleName: 'Business Manager',
      department: 'Operations',
      branchName: 'Mumbai Central Hub',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-02-02T09:00:00.000Z',
    },
    {
      id: 'emp-3',
      tenantId: 'tenant-1',
      userId: 'user-sales-1',
      fullName: 'Rohan Kapoor',
      email: 'rohan@apexwholesale.in',
      phone: '+91 98190 77421',
      roleId: 'role-tenant-1-sales',
      roleName: 'Sales Executive',
      department: 'Sales',
      branchName: 'Mumbai Central Hub',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-01-18T11:30:00.000Z',
    },
    {
      id: 'emp-4',
      tenantId: 'tenant-1',
      userId: 'user-emp-3',
      fullName: 'Karan Malhotra',
      email: 'karan@apexwholesale.in',
      phone: '+91 98111 66780',
      roleId: 'role-tenant-1-warehouse',
      roleName: 'Warehouse Manager',
      department: 'Warehouse',
      branchName: 'Pune West Distribution Depot',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-03-11T09:00:00.000Z',
    },
    {
      id: 'emp-5',
      tenantId: 'tenant-1',
      userId: 'user-emp-4',
      fullName: 'Sneha Iyer',
      email: 'sneha@apexwholesale.in',
      phone: '+91 99002 55312',
      roleId: 'role-tenant-1-accountant',
      roleName: 'Accountant',
      department: 'Finance',
      branchName: 'Mumbai Central Hub',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-04-08T09:00:00.000Z',
    },
    {
      id: 'emp-6',
      tenantId: 'tenant-1',
      userId: 'user-emp-6',
      fullName: 'Deepak Joshi',
      email: 'deepak@apexwholesale.in',
      phone: '+91 97654 19823',
      roleId: 'role-tenant-1-purchase',
      roleName: 'Purchase Manager',
      department: 'Procurement',
      branchName: 'Mumbai Central Hub',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-05-14T09:00:00.000Z',
    },
    {
      id: 'emp-7',
      tenantId: 'tenant-1',
      userId: 'user-emp-7',
      fullName: 'Ananya Chatterjee',
      email: 'ananya@apexwholesale.in',
      phone: '+91 98301 74125',
      roleId: 'role-tenant-1-sales',
      roleName: 'Sales Executive',
      department: 'Sales',
      branchName: 'Pune West Distribution Depot',
      status: 'inactive',
      isOwner: false,
      dateJoined: '2026-06-01T09:00:00.000Z',
    },
    {
      id: 'emp-8',
      tenantId: 'tenant-1',
      userId: 'user-emp-8',
      fullName: 'Imran Qureshi',
      email: 'imran@apexwholesale.in',
      phone: '+91 98220 98112',
      roleId: 'role-tenant-1-delivery',
      roleName: 'Delivery Staff',
      department: 'Logistics',
      branchName: 'Pune West Distribution Depot',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-07-19T09:00:00.000Z',
    },
    // Tenant 2 employees (Aarav is Business Manager here to demonstrate role changes on switch!)
    {
      id: 'emp-9',
      tenantId: 'tenant-2',
      userId: 'user-emp-9',
      fullName: 'Meera Krishnan',
      email: 'meera@metropharma.in',
      phone: '+91 98801 45219',
      roleId: 'role-tenant-2-owner',
      roleName: 'Business Owner',
      department: 'Executive',
      branchName: 'Bengaluru Cold-Chain HQ',
      status: 'active',
      isOwner: true,
      dateJoined: '2026-02-20T09:30:00.000Z',
    },
    {
      id: 'emp-10',
      tenantId: 'tenant-2',
      userId: 'user-owner-1',
      fullName: 'Aarav Mehta',
      email: 'aarav@apexwholesale.in',
      phone: '+91 98201 44510',
      roleId: 'role-tenant-2-manager',
      roleName: 'Business Manager',
      department: 'Operations',
      branchName: 'Bengaluru Cold-Chain HQ',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-04-12T10:00:00.000Z',
    },
    {
      id: 'emp-11',
      tenantId: 'tenant-2',
      userId: 'user-emp-4',
      fullName: 'Sneha Iyer',
      email: 'sneha@apexwholesale.in',
      phone: '+91 99002 55312',
      roleId: 'role-tenant-2-accountant',
      roleName: 'Accountant',
      department: 'Finance',
      branchName: 'Bengaluru Cold-Chain HQ',
      status: 'active',
      isOwner: false,
      dateJoined: '2026-05-01T10:00:00.000Z',
    },
    // Tenant 3 employees
    {
      id: 'emp-12',
      tenantId: 'tenant-3',
      userId: 'user-emp-5',
      fullName: 'Vikram Singh',
      email: 'vikram@horizonbuild.in',
      phone: '+91 98450 22319',
      roleId: 'role-tenant-3-owner',
      roleName: 'Business Owner',
      department: 'Executive',
      branchName: 'Okhla Main Yard',
      status: 'active',
      isOwner: true,
      dateJoined: '2026-03-14T12:00:00.000Z',
    },
  ];

  const invitations: Invitation[] = [
    {
      id: 'inv-1',
      tenantId: 'tenant-1',
      tenantName: 'Apex FMCG Distributors Pvt Ltd',
      tenantCategory: 'FMCG & Consumer Goods',
      inviteeName: 'Siddharth Rao',
      inviteeEmail: 'siddharth.rao@partnermail.in',
      inviteePhone: '+91 98212 30912',
      department: 'Procurement',
      roleId: 'role-tenant-1-purchase',
      roleName: 'Purchase Manager',
      invitedByName: 'Aarav Mehta',
      invitedByEmail: 'aarav@apexwholesale.in',
      message: 'Welcome aboard! Please accept to join our Mumbai procurement team.',
      inviteCode: 'INV-APEX-9421',
      status: 'pending',
      deliveryStatus: 'simulated',
      deliveryMessage: 'Simulated in mock mode (no email sent).',
      lastSentAt: '2026-12-18T11:00:00.000Z',
      deliveryAttempts: 1,
      expiresAt: '2026-12-30T23:59:59.000Z',
      createdAt: '2026-12-18T11:00:00.000Z',
    },
    {
      id: 'inv-2',
      tenantId: 'tenant-1',
      tenantName: 'Apex FMCG Distributors Pvt Ltd',
      tenantCategory: 'FMCG & Consumer Goods',
      inviteeName: 'Rohan Kapoor',
      inviteeEmail: 'rohan@apexwholesale.in',
      inviteePhone: '+91 98190 77421',
      department: 'Sales',
      roleId: 'role-tenant-1-sales',
      roleName: 'Sales Executive',
      invitedByName: 'Aarav Mehta',
      invitedByEmail: 'aarav@apexwholesale.in',
      inviteCode: 'INV-APEX-1102',
      status: 'accepted',
      deliveryStatus: 'simulated',
      deliveryMessage: 'Simulated in mock mode (no email sent).',
      lastSentAt: '2026-01-16T09:00:00.000Z',
      deliveryAttempts: 1,
      expiresAt: '2026-02-01T23:59:59.000Z',
      createdAt: '2026-01-16T09:00:00.000Z',
    },
    {
      id: 'inv-3',
      tenantId: 'tenant-1',
      tenantName: 'Apex FMCG Distributors Pvt Ltd',
      tenantCategory: 'FMCG & Consumer Goods',
      inviteeName: 'Kabir Sethi',
      inviteeEmail: 'kabir.sethi@oldvendor.in',
      inviteePhone: '+91 98109 12345',
      department: 'Logistics',
      roleId: 'role-tenant-1-delivery',
      roleName: 'Delivery Staff',
      invitedByName: 'Neha Deshmukh',
      invitedByEmail: 'neha@apexwholesale.in',
      inviteCode: 'INV-APEX-0041',
      status: 'expired',
      deliveryStatus: 'simulated',
      deliveryMessage: 'Simulated in mock mode (no email sent).',
      lastSentAt: '2026-11-01T08:00:00.000Z',
      deliveryAttempts: 1,
      expiresAt: '2026-11-15T23:59:59.000Z',
      createdAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: 'inv-4',
      tenantId: 'tenant-1',
      tenantName: 'Apex FMCG Distributors Pvt Ltd',
      tenantCategory: 'FMCG & Consumer Goods',
      inviteeName: 'Tarun Verma',
      inviteeEmail: 'tarun.v@example.in',
      inviteePhone: '+91 98998 77665',
      department: 'Warehouse',
      roleId: 'role-tenant-1-warehouse',
      roleName: 'Warehouse Manager',
      invitedByName: 'Aarav Mehta',
      invitedByEmail: 'aarav@apexwholesale.in',
      inviteCode: 'INV-APEX-3310',
      status: 'revoked',
      deliveryStatus: 'simulated',
      deliveryMessage: 'Simulated in mock mode (no email sent).',
      lastSentAt: '2026-12-05T10:00:00.000Z',
      deliveryAttempts: 1,
      expiresAt: '2026-12-28T23:59:59.000Z',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    // Invitation from Horizon Building Materials specifically for Aarav to test Join Business flow
    {
      id: 'inv-5',
      tenantId: 'tenant-3',
      tenantName: 'Horizon Building Materials Co.',
      tenantCategory: 'Hardware & Construction',
      inviteeName: 'Aarav Mehta',
      inviteeEmail: 'aarav@apexwholesale.in',
      inviteePhone: '+91 98201 44510',
      department: 'Advisory',
      roleId: 'role-tenant-3-manager',
      roleName: 'Business Manager',
      invitedByName: 'Vikram Singh',
      invitedByEmail: 'vikram@horizonbuild.in',
      message: 'Inviting you to oversee multi-depot expansion for Horizon Delhi.',
      inviteCode: 'INV-HORIZON-2026',
      status: 'pending',
      deliveryStatus: 'simulated',
      deliveryMessage: 'Simulated in mock mode (no email sent).',
      lastSentAt: '2026-12-19T14:20:00.000Z',
      deliveryAttempts: 1,
      expiresAt: '2027-01-15T23:59:59.000Z',
      createdAt: '2026-12-19T14:20:00.000Z',
    },
  ];

  const settingsByTenant: Record<string, BusinessSettings> = {};
  for (const tenant of tenants) {
    settingsByTenant[tenant.id] = {
      tenantId: tenant.id,
      general: {
        name: tenant.name,
        logoUrl: tenant.logoUrl,
        description: tenant.description,
        category: tenant.category,
        email: tenant.email,
        phone: tenant.phone,
        website: tenant.website,
      },
      address: { ...tenant.address },
      registration: { ...tenant.registration },
      regional: { ...tenant.preferences },
      notifications: {
        emailNotifications: true,
        inAppNotifications: true,
        orderNotifications: true,
        paymentNotifications: true,
        employeeNotifications: true,
        systemNotifications: true,
      },
    };
  }

  const notifications: AppNotification[] = [
    {
      id: 'notif-1',
      tenantId: 'tenant-1',
      title: 'Pending team invitation',
      description: 'Siddharth Rao (Purchase Manager) has not accepted yet.',
      category: 'employee',
      read: false,
      createdAt: '2026-12-21T16:30:00.000Z',
      actionUrl: '/app/team/invitations',
    },
    {
      id: 'notif-2',
      tenantId: 'tenant-1',
      title: 'Tax registration verified',
      description: 'GSTIN 27AABCA1234F1Z5 formatting validated for Apex FMCG.',
      category: 'business',
      read: false,
      createdAt: '2026-12-20T10:00:00.000Z',
      actionUrl: '/app/settings/business-info',
    },
    {
      id: 'notif-3',
      tenantId: 'tenant-2',
      title: 'Role update synced',
      description: 'Your role in Metro Pharma & Surgical Supply is Business Manager.',
      category: 'role',
      read: false,
      createdAt: '2026-12-19T12:15:00.000Z',
      actionUrl: '/app/team/roles',
    },
  ];

  const platformSettings: PlatformSettings = {
    platformName: 'Vantix Wholesale OS',
    supportEmail: 'support@vantix.io',
    defaultTrialDays: 14,
    allowSelfRegistration: true,
    requireEmailVerification: true,
    maintenanceMode: false,
    sessionTimeoutMinutes: 60,
  };

  const subscriptionPlans: SubscriptionPlanOverview[] = [
    {
      id: 'plan-starter',
      name: 'Starter',
      monthlyPriceLabel: '$49 / mo (Placeholder)',
      maxEmployees: 'Up to 10 employees',
      maxBranches: '1 branch location',
      maxEmployeesLimit: 10,
      maxBranchesLimit: 1,
      enabledFeatures: ['fulfilment', 'double_entry_accounting'],
      isActive: true,
      isMockBilling: true,
      activeTenantCount: 1,
      highlights: ['Core tenant settings', 'Default RBAC roles', 'Email invitations'],
    },
    {
      id: 'plan-growth',
      name: 'Growth',
      monthlyPriceLabel: '$149 / mo (Placeholder)',
      maxEmployees: 'Up to 50 employees',
      maxBranches: 'Up to 5 branches',
      maxEmployeesLimit: 50,
      maxBranchesLimit: 5,
      enabledFeatures: [
        'inventory_batches',
        'fulfilment',
        'double_entry_accounting',
        'logistics',
        'automation',
        'analytics_executive',
      ],
      isActive: true,
      isMockBilling: true,
      activeTenantCount: 1,
      highlights: ['Custom RBAC roles', 'Multi-branch support', 'Audit-ready structure'],
    },
    {
      id: 'plan-enterprise',
      name: 'Enterprise',
      monthlyPriceLabel: '$399 / mo (Placeholder)',
      maxEmployees: 'Unlimited employees',
      maxBranches: 'Unlimited branches',
      maxEmployeesLimit: 999,
      maxBranchesLimit: 999,
      enabledFeatures: [
        'inventory_batches',
        'fulfilment',
        'double_entry_accounting',
        'logistics',
        'automation',
        'analytics_executive',
        'analytics_forecasting',
        'custom_reports',
      ],
      isActive: true,
      isMockBilling: true,
      activeTenantCount: 1,
      highlights: ['Multi-region distribution', 'Dedicated SLA', 'Upcoming ERP Suite access'],
    },
  ];

  const state: MockDatabaseState = {
    users,
    credentials,
    activeUserId: typeof window !== 'undefined' ? window.sessionStorage.getItem(SESSION_UID_KEY) : null,
    pendingVerificationEmail: null,
    verificationCodes: {
      'priya@newdistro.com': '123456',
    },
    resetTokens: {
      'demo-reset-token': 'aarav@apexwholesale.in',
    },
    tenants,
    branches,
    roles,
    employees,
    invitations,
    settingsByTenant,
    notifications,
    platformSettings,
    subscriptionPlans,
    ...createPhase2SeedData(),
    ...createPhase3SeedData(),
    ...createEmptyPhase4Slice(),
    ...createEmptyPhase5Slice(),
    ...createEmptyPhase6Slice(),
  };

  seedInitialAccountingState(state);
  seedInitialPhase5State(state);
  seedInitialPhase6State(state);
  return state;
}

let dbInstance: MockDatabaseState = createInitialState();

export function getMockDb(): MockDatabaseState {
  recomputeDerivedCounts(dbInstance);
  return dbInstance;
}

export function setMockActiveUserId(userId: string | null): void {
  dbInstance.activeUserId = userId;
  if (typeof window !== 'undefined') {
    if (userId) {
      window.sessionStorage.setItem(SESSION_UID_KEY, userId);
    } else {
      window.sessionStorage.removeItem(SESSION_UID_KEY);
    }
  }
}

export function resetMockDb(): void {
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(SESSION_UID_KEY);
  }
  dbInstance = createInitialState();
}

export function recomputeDerivedCounts(db: MockDatabaseState): void {
  for (const role of db.roles) {
    role.employeeCount = db.employees.filter(
      (e) => e.tenantId === role.tenantId && e.roleId === role.id,
    ).length;
    if (role.isOwnerRole) {
      // Ensure protected owner permissions are never missing
      const merged = new Set<PermissionCode>([...role.permissions, ...OWNER_PROTECTED_PERMISSIONS]);
      role.permissions = Array.from(merged);
    }
  }

  for (const tenant of db.tenants) {
    tenant.employeeCount = db.employees.filter((e) => e.tenantId === tenant.id).length;
    tenant.branchCount = db.branches.filter((b) => b.tenantId === tenant.id).length;
  }

  for (const cat of db.categories) {
    cat.productCount = db.products.filter(
      (p) => p.tenantId === cat.tenantId && (p.categoryId === cat.id || p.subcategoryId === cat.id),
    ).length;
  }

  for (const brand of db.brands) {
    brand.productCount = db.products.filter(
      (p) => p.tenantId === brand.tenantId && p.brandId === brand.id,
    ).length;
  }

  for (const sup of db.suppliers) {
    sup.suppliedProductCount = db.supplierProducts.filter(
      (sp) => sp.tenantId === sup.tenantId && sp.supplierId === sup.id,
    ).length;
  }

  for (const grp of db.customerGroups) {
    grp.customerCount = db.customers.filter(
      (c) => c.tenantId === grp.tenantId && c.groupId === grp.id,
    ).length;
  }

  for (const wh of db.warehouses) {
    wh.locationCount = db.storageLocations.filter(
      (l) => l.tenantId === wh.tenantId && l.warehouseId === wh.id,
    ).length;
    const trackedIds = new Set(
      db.inventoryStocks
        .filter((s) => s.tenantId === wh.tenantId && s.warehouseId === wh.id)
        .map((s) => s.productId),
    );
    wh.trackedProductCount = trackedIds.size;
  }
}

export function getUserMemberships(db: MockDatabaseState, userId: string): UserBusinessMembership[] {
  const userEmps = db.employees.filter(
    (e) => e.userId === userId && e.status === 'active',
  );

  const memberships: UserBusinessMembership[] = [];

  for (const emp of userEmps) {
    const tenant = db.tenants.find((t) => t.id === emp.tenantId);
    const role = db.roles.find((r) => r.id === emp.roleId);
    if (!tenant || !role) continue;

    memberships.push({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantLogoUrl: tenant.logoUrl,
      tenantCategory: tenant.category,
      tenantStatus: tenant.status,
      roleId: role.id,
      roleName: role.name,
      permissions: [...role.permissions],
      isOwner: emp.isOwner || role.isOwnerRole,
      joinedAt: emp.dateJoined,
    });
  }

  return memberships;
}
