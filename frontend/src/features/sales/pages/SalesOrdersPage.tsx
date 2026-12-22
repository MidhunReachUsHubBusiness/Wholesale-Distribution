import * as React from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchCustomers } from '@/features/customers/slice/customerSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import type { SalesOrder, SalesOrderStatus } from '@/features/sales/types/sales';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import { formatCurrency, formatDate, formatNumber } from '@/utils/format';

const SO_BADGE: Record<SalesOrderStatus, 'neutral' | 'warning' | 'info' | 'success' | 'danger'> = {
  draft: 'neutral',
  pending_approval: 'warning',
  confirmed: 'info',
  picking: 'info',
  packing: 'info',
  ready_for_dispatch: 'warning',
  partially_dispatched: 'warning',
  dispatched: 'info',
  delivered: 'success',
  cancelled: 'danger',
};

export const SalesOrdersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { orders, ordersTotal, ordersPage, ordersTotalPages, loading, error } = useAppSelector(
    (s) => s.sales,
  );
  const customers = useAppSelector((s) => s.customers.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [search, setSearch] = React.useState('');
  const [customerId, setCustomerId] = React.useState('all');
  const [warehouseId, setWarehouseId] = React.useState('all');
  const [status, setStatus] = React.useState('all');
  const [paymentStatus, setPaymentStatus] = React.useState('all');
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchCustomers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchSalesOrders({
        tenantId: activeTenantId,
        params: { search, customerId, warehouseId, status, paymentStatus, page, pageSize: 10 },
      }),
    );
  }, [activeTenantId, search, customerId, warehouseId, status, paymentStatus, page, dispatch]);

  const columns: TableColumn<SalesOrder>[] = [
    {
      key: 'orderNumber',
      header: 'Order #',
      cell: (so) => (
        <div>
          <Link
            to={`/app/sales/orders/${so.id}`}
            className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {so.orderNumber}
          </Link>
          <p className="text-[11px] text-slate-500">
            {formatDate(so.orderDate)} • {so.salesExecutiveName}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (so) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{so.customerName}</p>
          <p className="text-[11px] text-slate-500">{so.warehouseName}</p>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Stock & Fulfilment',
      cell: (so) => (
        <div className="text-xs tabular-nums">
          <p className="font-medium">{formatNumber(so.totalQuantity)} ordered</p>
          <p className="text-[11px] text-slate-500">
            {so.reservedQuantity} rsvd • {so.dispatchedQuantity} disp
          </p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Grand Total',
      className: 'text-right',
      cell: (so) => (
        <div className="text-right font-mono">
          <p className="font-semibold">{formatCurrency(so.grandTotal, currency)}</p>
          <p className="text-[10px] text-slate-500 uppercase">
            {so.paymentStatus.replace(/_/g, ' ')}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Order Status',
      cell: (so) => (
        <div className="flex flex-wrap gap-1">
          <Badge variant={SO_BADGE[so.status]}>
            <span className="capitalize">{so.status.replace(/_/g, ' ')}</span>
          </Badge>
          {so.isReplacementOrder && <Badge variant="warning">Replacement</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (so) => (
        <Link to={`/app/sales/orders/${so.id}`}>
          <Button size="xs" variant="outline">
            Manage Order
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Orders"
        description="Book B2B wholesale orders, verify credit limits, reserve warehouse stock, and track fulfilment."
        actions={
          can('sales.create_order') && (
            <Link to="/app/sales/orders/new">
              <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Create Sales Order
              </Button>
            </Link>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading sales orders" message={error} />}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <SearchInput
            placeholder="Search order#, customer, ref..."
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
          />
          <Select
            value={customerId}
            onChange={(e) => {
              setCustomerId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Customers' },
              ...customers.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <Select
            value={warehouseId}
            onChange={(e) => {
              setWarehouseId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Warehouses' },
              ...warehouses.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Order Statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'pending_approval', label: 'Pending Approval' },
              { value: 'confirmed', label: 'Confirmed' },
              { value: 'picking', label: 'Picking' },
              { value: 'packing', label: 'Packing' },
              { value: 'ready_for_dispatch', label: 'Ready for Dispatch' },
              { value: 'partially_dispatched', label: 'Partially Dispatched' },
              { value: 'dispatched', label: 'Dispatched' },
              { value: 'delivered', label: 'Delivered' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
          <Select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Payments' },
              { value: 'unpaid', label: 'Unpaid' },
              { value: 'partially_paid', label: 'Partially Paid' },
              { value: 'paid', label: 'Paid' },
            ]}
          />
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<SalesOrder>
              columns={columns}
              data={orders}
              keyExtractor={(so) => so.id}
              emptyState={
                <EmptyState
                  title="No sales orders found"
                  description="Create a wholesale sales order or convert an accepted quotation."
                />
              }
            />
            {ordersTotal > 0 && (
              <div className="px-4 pb-4">
                <Pagination
                  page={ordersPage}
                  totalPages={ordersTotalPages}
                  totalItems={ordersTotal}
                  pageSize={10}
                  onPageChange={setPage}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};
