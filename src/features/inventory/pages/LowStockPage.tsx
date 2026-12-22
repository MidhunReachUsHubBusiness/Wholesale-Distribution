import * as React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import { fetchLowStock } from '@/features/inventory/slice/inventorySlice';
import type { LowStockItem } from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatDateTime } from '@/utils/format';

export const LowStockPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { lowStockItems, requisitions } = useAppSelector((s) => s.inventory);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [search, setSearch] = React.useState('');
  const [warehouseId, setWarehouseId] = React.useState('all');
  const [reqTarget, setReqTarget] = React.useState<LowStockItem | null>(null);
  const [reqQty, setReqQty] = React.useState(50);
  const [reqNotes, setReqNotes] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const loadData = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchLowStock({ tenantId: activeTenantId, warehouseId, search }));
  }, [activeTenantId, warehouseId, search, dispatch]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleOpenRequisition = (item: LowStockItem) => {
    setReqTarget(item);
    setReqQty(Math.max(10, item.reorderLevel * 2 - item.availableQuantity));
    setReqNotes(`Replenish ${item.warehouseName} above reorder threshold (${item.reorderLevel}).`);
  };

  const handleSubmitRequisition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !reqTarget) return;
    setSubmitting(true);
    try {
      const created = await inventoryService.createPurchaseRequisition(activeTenantId, {
        productId: reqTarget.productId,
        warehouseId: reqTarget.warehouseId,
        requestedQuantity: reqQty,
        notes: reqNotes,
      });
      toast.success(`Mock Purchase Requisition ${created.requisitionNumber} created`);
      setReqTarget(null);
      loadData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create requisition');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<LowStockItem>[] = [
    {
      key: 'product',
      header: 'Product & SKU',
      cell: (r) => (
        <div>
          <Link
            to={`/app/products/${r.productId}`}
            className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
          >
            {r.productName}
          </Link>
          <p className="font-mono text-[11px] text-slate-500">{r.sku}</p>
        </div>
      ),
    },
    { key: 'warehouse', header: 'Warehouse', cell: (r) => r.warehouseName },
    {
      key: 'available',
      header: 'Available Stock',
      cell: (r) => (
        <Badge variant={r.availableQuantity <= 0 ? 'danger' : 'warning'} dot>
          {r.availableQuantity} {r.unitShortName}
        </Badge>
      ),
    },
    {
      key: 'thresholds',
      header: 'Reorder / Min',
      cell: (r) => (
        <span className="text-xs text-slate-600 dark:text-zinc-300">
          Reorder: {r.reorderLevel} &middot; Min: {r.minStockLevel}
        </span>
      ),
    },
    {
      key: 'supplier',
      header: 'Preferred Supplier',
      cell: (r) =>
        r.preferredSupplierId ? (
          <Link
            to={`/app/suppliers/${r.preferredSupplierId}`}
            className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {r.preferredSupplierName}
          </Link>
        ) : (
          <span className="text-xs text-slate-400">Not assigned</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (r) =>
        can('inventory.create_requisition') ? (
          <Button
            size="xs"
            variant="outline"
            leftIcon={<ClipboardList className="h-3.5 w-3.5" />}
            onClick={() => handleOpenRequisition(r)}
          >
            Create Purchase Requisition
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Low Stock Monitoring"
        description="Monitor warehouse SKUs falling at or below reorder thresholds and raise mock purchase requisitions."
      />

      <AlertBanner
        variant="info"
        message="Purchase Requisitions generate mock replenishment drafts in Phase 2; full Purchase Order workflows arrive in the Purchasing module."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search low-stock products or SKUs..."
          className="sm:w-80"
        />
        <div className="w-full sm:w-64">
          <Select
            aria-label="Filter by warehouse"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            options={[
              { value: 'all', label: 'All Warehouses' },
              ...warehouses.map((w) => ({ value: w.id, label: w.name })),
            ]}
          />
        </div>
      </div>

      <DataTable
        data={lowStockItems}
        columns={columns}
        keyExtractor={(i) => i.id}
        emptyState={
          <EmptyState
            icon={<AlertTriangle className="h-5 w-5" />}
            title="All stocked items healthy"
            description="No products are currently below their configured reorder levels."
          />
        }
      />

      {requisitions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Mock Purchase Requisitions ({requisitions.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {requisitions.map((req) => (
              <div key={req.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                    {req.requisitionNumber}
                  </span>{' '}
                  &middot; {req.productName} ({req.requestedQuantity} units for {req.warehouseName})
                  {req.preferredSupplierName && (
                    <p className="text-slate-500">Suggested Vendor: {req.preferredSupplierName}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="neutral">Mock Draft</Badge>
                  <span className="text-slate-400">{formatDateTime(req.createdAt)}</span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Modal
        open={Boolean(reqTarget)}
        onClose={() => setReqTarget(null)}
        title="Create Purchase Requisition (Mock)"
        description={`Prepare replenishment draft for ${reqTarget?.productName ?? ''}.`}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setReqTarget(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" form="req-form" loading={submitting}>
              Submit Requisition
            </Button>
          </>
        }
      >
        <form id="req-form" onSubmit={handleSubmitRequisition} className="space-y-4">
          <FormField label="Target Warehouse">
            <Input value={reqTarget?.warehouseName ?? ''} disabled />
          </FormField>
          <FormField label="Preferred Supplier">
            <Input value={reqTarget?.preferredSupplierName ?? 'Unassigned'} disabled />
          </FormField>
          <FormField label="Requested Replenishment Quantity" required>
            <Input
              type="number"
              min={1}
              value={reqQty}
              onChange={(e) => setReqQty(Number(e.target.value))}
            />
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={reqNotes} onChange={(e) => setReqNotes(e.target.value)} />
          </FormField>
        </form>
      </Modal>
    </div>
  );
};
