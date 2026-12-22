import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  Boxes,
  Briefcase,
  Building2,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  Globe,
  KeyRound,
  LayoutDashboard,
  Mail,
  MapPin,
  Package,
  PackageCheck,
  Receipt,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Truck,
  UserCog,
  Users,
  Warehouse,
} from 'lucide-react';
import type { PermissionCode } from '@/lib/permissions';

export interface NavSubItemConfig {
  id: string;
  label: string;
  path: string;
  requiredPermissions?: PermissionCode[];
}

export interface NavItemConfig {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  requiredPermissions?: PermissionCode[];
  matchPaths?: string[];
  children?: NavSubItemConfig[];
}

export interface NavGroupConfig {
  id: string;
  title: string;
  items: NavItemConfig[];
}

export const WORKSPACE_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'overview',
    title: 'OVERVIEW',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        path: '/app/dashboard',
        icon: LayoutDashboard,
        requiredPermissions: ['business.view'],
      },
    ],
  },
  {
    id: 'business-operations',
    title: 'BUSINESS OPERATIONS',
    items: [
      {
        id: 'products',
        label: 'Products',
        path: '/app/products',
        icon: Package,
        requiredPermissions: ['products.view'],
        matchPaths: ['/app/products'],
        children: [
          {
            id: 'all-products',
            label: 'All Products',
            path: '/app/products',
            requiredPermissions: ['products.view'],
          },
          {
            id: 'product-categories',
            label: 'Categories',
            path: '/app/products/categories',
            requiredPermissions: ['products.view'],
          },
          {
            id: 'product-brands',
            label: 'Brands',
            path: '/app/products/brands',
            requiredPermissions: ['products.view'],
          },
          {
            id: 'product-units',
            label: 'Units of Measurement',
            path: '/app/products/units',
            requiredPermissions: ['products.view'],
          },
        ],
      },
      {
        id: 'customers',
        label: 'Customers',
        path: '/app/customers',
        icon: Store,
        requiredPermissions: ['customers.view'],
        matchPaths: ['/app/customers'],
        children: [
          {
            id: 'all-customers',
            label: 'All Customers',
            path: '/app/customers',
            requiredPermissions: ['customers.view'],
          },
          {
            id: 'customer-groups',
            label: 'Customer Groups',
            path: '/app/customers/groups',
            requiredPermissions: ['customers.view'],
          },
        ],
      },
      {
        id: 'suppliers',
        label: 'Suppliers',
        path: '/app/suppliers',
        icon: Truck,
        requiredPermissions: ['suppliers.view'],
        matchPaths: ['/app/suppliers'],
        children: [
          {
            id: 'all-suppliers',
            label: 'All Suppliers',
            path: '/app/suppliers',
            requiredPermissions: ['suppliers.view'],
          },
        ],
      },
      {
        id: 'warehouses',
        label: 'Warehouses',
        path: '/app/warehouses',
        icon: Warehouse,
        requiredPermissions: ['warehouses.view'],
        matchPaths: ['/app/warehouses'],
        children: [
          {
            id: 'all-warehouses',
            label: 'All Warehouses',
            path: '/app/warehouses',
            requiredPermissions: ['warehouses.view'],
          },
          {
            id: 'storage-locations',
            label: 'Storage Locations',
            path: '/app/warehouses/locations',
            requiredPermissions: ['warehouses.view'],
          },
        ],
      },
      {
        id: 'inventory',
        label: 'Inventory',
        path: '/app/inventory',
        icon: Boxes,
        requiredPermissions: [
          'inventory.view',
          'inventory.view_movements',
          'inventory.adjust',
          'inventory.transfer',
          'inventory.manage_batches',
        ],
        matchPaths: ['/app/inventory'],
        children: [
          {
            id: 'stock-overview',
            label: 'Stock Overview',
            path: '/app/inventory',
            requiredPermissions: ['inventory.view'],
          },
          {
            id: 'stock-movements',
            label: 'Stock Movements',
            path: '/app/inventory/movements',
            requiredPermissions: ['inventory.view_movements', 'inventory.view'],
          },
          {
            id: 'stock-adjustments',
            label: 'Stock Adjustments',
            path: '/app/inventory/adjustments',
            requiredPermissions: ['inventory.adjust'],
          },
          {
            id: 'stock-transfers',
            label: 'Stock Transfers',
            path: '/app/inventory/transfers',
            requiredPermissions: ['inventory.transfer', 'inventory.approve_transfer', 'inventory.view'],
          },
          {
            id: 'low-stock',
            label: 'Low Stock',
            path: '/app/inventory/low-stock',
            requiredPermissions: ['inventory.view'],
          },
          {
            id: 'batch-expiry',
            label: 'Batch & Expiry',
            path: '/app/inventory/batches',
            requiredPermissions: ['inventory.manage_batches', 'inventory.view'],
          },
        ],
      },
    ],
  },
  {
    id: 'purchasing',
    title: 'PURCHASING',
    items: [
      {
        id: 'purchase-dashboard',
        label: 'Purchase Dashboard',
        path: '/app/purchasing',
        icon: ShoppingBag,
        requiredPermissions: ['purchases.view'],
      },
      {
        id: 'purchase-requisitions',
        label: 'Requisitions',
        path: '/app/purchasing/requisitions',
        icon: ClipboardList,
        requiredPermissions: ['purchases.view', 'purchases.create_requisition'],
      },
      {
        id: 'supplier-quotations',
        label: 'Supplier Quotations',
        path: '/app/purchasing/quotations',
        icon: FileSpreadsheet,
        requiredPermissions: ['purchases.view', 'purchases.manage_quotations'],
      },
      {
        id: 'purchase-orders',
        label: 'Purchase Orders',
        path: '/app/purchasing/orders',
        icon: ShoppingCart,
        requiredPermissions: ['purchases.view', 'purchases.create_order'],
        matchPaths: ['/app/purchasing/orders'],
      },
      {
        id: 'goods-receiving',
        label: 'Goods Receiving',
        path: '/app/purchasing/grn',
        icon: ClipboardCheck,
        requiredPermissions: ['purchases.view', 'purchases.receive_goods'],
      },
      {
        id: 'purchase-bills',
        label: 'Purchase Bills',
        path: '/app/purchasing/bills',
        icon: Receipt,
        requiredPermissions: ['purchases.view', 'purchases.manage_bills'],
      },
    ],
  },
  {
    id: 'sales',
    title: 'SALES',
    items: [
      {
        id: 'sales-dashboard',
        label: 'Sales Dashboard',
        path: '/app/sales',
        icon: Store,
        requiredPermissions: ['sales.view'],
      },
      {
        id: 'sales-quotations',
        label: 'Quotations',
        path: '/app/sales/quotations',
        icon: FileSpreadsheet,
        requiredPermissions: ['sales.view', 'sales.create_quotation'],
      },
      {
        id: 'sales-orders',
        label: 'Sales Orders',
        path: '/app/sales/orders',
        icon: ShoppingCart,
        requiredPermissions: ['sales.view', 'sales.create_order'],
        matchPaths: ['/app/sales/orders'],
      },
      {
        id: 'sales-invoices',
        label: 'Sales Invoices',
        path: '/app/sales/invoices',
        icon: Receipt,
        requiredPermissions: ['sales.view', 'sales.manage_invoices', 'sales.record_payments'],
        matchPaths: ['/app/sales/invoices'],
      },
      {
        id: 'sales-customers-shortcut',
        label: 'Customers',
        path: '/app/customers',
        icon: Users,
        requiredPermissions: ['customers.view'],
      },
    ],
  },
  {
    id: 'fulfilment',
    title: 'FULFILMENT',
    items: [
      {
        id: 'fulfilment-dashboard',
        label: 'Fulfilment Dashboard',
        path: '/app/fulfilment',
        icon: PackageCheck,
        requiredPermissions: ['fulfilment.view'],
      },
      {
        id: 'fulfilment-picking',
        label: 'Picking Lists',
        path: '/app/fulfilment/picking',
        icon: ClipboardList,
        requiredPermissions: ['fulfilment.view', 'fulfilment.assign_picking', 'fulfilment.perform_picking'],
      },
      {
        id: 'fulfilment-packing',
        label: 'Packing',
        path: '/app/fulfilment/packing',
        icon: Package,
        requiredPermissions: ['fulfilment.view', 'fulfilment.manage_packing'],
      },
      {
        id: 'fulfilment-dispatch',
        label: 'Dispatch Preparation',
        path: '/app/fulfilment/dispatch',
        icon: Truck,
        requiredPermissions: ['fulfilment.view', 'fulfilment.prepare_dispatch'],
      },
      {
        id: 'fulfilment-shipments',
        label: 'Shipments',
        path: '/app/fulfilment/shipments',
        icon: MapPin,
        requiredPermissions: ['fulfilment.view', 'fulfilment.dispatch_orders'],
      },
    ],
  },
  {
    id: 'returns',
    title: 'RETURNS',
    items: [
      {
        id: 'sales-returns',
        label: 'Sales Returns',
        path: '/app/returns/sales',
        icon: RotateCcw,
        requiredPermissions: ['returns.view', 'returns.create'],
        matchPaths: ['/app/returns/sales'],
      },
      {
        id: 'purchase-returns',
        label: 'Purchase Returns',
        path: '/app/returns/purchases',
        icon: RotateCcw,
        requiredPermissions: ['returns.view', 'returns.create'],
        matchPaths: ['/app/returns/purchases'],
      },
      {
        id: 'return-inspections',
        label: 'Return Inspections',
        path: '/app/returns/inspections',
        icon: ClipboardCheck,
        requiredPermissions: ['returns.view', 'returns.inspect', 'returns.process'],
      },
      {
        id: 'replacements',
        label: 'Replacements',
        path: '/app/returns/replacements',
        icon: PackageCheck,
        requiredPermissions: ['returns.view', 'returns.manage_replacements'],
      },
      {
        id: 'credit-notes',
        label: 'Credit Notes',
        path: '/app/returns/credit-notes',
        icon: Receipt,
        requiredPermissions: ['returns.view', 'returns.process'],
      },
      {
        id: 'debit-notes',
        label: 'Debit Notes',
        path: '/app/returns/debit-notes',
        icon: Receipt,
        requiredPermissions: ['returns.view', 'returns.process'],
      },
    ],
  },
  {
    id: 'business-management',
    title: 'BUSINESS MANAGEMENT',
    items: [
      {
        id: 'business-profile',
        label: 'Business Profile',
        path: '/app/business/profile',
        icon: Building2,
        requiredPermissions: ['business.view'],
      },
      {
        id: 'branches',
        label: 'Branches',
        path: '/app/business/branches',
        icon: MapPin,
        requiredPermissions: ['branches.view'],
      },
    ],
  },
  {
    id: 'team-management',
    title: 'TEAM MANAGEMENT',
    items: [
      {
        id: 'employees',
        label: 'Employees',
        path: '/app/team/employees',
        icon: Users,
        requiredPermissions: ['employees.view'],
      },
      {
        id: 'invitations',
        label: 'Invitations',
        path: '/app/team/invitations',
        icon: Mail,
        requiredPermissions: ['invitations.view'],
      },
      {
        id: 'roles-permissions',
        label: 'Roles & Permissions',
        path: '/app/team/roles',
        icon: ShieldCheck,
        requiredPermissions: ['roles.view'],
        matchPaths: ['/app/team/roles', '/app/team/permissions'],
      },
    ],
  },
  {
    id: 'settings',
    title: 'SETTINGS',
    items: [
      {
        id: 'general-settings',
        label: 'General Settings',
        path: '/app/settings/general',
        icon: Settings,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'business-info',
        label: 'Business Information',
        path: '/app/settings/business-info',
        icon: SlidersHorizontal,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'regional-settings',
        label: 'Regional Settings',
        path: '/app/settings/regional',
        icon: Globe,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'notification-settings',
        label: 'Notifications',
        path: '/app/settings/notifications',
        icon: Bell,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'account-settings',
        label: 'Account Settings',
        path: '/app/settings/account',
        icon: UserCog,
      },
    ],
  },
];

export const SUPER_ADMIN_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'platform-overview',
    title: 'PLATFORM OVERVIEW',
    items: [
      {
        id: 'admin-dashboard',
        label: 'Platform Dashboard',
        path: '/admin/dashboard',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: 'tenant-directory',
    title: 'TENANTS & USERS',
    items: [
      {
        id: 'admin-businesses',
        label: 'Businesses',
        path: '/admin/businesses',
        icon: Briefcase,
        matchPaths: ['/admin/businesses'],
      },
      {
        id: 'admin-users',
        label: 'Platform Users',
        path: '/admin/users',
        icon: Users,
      },
    ],
  },
  {
    id: 'platform-config',
    title: 'BILLING & SYSTEM',
    items: [
      {
        id: 'admin-subscriptions',
        label: 'Subscriptions',
        path: '/admin/subscriptions',
        icon: CreditCard,
      },
      {
        id: 'admin-settings',
        label: 'Platform Settings',
        path: '/admin/settings',
        icon: KeyRound,
      },
    ],
  },
];

export const ROUTE_BREADCRUMBS: Record<string, { label: string; group?: string }> = {
  '/app/dashboard': { label: 'Dashboard', group: 'Overview' },
  '/app/products': { label: 'All Products', group: 'Products' },
  '/app/products/new': { label: 'Create Product', group: 'Products' },
  '/app/products/categories': { label: 'Categories', group: 'Products' },
  '/app/products/brands': { label: 'Brands', group: 'Products' },
  '/app/products/units': { label: 'Units of Measurement', group: 'Products' },
  '/app/customers': { label: 'All Customers', group: 'Customers' },
  '/app/customers/new': { label: 'Create Customer', group: 'Customers' },
  '/app/customers/groups': { label: 'Customer Groups', group: 'Customers' },
  '/app/suppliers': { label: 'All Suppliers', group: 'Suppliers' },
  '/app/suppliers/new': { label: 'Create Supplier', group: 'Suppliers' },
  '/app/warehouses': { label: 'All Warehouses', group: 'Warehouses' },
  '/app/warehouses/new': { label: 'Create Warehouse', group: 'Warehouses' },
  '/app/warehouses/locations': { label: 'Storage Locations', group: 'Warehouses' },
  '/app/inventory': { label: 'Stock Overview', group: 'Inventory' },
  '/app/inventory/movements': { label: 'Stock Movements', group: 'Inventory' },
  '/app/inventory/adjustments': { label: 'Stock Adjustments', group: 'Inventory' },
  '/app/inventory/transfers': { label: 'Stock Transfers', group: 'Inventory' },
  '/app/inventory/low-stock': { label: 'Low Stock', group: 'Inventory' },
  '/app/inventory/batches': { label: 'Batch & Expiry', group: 'Inventory' },
  '/app/purchasing': { label: 'Purchase Dashboard', group: 'Purchasing' },
  '/app/purchasing/requisitions': { label: 'Purchase Requisitions', group: 'Purchasing' },
  '/app/purchasing/quotations': { label: 'Supplier Quotations', group: 'Purchasing' },
  '/app/purchasing/orders': { label: 'Purchase Orders', group: 'Purchasing' },
  '/app/purchasing/orders/new': { label: 'New Purchase Order', group: 'Purchasing' },
  '/app/purchasing/grn': { label: 'Goods Receiving (GRN)', group: 'Purchasing' },
  '/app/purchasing/bills': { label: 'Purchase Bills', group: 'Purchasing' },
  '/app/sales': { label: 'Sales Dashboard', group: 'Sales' },
  '/app/sales/quotations': { label: 'Sales Quotations', group: 'Sales' },
  '/app/sales/orders': { label: 'Sales Orders', group: 'Sales' },
  '/app/sales/orders/new': { label: 'New Sales Order', group: 'Sales' },
  '/app/sales/invoices': { label: 'Sales Invoices', group: 'Sales' },
  '/app/fulfilment': { label: 'Fulfilment Dashboard', group: 'Fulfilment' },
  '/app/fulfilment/picking': { label: 'Picking Lists', group: 'Fulfilment' },
  '/app/fulfilment/packing': { label: 'Packing Management', group: 'Fulfilment' },
  '/app/fulfilment/dispatch': { label: 'Dispatch Preparation', group: 'Fulfilment' },
  '/app/fulfilment/shipments': { label: 'Shipments & Delivery', group: 'Fulfilment' },
  '/app/returns/sales': { label: 'Sales Returns', group: 'Returns' },
  '/app/returns/purchases': { label: 'Purchase Returns', group: 'Returns' },
  '/app/returns/inspections': { label: 'Return Inspections', group: 'Returns' },
  '/app/returns/replacements': { label: 'Replacements', group: 'Returns' },
  '/app/returns/credit-notes': { label: 'Credit Notes', group: 'Returns' },
  '/app/returns/debit-notes': { label: 'Debit Notes', group: 'Returns' },
  '/app/business/profile': { label: 'Business Profile', group: 'Business Management' },
  '/app/business/branches': { label: 'Branches', group: 'Business Management' },
  '/app/team/employees': { label: 'Employees', group: 'Team Management' },
  '/app/team/invitations': { label: 'Invitations', group: 'Team Management' },
  '/app/team/roles': { label: 'Roles & Permissions', group: 'Team Management' },
  '/app/team/permissions': { label: 'Permission Matrix', group: 'Team Management' },
  '/app/settings/general': { label: 'General Settings', group: 'Settings' },
  '/app/settings/business-info': { label: 'Business Information', group: 'Settings' },
  '/app/settings/regional': { label: 'Regional Settings', group: 'Settings' },
  '/app/settings/notifications': { label: 'Notifications', group: 'Settings' },
  '/app/settings/account': { label: 'Account Settings', group: 'Settings' },
  '/admin/dashboard': { label: 'Platform Dashboard', group: 'Platform Admin' },
  '/admin/businesses': { label: 'Businesses', group: 'Platform Admin' },
  '/admin/users': { label: 'Platform Users', group: 'Platform Admin' },
  '/admin/subscriptions': { label: 'Subscriptions', group: 'Platform Admin' },
  '/admin/settings': { label: 'Platform Settings', group: 'Platform Admin' },
};
