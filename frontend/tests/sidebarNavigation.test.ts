import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  WORKSPACE_NAV_GROUPS,
  filterNavGroupsForPermissions,
} from '../src/config/navigation.ts';
import { hasAnyPermission, type PermissionCode } from '../src/lib/permissions.ts';

test('Sidebar source excludes both internal phase copy and removed Business Operations footer card', () => {
  const layoutSource = readFileSync(
    resolve(process.cwd(), 'src/layouts/WorkspaceLayout.tsx'),
    'utf-8',
  );

  assert.equal(layoutSource.includes('Phase 2 Operations Active'), false);
  assert.equal(
    layoutSource.includes('Products, Suppliers, Customers, Warehouses &amp; Inventory connected to tenant RBAC.'),
    false,
  );
  assert.equal(
    layoutSource.includes('Products, Suppliers, Customers, Warehouses & Inventory connected to tenant RBAC.'),
    false,
  );
  assert.equal(layoutSource.includes('Business Operations'), false);
  assert.equal(layoutSource.includes('Manage your business activities.'), false);
});

test('Sidebar navigation preserves all Business Operations modules and routes for permitted users', () => {
  const ownerPerms: PermissionCode[] = [
    'business.view',
    'products.view',
    'customers.view',
    'suppliers.view',
    'warehouses.view',
    'inventory.view',
    'sales.view',
    'purchases.view',
    'finance.view',
    'employees.view',
    'settings.view',
  ];

  const groups = filterNavGroupsForPermissions(WORKSPACE_NAV_GROUPS, (codes) =>
    hasAnyPermission(ownerPerms, codes),
  );

  const opsGroup = groups.find((g) => g.id === 'business-operations');
  assert.ok(opsGroup, 'Business Operations group must be present');
  assert.equal(opsGroup.title, 'BUSINESS OPERATIONS');
  assert.deepEqual(
    opsGroup.items.map((item) => ({ label: item.label, path: item.path })),
    [
      { label: 'Products', path: '/app/products' },
      { label: 'Customers', path: '/app/customers' },
      { label: 'Suppliers', path: '/app/suppliers' },
      { label: 'Warehouses', path: '/app/warehouses' },
      { label: 'Inventory', path: '/app/inventory' },
    ],
  );
});

test('Sidebar RBAC hides unauthorized modules and updates cleanly on role/tenant change', () => {
  const salesExecPerms: PermissionCode[] = ['business.view', 'sales.view', 'customers.view'];
  const salesGroups = filterNavGroupsForPermissions(WORKSPACE_NAV_GROUPS, (codes) =>
    hasAnyPermission(salesExecPerms, codes),
  );

  const salesOps = salesGroups.find((g) => g.id === 'business-operations');
  assert.ok(salesOps);
  assert.deepEqual(
    salesOps.items.map((item) => item.id),
    ['customers'],
  );
  assert.equal(salesGroups.some((g) => g.id === 'purchasing'), false);
  assert.equal(salesGroups.some((g) => g.id === 'finance'), false);
  assert.equal(salesGroups.some((g) => g.id === 'team-management'), false);

  // Switch active tenant membership to an Inventory Viewer (view-only, no adjustment rights)
  const viewerPerms: PermissionCode[] = ['business.view', 'warehouses.view', 'inventory.view'];
  const viewerGroups = filterNavGroupsForPermissions(WORKSPACE_NAV_GROUPS, (codes) =>
    hasAnyPermission(viewerPerms, codes),
  );

  const viewerOps = viewerGroups.find((g) => g.id === 'business-operations');
  assert.ok(viewerOps);
  assert.deepEqual(
    viewerOps.items.map((item) => item.id),
    ['warehouses', 'inventory'],
  );
  const viewerInvItem = viewerOps.items.find((item) => item.id === 'inventory');
  assert.ok(viewerInvItem?.children?.some((c) => c.id === 'stock-overview'));
  assert.equal(
    viewerInvItem?.children?.some((c) => c.id === 'stock-adjustments'),
    false,
  );
  assert.equal(viewerGroups.some((g) => g.id === 'sales'), false);

  // Escalated tenant role with inventory.adjust reveals Stock Adjustments
  const managerGroups = filterNavGroupsForPermissions(WORKSPACE_NAV_GROUPS, (codes) =>
    hasAnyPermission([...viewerPerms, 'inventory.adjust'], codes),
  );
  const managerInv = managerGroups
    .find((g) => g.id === 'business-operations')
    ?.items.find((item) => item.id === 'inventory');
  assert.ok(managerInv?.children?.some((c) => c.id === 'stock-adjustments'));
});
