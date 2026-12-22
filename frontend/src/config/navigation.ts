import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Boxes,
  Briefcase,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  PackageCheck,
  Plug2,
  Receipt,
  RotateCcw,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Wallet,
  Warehouse,
  Zap,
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

export function filterNavGroupsForPermissions(
  groups: readonly NavGroupConfig[],
  canAny: (codes: readonly PermissionCode[]) => boolean,
): NavGroupConfig[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items
        .map((item) => {
          const visibleChildren = item.children?.filter((child) => {
            if (!child.requiredPermissions || child.requiredPermissions.length === 0) return true;
            return canAny(child.requiredPermissions);
          });
          return {
            ...item,
            children: visibleChildren,
          };
        })
        .filter((item) => {
          if (item.children && item.children.length === 0) return false;
          if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
          return canAny(item.requiredPermissions);
        }),
    }))
    .filter((group) => group.items.length > 0);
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
    id: 'finance',
    title: 'FINANCE & ACCOUNTING',
    items: [
      {
        id: 'finance-dashboard',
        label: 'Finance Dashboard',
        path: '/app/finance',
        icon: Landmark,
        requiredPermissions: ['finance.view'],
      },
      {
        id: 'chart-of-accounts',
        label: 'Chart of Accounts',
        path: '/app/finance/accounts',
        icon: BookOpen,
        requiredPermissions: ['finance.view', 'finance.manage_accounts'],
      },
      {
        id: 'journal-entries',
        label: 'Journal Entries',
        path: '/app/finance/journals',
        icon: FileSpreadsheet,
        requiredPermissions: ['finance.view_journals', 'finance.create_journal'],
        matchPaths: ['/app/finance/journals'],
      },
      {
        id: 'general-ledger',
        label: 'General Ledger',
        path: '/app/finance/ledger',
        icon: Scale,
        requiredPermissions: ['finance.view_journals', 'finance.view_reports'],
      },
      {
        id: 'finance-reports',
        label: 'Financial Reports',
        path: '/app/finance/trial-balance',
        icon: Receipt,
        requiredPermissions: ['finance.view_reports', 'finance.view_subledgers', 'finance.view_tax_reports'],
        matchPaths: [
          '/app/finance/trial-balance',
          '/app/finance/statements',
          '/app/finance/cash-flow',
          '/app/finance/subledgers',
          '/app/finance/tax',
        ],
        children: [
          {
            id: 'trial-balance',
            label: 'Trial Balance',
            path: '/app/finance/trial-balance',
            requiredPermissions: ['finance.view_reports'],
          },
          {
            id: 'financial-statements',
            label: 'P&L and Balance Sheet',
            path: '/app/finance/statements',
            requiredPermissions: ['finance.view_reports'],
          },
          {
            id: 'cash-flow-statement',
            label: 'Cash Flow Statement',
            path: '/app/finance/cash-flow',
            requiredPermissions: ['finance.view_reports'],
          },
          {
            id: 'ar-ap-subledgers',
            label: 'AR / AP Aging',
            path: '/app/finance/subledgers',
            requiredPermissions: ['finance.view_subledgers'],
          },
          {
            id: 'gst-tax-report',
            label: 'GST Tax Summary',
            path: '/app/finance/tax',
            requiredPermissions: ['finance.view_tax_reports'],
          },
        ],
      },
      {
        id: 'cash-and-banking',
        label: 'Cash & Banking',
        path: '/app/finance/banking',
        icon: Wallet,
        requiredPermissions: [
          'finance.manage_bank_accounts',
          'finance.reconcile',
          'finance.view_subledgers',
          'sales.record_payments',
          'purchases.record_payments',
          'finance.view',
        ],
        matchPaths: [
          '/app/finance/banking',
          '/app/finance/collections',
          '/app/finance/reconciliation',
        ],
        children: [
          {
            id: 'bank-accounts',
            label: 'Cash & Bank Accounts',
            path: '/app/finance/banking',
            requiredPermissions: ['finance.manage_bank_accounts', 'finance.view'],
          },
          {
            id: 'collections-payments',
            label: 'Collections & Payments',
            path: '/app/finance/collections',
            requiredPermissions: [
              'finance.view_subledgers',
              'sales.record_payments',
              'purchases.record_payments',
              'finance.view',
            ],
          },
          {
            id: 'bank-reconciliation',
            label: 'Bank Reconciliation',
            path: '/app/finance/reconciliation',
            requiredPermissions: ['finance.reconcile'],
          },
        ],
      },
      {
        id: 'operating-expenses',
        label: 'Operating Expenses',
        path: '/app/finance/expenses',
        icon: CreditCard,
        requiredPermissions: ['finance.view_expenses', 'finance.manage_expenses'],
      },
      {
        id: 'fiscal-periods',
        label: 'Fiscal Periods',
        path: '/app/finance/periods',
        icon: CalendarClock,
        requiredPermissions: ['finance.view_periods', 'finance.manage_periods'],
      },
    ],
  },
  {
    id: 'logistics',
    title: 'LOGISTICS & DELIVERY',
    items: [
      {
        id: 'deliveries',
        label: 'Delivery Management',
        path: '/app/logistics/deliveries',
        icon: Truck,
        requiredPermissions: ['logistics.view', 'logistics.update_delivery'],
        matchPaths: ['/app/logistics/deliveries'],
      },
      {
        id: 'delivery-staff',
        label: 'Delivery Staff',
        path: '/app/logistics/drivers',
        icon: Users,
        requiredPermissions: ['logistics.view', 'logistics.assign_driver'],
      },
      {
        id: 'routes-tracking',
        label: 'Routes & Tracking',
        path: '/app/logistics/routes',
        icon: MapPin,
        requiredPermissions: ['logistics.view', 'logistics.manage_routes'],
      },
    ],
  },
  {
    id: 'comms-automation',
    title: 'COMMUNICATIONS & AUTOMATION',
    items: [
      {
        id: 'communication-history',
        label: 'Communication History',
        path: '/app/communications/history',
        icon: MessageSquare,
        requiredPermissions: ['communications.view', 'communications.send'],
        matchPaths: ['/app/communications/history', '/app/communications/channels'],
        children: [
          {
            id: 'comm-logs',
            label: 'Messages & Follow-Ups',
            path: '/app/communications/history',
            requiredPermissions: ['communications.view', 'communications.send'],
          },
          {
            id: 'comm-channels',
            label: 'Channels & Consent (Mock)',
            path: '/app/communications/channels',
            requiredPermissions: ['communications.view', 'communications.manage_providers'],
          },
        ],
      },
      {
        id: 'automation-workflows',
        label: 'Workflow Automation',
        path: '/app/automation/rules',
        icon: Zap,
        requiredPermissions: ['automation.view', 'automation.manage_rules'],
        matchPaths: ['/app/automation/rules', '/app/automation/executions'],
        children: [
          {
            id: 'automation-rules',
            label: 'Rules Builder',
            path: '/app/automation/rules',
            requiredPermissions: ['automation.view', 'automation.manage_rules'],
          },
          {
            id: 'automation-executions',
            label: 'Execution Queue & Events',
            path: '/app/automation/executions',
            requiredPermissions: ['automation.view', 'automation.retry_execution'],
          },
        ],
      },
    ],
  },
  {
    id: 'intelligence-analytics',
    title: 'INTELLIGENCE & ANALYTICS',
    items: [
      {
        id: 'analytics-executive',
        label: 'Executive Overview',
        path: '/app/analytics/executive',
        icon: BarChart3,
        requiredPermissions: ['analytics.view_executive'],
      },
      {
        id: 'analytics-operations',
        label: 'Operational & P&L Reports',
        path: '/app/analytics/operations',
        icon: FileSpreadsheet,
        requiredPermissions: ['analytics.view_executive'],
      },
      {
        id: 'analytics-forecasting',
        label: 'Demand & Reorder Plan',
        path: '/app/analytics/forecasting',
        icon: TrendingUp,
        requiredPermissions: ['analytics.view_forecasting'],
      },
      {
        id: 'analytics-reports',
        label: 'Custom Report Builder',
        path: '/app/analytics/reports',
        icon: ClipboardList,
        requiredPermissions: ['analytics.build_reports', 'analytics.export_reports'],
      },
      {
        id: 'analytics-insights',
        label: 'Business Insights (Mock)',
        path: '/app/analytics/insights',
        icon: Bot,
        requiredPermissions: ['analytics.view_insights', 'analytics.view_executive'],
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
        path: '/platform/dashboard',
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
        path: '/platform/businesses',
        icon: Briefcase,
        matchPaths: ['/platform/businesses'],
      },
      {
        id: 'admin-users',
        label: 'Platform Users',
        path: '/platform/users',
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
        label: 'Subscriptions (Mock)',
        path: '/platform/subscriptions',
        icon: CreditCard,
      },
      {
        id: 'admin-plans',
        label: 'Plans & Entitlements',
        path: '/platform/plans',
        icon: Layers,
      },
      {
        id: 'admin-usage',
        label: 'Tenant Usage Monitor',
        path: '/platform/usage',
        icon: Activity,
      },
      {
        id: 'admin-integrations',
        label: 'Integrations',
        path: '/platform/integrations',
        icon: Plug2,
      },
      {
        id: 'admin-audit-logs',
        label: 'Platform Audit Logs',
        path: '/platform/audit-logs',
        icon: ScrollText,
      },
      {
        id: 'admin-settings',
        label: 'Platform Settings',
        path: '/platform/settings',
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
  '/app/finance': { label: 'Finance Dashboard', group: 'Finance & Accounting' },
  '/app/finance/accounts': { label: 'Chart of Accounts', group: 'Finance & Accounting' },
  '/app/finance/journals': { label: 'Journal Entries', group: 'Finance & Accounting' },
  '/app/finance/ledger': { label: 'General Ledger', group: 'Finance & Accounting' },
  '/app/finance/trial-balance': { label: 'Trial Balance', group: 'Finance & Accounting' },
  '/app/finance/statements': { label: 'P&L and Balance Sheet', group: 'Finance & Accounting' },
  '/app/finance/subledgers': { label: 'AR / AP Aging', group: 'Finance & Accounting' },
  '/app/finance/tax': { label: 'GST Tax Summary', group: 'Finance & Accounting' },
  '/app/finance/cash-flow': { label: 'Cash Flow Statement', group: 'Finance & Accounting' },
  '/app/finance/collections': { label: 'Collections & Payments', group: 'Finance & Accounting' },
  '/app/finance/banking': { label: 'Cash & Bank Accounts', group: 'Finance & Accounting' },
  '/app/finance/reconciliation': { label: 'Bank Reconciliation', group: 'Finance & Accounting' },
  '/app/finance/expenses': { label: 'Operating Expenses', group: 'Finance & Accounting' },
  '/app/finance/periods': { label: 'Fiscal Periods', group: 'Finance & Accounting' },
  '/app/logistics/deliveries': { label: 'Delivery Management', group: 'Logistics & Delivery' },
  '/app/logistics/drivers': { label: 'Delivery Staff', group: 'Logistics & Delivery' },
  '/app/logistics/routes': { label: 'Routes & Tracking', group: 'Logistics & Delivery' },
  '/app/communications/history': { label: 'Communication History', group: 'Communications & Automation' },
  '/app/communications/channels': { label: 'Channels & Consent (Mock)', group: 'Communications & Automation' },
  '/app/automation/rules': { label: 'Workflow Rules Builder', group: 'Communications & Automation' },
  '/app/automation/executions': { label: 'Automation Execution Logs', group: 'Communications & Automation' },
  '/app/analytics/executive': { label: 'Executive Overview', group: 'Intelligence & Analytics' },
  '/app/analytics/operations': { label: 'Operational & P&L Reports', group: 'Intelligence & Analytics' },
  '/app/analytics/forecasting': { label: 'Demand & Reorder Forecast', group: 'Intelligence & Analytics' },
  '/app/analytics/reports': { label: 'Custom Report Builder & Exports', group: 'Intelligence & Analytics' },
  '/app/analytics/insights': { label: 'Rule-Based Business Insights', group: 'Intelligence & Analytics' },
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
  '/platform/dashboard': { label: 'Platform Dashboard', group: 'Platform Admin' },
  '/platform/businesses': { label: 'Businesses', group: 'Platform Admin' },
  '/platform/users': { label: 'Platform Users', group: 'Platform Admin' },
  '/platform/subscriptions': { label: 'Subscriptions (Mock)', group: 'Platform Admin' },
  '/platform/plans': { label: 'Plans & Entitlements', group: 'Platform Admin' },
  '/platform/usage': { label: 'Tenant Usage Monitor', group: 'Platform Admin' },
  '/platform/integrations': { label: 'Integration Boundaries', group: 'Platform Admin' },
  '/platform/audit-logs': { label: 'Platform Audit Logs', group: 'Platform Admin' },
  '/platform/settings': { label: 'Platform Settings', group: 'Platform Admin' },
};
