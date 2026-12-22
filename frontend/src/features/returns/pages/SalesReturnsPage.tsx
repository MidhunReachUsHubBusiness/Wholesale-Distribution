import * as React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, PackagePlus, Plus, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { returnsService } from '@/features/returns/services/returnsService';
import { fetchSalesReturns } from '@/features/returns/slice/returnsSlice';
import type {
  ReturnReason,
  SalesReturn,
  SalesReturnStatus,
} from '@/features/returns/types/returns';
import { fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const SR_BADGE: Record<SalesReturnStatus, 'neutral' | 'warning' | 'info' | 'success' | 'danger'> = {
  draft: 'neutral',
  submitted: 'info',
  pending_approval: 'warning',
  approved: 'info',
  rejected: 'danger',
  under_inspection: 'warning',
  completed: 'success',
  cancelled: 'neutral',
};

const RETURN_REASONS: ReturnReason[] = [
  'Damaged goods',
  'Wrong product',
  'Incorrect quantity',
  'Quality issue',
  'Expired product',
  'Customer rejection',
  'Other',
];

export const SalesReturnsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { salesReturns, loading, error } = useAppSelector((s) => s.returns);
  const orders = useAppSelector((s) => s.sales.orders);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [salesOrderId, setSalesOrderId] = React.useState('');
  const [warehouseId, setWarehouseId] = React.useState('');
  const [returnDate, setReturnDate] = React.useState('2026-12-22');
  const [reason, setReason] = React.useState<ReturnReason>('Damaged goods');
  const [notes, setNotes] = React.useState('');
  const [lineQtys, setLineQtys] = React.useState<Record<string, number>>({});
  const [acting, setActing] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchSalesReturns({ tenantId: activeTenantId, params: { search, status: statusFilter } }),
    );
    void dispatch(fetchSalesOrders({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, search, statusFilter, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const dispatchedOrders = React.useMemo(
    () => orders.filter((o) => o.dispatchedQuantity > 0),
    [orders],
  );

  React.useEffect(() => {
    if (!salesOrderId && dispatchedOrders.length > 0) setSalesOrderId(dispatchedOrders[0]!.id);
    if (!warehouseId && warehouses.length > 0) setWarehouseId(warehouses[0]!.id);
  }, [dispatchedOrders, warehouses, salesOrderId, warehouseId]);

  const selectedOrder = orders.find((o) => o.id === salesOrderId);

  React.useEffect(() => {
    if (!selectedOrder) return;
    const init: Record<string, number> = {};
    for (const item of selectedOrder.items) {
      init[item.id] = 0;
    }
    setLineQtys(init);
  }, [selectedOrder]);

  const handleCreate = async (submitForApproval: boolean) => {
    if (!activeTenantId || !selectedOrder || !warehouseId) return;
    setActing(true);
    try {
      const created = await returnsService.createSalesReturn(activeTenantId, {
        salesOrderId: selectedOrder.id,
        warehouseId,
        returnDate,
        reason,
        submitForApproval,
        notes,
        items: selectedOrder.items.map((item) => ({
          salesOrderItemId: item.id,
          productId: item.productId,
          variantId: item.variantId ?? null,
          returnedQuantity: Number(lineQtys[item.id] ?? 0),
          unitPrice: item.unitPrice,
          gstRate: item.gstRate,
        })),
      });
      toast.success(`Sales Return ${created.returnNumber} created.`);
      setCreateOpen(false);
      setNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create sales return');
    } finally {
      setActing(false);
    }
  };

  const handleAction = async (
    sr: SalesReturn,
    action: 'submit' | 'approve' | 'reject' | 'create-replacement',
  ) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const res = await returnsService.salesReturnAction(activeTenantId, sr.id, action);
      if (action === 'create-replacement' && res.replacement) {
        toast.success(
          `Replacement ${res.replacement.replacementNumber} created & stock reserved (${res.replacement.linkedSalesOrderNumber}).`,
        );
      } else {
        toast.success(`Sales Return ${sr.returnNumber} updated.`);
      }
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Return action failed');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<SalesReturn>[] = [
    {
      key: 'ret',
      header: 'Return #',
      cell: (sr) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {sr.returnNumber}
          </p>
          <p className="text-[11px] text-slate-500">Order {sr.orderNumber}</p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (sr) => sr.customerName },
    { key: 'reason', header: 'Reason', cell: (sr) => sr.reason },
    { key: 'date', header: 'Return Date', cell: (sr) => formatDate(sr.returnDate) },
    {
      key: 'value',
      header: 'Return Value',
      className: 'text-right',
      cell: (sr) => (
        <span className="font-mono font-semibold">
          {formatCurrency(sr.totalReturnValue, currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status & Notes',
      cell: (sr) => (
        <div className="flex flex-wrap gap-1">
          <Badge variant={SR_BADGE[sr.status]}>
            <span className="capitalize">{sr.status.replace(/_/g, ' ')}</span>
          </Badge>
          {sr.creditNoteNumber && <Badge variant="success">{sr.creditNoteNumber}</Badge>}
          {sr.replacementNumber && <Badge variant="info">{sr.replacementNumber}</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (sr) => (
        <div className="flex items-center justify-end gap-1">
          {sr.status === 'draft' && can('returns.create') && (
            <Button size="xs" onClick={() => void handleAction(sr, 'submit')}>
              Submit
            </Button>
          )}
          {['draft', 'submitted', 'pending_approval'].includes(sr.status) &&
            can('returns.approve') && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  title="Approve Return"
                  onClick={() => void handleAction(sr, 'approve')}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  title="Reject Return"
                  onClick={() => void handleAction(sr, 'reject')}
                >
                  <XCircle className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              </>
            )}
          {['approved', 'under_inspection'].includes(sr.status) && can('returns.inspect') && (
            <Link to="/app/returns/inspections">
              <Button size="xs" variant="outline" leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}>
                Inspect
              </Button>
            </Link>
          )}
          {['approved', 'completed'].includes(sr.status) &&
            !sr.replacementOrderId &&
            can('returns.manage_replacements') && (
              <Button
                size="xs"
                variant="secondary"
                leftIcon={<PackagePlus className="h-3.5 w-3.5" />}
                onClick={() => void handleAction(sr, 'create-replacement')}
              >
                Replace
              </Button>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Returns"
        description="Authorize customer returns against dispatched sales orders, route goods to warehouse inspection, and issue replacements or credit notes."
        actions={
          can('returns.create') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={dispatchedOrders.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Create Sales Return
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading sales returns" message={error} />}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="w-full sm:w-64">
            <SearchInput
              placeholder="Search return#, order#, customer..."
              value={search}
              onChange={(val) => setSearch(val)}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'draft', label: 'Draft' },
                { value: 'pending_approval', label: 'Pending Approval' },
                { value: 'approved', label: 'Approved' },
                { value: 'completed', label: 'Completed' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<SalesReturn>
              columns={columns}
              data={salesReturns}
              keyExtractor={(sr) => sr.id}
              emptyState={
                <EmptyState
                  title="No sales returns recorded"
                  description="Initiate a sales return against a dispatched order when damaged or incorrect items come back."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Initiate Customer Sales Return"
        description="Inventory only updates after an approved return passes warehouse inspection."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={acting}
              onClick={() => void handleCreate(false)}
            >
              Save Draft
            </Button>
            <Button size="sm" loading={acting} onClick={() => void handleCreate(true)}>
              Submit for Approval
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Dispatched Sales Order" required>
              <Select
                value={salesOrderId}
                onChange={(e) => setSalesOrderId(e.target.value)}
                options={dispatchedOrders.map((o) => ({
                  value: o.id,
                  label: `${o.orderNumber} — ${o.customerName}`,
                }))}
              />
            </FormField>
            <FormField label="Receiving Warehouse" required>
              <Select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </FormField>
            <FormField label="Return Reason" required>
              <Select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReturnReason)}
                options={RETURN_REASONS.map((r) => ({ value: r, label: r }))}
              />
            </FormField>
            <FormField label="Return Date" required>
              <Input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
              />
            </FormField>
          </div>

          {selectedOrder && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <p className="font-semibold">Return Quantities (Max = Dispatched Qty)</p>
              {selectedOrder.items
                .filter((i) => i.dispatchedQuantity > 0)
                .map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{item.productName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} • Dispatched: {item.dispatchedQuantity} {item.unitName}
                      </p>
                    </div>
                    <div className="w-28">
                      <Input
                        type="number"
                        min={0}
                        max={item.dispatchedQuantity}
                        value={lineQtys[item.id] ?? 0}
                        onChange={(e) =>
                          setLineQtys((prev) => ({
                            ...prev,
                            [item.id]: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}

          <FormField label="Return Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>
    </div>
  );
};
