import * as React from 'react';
import { CalendarClock, Plus } from 'lucide-react';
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
import { inventoryService } from '@/features/inventory/services/inventoryService';
import type { BatchStatus, InventoryBatch } from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { supplierService } from '@/features/suppliers/services/supplierService';
import type { Supplier } from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchStorageLocations, fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

const BATCH_BADGE: Record<BatchStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: 'Active', variant: 'success' },
  expiring_soon: { label: 'Expiring Soon', variant: 'warning' },
  expired: { label: 'Expired', variant: 'danger' },
  depleted: { label: 'Depleted', variant: 'neutral' },
};

export const BatchExpiryPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const dateFormat = activeTenant?.preferences.dateFormat ?? 'DD/MM/YYYY';

  const products = useAppSelector((s) => s.products.items).filter((p) => p.status === 'active');
  const { items: warehouses, locations } = useAppSelector((s) => s.warehouses);
  const [suppliers, setSuppliers] = React.useState<Supplier[]>([]);

  const [batches, setBatches] = React.useState<InventoryBatch[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [productFilter, setProductFilter] = React.useState('all');
  const [warehouseFilter, setWarehouseFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState<'all' | BatchStatus>('all');
  const [expiryWindow, setExpiryWindow] = React.useState('all');
  const [warningThresholdDays, setWarningThresholdDays] = React.useState(30);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newBatch, setNewBatch] = React.useState({
    productId: '',
    batchNumber: '',
    warehouseId: '',
    locationId: '',
    manufacturingDate: '',
    expiryDate: '',
    quantity: 50,
    supplierId: '',
    allocationStrategy: 'FEFO' as 'FIFO' | 'FEFO',
  });
  const [submitting, setSubmitting] = React.useState(false);

  const loadBatches = React.useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    try {
      const list = await inventoryService.getBatches(activeTenantId, {
        productId: productFilter,
        warehouseId: warehouseFilter,
        status: statusFilter,
        expiringWithinDays: expiryWindow === 'all' ? undefined : Number(expiryWindow),
        warningThresholdDays,
      });
      setBatches(list);
    } catch {
      setBatches([]);
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, productFilter, warehouseFilter, statusFilter, expiryWindow, warningThresholdDays]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchStorageLocations({ tenantId: activeTenantId }));
    void supplierService
      .getSuppliers(activeTenantId, { pageSize: 50 })
      .then((r) => setSuppliers(r.items))
      .catch(() => {});
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const handleOpenCreate = () => {
    const batchProducts = products.filter((p) => p.trackBatchExpiry);
    const defaultProd = batchProducts[0] ?? products[0];
    setNewBatch({
      productId: defaultProd?.id ?? '',
      batchNumber: `LOT-${Date.now().toString().slice(-5)}`,
      warehouseId: warehouses[0]?.id ?? '',
      locationId: '',
      manufacturingDate: '2026-12-01',
      expiryDate: '2027-06-01',
      quantity: 50,
      supplierId: defaultProd?.preferredSupplierId ?? '',
      allocationStrategy: 'FEFO',
    });
    setCreateOpen(true);
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      await inventoryService.createBatch(activeTenantId, {
        ...newBatch,
        locationId: newBatch.locationId || null,
        supplierId: newBatch.supplierId || null,
      });
      toast.success(`Batch ${newBatch.batchNumber} registered`);
      setCreateOpen(false);
      await loadBatches();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not register batch');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<InventoryBatch>[] = [
    {
      key: 'batch',
      header: 'Batch / Strategy',
      cell: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {r.batchNumber}
          </p>
          <Badge variant="neutral" className="mt-1 text-[10px]">
            {r.allocationStrategy} Policy
          </Badge>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{r.productName}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.sku}</p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse & Location',
      cell: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{r.warehouseName}</p>
          <p className="text-slate-500">{r.locationPath ?? 'General Storage'}</p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Mfg / Expiry Dates',
      cell: (r) => (
        <div className="text-xs whitespace-nowrap">
          <p className="text-slate-500">Mfg: {formatDate(r.manufacturingDate, dateFormat)}</p>
          <p className="font-medium text-slate-900 dark:text-zinc-100">
            Exp: {formatDate(r.expiryDate, dateFormat)}
          </p>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty / Supplier',
      cell: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-slate-900 dark:text-zinc-100">{r.quantity} units</p>
          <p className="text-slate-500">{r.supplierName ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => {
        const b = BATCH_BADGE[r.status];
        return (
          <Badge variant={b.variant} dot>
            {b.label}
          </Badge>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Batch & Expiry Tracking"
        description="Track lot-controlled stock, expiry warning windows, and FIFO/FEFO allocation metadata."
        actions={
          can('inventory.manage_batches') ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={handleOpenCreate}>
              Register Batch
            </Button>
          ) : undefined
        }
      />

      <AlertBanner
        variant="info"
        message={`Expiring Soon alerts trigger when batch expiry falls within ${warningThresholdDays} days. FIFO/FEFO allocation engine will connect during Sales Dispatch.`}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Select
          aria-label="Filter by product"
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          options={[
            { value: 'all', label: 'All Products' },
            ...products.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />

        <Select
          aria-label="Filter by warehouse"
          value={warehouseFilter}
          onChange={(e) => setWarehouseFilter(e.target.value)}
          options={[
            { value: 'all', label: 'All Warehouses' },
            ...warehouses.map((w) => ({ value: w.id, label: w.name })),
          ]}
        />

        <Select
          aria-label="Filter by batch status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | BatchStatus)}
          options={[
            { value: 'all', label: 'All Statuses' },
            { value: 'active', label: 'Active' },
            { value: 'expiring_soon', label: 'Expiring Soon' },
            { value: 'expired', label: 'Expired' },
            { value: 'depleted', label: 'Depleted' },
          ]}
        />

        <Select
          aria-label="Filter by expiry window"
          value={expiryWindow}
          onChange={(e) => setExpiryWindow(e.target.value)}
          options={[
            { value: 'all', label: 'All Expiry Dates' },
            { value: '30', label: 'Expiring within 30 days' },
            { value: '60', label: 'Expiring within 60 days' },
            { value: '90', label: 'Expiring within 90 days' },
          ]}
        />

        <Select
          aria-label="Warning threshold days"
          value={String(warningThresholdDays)}
          onChange={(e) => setWarningThresholdDays(Number(e.target.value))}
          options={[
            { value: '15', label: 'Warning: 15 days' },
            { value: '30', label: 'Warning: 30 days' },
            { value: '60', label: 'Warning: 60 days' },
            { value: '90', label: 'Warning: 90 days' },
          ]}
        />
      </div>

      {loading && batches.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">Loading batches...</div>
      ) : (
        <DataTable
          data={batches}
          columns={columns}
          keyExtractor={(b) => b.id}
          emptyState={
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="No matching batches found"
              description="Register batch lots for expiry-controlled or regulated wholesale products."
            />
          }
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register Product Batch"
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" form="batch-form" loading={submitting}>
              Save Batch
            </Button>
          </>
        }
      >
        <form id="batch-form" onSubmit={handleCreateBatch} className="space-y-4">
          <FormField label="Product" required>
            <Select
              value={newBatch.productId}
              onChange={(e) => setNewBatch({ ...newBatch, productId: e.target.value })}
              options={products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Batch Number" required>
              <Input
                value={newBatch.batchNumber}
                className="uppercase font-mono"
                onChange={(e) => setNewBatch({ ...newBatch, batchNumber: e.target.value })}
              />
            </FormField>

            <FormField label="Allocation Strategy">
              <Select
                value={newBatch.allocationStrategy}
                onChange={(e) =>
                  setNewBatch({
                    ...newBatch,
                    allocationStrategy: e.target.value as 'FIFO' | 'FEFO',
                  })
                }
                options={[
                  { value: 'FEFO', label: 'FEFO (First Expired, First Out)' },
                  { value: 'FIFO', label: 'FIFO (First In, First Out)' },
                ]}
              />
            </FormField>

            <FormField label="Warehouse" required>
              <Select
                value={newBatch.warehouseId}
                onChange={(e) =>
                  setNewBatch({ ...newBatch, warehouseId: e.target.value, locationId: '' })
                }
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </FormField>

            <FormField label="Storage Location">
              <Select
                value={newBatch.locationId}
                onChange={(e) => setNewBatch({ ...newBatch, locationId: e.target.value })}
                options={[
                  { value: '', label: 'General Storage' },
                  ...locations
                    .filter((l) => l.warehouseId === newBatch.warehouseId)
                    .map((l) => ({ value: l.id, label: l.fullPath })),
                ]}
              />
            </FormField>

            <FormField label="Manufacturing Date">
              <Input
                type="date"
                value={newBatch.manufacturingDate}
                onChange={(e) => setNewBatch({ ...newBatch, manufacturingDate: e.target.value })}
              />
            </FormField>

            <FormField label="Expiry Date">
              <Input
                type="date"
                value={newBatch.expiryDate}
                onChange={(e) => setNewBatch({ ...newBatch, expiryDate: e.target.value })}
              />
            </FormField>

            <FormField label="Quantity" required>
              <Input
                type="number"
                min={0}
                value={newBatch.quantity}
                onChange={(e) => setNewBatch({ ...newBatch, quantity: Number(e.target.value) })}
              />
            </FormField>

            <FormField label="Supplier (optional)">
              <Select
                value={newBatch.supplierId}
                onChange={(e) => setNewBatch({ ...newBatch, supplierId: e.target.value })}
                options={[
                  { value: '', label: 'None' },
                  ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            </FormField>
          </div>
        </form>
      </Modal>
    </div>
  );
};
