import * as React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Boxes,
  Building2,
  CheckCircle2,
  Landmark,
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
  Store,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatDate } from '@/utils/format';

export const DashboardPage: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const { activeTenant, activeMembership } = useTenant();
  const { can } = usePermission();

  const justOnboarded = (location.state as { justOnboarded?: boolean } | null)?.justOnboarded;

  const operationsLinks = React.useMemo(
    () =>
      [
        {
          title: 'Product Catalogue',
          description: 'Manage SKUs, multi-unit conversions, GST rates, and variants.',
          path: '/app/products',
          icon: Package,
          allowed: can('products.view'),
        },
        {
          title: 'Inventory Stock Overview',
          description: 'Warehouse stock balances, adjustments, transfers, and low stock.',
          path: '/app/inventory',
          icon: Boxes,
          allowed: can('inventory.view'),
        },
        {
          title: 'Warehouses & Bins',
          description: 'Manage facilities and Zone → Rack → Shelf → Bin layouts.',
          path: '/app/warehouses',
          icon: Warehouse,
          allowed: can('warehouses.view'),
        },
        {
          title: 'Suppliers',
          description: 'Vendors, payment terms, and supplier-product pricing links.',
          path: '/app/suppliers',
          icon: Truck,
          allowed: can('suppliers.view'),
        },
        {
          title: 'Customers & Groups',
          description: 'B2B retailers, credit limits, groups, and product discounts.',
          path: '/app/customers',
          icon: Store,
          allowed: can('customers.view'),
        },
        {
          title: 'Purchase Management',
          description: 'Requisitions, vendor quotations, POs, GRN receiving, and bills.',
          path: '/app/purchasing',
          icon: ShoppingBag,
          allowed: can('purchases.view'),
        },
        {
          title: 'Sales & Billing',
          description: 'Customer quotations, sales orders, stock reservation, and tax invoices.',
          path: '/app/sales',
          icon: ShoppingCart,
          allowed: can('sales.view'),
        },
        {
          title: 'Order Fulfilment',
          description: 'Picking lists, package boxing, delivery challans, and shipments.',
          path: '/app/fulfilment',
          icon: PackageCheck,
          allowed: can('fulfilment.view'),
        },
        {
          title: 'Finance & Accounting',
          description: 'Chart of Accounts, double-entry journals, Trial Balance, AR/AP, and GST.',
          path: '/app/finance',
          icon: Landmark,
          allowed: can('finance.view'),
        },
        {
          title: 'Returns & Notes',
          description: 'Sales/purchase returns, QC inspections, replacements, and notes.',
          path: '/app/returns/sales',
          icon: RotateCcw,
          allowed: can('returns.view'),
        },
        {
          title: 'Sales Invoices',
          description: 'Issue GST tax invoices and post inbound customer payments.',
          path: '/app/sales/invoices',
          icon: Receipt,
          allowed: can('sales.manage_invoices') || can('sales.record_payments'),
        },
      ].filter((item) => item.allowed),
    [can],
  );

  const adminLinks = React.useMemo(
    () =>
      [
        {
          title: 'Employee Directory',
          description: 'Manage team profiles, departments, and account activation.',
          path: '/app/team/employees',
          icon: Users,
          allowed: can('employees.view'),
        },
        {
          title: 'Team Invitations',
          description: 'Invite new staff members and manage pending invite codes.',
          path: '/app/team/invitations',
          icon: Mail,
          allowed: can('invitations.view'),
        },
        {
          title: 'Roles & Permissions',
          description: 'Configure wholesale RBAC roles and module access matrices.',
          path: '/app/team/roles',
          icon: ShieldCheck,
          allowed: can('roles.view'),
        },
        {
          title: 'Branches & Locations',
          description: 'Maintain head office and regional branch offices.',
          path: '/app/business/branches',
          icon: MapPin,
          allowed: can('branches.view'),
        },
        {
          title: 'Business Settings',
          description: 'Update company profile, tax IDs, currency, and notifications.',
          path: '/app/settings/general',
          icon: Settings,
          allowed: can('settings.view'),
        },
      ].filter((item) => item.allowed),
    [can],
  );

  const checklist = [
    {
      label: 'Business profile & primary address configured',
      done: Boolean(activeTenant?.name && activeTenant?.address?.city),
      href: '/app/settings/general',
      allowed: can('settings.view'),
    },
    {
      label: 'Tax registration (GSTIN / PAN) recorded',
      done: Boolean(activeTenant?.registration?.gstin || activeTenant?.registration?.pan),
      href: '/app/settings/business-info',
      allowed: can('settings.view'),
    },
    {
      label: 'Regional currency & fiscal year verified',
      done: Boolean(activeTenant?.preferences?.currency),
      href: '/app/settings/regional',
      allowed: can('settings.view'),
    },
    {
      label: 'Wholesale team roles reviewed',
      done: true,
      href: '/app/team/roles',
      allowed: can('roles.view'),
    },
  ];

  return (
    <div className="space-y-6">
      {justOnboarded && activeTenant && (
        <AlertBanner
          variant="success"
          title="Business Onboarding Complete"
          message={`${activeTenant.name} is now active. You have been assigned Business Owner privileges.`}
        />
      )}

      <PageHeader
        title={`Welcome, ${user?.fullName?.split(' ')[0] ?? 'Team Member'}`}
        description={
          activeTenant
            ? `${activeTenant.name} · ${activeTenant.category}`
            : 'Workspace overview and business operations'
        }
        badge={
          activeMembership ? (
            <Badge variant={activeMembership.isOwner ? 'accent' : 'neutral'}>
              {activeMembership.roleName}
            </Badge>
          ) : undefined
        }
        actions={
          can('invitations.create') ? (
            <Link to="/app/team/invitations">
              <Button size="sm" leftIcon={<Mail className="h-3.5 w-3.5" />}>
                Invite Employee
              </Button>
            </Link>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Team Members"
          value={activeTenant?.employeeCount ?? 0}
          hint="Active & inactive employees in this tenant"
          icon={<Users className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Branches"
          value={activeTenant?.branchCount ?? 0}
          hint="Configured offices and distribution hubs"
          icon={<MapPin className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Your Access Role"
          value={activeMembership?.roleName ?? 'Member'}
          hint={`${activeMembership?.permissions.length ?? 0} granted permissions`}
          icon={<ShieldCheck className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Business Plan"
          value={activeTenant?.planName ?? 'Starter'}
          hint={`Onboarded ${formatDate(activeTenant?.createdAt, activeTenant?.preferences.dateFormat)}`}
          icon={<Building2 className="h-4.5 w-4.5" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {operationsLinks.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Business Operations Modules</CardTitle>
                <CardDescription>
                  Catalogue, inventory, purchasing, sales, fulfilment, and returns modules enabled for your role.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {operationsLinks.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className="group flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3.5 transition-colors hover:border-indigo-300 hover:bg-slate-50/70 dark:border-zinc-800 dark:hover:border-indigo-700 dark:hover:bg-zinc-800/40"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 dark:text-zinc-500" />
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {adminLinks.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Administration &amp; Governance</CardTitle>
                <CardDescription>
                  Team management, access permissions, branches, and tenant settings.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {adminLinks.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      className="group flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3.5 transition-colors hover:border-indigo-300 hover:bg-slate-50/70 dark:border-zinc-800 dark:hover:border-indigo-700 dark:hover:bg-zinc-800/40"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 dark:text-zinc-500" />
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Active Business Summary & Onboarding Readiness */}
        <div className="space-y-6">
          {activeTenant && (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-3">
                  <Avatar
                    src={activeTenant.logoUrl}
                    name={activeTenant.name}
                    size="md"
                    rounded="lg"
                  />
                  <div className="min-w-0">
                    <CardTitle className="truncate">{activeTenant.name}</CardTitle>
                    <CardDescription className="truncate">
                      {activeTenant.businessType}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-zinc-400">Primary City</span>
                  <span className="font-medium text-slate-900 dark:text-zinc-100">
                    {activeTenant.address.city}, {activeTenant.address.country}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-zinc-400">Currency</span>
                  <span className="font-medium text-slate-900 dark:text-zinc-100">
                    {activeTenant.preferences.currency} ({activeTenant.preferences.financialYearStart} FY)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-zinc-400">GSTIN</span>
                  <span className="font-mono font-medium text-slate-900 dark:text-zinc-100">
                    {activeTenant.registration.gstin || 'Not Set'}
                  </span>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Workspace Readiness</CardTitle>
              <CardDescription>Foundation setup prior to order &amp; billing rollouts.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {checklist.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={
                        item.done
                          ? 'h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400'
                          : 'h-4 w-4 shrink-0 text-slate-300 dark:text-zinc-700'
                      }
                    />
                    <span className="text-slate-700 dark:text-zinc-300">{item.label}</span>
                  </div>
                  {item.allowed && (
                    <Link
                      to={item.href}
                      className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400 shrink-0"
                    >
                      Open
                    </Link>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};
