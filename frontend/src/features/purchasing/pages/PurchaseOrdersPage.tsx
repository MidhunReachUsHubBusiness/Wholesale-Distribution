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
import { Input } from '@/components/ui/Input';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchPurchaseOrders } from '@/features/purchasing/slice/purchasingSlice';
import type { PurchaseOrder, PurchaseOrderStatus } from '@/features/purchasing/types/purchasing';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import { formatCurrency, formatDate, formatNumber } from '@/utils/format';

const PO_BADGE: Record<PurchaseOrderStatus, 'neutral' | 'warning' | 'info' | 'success' | 'danger'> = {
  draft: 'neutral',
  pending_approval: 'warning',
  approved: 'info',
  sent_to_supplier: 'info',
  confirmed: 'info',
  partially_received: 'warning',
  fully_received: 'success',
  closed: 'success',
  cancelled: 'danger',
};

export const PurchaseOrdersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { orders, ordersTotal, ordersPage, ordersTotalPages, loading, error } = useAppSelector(
    (s) => s.purchasing,
  );
  const suppliers = useAppSelector((s) => s.suppliers.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [search, setSearch] = React.useState('');
  const [supplierId, setSupplierId] = React.useState('all');
  const [warehouseId, setWarehouseId] = React.useState('all');
  const [status, setStatus] = React.useState('all');
  const [dateFrom, setDateFrom] = React.useState('');
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchPurchaseOrders({
        tenantId: activeTenantId,
        params: {
          search,
          supplierId,
          warehouseId,
          status,
          dateFrom: dateFrom || undefined,
          page,
          pageSize: 10,
        },
      }),
    );
  }, [activeTenantId, search, supplierId, warehouseId, status, dateFrom, page, dispatch]);

  const columns: TableColumn<PurchaseOrder>[] = [
    {
      key: 'po',
      header: 'PO Number',
      cell: (po) => (
        <div>
          <Link
            to={`/app/purchasing/orders/${po.id}`}
            className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {po.poNumber}
          </Link>
          <p className="text-[11px] text-slate-500">By {po.createdByName}</p>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (po) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{po.supplierName}</p>
          <p className="text-[11px] text-slate-500">{po.destinationWarehouseName}</p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Order / ETA',
      cell: (po) => (
        <div className="text-xs">
          <p>{formatDate(po.orderDate)}</p>
          <p className="text-[11px] text-slate-500">ETA {formatDate(po.expectedDeliveryDate)}</p>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty (Rcvd / Pending)',
      cell: (po) => {
        const pending = Math.max(0, po.totalOrderedQuantity - po.totalReceivedQuantity);
        return (
          <div className="text-xs tabular-nums">
            <p className="font-medium">{formatNumber(po.totalOrderedQuantity)} ordered</p>
            <p className="text-[11px] text-slate-500">
              {formatNumber(po.totalReceivedQuantity)} rcvd • {formatNumber(pending)} pending
            </p>
          </div>
        );
      },
    },
    {
      key: 'amount',
      header: 'Total Amount',
      className: 'text-right',
      cell: (po) => (
        <div className="text-right font-mono">
          <p className="font-semibold text-slate-900 dark:text-zinc-100">
            {formatCurrency(po.grandTotal, currency)}
          </p>
          <p className="text-[10px] text-slate-500 uppercase">
            {po.supplyType === 'inter_state' ? 'IGST' : 'CGST+SGST'}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (po) => (
        <Badge variant={PO_BADGE[po.status]}>
          <span className="capitalize">{po.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (po) => (
        <div className="flex items-center justify-end gap-1.5">
          <Link to={`/app/purchasing/orders/${po.id}`}>
            <Button size="xs" variant="outline">
              Open
            </Button>
          </Link>
          {['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(po.status) &&
            can('purchases.receive_goods') && (
              <Link to={`/app/purchasing/grn?poId=${po.id}`}>
                <Button size="xs">Receive</Button>
              </Link>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Orders"
        description="Manage wholesale vendor orders from approval through supplier dispatch and GRN fulfillment."
        actions={
          can('purchases.create_order') && (
            <Link to="/app/purchasing/orders/new">
              <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Create Purchase Order
              </Button>
            </Link>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading purchase orders" message={error} />}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <SearchInput
            placeholder="Search PO#, supplier, ref..."
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
          />
          <Select
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Suppliers' },
              ...suppliers.map((s) => ({ value: s.id, label: s.name })),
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
              { value: 'all', label: 'All Statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'pending_approval', label: 'Pending Approval' },
              { value: 'approved', label: 'Approved' },
              { value: 'sent_to_supplier', label: 'Sent to Supplier' },
              { value: 'confirmed', label: 'Confirmed' },
              { value: 'partially_received', label: 'Partially Received' },
              { value: 'fully_received', label: 'Fully Received' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            title="Filter orders from date"
          />
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<PurchaseOrder>
              columns={columns}
              data={orders}
              keyExtractor={(po) => po.id}
              emptyState={
                <EmptyState
                  title="No purchase orders match filters"
                  description="Create a purchase order directly or convert an approved requisition."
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
