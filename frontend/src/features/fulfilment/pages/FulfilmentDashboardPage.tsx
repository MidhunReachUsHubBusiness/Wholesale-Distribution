import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Package,
  PackageCheck,
  Truck,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import {
  fetchDispatches,
  fetchFulfilmentDashboard,
  fetchPickingLists,
} from '@/features/fulfilment/slice/fulfilmentSlice';
import { fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatNumber } from '@/utils/format';

export const FulfilmentDashboardPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();

  const { dashboard, pickingLists, dispatches, loading, error } = useAppSelector((s) => s.fulfilment);
  const orders = useAppSelector((s) => s.sales.orders);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchFulfilmentDashboard(activeTenantId));
    void dispatch(fetchPickingLists({ tenantId: activeTenantId }));
    void dispatch(fetchDispatches({ tenantId: activeTenantId }));
    void dispatch(fetchSalesOrders({ tenantId: activeTenantId, params: { pageSize: 20 } }));
  }, [activeTenantId, dispatch]);

  if (loading && !dashboard) return <PageSkeleton />;

  const activeFulfilmentOrders = orders.filter((o) =>
    ['confirmed', 'picking', 'packing', 'ready_for_dispatch', 'partially_dispatched'].includes(
      o.status,
    ),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Order Fulfilment Operations"
        description="Coordinate warehouse picking bins, verified packing weights, partial shipments, and last-mile carrier dispatches."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/fulfilment/picking">
              <Button variant="outline" size="sm" leftIcon={<ClipboardList className="h-3.5 w-3.5" />}>
                Picking Queue
              </Button>
            </Link>
            <Link to="/app/fulfilment/packing">
              <Button variant="outline" size="sm" leftIcon={<Package className="h-3.5 w-3.5" />}>
                Packing
              </Button>
            </Link>
            <Link to="/app/fulfilment/dispatch">
              <Button size="sm" leftIcon={<Truck className="h-3.5 w-3.5" />}>
                Prepare Dispatch
              </Button>
            </Link>
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Could not load fulfilment metrics" message={error} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Awaiting / In Picking"
          value={formatNumber((dashboard?.awaitingPicking ?? 0) + (dashboard?.pickingInProgress ?? 0))}
          hint={`${dashboard?.awaitingPicking ?? 0} awaiting • ${dashboard?.pickingInProgress ?? 0} picking`}
          icon={<ClipboardList className="h-4 w-4" />}
        />
        <StatCard
          label="Awaiting / Packed"
          value={formatNumber((dashboard?.awaitingPacking ?? 0) + (dashboard?.packedOrders ?? 0))}
          hint={`${dashboard?.awaitingPacking ?? 0} picked awaiting packing`}
          icon={<Package className="h-4 w-4" />}
        />
        <StatCard
          label="Ready for Dispatch"
          value={formatNumber(dashboard?.readyForDispatch ?? 0)}
          hint={`${dashboard?.partiallyFulfilled ?? 0} partially fulfilled order(s)`}
          icon={<Clock className="h-4 w-4" />}
        />
        <StatCard
          label="Dispatched & Delivered"
          value={formatNumber((dashboard?.inTransitOrDispatched ?? 0) + (dashboard?.deliveredCount ?? 0))}
          hint={`${dashboard?.deliveredCount ?? 0} POD delivered`}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active Warehouse Pipeline</CardTitle>
            <CardDescription>Confirmed sales orders currently progressing through warehouse gates.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {activeFulfilmentOrders.length === 0 ? (
              <p className="p-5 text-slate-500">All confirmed sales orders have been dispatched.</p>
            ) : (
              activeFulfilmentOrders.map((so) => (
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
                    <span className="text-[11px] text-slate-500">
                      {so.dispatchedQuantity}/{so.totalQuantity} disp
                    </span>
                    <Badge variant="info">
                      <span className="capitalize">{so.status.replace(/_/g, ' ')}</span>
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Active Picking &amp; Dispatch Runs</CardTitle>
            <CardDescription>Live warehouse picking assignments and outgoing shipments.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {pickingLists
              .filter((p) => p.status !== 'completed')
              .map((p) => (
                <div key={p.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="font-mono font-semibold">{p.pickingNumber}</p>
                    <p className="text-slate-500">
                      {p.orderNumber} • Picker: {p.assignedEmployeeName || 'Unassigned'}
                    </p>
                  </div>
                  <Link to="/app/fulfilment/picking">
                    <Button size="xs" variant="outline">
                      Open Pick List
                    </Button>
                  </Link>
                </div>
              ))}
            {dispatches
              .filter((d) => d.status !== 'delivered')
              .map((d) => (
                <div key={d.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="font-mono font-semibold">{d.shipmentNumber}</p>
                    <p className="text-slate-500">
                      {d.orderNumber} • {d.vehicleNumber || 'Ready to dispatch'}
                    </p>
                  </div>
                  <Link to="/app/fulfilment/dispatch">
                    <Button size="xs" leftIcon={<PackageCheck className="h-3.5 w-3.5" />}>
                      Manage Dispatch
                    </Button>
                  </Link>
                </div>
              ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
