import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  FileSpreadsheet,
  IndianRupee,
  PackageCheck,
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
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSalesDashboard, fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency, formatNumber } from '@/utils/format';

export const SalesDashboardPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { dashboard, orders, loading, error } = useAppSelector((s) => s.sales);
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchSalesDashboard({
        tenantId: activeTenantId,
        params: { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined },
      }),
    );
    void dispatch(fetchSalesOrders({ tenantId: activeTenantId, params: { pageSize: 5 } }));
  }, [activeTenantId, dateFrom, dateTo, dispatch]);

  if (loading && !dashboard) return <PageSkeleton />;

  const maxCustSales = Math.max(1, ...(dashboard?.salesByCustomer.map((c) => c.totalValue) ?? [1]));
  const maxMonthSales = Math.max(1, ...(dashboard?.monthlySales.map((m) => m.value) ?? [1]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Management"
        description="Monitor customer quotations, wholesale order bookings, reserved warehouse allocations, and outstanding receivables."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {can('sales.create_quotation') && (
              <Link to="/app/sales/quotations">
                <Button variant="outline" size="sm" leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}>
                  Quotations
                </Button>
              </Link>
            )}
            {can('sales.create_order') && (
              <Link to="/app/sales/orders/new">
                <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  New Sales Order
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Could not load sales dashboard" message={error} />}

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="w-full sm:w-44">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Order Date From</label>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div className="w-full sm:w-44">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Order Date To</label>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          {(dateFrom || dateTo) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
            >
              Reset Dates
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Sales Value"
          value={formatCurrency(dashboard?.totalSalesValue ?? 0, currency)}
          hint={`${dashboard?.totalOrders ?? 0} order(s) • ${dashboard?.pendingOrders ?? 0} pending`}
          icon={<ShoppingCart className="h-4 w-4" />}
        />
        <StatCard
          label="Outstanding Receivables"
          value={formatCurrency(dashboard?.outstandingSalesValue ?? 0, currency)}
          hint="Unpaid issued invoices balance"
          icon={<IndianRupee className="h-4 w-4" />}
        />
        <StatCard
          label="Awaiting Fulfilment"
          value={formatNumber(dashboard?.awaitingFulfilment ?? 0)}
          hint={`${dashboard?.confirmedOrders ?? 0} newly confirmed`}
          icon={<PackageCheck className="h-4 w-4" />}
        />
        <StatCard
          label="Dispatched & Delivered"
          value={formatNumber(dashboard?.completedOrders ?? 0)}
          hint="Completed physical deliveries"
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Sales by Customer</CardTitle>
            <CardDescription>Top wholesale buyer volume and order counts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(dashboard?.salesByCustomer ?? []).map((row) => (
              <div key={row.customerId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <Link
                    to={`/app/customers/${row.customerId}`}
                    className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
                  >
                    {row.customerName}
                  </Link>
                  <span className="font-mono text-slate-600 dark:text-zinc-400">
                    {formatCurrency(row.totalValue, currency)} ({row.orderCount} orders)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500"
                    style={{ width: `${Math.round((row.totalValue / maxCustSales) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales Over Time &amp; Category Split</CardTitle>
            <CardDescription>Monthly sales performance and product category mix.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {(dashboard?.monthlySales ?? []).map((m) => (
                <div key={m.month} className="flex items-center gap-3 text-xs">
                  <span className="w-16 font-mono text-slate-500">{m.month}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                      style={{ width: `${Math.round((m.value / maxMonthSales) * 100)}%` }}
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
                Revenue by Category &amp; Status Distribution
              </p>
              <div className="flex flex-wrap gap-2">
                {(dashboard?.salesByCategory ?? []).map((cat) => (
                  <Badge key={cat.categoryName} variant="info">
                    {cat.categoryName}: {formatCurrency(cat.value, currency)}
                  </Badge>
                ))}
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Top-Selling Products</CardTitle>
            <CardDescription>Highest revenue SKUs across active sales orders.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {(dashboard?.topSellingProducts ?? []).map((p) => (
              <div key={p.productId} className="flex items-center justify-between px-5 py-3">
                <div>
                  <p className="font-medium text-slate-900 dark:text-zinc-100">{p.productName}</p>
                  <p className="font-mono text-[11px] text-slate-500">{p.sku}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-semibold">{formatCurrency(p.totalRevenue, currency)}</p>
                  <p className="text-[11px] text-slate-500">{formatNumber(p.totalQuantity)} sold</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Sales Orders</CardTitle>
            <CardDescription>Latest wholesale customer orders and stock reservation state.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {orders.map((so) => (
              <div key={so.id} className="flex items-center justify-between px-5 py-3">
                <div>
                  <Link
                    to={`/app/sales/orders/${so.id}`}
                    className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {so.orderNumber}
                  </Link>
                  <p className="text-slate-600 dark:text-zinc-400">
                    {so.customerName} • {so.warehouseName}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">
                    {formatCurrency(so.grandTotal, currency)}
                  </span>
                  <Badge variant={so.status === 'delivered' ? 'success' : 'info'}>
                    <span className="capitalize">{so.status.replace(/_/g, ' ')}</span>
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
