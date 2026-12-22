import * as React from 'react';
import { ArrowLeftRight, CheckCircle2, Plus, Truck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import { fetchStockTransfers } from '@/features/inventory/slice/inventorySlice';
import type {
  InventoryStockView,
  StockTransfer,
  TransferStatus,
} from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchStorageLocations, fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatDateTime } from '@/utils/format';

const TRANSFER_BADGE: Record<TransferStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: 'Draft', variant: 'neutral' },
  pending: { label: 'Pending Approval', variant: 'warning' },
  approved: { label: 'Approved', variant: 'info' },
  in_transit: { label: 'In Transit', variant: 'accent' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
};

export const StockTransfersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const transfers = useAppSelector((s) => s.inventory.transfers);
  const products = useAppSelector((s) => s.products.items).filter(
    (p) => p.status === 'active' && p.trackInventory,
  );
  const { items: warehouses, locations } = useAppSelector((s) => s.warehouses);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [sourceWhId, setSourceWhId] = React.useState('');
  const [destWhId, setDestWhId] = React.useState('');
  const [productId, setProductId] = React.useState('');
  const [sourceLocId, setSourceLocId] = React.useState('');
  const [destLocId, setDestLocId] = React.useState('');
  const [quantity, setQuantity] = React.useState(1);
  const [initialStatus, setInitialStatus] = React.useState<'draft' | 'pending'>('pending');
  const [notes, setNotes] = React.useState('');
  const [productStocks, setProductStocks] = React.useState<InventoryStockView[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchStockTransfers(activeTenantId));
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchStorageLocations({ tenantId: activeTenantId }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (createOpen) {
      const firstWh = warehouses[0]?.id ?? '';
      const secondWh = warehouses[1]?.id ?? '';
      setSourceWhId(firstWh);
      setDestWhId(secondWh);
      setProductId(products[0]?.id ?? '');
      setSourceLocId('');
      setDestLocId('');
      setQuantity(1);
      setNotes('');
    }
  }, [createOpen, warehouses, products]);

  React.useEffect(() => {
    if (!activeTenantId || !productId) return;
    void inventoryService
      .getStockByProduct(activeTenantId, productId)
      .then(setProductStocks)
      .catch(() => setProductStocks([]));
  }, [activeTenantId, productId]);

  const availableInSource = React.useMemo(() => {
    const rec = productStocks.find((s) => s.warehouseId === sourceWhId);
    return rec?.availableQuantity ?? 0;
  }, [productStocks, sourceWhId]);

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    if (sourceWhId === destWhId) {
      toast.error('Source and destination warehouses must be different.');
      return;
    }
    if (quantity <= 0 || quantity > availableInSource) {
      toast.error(`Quantity must be between 1 and ${availableInSource} available units.`);
      return;
    }

    setSubmitting(true);
    try {
      const created = await inventoryService.createStockTransfer(activeTenantId, {
        sourceWarehouseId: sourceWhId,
        destinationWarehouseId: destWhId,
        productId,
        sourceLocationId: sourceLocId || null,
        destinationLocationId: destLocId || null,
        quantity,
        notes,
        initialStatus,
      });
      toast.success(`Transfer ${created.transferNumber} created (${created.status})`);
      setCreateOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create transfer');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (trf: StockTransfer, nextStatus: TransferStatus) => {
    if (!activeTenantId) return;
    try {
      await inventoryService.updateTransferStatus(activeTenantId, trf.id, nextStatus);
      toast.success(
        nextStatus === 'completed'
          ? `Transfer ${trf.transferNumber} completed — both warehouses and movement logs updated`
          : `Transfer ${trf.transferNumber} updated to ${nextStatus}`,
      );
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update transfer status');
    }
  };

  const columns: TableColumn<StockTransfer>[] = [
    {
      key: 'number',
      header: 'Transfer #',
      cell: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {r.transferNumber}
          </p>
          <p className="text-[11px] text-slate-500">{formatDateTime(r.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product & Qty',
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{r.productName}</p>
          <p className="text-xs text-slate-500">
            {r.sku} &middot; <strong>{r.quantity}</strong> units
          </p>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Source → Destination',
      cell: (r) => (
        <div className="text-xs">
          <p className="text-slate-700 dark:text-zinc-200">
            {r.sourceWarehouseName} &rarr; {r.destinationWarehouseName}
          </p>
          {r.notes && <p className="text-slate-500 truncate max-w-[260px]">{r.notes}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Workflow Status',
      cell: (r) => {
        const b = TRANSFER_BADGE[r.status];
        return (
          <Badge variant={b.variant} dot>
            {b.label}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      header: 'Workflow Actions',
      className: 'text-right',
      cell: (r) => {
        if (r.status === 'completed' || r.status === 'cancelled') {
          return <span className="text-xs text-slate-400">Finalized</span>;
        }
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {r.status === 'draft' && can('inventory.transfer') && (
              <Button size="xs" variant="outline" onClick={() => void handleTransition(r, 'pending')}>
                Submit
              </Button>
            )}
            {r.status === 'pending' && can('inventory.approve_transfer') && (
              <Button size="xs" variant="outline" onClick={() => void handleTransition(r, 'approved')}>
                Approve
              </Button>
            )}
            {r.status === 'approved' && can('inventory.transfer') && (
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Truck className="h-3 w-3" />}
                onClick={() => void handleTransition(r, 'in_transit')}
              >
                Dispatch
              </Button>
            )}
            {(r.status === 'approved' || r.status === 'in_transit') &&
              can('inventory.approve_transfer') && (
                <Button
                  size="xs"
                  leftIcon={<CheckCircle2 className="h-3 w-3" />}
                  onClick={() => void handleTransition(r, 'completed')}
                >
                  Complete
                </Button>
              )}
            {can('inventory.transfer') && (
              <Button
                size="xs"
                variant="ghost"
                aria-label="Cancel transfer"
                onClick={() => void handleTransition(r, 'cancelled')}
              >
                <XCircle className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inter-Warehouse Stock Transfers"
        description="Orchestrate stock movements between warehouses. Balances update only when transfers reach Completed."
        actions={
          can('inventory.transfer') ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
              New Stock Transfer
            </Button>
          ) : undefined
        }
      />

      <AlertBanner
        variant="info"
        message="Draft and pending transfers do not modify warehouse stock until approved, dispatched, and marked Completed."
      />

      <DataTable
        data={transfers}
        columns={columns}
        keyExtractor={(t) => t.id}
        emptyState={
          <EmptyState
            icon={<ArrowLeftRight className="h-5 w-5" />}
            title="No stock transfers yet"
            description="Create a transfer to move stock between warehouses with full movement tracking."
          />
        }
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Inter-Warehouse Transfer"
        description="Source and destination warehouses must differ and quantity cannot exceed available source stock."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" form="transfer-form" loading={submitting}>
              Create Transfer
            </Button>
          </>
        }
      >
        <form id="transfer-form" onSubmit={handleCreateTransfer} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Source Warehouse" required>
              <Select
                value={sourceWhId}
                onChange={(e) => {
                  setSourceWhId(e.target.value);
                  setSourceLocId('');
                }}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` }))}
              />
            </FormField>

            <FormField label="Destination Warehouse" required>
              <Select
                value={destWhId}
                onChange={(e) => {
                  setDestWhId(e.target.value);
                  setDestLocId('');
                }}
                options={[
                  { value: '', label: 'Select Destination...' },
                  ...warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` })),
                ]}
              />
            </FormField>

            <FormField label="Source Storage Location">
              <Select
                value={sourceLocId}
                onChange={(e) => setSourceLocId(e.target.value)}
                options={[
                  { value: '', label: 'Default Warehouse Location' },
                  ...locations
                    .filter((l) => l.warehouseId === sourceWhId)
                    .map((l) => ({ value: l.id, label: l.fullPath })),
                ]}
              />
            </FormField>

            <FormField label="Destination Storage Location">
              <Select
                value={destLocId}
                onChange={(e) => setDestLocId(e.target.value)}
                options={[
                  { value: '', label: 'Default Warehouse Location' },
                  ...locations
                    .filter((l) => l.warehouseId === destWhId)
                    .map((l) => ({ value: l.id, label: l.fullPath })),
                ]}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Active Product" className="sm:col-span-2" required>
              <Select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                options={products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))}
              />
            </FormField>

            <FormField
              label="Transfer Quantity"
              hint={`Available in source: ${availableInSource}`}
              required
            >
              <Input
                type="number"
                min={1}
                max={Math.max(1, availableInSource)}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Initial Workflow State">
              <Select
                value={initialStatus}
                onChange={(e) => setInitialStatus(e.target.value as 'draft' | 'pending')}
                options={[
                  { value: 'pending', label: 'Submit for Approval (Pending)' },
                  { value: 'draft', label: 'Save as Draft' },
                ]}
              />
            </FormField>
            <FormField label="Transfer Notes" className="sm:col-span-2">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
          </div>
        </form>
      </Modal>
    </div>
  );
};
