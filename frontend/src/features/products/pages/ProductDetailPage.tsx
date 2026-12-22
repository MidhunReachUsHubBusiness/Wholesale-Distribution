import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import type { InventoryStockView } from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { productService } from '@/features/products/services/productService';
import type { Product, ProductActivity, ProductVariant } from '@/features/products/types/product';
import type { SupplierProductLink } from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDateTime } from '@/utils/format';

export const ProductDetailPage: React.FC = () => {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState('overview');
  const [product, setProduct] = React.useState<Product | null>(null);
  const [stocks, setStocks] = React.useState<InventoryStockView[]>([]);
  const [suppliers, setSuppliers] = React.useState<SupplierProductLink[]>([]);
  const [activities, setActivities] = React.useState<ProductActivity[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!activeTenantId || !productId) return;
    setLoading(true);
    Promise.all([
      productService.getProductById(activeTenantId, productId),
      inventoryService.getStockByProduct(activeTenantId, productId).catch(() => []),
      productService.getProductSuppliers(activeTenantId, productId).catch(() => []),
      productService.getProductActivities(activeTenantId, productId).catch(() => []),
    ])
      .then(([prod, stk, sups, acts]) => {
        setProduct(prod);
        setStocks(stk);
        setSuppliers(sups);
        setActivities(acts);
      })
      .catch((err: ApiError) => {
        toast.error(err.message || 'Product not found');
        navigate('/app/products');
      })
      .finally(() => setLoading(false));
  }, [activeTenantId, productId, navigate]);

  if (loading || !product) return <PageSkeleton />;

  const stockColumns: TableColumn<InventoryStockView>[] = [
    {
      key: 'warehouse',
      header: 'Warehouse & Location',
      cell: (row) => (
        <div>
          <Link
            to={`/app/warehouses/${row.warehouseId}`}
            className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
          >
            {row.warehouseName}
          </Link>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {row.locationPath || 'Unassigned bin'}
          </p>
        </div>
      ),
    },
    {
      key: 'variant',
      header: 'Variant',
      cell: (row) => <span className="text-xs">{row.variantName ?? 'Standard'}</span>,
    },
    {
      key: 'available',
      header: 'Available',
      cell: (row) => (
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
          {row.availableQuantity} {row.unitShortName}
        </span>
      ),
    },
    {
      key: 'reserved',
      header: 'Reserved',
      cell: (row) => <span className="text-xs">{row.reservedQuantity}</span>,
    },
    {
      key: 'damaged',
      header: 'Damaged',
      cell: (row) => <span className="text-xs text-rose-600">{row.damagedQuantity}</span>,
    },
    {
      key: 'total',
      header: 'Physical Total',
      cell: (row) => <span className="font-medium">{row.totalQuantity}</span>,
    },
  ];

  const variantColumns: TableColumn<ProductVariant>[] = [
    { key: 'name', header: 'Variant', cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'sku', header: 'SKU', cell: (r) => <span className="font-mono text-xs">{r.sku}</span> },
    {
      key: 'purchase',
      header: 'Purchase Price',
      cell: (r) => formatCurrency(r.purchasePrice, currency),
    },
    {
      key: 'selling',
      header: 'Selling Price',
      cell: (r) => formatCurrency(r.sellingPrice, currency),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <Badge variant={r.status === 'active' ? 'success' : 'neutral'} dot>
          {r.status}
        </Badge>
      ),
    },
  ];

  const supplierColumns: TableColumn<SupplierProductLink>[] = [
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (r) => (
        <div className="flex items-center gap-2">
          <Link
            to={`/app/suppliers/${r.supplierId}`}
            className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
          >
            {r.supplierName}
          </Link>
          {r.isPreferred && <Badge variant="accent">Preferred</Badge>}
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Supplier SKU',
      cell: (r) => <span className="font-mono text-xs">{r.supplierProductCode}</span>,
    },
    {
      key: 'price',
      header: 'Purchase Price',
      cell: (r) => <span className="font-semibold">{formatCurrency(r.purchasePrice, currency)}</span>,
    },
    { key: 'moq', header: 'MOQ', cell: (r) => `${r.minOrderQuantity}` },
    { key: 'lead', header: 'Lead Time', cell: (r) => `${r.leadTimeDays} days` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={product.name}
        description={`SKU: ${product.sku}${product.barcode ? ` · Barcode: ${product.barcode}` : ''}`}
        badge={
          <Badge variant={product.status === 'active' ? 'success' : 'warning'} dot>
            {product.status}
          </Badge>
        }
        actions={
          <>
            <Link to="/app/products">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All Products
              </Button>
            </Link>
            {can('products.update') && (
              <Link to={`/app/products/${product.id}/edit`}>
                <Button size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                  Edit Product
                </Button>
              </Link>
            )}
          </>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'pricing', label: 'Pricing' },
          { id: 'inventory', label: 'Inventory', badge: stocks.length },
          { id: 'variants', label: 'Variants', badge: product.variants.length },
          { id: 'suppliers', label: 'Suppliers', badge: suppliers.length },
          { id: 'activity', label: 'Activity History', badge: activities.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <Card className="md:col-span-2">
            <CardHeader>
              <div className="flex items-center gap-3">
                <Avatar src={product.imageUrl} name={product.name} size="lg" rounded="lg" />
                <div>
                  <CardTitle>{product.name}</CardTitle>
                  <CardDescription>
                    {product.categoryName}
                    {product.subcategoryName ? ` / ${product.subcategoryName}` : ''} &middot;{' '}
                    {product.brandName ?? 'Unbranded'}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <p className="leading-relaxed text-slate-600 dark:text-zinc-300">
                {product.description}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {product.tags.map((tag) => (
                  <Badge key={tag} variant="neutral">
                    {tag}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Units &amp; Stock Policy</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <InfoRow label="Primary Unit" value={product.primaryUnitName} />
              <InfoRow
                label="Track Inventory"
                value={product.trackInventory ? 'Enabled' : 'Disabled'}
              />
              <InfoRow
                label="Batch / Expiry"
                value={product.trackBatchExpiry ? 'Tracked' : 'Standard'}
              />
              <InfoRow label="Minimum Stock" value={String(product.minStockLevel)} />
              <InfoRow label="Reorder Level" value={String(product.reorderLevel)} />
              <InfoRow
                label="Total Available"
                value={`${product.totalAvailableStock ?? 0} ${product.primaryUnitName}`}
              />
              {product.unitConversions.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-zinc-800">
                  <p className="font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Conversions
                  </p>
                  {product.unitConversions.map((c) => (
                    <p key={c.id} className="text-slate-500 dark:text-zinc-400">
                      1 {c.fromUnitName} = {c.factor} {c.toUnitName}
                    </p>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'pricing' && (
        <Card>
          <CardHeader>
            <CardTitle>Tiered Pricing &amp; Statutory Tax</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
            <PriceTile label="Purchase Price" value={formatCurrency(product.purchasePrice, currency)} />
            <PriceTile label="Wholesale Price" value={formatCurrency(product.wholesalePrice, currency)} />
            <PriceTile label="Retail Price" value={formatCurrency(product.retailPrice, currency)} />
            <PriceTile label="Minimum Selling Price" value={formatCurrency(product.minSellingPrice, currency)} />
            <PriceTile label="MRP" value={formatCurrency(product.mrp, currency)} />
            <PriceTile label="Tax Configuration" value={`${product.taxType} · ${product.gstRate}%`} />
          </CardContent>
        </Card>
      )}

      {tab === 'inventory' && (
        <DataTable
          data={stocks}
          columns={stockColumns}
          keyExtractor={(s) => s.id}
          emptyState={
            <EmptyState
              title="No warehouse stock records yet"
              description="Use Stock Adjustments or Opening Stock to allocate this product into a warehouse."
            />
          }
        />
      )}

      {tab === 'variants' && (
        <DataTable
          data={product.variants}
          columns={variantColumns}
          keyExtractor={(v) => v.id}
          emptyState={
            <EmptyState
              title="Standard single-SKU product"
              description="This product does not use variant attributes."
            />
          }
        />
      )}

      {tab === 'suppliers' && (
        <DataTable
          data={suppliers}
          columns={supplierColumns}
          keyExtractor={(s) => s.id}
          emptyState={
            <EmptyState
              title="No suppliers linked"
              description="Link suppliers and purchase terms from any supplier profile page."
            />
          }
        />
      )}

      {tab === 'activity' && (
        <Card>
          <CardHeader>
            <CardTitle>Product Activity History</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 dark:divide-zinc-800">
            {activities.length === 0 ? (
              <p className="p-5 text-xs text-slate-500">No historical activity logged yet.</p>
            ) : (
              activities.map((a) => (
                <div key={a.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-zinc-100">{a.action}</p>
                    <p className="text-slate-500 dark:text-zinc-400">{a.details}</p>
                  </div>
                  <div className="text-right text-[11px] text-slate-400">
                    <p>{a.actorName}</p>
                    <p>{formatDateTime(a.createdAt)}</p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const InfoRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-800">
    <span className="text-slate-500 dark:text-zinc-400">{label}</span>
    <span className="font-medium text-slate-900 dark:text-zinc-100">{value}</span>
  </div>
);

const PriceTile: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-lg border border-slate-200 p-3.5 dark:border-zinc-800">
    <p className="text-slate-500 dark:text-zinc-400">{label}</p>
    <p className="mt-1 text-base font-semibold text-slate-900 dark:text-zinc-100">{value}</p>
  </div>
);
