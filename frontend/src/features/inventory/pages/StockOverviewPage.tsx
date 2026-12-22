import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Clock,
  DollarSign,
  PackageX,
  SlidersHorizontal,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchInventoryOverview } from '@/features/inventory/slice/inventorySlice';
import type {
  InventoryStockView,
  StockOverviewParams,
  StockStatus,
} from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts, fetchProductTaxonomies } from '@/features/products/slice/productSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import { formatCurrency, formatNumber } from '@/utils/format';

const stockStatusBadge: Record<StockStatus, { label: string; variant: BadgeVariant }> = {
  in_stock: { label: 'In Stock', variant: 'success' },
  low_stock: { label: 'Low Stock', variant: 'warning' },
  out_of_stock: { label: 'Out of Stock', variant: 'danger' },
};

export const StockOverviewPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { metrics, stocks, stocksTotal, stocksPage, stocksTotalPages, loading, error } =
    useAppSelector((s) => s.inventory);
  const { items: products, categories } = useAppSelector((s) => s.products);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [filters, setFilters] = React.useState<StockOverviewParams>({
    search: '',
    productId: 'all',
    warehouseId: 'all',
    categoryId: 'all',
    stockStatus: 'all',
    sortBy: 'product',
    page: 1,
    pageSize: 8,
  });

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchProductTaxonomies(activeTenantId));
    if (can('products.view')) {
      void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100 } }));
    }
    if (can('warehouses.view')) {
      void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    }
  }, [activeTenantId, can, dispatch]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchInventoryOverview({ tenantId: activeTenantId, params: filters }));
  }, [activeTenantId, filters, dispatch]);

  const columns: TableColumn<InventoryStockView>[] = [
    {
      key: 'product',
      header: 'Product & SKU',
      cell: (r) => (
        <div>
          <Link
            to={`/app/products/${r.productId}`}
            className="font-medium text-slate-900 hover:text-indigo-600 dark:text-zinc-100"
          >
            {r.productName}
          </Link>
          <p className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            {r.sku}
            {r.variantName ? ` · ${r.variantName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse & Location',
      cell: (r) => (
        <div className="text-xs">
          <Link
            to={`/app/warehouses/${r.warehouseId}`}
            className="font-medium text-slate-800 hover:underline dark:text-zinc-200"
          >
            {r.warehouseName}
          </Link>
          <p className="text-slate-500 dark:text-zinc-400">
            {r.locationPath ?? 'General Storage'}
          </p>
        </div>
      ),
    },
    {
      key: 'available',
      header: 'Available',
      cell: (r) => (
        <span className="font-semibold text-slate-900 dark:text-zinc-100">
          {r.availableQuantity} {r.unitShortName}
        </span>
      ),
    },
    {
      key: 'reserved',
      header: 'Reserved',
      cell: (r) => <span className="text-xs text-slate-600 dark:text-zinc-300">{r.reservedQuantity}</span>,
    },
    {
      key: 'damaged',
      header: 'Damaged',
      cell: (r) => (
        <span className="text-xs text-rose-600 dark:text-rose-400">{r.damagedQuantity}</span>
      ),
    },
    {
      key: 'total',
      header: 'Physical / WAC Value',
      cell: (r) => (
        <div className="font-mono text-xs">
          <p className="font-semibold text-slate-800 dark:text-zinc-200">
            {r.totalQuantity} {r.unitShortName} ({r.sellableQuantity} sellable)
          </p>
          <p className="text-[11px] text-slate-500">
            {formatCurrency(r.stockValue, currency)} @ {formatCurrency(r.unitCost, currency)} WAC
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => {
        const b = stockStatusBadge[r.stockStatus];
        return (
          <Badge variant={b.variant} dot>
            {b.label}
          </Badge>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Stock Overview"
        description="Real-time warehouse-level physical stock balances derived from Available + Reserved + Damaged."
        actions={
          <>
            {can('inventory.adjust') && (
              <Link to="/app/inventory/adjustments">
                <Button variant="outline" size="sm" leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}>
                  Adjust Stock
                </Button>
              </Link>
            )}
            {can('inventory.transfer') && (
              <Link to="/app/inventory/transfers">
                <Button size="sm" leftIcon={<ArrowLeftRight className="h-3.5 w-3.5" />}>
                  Stock Transfer
                </Button>
              </Link>
            )}
          </>
        }
      />

      {error && <AlertBanner variant="danger" message={error} />}

      {metrics?.valuationLimitationNote && (
        <AlertBanner
          variant="info"
          title={`Inventory Valuation Basis (${metrics.valuationMethod})`}
          message={metrics.valuationLimitationNote}
        />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Tracked Products"
          value={metrics?.totalTrackedProducts ?? 0}
          icon={<Boxes className="h-4 w-4" />}
        />
        <StatCard
          label="Total Physical Stock"
          value={formatNumber(metrics?.totalStockQuantity ?? 0)}
          icon={<Boxes className="h-4 w-4" />}
        />
        <StatCard
          label="Inventory Value (WAC)"
          value={formatCurrency(metrics?.totalInventoryValue ?? 0, currency)}
          hint="Available + Reserved @ WAC"
          icon={<DollarSign className="h-4 w-4" />}
        />
        <StatCard
          label="Low Stock SKUs"
          value={metrics?.lowStockCount ?? 0}
          icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
        />
        <StatCard
          label="Out of Stock"
          value={metrics?.outOfStockCount ?? 0}
          icon={<PackageX className="h-4 w-4 text-rose-500" />}
        />
        <StatCard
          label="Expiring Batches"
          value={metrics?.expiringBatchesCount ?? 0}
          icon={<Clock className="h-4 w-4 text-amber-500" />}
        />
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <SearchInput
          value={filters.search ?? ''}
          onChange={(val) => setFilters((prev) => ({ ...prev, search: val, page: 1 }))}
          placeholder="Search product, SKU, warehouse..."
        />

        <Select
          aria-label="Filter by product"
          value={filters.productId ?? 'all'}
          onChange={(e) => setFilters((prev) => ({ ...prev, productId: e.target.value, page: 1 }))}
          options={[
            { value: 'all', label: 'All Products' },
            ...products.map((p) => ({ value: p.id, label: p.name })),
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
          aria-label="Filter by category"
          value={filters.categoryId ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, categoryId: e.target.value, page: 1 }))
          }
          options={[
            { value: 'all', label: 'All Categories' },
            ...categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />

        <Select
          aria-label="Filter by stock status"
          value={filters.stockStatus ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              stockStatus: e.target.value as StockOverviewParams['stockStatus'],
              page: 1,
            }))
          }
          options={[
            { value: 'all', label: 'All Stock Statuses' },
            { value: 'in_stock', label: 'In Stock' },
            { value: 'low_stock', label: 'Low Stock' },
            { value: 'out_of_stock', label: 'Out of Stock' },
          ]}
        />

        <Select
          aria-label="Sort inventory"
          value={filters.sortBy ?? 'product'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              sortBy: e.target.value as StockOverviewParams['sortBy'],
            }))
          }
          options={[
            { value: 'product', label: 'Product (A–Z)' },
            { value: 'qty_asc', label: 'Available: Low to High' },
            { value: 'qty_desc', label: 'Available: High to Low' },
            { value: 'updated', label: 'Recently Updated' },
          ]}
        />
      </div>

      {loading && stocks.length === 0 ? (
        <TableSkeleton rows={5} cols={7} />
      ) : (
        <>
          <DataTable
            data={stocks}
            columns={columns}
            keyExtractor={(s) => s.id}
            emptyState={
              <EmptyState
                icon={<Boxes className="h-5 w-5" />}
                title="No inventory records found"
                description="Stock records appear once products have opening stock or adjustments inside a warehouse."
              />
            }
            mobileCardRenderer={(row) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {row.productName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {row.warehouseName} &middot; {row.sku}
                    </p>
                  </div>
                  <Badge variant={stockStatusBadge[row.stockStatus].variant} dot>
                    {stockStatusBadge[row.stockStatus].label}
                  </Badge>
                </div>
                <div className="flex justify-between text-xs text-slate-600 dark:text-zinc-300">
                  <span>Avail: {row.availableQuantity}</span>
                  <span>Res: {row.reservedQuantity}</span>
                  <span>Dmg: {row.damagedQuantity}</span>
                  <span className="font-semibold">Total: {row.totalQuantity}</span>
                </div>
              </div>
            )}
          />

          <Pagination
            page={stocksPage}
            totalPages={stocksTotalPages}
            totalItems={stocksTotal}
            pageSize={filters.pageSize ?? 8}
            onPageChange={(next) => setFilters((prev) => ({ ...prev, page: next }))}
          />
        </>
      )}
    </div>
  );
};
