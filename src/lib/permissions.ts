export type PermissionCategoryId =
  | 'business'
  | 'employees'
  | 'roles'
  | 'settings'
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'warehouses'
  | 'inventory';

export type PermissionAction = 'view' | 'create' | 'update' | 'delete' | 'manage';

export type PermissionCode =
  | 'business.view'
  | 'business.update'
  | 'branches.view'
  | 'branches.create'
  | 'branches.update'
  | 'branches.delete'
  | 'branches.manage'
  | 'employees.view'
  | 'employees.create'
  | 'employees.update'
  | 'employees.deactivate'
  | 'invitations.view'
  | 'invitations.create'
  | 'invitations.revoke'
  | 'roles.view'
  | 'roles.create'
  | 'roles.update'
  | 'roles.delete'
  | 'roles.assign_permissions'
  | 'settings.view'
  | 'settings.update'
  | 'products.view'
  | 'products.create'
  | 'products.update'
  | 'products.delete'
  | 'products.export'
  | 'suppliers.view'
  | 'suppliers.create'
  | 'suppliers.update'
  | 'suppliers.delete'
  | 'suppliers.export'
  | 'customers.view'
  | 'customers.create'
  | 'customers.update'
  | 'customers.delete'
  | 'customers.export'
  | 'warehouses.view'
  | 'warehouses.create'
  | 'warehouses.update'
  | 'warehouses.delete'
  | 'warehouses.manage_locations'
  | 'inventory.view'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'inventory.approve_transfer'
  | 'inventory.view_movements'
  | 'inventory.manage_batches'
  | 'inventory.create_requisition';

export interface PermissionActionDefinition {
  code: PermissionCode;
  action: PermissionAction;
  label: string;
  description: string;
}

export interface PermissionResourceRow {
  id: string;
  category: PermissionCategoryId;
  name: string;
  description: string;
  actions: Partial<Record<PermissionAction, PermissionActionDefinition>>;
}

export interface PermissionCategoryMeta {
  id: PermissionCategoryId;
  label: string;
  description: string;
}

export const PERMISSION_CATEGORIES: PermissionCategoryMeta[] = [
  {
    id: 'business',
    label: 'Business',
    description: 'Company profile, registration details, and distribution branches.',
  },
  {
    id: 'employees',
    label: 'Employees',
    description: 'Directory access, team invitations, and member lifecycle.',
  },
  {
    id: 'roles',
    label: 'Roles & Permissions',
    description: 'Role definitions and access-control matrix administration.',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'General, regional, tax, and notification preferences.',
  },
  {
    id: 'products',
    label: 'Products',
    description: 'Product catalogue, categories, brands, units, and SKU exports.',
  },
  {
    id: 'suppliers',
    label: 'Suppliers',
    description: 'Vendor directory, supplier-product pricing, and exports.',
  },
  {
    id: 'customers',
    label: 'Customers',
    description: 'Retailer/dealer accounts, customer groups, and pricing rules.',
  },
  {
    id: 'warehouses',
    label: 'Warehouses',
    description: 'Warehouse setup, staff assignments, and storage location trees.',
  },
  {
    id: 'inventory',
    label: 'Inventory',
    description: 'Stock overview, movements, adjustments, transfers, and batch tracking.',
  },
];

export const PERMISSION_MATRIX_ROWS: PermissionResourceRow[] = [
  {
    id: 'business_profile',
    category: 'business',
    name: 'Business Profile',
    description: 'View and modify core wholesale company details.',
    actions: {
      view: {
        code: 'business.view',
        action: 'view',
        label: 'View Business',
        description: 'View business overview and profile.',
      },
      update: {
        code: 'business.update',
        action: 'update',
        label: 'Edit Business',
        description: 'Modify business profile information.',
      },
    },
  },
  {
    id: 'branches',
    category: 'business',
    name: 'Branches & Locations',
    description: 'Manage offices, hubs, and distribution branches.',
    actions: {
      view: {
        code: 'branches.view',
        action: 'view',
        label: 'View Branches',
        description: 'List and inspect business branches.',
      },
      create: {
        code: 'branches.create',
        action: 'create',
        label: 'Create Branch',
        description: 'Add new branches.',
      },
      update: {
        code: 'branches.update',
        action: 'update',
        label: 'Edit Branch',
        description: 'Update branch details.',
      },
      delete: {
        code: 'branches.delete',
        action: 'delete',
        label: 'Delete Branch',
        description: 'Archive or remove branches.',
      },
      manage: {
        code: 'branches.manage',
        action: 'manage',
        label: 'Manage Branches',
        description: 'Set primary branch and toggle operational status.',
      },
    },
  },
  {
    id: 'employee_directory',
    category: 'employees',
    name: 'Employee Directory',
    description: 'Access staff directory, edit profiles, and manage status.',
    actions: {
      view: {
        code: 'employees.view',
        action: 'view',
        label: 'View Employees',
        description: 'View employee list and profiles.',
      },
      create: {
        code: 'employees.create',
        action: 'create',
        label: 'Invite Employees',
        description: 'Invite new team members.',
      },
      update: {
        code: 'employees.update',
        action: 'update',
        label: 'Edit Employees',
        description: 'Update employee department and role.',
      },
      manage: {
        code: 'employees.deactivate',
        action: 'manage',
        label: 'Deactivate Employees',
        description: 'Activate or deactivate employee access.',
      },
    },
  },
  {
    id: 'invitations',
    category: 'employees',
    name: 'Team Invitations',
    description: 'Track, resend, and revoke pending workspace invitations.',
    actions: {
      view: {
        code: 'invitations.view',
        action: 'view',
        label: 'View Invitations',
        description: 'View pending and historical invitations.',
      },
      create: {
        code: 'invitations.create',
        action: 'create',
        label: 'Send Invitations',
        description: 'Create and dispatch new invitations.',
      },
      delete: {
        code: 'invitations.revoke',
        action: 'delete',
        label: 'Cancel Invitations',
        description: 'Revoke pending invitations.',
      },
    },
  },
  {
    id: 'roles',
    category: 'roles',
    name: 'Roles & Access Matrix',
    description: 'Configure custom roles and assign workspace permissions.',
    actions: {
      view: {
        code: 'roles.view',
        action: 'view',
        label: 'View Roles',
        description: 'Inspect roles and permission summaries.',
      },
      create: {
        code: 'roles.create',
        action: 'create',
        label: 'Create Roles',
        description: 'Create or duplicate custom roles.',
      },
      update: {
        code: 'roles.update',
        action: 'update',
        label: 'Edit Roles',
        description: 'Modify custom role metadata.',
      },
      delete: {
        code: 'roles.delete',
        action: 'delete',
        label: 'Delete Roles',
        description: 'Remove non-system roles.',
      },
      manage: {
        code: 'roles.assign_permissions',
        action: 'manage',
        label: 'Assign Permissions',
        description: 'Modify role permission matrices.',
      },
    },
  },
  {
    id: 'settings',
    category: 'settings',
    name: 'Business Settings',
    description: 'Manage general, address, tax, regional, and notification settings.',
    actions: {
      view: {
        code: 'settings.view',
        action: 'view',
        label: 'View Settings',
        description: 'Read business configuration settings.',
      },
      update: {
        code: 'settings.update',
        action: 'update',
        label: 'Edit Settings',
        description: 'Save changes to business configuration.',
      },
    },
  },
  {
    id: 'product_catalogue',
    category: 'products',
    name: 'Product Catalogue',
    description: 'Products, variants, categories, brands, units, and CSV exports.',
    actions: {
      view: {
        code: 'products.view',
        action: 'view',
        label: 'View Products',
        description: 'View product listings, categories, brands, and units.',
      },
      create: {
        code: 'products.create',
        action: 'create',
        label: 'Create Products',
        description: 'Add new products, categories, brands, and units.',
      },
      update: {
        code: 'products.update',
        action: 'update',
        label: 'Edit Products',
        description: 'Update product details, variants, pricing, and status.',
      },
      delete: {
        code: 'products.delete',
        action: 'delete',
        label: 'Delete Products',
        description: 'Delete or archive products, categories, and brands.',
      },
      manage: {
        code: 'products.export',
        action: 'manage',
        label: 'Export Products',
        description: 'Export product catalogue to CSV.',
      },
    },
  },
  {
    id: 'supplier_directory',
    category: 'suppliers',
    name: 'Supplier Directory',
    description: 'Supplier accounts, tax/payment profiles, and product links.',
    actions: {
      view: {
        code: 'suppliers.view',
        action: 'view',
        label: 'View Suppliers',
        description: 'View supplier list and supplied product mappings.',
      },
      create: {
        code: 'suppliers.create',
        action: 'create',
        label: 'Create Suppliers',
        description: 'Onboard new wholesale suppliers.',
      },
      update: {
        code: 'suppliers.update',
        action: 'update',
        label: 'Edit Suppliers',
        description: 'Update supplier profiles and product pricing links.',
      },
      delete: {
        code: 'suppliers.delete',
        action: 'delete',
        label: 'Delete Suppliers',
        description: 'Deactivate or remove suppliers.',
      },
      manage: {
        code: 'suppliers.export',
        action: 'manage',
        label: 'Export Suppliers',
        description: 'Export suppliers directory to CSV.',
      },
    },
  },
  {
    id: 'customer_accounts',
    category: 'customers',
    name: 'Customer Accounts & Groups',
    description: 'B2B customers, groups, credit limits, and custom pricing rules.',
    actions: {
      view: {
        code: 'customers.view',
        action: 'view',
        label: 'View Customers',
        description: 'View customers, groups, and pricing profiles.',
      },
      create: {
        code: 'customers.create',
        action: 'create',
        label: 'Create Customers',
        description: 'Add new customers and customer groups.',
      },
      update: {
        code: 'customers.update',
        action: 'update',
        label: 'Edit Customers',
        description: 'Update customer terms, groups, and product discounts.',
      },
      delete: {
        code: 'customers.delete',
        action: 'delete',
        label: 'Delete Customers',
        description: 'Remove or deactivate customers.',
      },
      manage: {
        code: 'customers.export',
        action: 'manage',
        label: 'Export Customers',
        description: 'Export customer list to CSV.',
      },
    },
  },
  {
    id: 'warehouse_ops',
    category: 'warehouses',
    name: 'Warehouses & Locations',
    description: 'Distribution facilities and Zone/Rack/Shelf/Bin hierarchies.',
    actions: {
      view: {
        code: 'warehouses.view',
        action: 'view',
        label: 'View Warehouses',
        description: 'View warehouses, storage trees, and assigned staff.',
      },
      create: {
        code: 'warehouses.create',
        action: 'create',
        label: 'Create Warehouses',
        description: 'Create new warehouse facilities.',
      },
      update: {
        code: 'warehouses.update',
        action: 'update',
        label: 'Edit Warehouses',
        description: 'Modify warehouse details and staff assignments.',
      },
      delete: {
        code: 'warehouses.delete',
        action: 'delete',
        label: 'Delete Warehouses',
        description: 'Deactivate or delete warehouses.',
      },
      manage: {
        code: 'warehouses.manage_locations',
        action: 'manage',
        label: 'Manage Storage Locations',
        description: 'Create, edit, and toggle Zone/Rack/Shelf/Bin nodes.',
      },
    },
  },
  {
    id: 'inventory_stock',
    category: 'inventory',
    name: 'Stock, Movements & Requisitions',
    description: 'Warehouse stock visibility, movement ledger, adjustments, and alerts.',
    actions: {
      view: {
        code: 'inventory.view',
        action: 'view',
        label: 'View Inventory',
        description: 'View stock overview and low-stock monitoring.',
      },
      create: {
        code: 'inventory.view_movements',
        action: 'create',
        label: 'View Stock Movements',
        description: 'Inspect append-only stock movement audit history.',
      },
      update: {
        code: 'inventory.adjust',
        action: 'update',
        label: 'Adjust Stock',
        description: 'Apply physical stock corrections and damage adjustments.',
      },
      manage: {
        code: 'inventory.create_requisition',
        action: 'manage',
        label: 'Create Purchase Requisition',
        description: 'Raise mock purchase requisitions from low stock alerts.',
      },
    },
  },
  {
    id: 'inventory_transfers_batches',
    category: 'inventory',
    name: 'Transfers & Batch Expiry',
    description: 'Inter-warehouse transfer workflows and batch/expiry tracking.',
    actions: {
      create: {
        code: 'inventory.transfer',
        action: 'create',
        label: 'Initiate Stock Transfers',
        description: 'Create draft/pending inter-warehouse stock transfers.',
      },
      update: {
        code: 'inventory.approve_transfer',
        action: 'update',
        label: 'Approve & Complete Transfers',
        description: 'Approve, dispatch, and complete inter-warehouse transfers.',
      },
      manage: {
        code: 'inventory.manage_batches',
        action: 'manage',
        label: 'Manage Batches & Expiry',
        description: 'Track and manage lot/batch numbers and expiry thresholds.',
      },
    },
  },
];

export const ALL_PERMISSION_CODES: PermissionCode[] = PERMISSION_MATRIX_ROWS.flatMap((row) =>
  Object.values(row.actions)
    .filter((def): def is PermissionActionDefinition => Boolean(def))
    .map((def) => def.code),
);

/**
 * Protected permissions that cannot be removed from the Business Owner role.
 */
export const OWNER_PROTECTED_PERMISSIONS: PermissionCode[] = [
  'business.view',
  'business.update',
  'branches.view',
  'branches.manage',
  'employees.view',
  'employees.create',
  'employees.update',
  'employees.deactivate',
  'invitations.view',
  'invitations.create',
  'roles.view',
  'roles.create',
  'roles.update',
  'roles.delete',
  'roles.assign_permissions',
  'settings.view',
  'settings.update',
];

export function getCategoryPermissions(category: PermissionCategoryId): PermissionCode[] {
  return PERMISSION_MATRIX_ROWS.filter((row) => row.category === category).flatMap((row) =>
    Object.values(row.actions)
      .filter((def): def is PermissionActionDefinition => Boolean(def))
      .map((def) => def.code),
  );
}

/**
 * Centralized authorization helpers.
 * Note: Client-side checks improve UX and route hygiene; the Django backend remains the source of truth.
 */
export function hasPermission(
  granted: readonly PermissionCode[] | undefined | null,
  required: PermissionCode,
): boolean {
  if (!granted || granted.length === 0) return false;
  return granted.includes(required);
}

export function hasAnyPermission(
  granted: readonly PermissionCode[] | undefined | null,
  requiredList: readonly PermissionCode[],
): boolean {
  if (requiredList.length === 0) return true;
  if (!granted || granted.length === 0) return false;
  return requiredList.some((perm) => granted.includes(perm));
}

export function hasAllPermissions(
  granted: readonly PermissionCode[] | undefined | null,
  requiredList: readonly PermissionCode[],
): boolean {
  if (requiredList.length === 0) return true;
  if (!granted || granted.length === 0) return false;
  return requiredList.every((perm) => granted.includes(perm));
}
