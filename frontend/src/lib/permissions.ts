export type PermissionCategoryId =
  | 'business'
  | 'employees'
  | 'roles'
  | 'settings'
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'warehouses'
  | 'inventory'
  | 'purchasing'
  | 'sales'
  | 'fulfilment'
  | 'returns'
  | 'finance'
  | 'logistics'
  | 'communications'
  | 'automation'
  | 'analytics';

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
  | 'inventory.create_requisition'
  | 'purchases.view'
  | 'purchases.create_requisition'
  | 'purchases.approve_requisition'
  | 'purchases.manage_quotations'
  | 'purchases.create_order'
  | 'purchases.approve_order'
  | 'purchases.send_order'
  | 'purchases.receive_goods'
  | 'purchases.manage_bills'
  | 'purchases.record_payments'
  | 'sales.view'
  | 'sales.create_quotation'
  | 'sales.approve_discount'
  | 'sales.create_order'
  | 'sales.confirm_order'
  | 'sales.cancel_order'
  | 'sales.manage_invoices'
  | 'sales.record_payments'
  | 'fulfilment.view'
  | 'fulfilment.assign_picking'
  | 'fulfilment.perform_picking'
  | 'fulfilment.manage_packing'
  | 'fulfilment.prepare_dispatch'
  | 'fulfilment.dispatch_orders'
  | 'returns.view'
  | 'returns.create'
  | 'returns.approve'
  | 'returns.inspect'
  | 'returns.process'
  | 'returns.manage_replacements'
  | 'finance.view'
  | 'finance.manage_accounts'
  | 'finance.view_journals'
  | 'finance.create_journal'
  | 'finance.post_journal'
  | 'finance.reverse_journal'
  | 'finance.view_periods'
  | 'finance.manage_periods'
  | 'finance.view_subledgers'
  | 'finance.manage_bank_accounts'
  | 'finance.reconcile'
  | 'finance.view_expenses'
  | 'finance.manage_expenses'
  | 'finance.approve_expenses'
  | 'finance.view_reports'
  | 'finance.export_reports'
  | 'finance.view_tax_reports'
  | 'logistics.view'
  | 'logistics.assign_driver'
  | 'logistics.update_delivery'
  | 'logistics.manage_routes'
  | 'communications.view'
  | 'communications.send'
  | 'communications.manage_providers'
  | 'automation.view'
  | 'automation.manage_rules'
  | 'automation.retry_execution'
  | 'analytics.view_executive'
  | 'analytics.view_forecasting'
  | 'analytics.build_reports'
  | 'analytics.export_reports'
  | 'analytics.view_insights';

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
  {
    id: 'purchasing',
    label: 'Purchasing & Payables',
    description: 'Requisitions, supplier quotations, purchase orders, GRNs, and bills.',
  },
  {
    id: 'sales',
    label: 'Sales & Receivables',
    description: 'Customer quotations, sales orders, stock reservations, invoices, and collections.',
  },
  {
    id: 'fulfilment',
    label: 'Order Fulfilment',
    description: 'Warehouse picking lists, packing records, dispatch preparation, and shipments.',
  },
  {
    id: 'returns',
    label: 'Returns & Adjustments',
    description: 'Sales returns, purchase returns, inspections, replacements, and credit/debit notes.',
  },
  {
    id: 'finance',
    label: 'Finance & Accounting',
    description: 'Chart of accounts, journals, fiscal periods, AR/AP subledgers, banking, expenses, and GST reports.',
  },
  {
    id: 'logistics',
    label: 'Logistics & Delivery',
    description: 'Delivery task execution, driver assignments, route manifests, shipment tracking, and proof of delivery.',
  },
  {
    id: 'communications',
    label: 'Communications & Channels',
    description: 'Customer, supplier, and employee communication logs plus WhatsApp, Email, and SMS provider boundaries.',
  },
  {
    id: 'automation',
    label: 'Workflow Automation',
    description: 'Event-driven and scheduled business rules, execution logs, retries, and cancellations.',
  },
  {
    id: 'analytics',
    label: 'Intelligence & Analytics',
    description: 'Executive intelligence, operational KPIs, run-rate reorder insights, custom reports, and exports.',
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
  {
    id: 'purchasing_requisitions_quotes',
    category: 'purchasing',
    name: 'Requisitions & Supplier Quotes',
    description: 'Internal procurement requests, approvals, and vendor quote comparison.',
    actions: {
      view: {
        code: 'purchases.view',
        action: 'view',
        label: 'View Purchasing',
        description: 'View purchase dashboard, requisitions, orders, GRNs, and bills.',
      },
      create: {
        code: 'purchases.create_requisition',
        action: 'create',
        label: 'Create Requisitions',
        description: 'Raise and submit internal purchase requisitions.',
      },
      update: {
        code: 'purchases.approve_requisition',
        action: 'update',
        label: 'Approve Requisitions',
        description: 'Approve or reject submitted purchase requisitions.',
      },
      manage: {
        code: 'purchases.manage_quotations',
        action: 'manage',
        label: 'Manage Supplier Quotations',
        description: 'Record, compare, accept, and convert supplier quotations.',
      },
    },
  },
  {
    id: 'purchasing_orders',
    category: 'purchasing',
    name: 'Purchase Orders',
    description: 'Create, approve, and dispatch wholesale purchase orders to suppliers.',
    actions: {
      create: {
        code: 'purchases.create_order',
        action: 'create',
        label: 'Create Purchase Orders',
        description: 'Draft and edit purchase orders.',
      },
      update: {
        code: 'purchases.approve_order',
        action: 'update',
        label: 'Approve Purchase Orders',
        description: 'Approve, reject, or cancel submitted purchase orders.',
      },
      manage: {
        code: 'purchases.send_order',
        action: 'manage',
        label: 'Send & Confirm POs',
        description: 'Dispatch POs to suppliers and record confirmations.',
      },
    },
  },
  {
    id: 'purchasing_receiving_bills',
    category: 'purchasing',
    name: 'Goods Receiving & Purchase Bills',
    description: 'GRN stock posting, supplier billing, and outbound payments.',
    actions: {
      create: {
        code: 'purchases.receive_goods',
        action: 'create',
        label: 'Receive Goods (GRN)',
        description: 'Post GRNs against approved purchase orders.',
      },
      update: {
        code: 'purchases.manage_bills',
        action: 'update',
        label: 'Manage Purchase Bills',
        description: 'Record supplier bills linked to POs and GRNs.',
      },
      manage: {
        code: 'purchases.record_payments',
        action: 'manage',
        label: 'Record Supplier Payments',
        description: 'Post outbound supplier bill settlements.',
      },
    },
  },
  {
    id: 'sales_quotations_orders',
    category: 'sales',
    name: 'Sales Quotations & Orders',
    description: 'Customer pricing quotes, discount overrides, and B2B order creation.',
    actions: {
      view: {
        code: 'sales.view',
        action: 'view',
        label: 'View Sales',
        description: 'View sales dashboard, quotations, orders, and invoices.',
      },
      create: {
        code: 'sales.create_quotation',
        action: 'create',
        label: 'Create Quotations',
        description: 'Draft, send, and convert customer quotations.',
      },
      update: {
        code: 'sales.approve_discount',
        action: 'update',
        label: 'Approve Discounts & Credit',
        description: 'Override pricing floors or credit limit warnings.',
      },
      manage: {
        code: 'sales.create_order',
        action: 'manage',
        label: 'Create Sales Orders',
        description: 'Create and modify B2B customer sales orders.',
      },
    },
  },
  {
    id: 'sales_confirmation_billing',
    category: 'sales',
    name: 'Order Confirmation & Customer Invoices',
    description: 'Stock reservation triggers, order cancellation, invoicing, and collections.',
    actions: {
      create: {
        code: 'sales.manage_invoices',
        action: 'create',
        label: 'Manage Sales Invoices',
        description: 'Create and issue GST tax invoices from orders or dispatches.',
      },
      update: {
        code: 'sales.confirm_order',
        action: 'update',
        label: 'Confirm Orders (Reserve)',
        description: 'Confirm sales orders and reserve warehouse inventory.',
      },
      delete: {
        code: 'sales.cancel_order',
        action: 'delete',
        label: 'Cancel Sales Orders',
        description: 'Cancel sales orders and release reserved stock.',
      },
      manage: {
        code: 'sales.record_payments',
        action: 'manage',
        label: 'Record Customer Payments',
        description: 'Record inbound invoice collections across payment modes.',
      },
    },
  },
  {
    id: 'fulfilment_warehouse',
    category: 'fulfilment',
    name: 'Warehouse Picking & Packing',
    description: 'Assign picking lists, pick bin stock, and pack verified cartons.',
    actions: {
      view: {
        code: 'fulfilment.view',
        action: 'view',
        label: 'View Fulfilment',
        description: 'View fulfilment queues, picking lists, packing, and shipments.',
      },
      create: {
        code: 'fulfilment.assign_picking',
        action: 'create',
        label: 'Create & Assign Picking',
        description: 'Generate picking lists from orders and assign staff.',
      },
      update: {
        code: 'fulfilment.perform_picking',
        action: 'update',
        label: 'Perform Picking',
        description: 'Pick quantities from bins and report unavailable items.',
      },
      manage: {
        code: 'fulfilment.manage_packing',
        action: 'manage',
        label: 'Manage Packing',
        description: 'Assemble packages, record weights, and complete packing.',
      },
    },
  },
  {
    id: 'fulfilment_dispatch',
    category: 'fulfilment',
    name: 'Dispatch & Shipments',
    description: 'Vehicle staging, delivery challans, stock dispatch posting, and POD.',
    actions: {
      update: {
        code: 'fulfilment.prepare_dispatch',
        action: 'update',
        label: 'Prepare Dispatch',
        description: 'Stage dispatches, link invoices, and assign transport.',
      },
      manage: {
        code: 'fulfilment.dispatch_orders',
        action: 'manage',
        label: 'Dispatch & Deliver',
        description: 'Confirm dispatch stock consumption and delivery completion.',
      },
    },
  },
  {
    id: 'returns_requests',
    category: 'returns',
    name: 'Sales & Purchase Returns',
    description: 'Initiate, approve, and issue replacement orders for returns.',
    actions: {
      view: {
        code: 'returns.view',
        action: 'view',
        label: 'View Returns & Notes',
        description: 'View sales returns, purchase returns, inspections, and notes.',
      },
      create: {
        code: 'returns.create',
        action: 'create',
        label: 'Create Return Requests',
        description: 'Raise sales return and supplier purchase return requests.',
      },
      update: {
        code: 'returns.approve',
        action: 'update',
        label: 'Approve / Reject Returns',
        description: 'Approve or reject submitted sales and purchase returns.',
      },
      manage: {
        code: 'returns.manage_replacements',
        action: 'manage',
        label: 'Manage Replacements',
        description: 'Create and track replacement orders for approved sales returns.',
      },
    },
  },
  {
    id: 'returns_inspection_posting',
    category: 'returns',
    name: 'Return Inspection & Stock Posting',
    description: 'QC inspection, disposition selection, inventory updates, and credit/debit notes.',
    actions: {
      update: {
        code: 'returns.inspect',
        action: 'update',
        label: 'Inspect Returned Goods',
        description: 'Record physical condition and disposition during warehouse QC.',
      },
      manage: {
        code: 'returns.process',
        action: 'manage',
        label: 'Process Returns & Notes',
        description: 'Post return stock changes and generate credit/debit notes.',
      },
    },
  },
  {
    id: 'finance_overview_accounts',
    category: 'finance',
    name: 'Finance & Chart of Accounts',
    description: 'Access finance workspace and configure tenant general ledger accounts.',
    actions: {
      view: {
        code: 'finance.view',
        action: 'view',
        label: 'View Finance Module',
        description: 'View finance overview and accounting summary balances.',
      },
      manage: {
        code: 'finance.manage_accounts',
        action: 'manage',
        label: 'Manage Chart of Accounts',
        description: 'Create, edit, and archive custom general ledger accounts.',
      },
    },
  },
  {
    id: 'finance_journals',
    category: 'finance',
    name: 'Journal Entries & Posting',
    description: 'Create balanced manual journals, post drafts, and reverse posted entries.',
    actions: {
      view: {
        code: 'finance.view_journals',
        action: 'view',
        label: 'View Journals & GL',
        description: 'View journal entries, audit trail, and General Ledger detail.',
      },
      create: {
        code: 'finance.create_journal',
        action: 'create',
        label: 'Create Draft Journals',
        description: 'Compose and save manual draft journal entries.',
      },
      update: {
        code: 'finance.post_journal',
        action: 'update',
        label: 'Post Journal Entries',
        description: 'Validate and post balanced draft journals to the ledger.',
      },
      manage: {
        code: 'finance.reverse_journal',
        action: 'manage',
        label: 'Reverse Posted Journals',
        description: 'Create linked contra-reversal entries for posted journals.',
      },
    },
  },
  {
    id: 'finance_periods',
    category: 'finance',
    name: 'Fiscal Periods & Locks',
    description: 'View accounting calendar and open/soft-close/close financial periods.',
    actions: {
      view: {
        code: 'finance.view_periods',
        action: 'view',
        label: 'View Fiscal Periods',
        description: 'Inspect fiscal calendar and period open/closed locks.',
      },
      manage: {
        code: 'finance.manage_periods',
        action: 'manage',
        label: 'Manage Period Status',
        description: 'Open, soft-close, close, or reopen accounting periods.',
      },
    },
  },
  {
    id: 'finance_subledgers_banking',
    category: 'finance',
    name: 'AR/AP Subledgers & Banking',
    description: 'Inspect receivables/payables aging, configure cash/bank accounts, and reconcile statements.',
    actions: {
      view: {
        code: 'finance.view_subledgers',
        action: 'view',
        label: 'View AR / AP Aging',
        description: 'Inspect customer receivables, supplier payables, and GL reconciliation.',
      },
      create: {
        code: 'finance.manage_bank_accounts',
        action: 'create',
        label: 'Manage Cash & Bank',
        description: 'Create and map cash drawers and bank accounts to GL assets.',
      },
      manage: {
        code: 'finance.reconcile',
        action: 'manage',
        label: 'Bank Reconciliation',
        description: 'Import bank statement lines and match cleared ledger entries.',
      },
    },
  },
  {
    id: 'finance_expenses',
    category: 'finance',
    name: 'Operating Expenses',
    description: 'Record operational expense vouchers and approve/post to expense ledgers.',
    actions: {
      view: {
        code: 'finance.view_expenses',
        action: 'view',
        label: 'View Expenses',
        description: 'View recorded operating expense vouchers.',
      },
      create: {
        code: 'finance.manage_expenses',
        action: 'create',
        label: 'Record & Post Expenses',
        description: 'Create, edit draft, and post operating expense vouchers.',
      },
      manage: {
        code: 'finance.approve_expenses',
        action: 'manage',
        label: 'Approve Expenses',
        description: 'Approve submitted operating expense vouchers.',
      },
    },
  },
  {
    id: 'finance_reports_tax',
    category: 'finance',
    name: 'Financial & Tax Reports',
    description: 'Generate Trial Balance, Profit & Loss, Balance Sheet, and GST returns summaries.',
    actions: {
      view: {
        code: 'finance.view_reports',
        action: 'view',
        label: 'View Financial Reports',
        description: 'Access Trial Balance, P&L, and Balance Sheet.',
      },
      update: {
        code: 'finance.view_tax_reports',
        action: 'update',
        label: 'View GST Tax Reports',
        description: 'Inspect Output Tax, Input ITC, and Net GST Payable registers.',
      },
      manage: {
        code: 'finance.export_reports',
        action: 'manage',
        label: 'Export Finance Reports',
        description: 'Export CSV and printable financial statements.',
      },
    },
  },
  {
    id: 'logistics_deliveries',
    category: 'logistics',
    name: 'Deliveries, Drivers & POD',
    description: 'Track shipment deliveries, assign drivers, update statuses, capture proof, and organize routes.',
    actions: {
      view: {
        code: 'logistics.view',
        action: 'view',
        label: 'View Deliveries & Routes',
        description: 'View delivery tasks, driver roster, and shipment tracking timelines.',
      },
      create: {
        code: 'logistics.assign_driver',
        action: 'create',
        label: 'Assign Delivery Staff',
        description: 'Assign or reassign active employees to delivery tasks and routes.',
      },
      update: {
        code: 'logistics.update_delivery',
        action: 'update',
        label: 'Update Delivery & POD',
        description: 'Transition delivery statuses, record partial/failed outcomes, reschedule, or capture POD.',
      },
      manage: {
        code: 'logistics.manage_routes',
        action: 'manage',
        label: 'Manage Routes & Manifests',
        description: 'Create and update route manifests and stop sequences.',
      },
    },
  },
  {
    id: 'communications_channels',
    category: 'communications',
    name: 'Messaging & Channels',
    description: 'Send operational customer/supplier messages, review history, and configure mock channel boundaries.',
    actions: {
      view: {
        code: 'communications.view',
        action: 'view',
        label: 'View Communication History',
        description: 'Inspect customer, supplier, and employee message attempts and follow-up tasks.',
      },
      create: {
        code: 'communications.send',
        action: 'create',
        label: 'Send Messages',
        description: 'Trigger manual operational notifications or payment/delivery reminders.',
      },
      manage: {
        code: 'communications.manage_providers',
        action: 'manage',
        label: 'Manage Providers & Consent',
        description: 'Configure mock WhatsApp/Email/SMS channel settings and opt-in preferences.',
      },
    },
  },
  {
    id: 'automation_workflows',
    category: 'automation',
    name: 'Automation Rules & Executions',
    description: 'Manage automated business workflows, review execution logs, retry failures, and cancel runs.',
    actions: {
      view: {
        code: 'automation.view',
        action: 'view',
        label: 'View Automation Rules & Logs',
        description: 'Inspect configured workflows, domain events, and execution history.',
      },
      create: {
        code: 'automation.manage_rules',
        action: 'create',
        label: 'Manage Automation Rules',
        description: 'Create, edit, toggle, and run workflow automation rules.',
      },
      manage: {
        code: 'automation.retry_execution',
        action: 'manage',
        label: 'Retry & Cancel Executions',
        description: 'Retry failed/queued executions and safely cancel queued runs.',
      },
    },
  },
  {
    id: 'analytics_intelligence',
    category: 'analytics',
    name: 'Business Intelligence & Custom Reports',
    description: 'Access executive/operational analytics, deterministic reorder run-rates, allowlisted custom reports, and exports.',
    actions: {
      view: {
        code: 'analytics.view_executive',
        action: 'view',
        label: 'View Analytics Dashboards',
        description: 'View executive, sales, purchase, warehouse, customer, supplier, and GL financial analytics.',
      },
      create: {
        code: 'analytics.build_reports',
        action: 'create',
        label: 'Custom Report Builder',
        description: 'Run allowlisted ad-hoc reports across permitted business datasets.',
      },
      update: {
        code: 'analytics.view_forecasting',
        action: 'update',
        label: 'Forecasts & Recommendations',
        description: 'View deterministic demand run-rates and reorder suggestions.',
      },
      manage: {
        code: 'analytics.export_reports',
        action: 'manage',
        label: 'Export & Schedule Reports',
        description: 'Export audited CSV/JSON datasets and manage scheduled report definitions.',
      },
    },
  },
  {
    id: 'analytics_insights_row',
    category: 'analytics',
    name: 'Deterministic Rule-Based Insights',
    description: 'Inspect rule-generated operational alerts and supporting financial/stock evidence.',
    actions: {
      view: {
        code: 'analytics.view_insights',
        action: 'view',
        label: 'View Business Insights',
        description: 'Access rule-based insight summaries (non-LLM mock advisory).',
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
  'finance.view',
  'finance.manage_accounts',
  'finance.post_journal',
  'finance.reverse_journal',
  'finance.manage_periods',
  'finance.view_reports',
  'logistics.view',
  'communications.view',
  'automation.view',
  'analytics.view_executive',
  'analytics.export_reports',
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
