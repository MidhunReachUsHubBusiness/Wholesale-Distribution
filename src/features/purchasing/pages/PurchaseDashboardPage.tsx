import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  PackagePlus,
  Plus,
  ShoppingCart,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import {
  fetchPurchaseDashboard,
  fetchPurchaseOrders,
} from '@/features/purchasing/slice/purchasingSlice';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency, formatNumber } from '@/utils/format';

export const PurchaseDashboardPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { dashboard, orders, loading, error } = useAppSelector((s) => s.purchasing);
  const suppliers = useAppSelector((s) => s.suppliers.items);

  const [supplierFilter, setSupplierFilter] = React.useState('all');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchPurchaseDashboard({
        tenantId: activeTenantId,
        params: {
          supplierId: supplierFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      }),
    );
    void dispatch(
      fetchPurchaseOrders({
        tenantId: activeTenantId,
        params: { pageSize: 5, supplierId: supplierFilter },
      }),
    );
  }, [activeTenantId, supplierFilter, dateFrom, dateTo, dispatch]);

  if (loading && !dashboard) return <PageSkeleton />;

  const pendingDeliveries = orders.filter((o) =>
    ['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(o.status),
  );

  const maxSupSpend = Math.max(
    1,
    ...(dashboard?.purchasesBySupplier.map((s) => s.totalValue) ?? [1]),
  );
  const maxMonthSpend = Math.max(
    1,
    ...(dashboard?.monthlySpend.map((m) => m.value) ?? [1]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Management"
        description="End-to-end procurement cockpit across requisitions, supplier quotations, purchase orders, and GRN stock intake."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {can('purchases.create_requisition') && (
              <Link to="/app/purchasing/requisitions">
                <Button variant="outline" size="sm" leftIcon={<ClipboardList className="h-3.5 w-3.5" />}>
                  Requisitions
                </Button>
              </Link>
            )}
            {can('purchases.receive_goods') && (
              <Link to="/app/purchasing/grn">
                <Button variant="outline" size="sm" leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}>
                  Post GRN
                </Button>
              </Link>
            )}
            {can('purchases.create_order') && (
              <Link to="/app/purchasing/orders/new">
                <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  Create Purchase Order
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Could not load dashboard" message={error} />}

      {/* Filter Bar */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="w-full sm:w-56">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Supplier</label>
            <Select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Suppliers' },
                ...suppliers.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
          <div className="w-full sm:w-40">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">From Date</label>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div className="w-full sm:w-40">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">To Date</label>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          {(supplierFilter !== 'all' || dateFrom || dateTo) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSupplierFilter('all');
                setDateFrom('');
                setDateTo('');
              }}
            >
              Reset
            </Button>
          )}
        </CardContent>
      </Card>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Purchase Value"
          value={formatCurrency(dashboard?.totalPurchaseValue ?? 0, currency)}
          hint={`${dashboard?.totalOrders ?? 0} PO(s) tracked • ${dashboard?.draftOrders ?? 0} draft`}
          icon={<ShoppingCart className="h-4 w-4" />}
        />
        <StatCard
          label="Pending Approvals"
          value={formatNumber(dashboard?.pendingApprovals ?? 0)}
          hint={`${dashboard?.openRequisitionsCount ?? 0} open requisition(s)`}
          icon={<Clock className="h-4 w-4" />}
        />
        <StatCard
          label="Awaiting / Partial Delivery"
          value={formatNumber(
            (dashboard?.awaitingDelivery ?? 0) + (dashboard?.partiallyReceivedOrders ?? 0),
          )}
          hint={`${dashboard?.partiallyReceivedOrders ?? 0} partially received`}
          icon={<PackagePlus className="h-4 w-4" />}
        />
        <StatCard
          label="Completed Orders"
          value={formatNumber(dashboard?.completedOrders ?? 0)}
          hint="Fully received or closed POs"
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Purchases by Supplier</CardTitle>
            <CardDescription>Total procurement spend across active suppliers.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(dashboard?.purchasesBySupplier ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No supplier purchase orders recorded for filters.</p>
            ) : (
              dashboard?.purchasesBySupplier.map((row) => (
                <div key={row.supplierId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-zinc-200">
                      {row.supplierName}
                    </span>
                    <span className="font-mono text-slate-600 dark:text-zinc-400">
                      {formatCurrency(row.totalValue, currency)} ({row.orderCount} PO)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500"
                      style={{ width: `${Math.round((row.totalValue / maxSupSpend) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Purchase Value Over Time &amp; Status Mix</CardTitle>
            <CardDescription>Monthly spend distribution and order workflow breakdown.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {(dashboard?.monthlySpend ?? []).map((m) => (
                <div key={m.month} className="flex items-center gap-3 text-xs">
                  <span className="w-16 font-mono text-slate-500">{m.month}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                      style={{ width: `${Math.round((m.value / maxMonthSpend) * 100)}%` }}
                    />
                  </div>
                  <span className="w-24 text-right font-mono font-medium">
                    {formatCurrency(m.value, currency)}
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-3 dark:border-zinc-800">
              <p className="mb-2 text-[11px] font-semibold text-slate-500 uppercase">
                Order Status Breakdown
              </p>
              <div className="flex flex-wrap gap-2">
                {(dashboard?.statusDistribution ?? []).map((st) => (
                  <Badge key={st.status} variant="neutral">
                    <span className="capitalize">{st.label}</span>: {st.count}
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Top Purchased Products & Pending Deliveries */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Most Purchased Products</CardTitle>
            <CardDescription>Top stocked SKUs by procurement volume and spend.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {(dashboard?.topPurchasedProducts ?? []).length === 0 ? (
              <p className="px-5 py-4 text-slate-500">No purchased products recorded.</p>
            ) : (
              dashboard?.topPurchasedProducts.map((p) => (
                <div key={p.productId} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-zinc-100">{p.productName}</p>
                    <p className="font-mono text-[11px] text-slate-500">{p.sku}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums">
                      {formatCurrency(p.totalSpend, currency)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatNumber(p.totalQuantity)} units ordered
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Pending Supplier Deliveries</CardTitle>
                <CardDescription>Purchase orders awaiting full Goods Receipt posting.</CardDescription>
              </div>
              <Link to="/app/purchasing/quotations">
                <Button variant="ghost" size="xs" leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}>
                  Quotations
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {pendingDeliveries.length === 0 ? (
              <p className="px-5 py-4 text-slate-500">No pending supplier deliveries right now.</p>
            ) : (
              pendingDeliveries.map((po) => (
                <div key={po.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <Link
                      to={`/app/purchasing/orders/${po.id}`}
                      className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {po.poNumber}
                    </Link>
                    <p className="text-slate-600 dark:text-zinc-400">
                      {po.supplierName} • ETA {po.expectedDeliveryDate}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={po.status === 'partially_received' ? 'warning' : 'info'}>
                      {po.totalReceivedQuantity}/{po.totalOrderedQuantity} rcvd
                    </Badge>
                    {can('purchases.receive_goods') && (
                      <Link to={`/app/purchasing/grn?poId=${po.id}`}>
                        <Button size="xs" variant="outline">
                          Receive
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
