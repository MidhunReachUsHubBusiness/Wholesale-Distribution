import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Download,
  Eye,
  LayoutGrid,
  List,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { productService } from '@/features/products/services/productService';
import { fetchProducts, fetchProductTaxonomies } from '@/features/products/slice/productSlice';
import type { Product, ProductListParams, ProductStatus } from '@/features/products/types/product';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { exportToCsv } from '@/utils/csv';
import { formatCurrency } from '@/utils/format';

const statusBadgeMap: Record<ProductStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: 'Active', variant: 'success' },
  inactive: { label: 'Inactive', variant: 'warning' },
  archived: { label: 'Archived', variant: 'neutral' },
};

const stockBadgeMap: Record<
  NonNullable<Product['stockAvailability']>,
  { label: string; variant: BadgeVariant }
> = {
  in_stock: { label: 'In Stock', variant: 'success' },
  low_stock: { label: 'Low Stock', variant: 'warning' },
  out_of_stock: { label: 'Out of Stock', variant: 'danger' },
  not_tracked: { label: 'Not Tracked', variant: 'neutral' },
};

export const ProductsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { items, total, page, pageSize, totalPages, categories, brands, loading, error } =
    useAppSelector((s) => s.products);

  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [viewMode, setViewMode] = React.useState<'table' | 'grid'>('table');
  const [filters, setFilters] = React.useState<ProductListParams>({
    search: '',
    categoryId: 'all',
    brandId: 'all',
    status: 'all',
    stockFilter: 'all',
    sortBy: 'recent',
    page: 1,
    pageSize: 8,
  });
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [deletingProduct, setDeletingProduct] = React.useState<Product | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchProductTaxonomies(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const loadProducts = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: filters }));
  }, [activeTenantId, filters, dispatch]);

  React.useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  React.useEffect(() => {
    setSelectedIds([]);
  }, [activeTenantId, filters.page]);

  const allOnPageSelected = items.length > 0 && items.every((i) => selectedIds.includes(i.id));

  const toggleSelectAll = () => {
    if (allOnPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((i) => i.id));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleBulkStatus = async (status: 'active' | 'inactive') => {
    if (!activeTenantId || selectedIds.length === 0) return;
    setBusy(true);
    try {
      const res = await productService.bulkUpdateStatus(activeTenantId, selectedIds, status);
      toast.success(`Updated ${res.updatedCount} product(s) to ${status}`);
      setSelectedIds([]);
      loadProducts();
    } catch (err) {
      toast.error((err as ApiError).message || 'Bulk update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `products-${activeTenant?.slug ?? 'export'}.csv`,
      [
        'Name',
        'SKU',
        'Barcode',
        'Category',
        'Brand',
        'Unit',
        'Purchase Price',
        'Wholesale Price',
        'GST %',
        'Warehouse Stock',
        'Status',
      ],
      items.map((p) => [
        p.name,
        p.sku,
        p.barcode ?? '',
        p.categoryName,
        p.brandName ?? '',
        p.primaryUnitName,
        p.purchasePrice,
        p.wholesalePrice,
        p.gstRate,
        p.totalAvailableStock ?? 0,
        p.status,
      ]),
    );
    toast.success(`Exported ${items.length} product(s) to CSV`);
  };

  const handleDelete = async () => {
    if (!activeTenantId || !deletingProduct) return;
    setBusy(true);
    try {
      await productService.deleteProduct(activeTenantId, deletingProduct.id);
      toast.success(`Deleted "${deletingProduct.name}"`);
      setDeletingProduct(null);
      loadProducts();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not delete product');
      setDeletingProduct(null);
    } finally {
      setBusy(false);
    }
  };

  const buildRowActions = (p: Product): DropdownItem[] => {
    const actions: DropdownItem[] = [
      {
        id: 'view',
        label: 'View Profile',
        icon: <Eye className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/products/${p.id}`),
      },
    ];
    if (can('products.update')) {
      actions.push({
        id: 'edit',
        label: 'Edit Product',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/products/${p.id}/edit`),
      });
    }
    if (can('products.delete')) {
      actions.push({
        id: 'delete',
        label: 'Delete Product',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: () => setDeletingProduct(p),
      });
    }
    return actions;
  };

  const columns: TableColumn<Product>[] = [
    {
      key: 'select',
      header: (
        <Checkbox
          aria-label="Select all products on page"
          checked={allOnPageSelected}
          onChange={toggleSelectAll}
        />
      ),
      headerClassName: 'w-10',
      cell: (row) => (
        <Checkbox
          aria-label={`Select ${row.name}`}
          checked={selectedIds.includes(row.id)}
          onChange={() => toggleRow(row.id)}
        />
      ),
    },
    {
      key: 'product',
      header: 'Product & SKU',
      cell: (row) => (
        <div className="flex items-center gap-3 min-w-[210px]">
          <Avatar src={row.imageUrl} name={row.name} size="sm" rounded="lg" />
          <div className="min-w-0">
            <Link
              to={`/app/products/${row.id}`}
              className="block truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400"
            >
              {row.name}
            </Link>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
              {row.sku}
              {row.barcode ? ` · ${row.barcode}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'classification',
      header: 'Category / Brand',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{row.categoryName}</p>
          <p className="text-slate-500 dark:text-zinc-400">
            {row.brandName ?? 'Unbranded'} &middot; {row.primaryUnitName}
          </p>
        </div>
      ),
    },
    {
      key: 'pricing',
      header: 'Pricing & GST',
      cell: (row) => (
        <div className="text-xs whitespace-nowrap">
          <p className="font-semibold text-slate-900 dark:text-zinc-100">
            {formatCurrency(row.wholesalePrice, currency)}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">
            Cost {formatCurrency(row.purchasePrice, currency)} &middot; {row.gstRate}% {row.taxType}
          </p>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Stock Summary',
      cell: (row) => {
        const badge = stockBadgeMap[row.stockAvailability ?? 'not_tracked'];
        return (
          <div className="space-y-1">
            <Badge variant={badge.variant} dot>
              {badge.label}
            </Badge>
            {row.trackInventory && (
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {row.totalAvailableStock ?? 0} {row.primaryUnitName}(s)
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => {
        const s = statusBadgeMap[row.status];
        return (
          <Badge variant={s.variant} dot>
            {s.label}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => (
        <DropdownMenu
          items={buildRowActions(row)}
          trigger={
            <Button variant="ghost" size="xs" aria-label={`Actions for ${row.name}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          }
        />
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Product Catalogue"
        description="Manage wholesale SKUs, multi-unit packaging, configurable GST rates, and variant matrices."
        actions={
          <>
            {can('products.export') && (
              <Button
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportCsv}
                disabled={items.length === 0}
              >
                Export CSV
              </Button>
            )}
            {can('products.create') && (
              <Link to="/app/products/new">
                <Button leftIcon={<Plus className="h-4 w-4" />}>Add Product</Button>
              </Link>
            )}
          </>
        }
      />

      {error && <AlertBanner variant="danger" message={error} />}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <SearchInput
          value={filters.search ?? ''}
          onChange={(val) => setFilters((prev) => ({ ...prev, search: val, page: 1 }))}
          placeholder="Search name, SKU, barcode..."
          className="lg:col-span-2"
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
          aria-label="Filter by brand"
          value={filters.brandId ?? 'all'}
          onChange={(e) => setFilters((prev) => ({ ...prev, brandId: e.target.value, page: 1 }))}
          options={[
            { value: 'all', label: 'All Brands' },
            ...brands.map((b) => ({ value: b.id, label: b.name })),
          ]}
        />

        <Select
          aria-label="Filter by status"
          value={filters.status ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              status: e.target.value as ProductListParams['status'],
              page: 1,
            }))
          }
          options={[
            { value: 'all', label: 'All Statuses' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
            { value: 'archived', label: 'Archived' },
          ]}
        />

        <div className="flex items-center gap-2">
          <Select
            aria-label="Filter by stock availability"
            value={filters.stockFilter ?? 'all'}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                stockFilter: e.target.value as ProductListParams['stockFilter'],
                page: 1,
              }))
            }
            options={[
              { value: 'all', label: 'All Stock' },
              { value: 'in_stock', label: 'In Stock' },
              { value: 'low_stock', label: 'Low Stock' },
              { value: 'out_of_stock', label: 'Out of Stock' },
            ]}
          />
        </div>
      </div>

      {/* Toolbar: Sort, View Switcher & Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && can('products.update') ? (
            <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs dark:border-indigo-900 dark:bg-indigo-950/30">
              <span className="font-medium text-indigo-900 dark:text-indigo-200">
                {selectedIds.length} selected
              </span>
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void handleBulkStatus('active')}
              >
                Activate
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void handleBulkStatus('inactive')}
              >
                Deactivate
              </Button>
            </div>
          ) : (
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {total} {total === 1 ? 'product' : 'products'} in catalogue
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="w-44">
            <Select
              aria-label="Sort products"
              value={filters.sortBy ?? 'recent'}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  sortBy: e.target.value as ProductListParams['sortBy'],
                }))
              }
              options={[
                { value: 'recent', label: 'Recently Created' },
                { value: 'name', label: 'Name (A–Z)' },
                { value: 'price_asc', label: 'Price: Low to High' },
                { value: 'price_desc', label: 'Price: High to Low' },
              ]}
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              aria-label="Table view"
              onClick={() => setViewMode('table')}
              className={`rounded-md p-1.5 cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Grid view"
              onClick={() => setViewMode('grid')}
              className={`rounded-md p-1.5 cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <TableSkeleton rows={5} cols={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title="No products match your filters"
          description="Adjust your search filters or add your first wholesale SKU to the catalogue."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setFilters({
                  search: '',
                  categoryId: 'all',
                  brandId: 'all',
                  status: 'all',
                  stockFilter: 'all',
                  sortBy: 'recent',
                  page: 1,
                  pageSize: 8,
                })
              }
            >
              Reset Filters
            </Button>
          }
        />
      ) : (
        <>
          {viewMode === 'table' ? (
            <DataTable
              data={items}
              columns={columns}
              keyExtractor={(p) => p.id}
              mobileCardRenderer={(row) => (
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={row.imageUrl} name={row.name} size="sm" rounded="lg" />
                      <div className="min-w-0">
                        <Link
                          to={`/app/products/${row.id}`}
                          className="block truncate text-sm font-medium text-slate-900 dark:text-zinc-100"
                        >
                          {row.name}
                        </Link>
                        <p className="font-mono text-[11px] text-slate-500">{row.sku}</p>
                      </div>
                    </div>
                    <Badge variant={statusBadgeMap[row.status].variant} dot>
                      {statusBadgeMap[row.status].label}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                      {formatCurrency(row.wholesalePrice, currency)} / {row.primaryUnitName}
                    </span>
                    <DropdownMenu
                      items={buildRowActions(row)}
                      trigger={
                        <Button variant="outline" size="xs">
                          Actions
                        </Button>
                      }
                    />
                  </div>
                </div>
              )}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((row) => {
                const stockBadge = stockBadgeMap[row.stockAvailability ?? 'not_tracked'];
                return (
                  <Card key={row.id} className="flex flex-col justify-between">
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={row.imageUrl} name={row.name} size="md" rounded="lg" />
                          <div className="min-w-0">
                            <Link
                              to={`/app/products/${row.id}`}
                              className="block truncate text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-zinc-100"
                            >
                              {row.name}
                            </Link>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                              {row.sku}
                            </p>
                          </div>
                        </div>
                        <Badge variant={statusBadgeMap[row.status].variant}>
                          {statusBadgeMap[row.status].label}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-zinc-800">
                        <div>
                          <p className="text-slate-500 dark:text-zinc-400">Wholesale Price</p>
                          <p className="font-semibold text-slate-900 dark:text-zinc-100">
                            {formatCurrency(row.wholesalePrice, currency)} &middot; {row.gstRate}% GST
                          </p>
                        </div>
                        <Badge variant={stockBadge.variant} dot>
                          {row.totalAvailableStock ?? 0} {row.primaryUnitName}
                        </Badge>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          <Pagination
            page={page}
            totalPages={totalPages}
            totalItems={total}
            pageSize={pageSize}
            onPageChange={(next) => setFilters((prev) => ({ ...prev, page: next }))}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(deletingProduct)}
        onClose={() => setDeletingProduct(null)}
        onConfirm={handleDelete}
        loading={busy}
        title="Delete product?"
        description={`Delete "${deletingProduct?.name}" (${deletingProduct?.sku})? Products with active warehouse stock cannot be deleted.`}
        confirmLabel="Delete Product"
      />
    </div>
  );
};
