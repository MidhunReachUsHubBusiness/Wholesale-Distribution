export type PermissionCategoryId = 'business' | 'employees' | 'roles' | 'settings';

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
  | 'settings.update';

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
