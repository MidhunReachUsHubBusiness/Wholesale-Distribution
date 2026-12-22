import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { billingService } from '@/features/billing/services/billingService';
import type { PurchaseBill } from '@/features/billing/types/billing';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { productService } from '@/features/products/services/productService';
import type { Product } from '@/features/products/types/product';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import type { PurchaseOrder } from '@/features/purchasing/types/purchasing';
import { AssociateProductModal } from '@/features/suppliers/components/AssociateProductModal';
import { supplierService } from '@/features/suppliers/services/supplierService';
import type {
  AssociateSupplierProductPayload,
  Supplier,
  SupplierProductLink,
} from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDateTime } from '@/utils/format';

export const SupplierDetailPage: React.FC = () => {
  const { supplierId } = useParams<{ supplierId: string }>();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState('overview');
  const [supplier, setSupplier] = React.useState<Supplier | null>(null);
  const [linkedProducts, setLinkedProducts] = React.useState<SupplierProductLink[]>([]);
  const [catalogProducts, setCatalogProducts] = React.useState<Product[]>([]);
  const [supplierOrders, setSupplierOrders] = React.useState<PurchaseOrder[]>([]);
  const [supplierBills, setSupplierBills] = React.useState<PurchaseBill[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [linkModalOpen, setLinkModalOpen] = React.useState(false);

  const loadSupplierData = React.useCallback(async () => {
    if (!activeTenantId || !supplierId) return;
    setLoading(true);
    try {
      const [sup, links, prods, pos, bills] = await Promise.all([
        supplierService.getSupplierById(activeTenantId, supplierId),
        supplierService.getSupplierProducts(activeTenantId, supplierId),
        productService
          .getProducts(activeTenantId, { pageSize: 100 })
          .then((r) => r.items)
          .catch(() => []),
        can('purchases.view')
          ? purchasingService
              .getPurchaseOrders(activeTenantId, { supplierId, pageSize: 20 })
              .then((r) => r.items)
              .catch(() => [])
          : Promise.resolve([]),
        can('purchases.view')
          ? billingService
              .getPurchaseBills(activeTenantId)
              .then((list) => list.filter((b) => b.supplierId === supplierId))
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      setSupplier(sup);
      setLinkedProducts(links);
      setCatalogProducts(prods);
      setSupplierOrders(pos);
      setSupplierBills(bills);
    } catch (err) {
      toast.error((err as ApiError).message || 'Supplier not found');
      navigate('/app/suppliers');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, supplierId, navigate]);

  React.useEffect(() => {
    void loadSupplierData();
  }, [loadSupplierData]);

  const handleAssociate = async (payload: AssociateSupplierProductPayload) => {
    if (!activeTenantId || !supplierId) return;
    try {
      await supplierService.associateProduct(activeTenantId, supplierId, payload);
      toast.success('Product linked to supplier');
      await loadSupplierData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to link product');
      throw err;
    }
  };

  const handleRemoveLink = async (linkId: string) => {
    if (!activeTenantId || !supplierId) return;
    try {
      await supplierService.removeProductLink(activeTenantId, supplierId, linkId);
      toast.success('Product association removed');
      await loadSupplierData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to remove link');
    }
  };

  if (loading || !supplier) return <PageSkeleton />;

  const linkColumns: TableColumn<SupplierProductLink>[] = [
    {
      key: 'product',
      header: 'Product',
      cell: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <Link
              to={`/app/products/${r.productId}`}
              className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
            >
              {r.productName}
            </Link>
            {r.isPreferred && <Badge variant="accent">Preferred</Badge>}
          </div>
          <p className="font-mono text-[11px] text-slate-500">Catalog SKU: {r.productSku}</p>
        </div>
      ),
    },
    {
      key: 'supCode',
      header: 'Supplier SKU',
      cell: (r) => <span className="font-mono text-xs">{r.supplierProductCode}</span>,
    },
    {
      key: 'price',
      header: 'Supplier Price',
      cell: (r) => <span className="font-semibold">{formatCurrency(r.purchasePrice, currency)}</span>,
    },
    { key: 'moq', header: 'MOQ', cell: (r) => `${r.minOrderQuantity}` },
    { key: 'lead', header: 'Lead Time', cell: (r) => `${r.leadTimeDays} days` },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (r) =>
        can('suppliers.update') ? (
          <Button
            variant="ghost"
            size="xs"
            aria-label="Unlink product"
            onClick={() => void handleRemoveLink(r.id)}
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={supplier.name}
        description={`${supplier.code} · ${supplier.category}`}
        badge={
          <Badge variant={supplier.status === 'active' ? 'success' : 'neutral'} dot>
            {supplier.status}
          </Badge>
        }
        actions={
          <>
            <Link to="/app/suppliers">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All Suppliers
              </Button>
            </Link>
            {can('suppliers.update') && (
              <Link to={`/app/suppliers/${supplier.id}/edit`}>
                <Button size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                  Edit Supplier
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
          { id: 'products', label: 'Products Supplied', badge: linkedProducts.length },
          { id: 'purchases', label: 'Purchase History' },
          { id: 'payments', label: 'Payments' },
          { id: 'documents', label: 'Documents', badge: supplier.attachments.length },
          { id: 'activity', label: 'Activity History' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Contact &amp; Address</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row label="Contact Person" value={supplier.contactPerson} />
              <Row label="Phone" value={supplier.phone} />
              <Row label="Email" value={supplier.email} />
              <Row label="Website" value={supplier.website || '—'} />
              <Row
                label="Address"
                value={`${supplier.address.addressLine1}, ${supplier.address.city}, ${supplier.address.state} ${supplier.address.postalCode}`}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tax &amp; Financial Terms</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row label="Tax Type" value={supplier.tax.taxRegistrationType} />
              <Row label="GSTIN" value={supplier.tax.gstin || '—'} mono />
              <Row label="PAN" value={supplier.tax.pan || '—'} mono />
              <Row label="Payment Terms" value={supplier.financial.paymentTerms} />
              <Row
                label="Credit Limit"
                value={formatCurrency(supplier.financial.creditLimit, currency)}
              />
              <Row
                label="Outstanding Balance (Mock)"
                value={formatCurrency(supplier.financial.outstandingBalance, currency)}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Associate wholesale catalogue products and configure supplier-specific cost &amp; MOQ terms.
            </p>
            {can('suppliers.update') && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => setLinkModalOpen(true)}
              >
                Associate Product
              </Button>
            )}
          </div>

          <DataTable
            data={linkedProducts}
            columns={linkColumns}
            keyExtractor={(r) => r.id}
            emptyState={
              <EmptyState
                icon={<Link2 className="h-5 w-5" />}
                title="No products associated yet"
                description="Link products supplied by this vendor to configure purchase costs and lead times."
              />
            }
          />
        </div>
      )}

      {tab === 'purchases' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">Live Purchase Orders associated with {supplier.name}.</p>
            {can('purchases.create_order') && (
              <Link to="/app/purchasing/orders/new">
                <Button size="xs" variant="outline">
                  New Purchase Order
                </Button>
              </Link>
            )}
          </div>
          <Card>
            <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
              {supplierOrders.length === 0 ? (
                <p className="p-5 text-slate-500">No purchase orders recorded for this supplier yet.</p>
              ) : (
                supplierOrders.map((po) => (
                  <div key={po.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <Link
                        to={`/app/purchasing/orders/${po.id}`}
                        className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {po.poNumber}
                      </Link>
                      <p className="text-slate-500">
                        {po.destinationWarehouseName} &middot; {formatCurrency(po.grandTotal, currency)}
                      </p>
                    </div>
                    <Badge variant={po.status === 'fully_received' ? 'success' : 'info'}>
                      {po.status.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5 text-xs">
              <div>
                <p className="text-slate-500">Current Payable Balance (Onboarding + Bills)</p>
                <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-zinc-100">
                  {formatCurrency(supplier.financial.outstandingBalance, currency)}
                </p>
              </div>
              {can('purchases.manage_bills') && (
                <Link to="/app/purchasing/bills">
                  <Button size="xs" variant="outline">
                    Open Purchase Bills
                  </Button>
                </Link>
              )}
            </CardContent>
          </Card>
          {supplierBills.length > 0 && (
            <Card>
              <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
                {supplierBills.map((b) => (
                  <div key={b.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="font-mono font-semibold">{b.billNumber}</p>
                      <p className="text-slate-500">Inv: {b.supplierInvoiceNumber}</p>
                    </div>
                    <div className="text-right font-mono">
                      <p>{formatCurrency(b.grandTotal, currency)}</p>
                      <p className="text-[11px] text-slate-500">
                        Due: {formatCurrency(b.outstandingAmount, currency)}
                      </p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {tab === 'documents' && (
        <Card>
          <CardHeader>
            <CardTitle>Compliance &amp; Onboarding Documents</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {supplier.attachments.length === 0 ? (
              <p className="p-5 text-slate-500">No documents attached for this supplier.</p>
            ) : (
              supplier.attachments.map((att) => (
                <div key={att.id} className="flex items-center justify-between px-5 py-3">
                  <span className="font-medium text-slate-800 dark:text-zinc-200">{att.name}</span>
                  <span className="text-slate-500">
                    {att.sizeLabel} &middot; {formatDateTime(att.uploadedAt)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'activity' && (
        <Card>
          <CardHeader>
            <CardTitle>Supplier Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p className="text-slate-700 dark:text-zinc-300">
              Supplier record created on {formatDateTime(supplier.createdAt)}.
            </p>
            <p className="text-slate-500 dark:text-zinc-400">
              Last updated {formatDateTime(supplier.updatedAt)}.
            </p>
          </CardContent>
        </Card>
      )}

      <AssociateProductModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        products={catalogProducts}
        onSave={handleAssociate}
      />
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; mono?: boolean }> = ({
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
