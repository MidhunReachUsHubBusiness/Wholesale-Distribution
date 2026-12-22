import * as React from 'react';
import { Eye, History } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchStockMovements } from '@/features/inventory/slice/inventorySlice';
import type {
  MovementType,
  StockMovement,
  StockMovementParams,
} from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import { formatDateTime } from '@/utils/format';

const MOVEMENT_BADGES: Record<MovementType, BadgeVariant> = {
  'Opening Stock': 'info',
  'Stock In': 'success',
  'Stock Out': 'warning',
  Adjustment: 'accent',
  'Transfer In': 'success',
  'Transfer Out': 'warning',
  Return: 'info',
  Damage: 'danger',
};

export const StockMovementsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { movements, movementsTotal, movementsPage, movementsTotalPages, loading, error } =
    useAppSelector((s) => s.inventory);
  const products = useAppSelector((s) => s.products.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [filters, setFilters] = React.useState<StockMovementParams>({
    search: '',
    productId: 'all',
    warehouseId: 'all',
    movementType: 'all',
    dateFrom: '',
    dateTo: '',
    page: 1,
    pageSize: 8,
  });

  const [selectedMovement, setSelectedMovement] = React.useState<StockMovement | null>(null);

  React.useEffect(() => {
    if (!activeTenantId) return;
    if (can('products.view')) {
      void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100 } }));
    }
    if (can('warehouses.view')) {
      void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    }
  }, [activeTenantId, can, dispatch]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchStockMovements({ tenantId: activeTenantId, params: filters }));
  }, [activeTenantId, filters, dispatch]);

  const columns: TableColumn<StockMovement>[] = [
    {
      key: 'ref',
      header: 'Reference',
      cell: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-zinc-100">
          {r.referenceNumber}
        </span>
      ),
    },
    {
      key: 'product',
      header: 'Product & SKU',
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{r.productName}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.sku}
            {r.variantName ? ` · ${r.variantName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      cell: (r) => <span className="text-xs">{r.warehouseName}</span>,
    },
    {
      key: 'type',
      header: 'Movement Type',
      cell: (r) => <Badge variant={MOVEMENT_BADGES[r.movementType]}>{r.movementType}</Badge>,
    },
    {
      key: 'qty',
      header: 'Quantity Delta',
      cell: (r) => (
        <div className="text-xs">
          <span
            className={
              r.quantityDelta >= 0
                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                : 'font-semibold text-rose-600 dark:text-rose-400'
            }
          >
            {r.quantityDelta >= 0 ? `+${r.quantityDelta}` : r.quantityDelta}
          </span>
          <span className="ml-1.5 text-slate-400">(Bal: {r.quantityAfter})</span>
        </div>
      ),
    },
    {
      key: 'by',
      header: 'Performed By / Date',
      cell: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{r.performedByName}</p>
          <p className="text-slate-500">{formatDateTime(r.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (r) => (
        <Button
          variant="ghost"
          size="xs"
          aria-label="Inspect movement details"
          onClick={() => setSelectedMovement(r)}
        >
          <Eye className="h-4 w-4" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock Movements"
        description="Append-only inventory audit ledger recording every opening balance, adjustment, damage, and transfer."
      />

      {error && <AlertBanner variant="danger" message={error} />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <SearchInput
          value={filters.search ?? ''}
          onChange={(val) => setFilters((prev) => ({ ...prev, search: val, page: 1 }))}
          placeholder="Search ref, product, SKU, user..."
        />

        <Select
          aria-label="Filter by movement type"
          value={filters.movementType ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              movementType: e.target.value as StockMovementParams['movementType'],
              page: 1,
            }))
          }
          options={[
            { value: 'all', label: 'All Movement Types' },
            { value: 'Opening Stock', label: 'Opening Stock' },
            { value: 'Stock In', label: 'Stock In' },
            { value: 'Stock Out', label: 'Stock Out' },
            { value: 'Adjustment', label: 'Adjustment' },
            { value: 'Transfer In', label: 'Transfer In' },
            { value: 'Transfer Out', label: 'Transfer Out' },
            { value: 'Return', label: 'Return' },
            { value: 'Damage', label: 'Damage' },
          ]}
        />

        <Select
          aria-label="Filter by warehouse"
          value={filters.warehouseId ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, warehouseId: e.target.value, page: 1 }))
          }
          options={[
            { value: 'all', label: 'All Warehouses' },
            ...warehouses.map((w) => ({ value: w.id, label: w.name })),
          ]}
        />

        <Select
          aria-label="Filter by product"
          value={filters.productId ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, productId: e.target.value, page: 1 }))
          }
          options={[
            { value: 'all', label: 'All Products' },
            ...products.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />

        <Input
          type="date"
          aria-label="Date from"
          value={filters.dateFrom ?? ''}
          onChange={(e) => setFilters((prev) => ({ ...prev, dateFrom: e.target.value, page: 1 }))}
        />

        <Input
          type="date"
          aria-label="Date to"
          value={filters.dateTo ?? ''}
          onChange={(e) => setFilters((prev) => ({ ...prev, dateTo: e.target.value, page: 1 }))}
        />
      </div>

      {loading && movements.length === 0 ? (
        <TableSkeleton rows={5} cols={7} />
      ) : (
        <>
          <DataTable
            data={movements}
            columns={columns}
            keyExtractor={(m) => m.id}
            emptyState={
              <EmptyState
                icon={<History className="h-5 w-5" />}
                title="No movement records match your filters"
                description="Stock movements are automatically appended whenever stock changes."
              />
            }
          />

          <Pagination
            page={movementsPage}
            totalPages={movementsTotalPages}
            totalItems={movementsTotal}
            pageSize={filters.pageSize ?? 8}
            onPageChange={(next) => setFilters((prev) => ({ ...prev, page: next }))}
          />
        </>
      )}

      <Modal
        open={Boolean(selectedMovement)}
        onClose={() => setSelectedMovement(null)}
        title={`Movement ${selectedMovement?.referenceNumber ?? ''}`}
        description="Immutable historical audit record."
        size="md"
        footer={
          <Button variant="outline" onClick={() => setSelectedMovement(null)}>
            Close
          </Button>
        }
      >
        {selectedMovement && (
          <div className="space-y-2.5 text-xs">
            <DetailRow label="Reference" value={selectedMovement.referenceNumber} mono />
            <DetailRow label="Movement Type" value={selectedMovement.movementType} />
            <DetailRow
              label="Product"
              value={`${selectedMovement.productName} (${selectedMovement.sku})`}
            />
            <DetailRow label="Warehouse" value={selectedMovement.warehouseName} />
            {selectedMovement.locationPath && (
              <DetailRow label="Storage Location" value={selectedMovement.locationPath} />
            )}
            <DetailRow
              label="Quantity Change"
              value={
                selectedMovement.quantityDelta >= 0
                  ? `+${selectedMovement.quantityDelta}`
                  : String(selectedMovement.quantityDelta)
              }
            />
            <DetailRow
              label="Resulting Available Stock"
              value={String(selectedMovement.quantityAfter)}
            />
            <DetailRow label="Performed By" value={selectedMovement.performedByName} />
            <DetailRow label="Timestamp" value={formatDateTime(selectedMovement.createdAt)} />
            <DetailRow label="Notes" value={selectedMovement.notes || '—'} />
          </div>
        )}
      </Modal>
    </div>
  );
};

const DetailRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-800">
    <span className="text-slate-500 dark:text-zinc-400">{label}</span>
    <span className={`text-right font-medium text-slate-900 dark:text-zinc-100 ${mono ? 'font-mono' : ''}`}>
      {value}
    </span>
  </div>
);
