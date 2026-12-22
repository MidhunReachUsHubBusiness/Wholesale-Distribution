import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightCircle,
  CheckCircle2,
  Copy,
  Plus,
  Printer,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal, type PrintableDocumentData } from '@/components/common/PrintableDocumentModal';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { fetchCustomers } from '@/features/customers/slice/customerSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { salesService } from '@/features/sales/services/salesService';
import { fetchSalesQuotations } from '@/features/sales/slice/salesSlice';
import type { SalesQuotation, SalesQuotationStatus } from '@/features/sales/types/sales';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const QUO_BADGE: Record<SalesQuotationStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  draft: 'neutral',
  sent: 'info',
  viewed: 'info',
  accepted: 'success',
  rejected: 'danger',
  expired: 'neutral',
  converted: 'success',
};

export const SalesQuotationsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { quotations, loading, error } = useAppSelector((s) => s.sales);
  const customers = useAppSelector((s) => s.customers.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);
  const products = useAppSelector((s) => s.products.items);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [printDoc, setPrintDoc] = React.useState<PrintableDocumentData | null>(null);

  const [customerId, setCustomerId] = React.useState('');
  const [warehouseId, setWarehouseId] = React.useState('');
  const [quotationDate, setQuotationDate] = React.useState('2026-12-22');
  const [expiryDate, setExpiryDate] = React.useState('2027-01-10');
  const [notes, setNotes] = React.useState('');
  const [items, setItems] = React.useState<
    Array<{ productId: string; quantity: number; unitPrice: number; discountPercent: number; gstRate: number }>
  >([{ productId: '', quantity: 10, unitPrice: 0, discountPercent: 0, gstRate: 18 }]);

  const loadQuotations = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchSalesQuotations({ tenantId: activeTenantId, params: { search, status: statusFilter } }),
    );
  }, [activeTenantId, search, statusFilter, dispatch]);

  React.useEffect(() => {
    loadQuotations();
  }, [loadQuotations]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchCustomers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100, status: 'active' } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!customerId && customers.length > 0) setCustomerId(customers[0]!.id);
    if (!warehouseId && warehouses.length > 0) setWarehouseId(warehouses[0]!.id);
  }, [customers, warehouses, customerId, warehouseId]);

  const resolveCustomerPricing = (prodId: string) => {
    const prod = products.find((p) => p.id === prodId);
    const cust = customers.find((c) => c.id === customerId);
    if (!prod || !cust) return { unitPrice: 0, discountPercent: 0, gstRate: 18 };
    const override = cust.pricing.productDiscounts.find((d) => d.productId === prodId);
    const basePrice =
      override?.customPrice ??
      (cust.pricing.defaultPriceLevel === 'Retail'
        ? prod.retailPrice
        : prod.wholesalePrice);
    const discPct = override?.discountPercent ?? cust.pricing.discountPercent ?? 0;
    return {
      unitPrice: basePrice,
      discountPercent: discPct,
      gstRate: prod.gstRate,
    };
  };

  const handleCreate = async () => {
    if (!activeTenantId || !customerId || !warehouseId) return;
    const valid = items.filter((i) => i.productId && i.quantity > 0);
    if (valid.length === 0) {
      toast.error('Select at least one valid product line.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await salesService.createQuotation(activeTenantId, {
        customerId,
        warehouseId,
        quotationDate,
        expiryDate,
        notes,
        items: valid,
      });
      toast.success(`Sales Quotation ${created.quotationNumber} saved.`);
      setCreateOpen(false);
      setNotes('');
      setItems([{ productId: '', quantity: 10, unitPrice: 0, discountPercent: 0, gstRate: 18 }]);
      loadQuotations();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create quotation');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    q: SalesQuotation,
    action: 'send' | 'accept' | 'reject' | 'duplicate' | 'convert-to-order',
  ) => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const res = (await salesService.quotationAction(activeTenantId, q.id, action)) as {
        order?: { id: string; orderNumber: string };
      };
      if (action === 'convert-to-order' && res.order) {
        toast.success(`Sales Order ${res.order.orderNumber} created from quotation.`);
        navigate(`/app/sales/orders/${res.order.id}`);
      } else {
        toast.success(`Quotation ${q.quotationNumber} updated.`);
        loadQuotations();
      }
    } catch (err) {
      toast.error((err as ApiError).message || 'Quotation action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<SalesQuotation>[] = [
    {
      key: 'number',
      header: 'Quotation #',
      cell: (q) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {q.quotationNumber}
          </p>
          <p className="text-[11px] text-slate-500">By {q.createdByName}</p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (q) => (
        <div>
          <p className="font-medium">{q.customerName}</p>
          <p className="text-[11px] text-slate-500">
            {q.pricingLevel} • {q.warehouseName}
          </p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Quote / Expiry',
      cell: (q) => (
        <div className="text-xs">
          <p>{formatDate(q.quotationDate)}</p>
          <p className="text-[11px] text-slate-500">Exp {formatDate(q.expiryDate)}</p>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      className: 'text-right',
      cell: (q) => (
        <span className="font-mono font-semibold">{formatCurrency(q.grandTotal, currency)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (q) => (
        <Badge variant={QUO_BADGE[q.status]}>
          <span className="capitalize">{q.status}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (q) => (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <Button
            size="xs"
            variant="ghost"
            title="Print Quotation"
            onClick={() =>
              setPrintDoc({
                documentType: 'QUOTATION',
                referenceNumber: q.quotationNumber,
                statusLabel: q.status.toUpperCase(),
                issueDate: formatDate(q.quotationDate),
                dueDateLabel: 'Valid Until',
                dueDateOrValidUntil: formatDate(q.expiryDate),
                companyName: activeTenant?.name ?? 'Wholesale Business',
                companyGstin: activeTenant?.registration.gstin,
                companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
                leftParty: {
                  title: 'Quoted To Customer',
                  name: q.customerName,
                  gstin: q.customerGstin,
                  address: `${q.billingAddress.addressLine1}, ${q.billingAddress.city}, ${q.billingAddress.state}`,
                },
                rightParty: {
                  title: 'Fulfilment Warehouse',
                  name: q.warehouseName,
                  address: `${q.shippingAddress.city}, ${q.shippingAddress.state}`,
                },
                currency,
                lines: q.items.map((i) => ({
                  sku: i.sku,
                  name: i.productName,
                  quantity: i.quantity,
                  unit: i.unitName,
                  unitPrice: i.unitPrice,
                  discountAmount: i.discountAmount,
                  gstRate: i.gstRate,
                  lineTotal: i.lineTotal,
                })),
                subtotal: q.subtotal,
                discountTotal: q.itemDiscounts + q.orderDiscount,
                taxableValue: q.taxableValue,
                cgstTotal: q.cgstTotal,
                sgstTotal: q.sgstTotal,
                igstTotal: q.igstTotal,
                roundOff: q.roundOff,
                grandTotal: q.grandTotal,
                notes: q.notes,
              })
            }
          >
            <Printer className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="xs"
            variant="ghost"
            title="Duplicate Quotation"
            onClick={() => void handleAction(q, 'duplicate')}
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
          {q.status === 'draft' && can('sales.create_quotation') && (
            <Button size="xs" variant="ghost" title="Send" onClick={() => void handleAction(q, 'send')}>
              <Send className="h-3.5 w-3.5 text-indigo-600" />
            </Button>
          )}
          {['draft', 'sent', 'viewed'].includes(q.status) && can('sales.create_quotation') && (
            <>
              <Button
                size="xs"
                variant="ghost"
                title="Mark Accepted"
                onClick={() => void handleAction(q, 'accept')}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              </Button>
              <Button
                size="xs"
                variant="ghost"
                title="Reject"
                onClick={() => void handleAction(q, 'reject')}
              >
                <XCircle className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            </>
          )}
          {!['rejected', 'expired', 'converted'].includes(q.status) && can('sales.create_order') && (
            <Button
              size="xs"
              variant="outline"
              leftIcon={<ArrowRightCircle className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(q, 'convert-to-order')}
            >
              Convert to Order
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Quotations"
        description="Prepare B2B price proposals using customer group discounts and convert accepted quotations to sales orders."
        actions={
          can('sales.create_quotation') && (
            <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreateOpen(true)}>
              New Quotation
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading quotations" message={error} />}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="w-full sm:w-64">
            <SearchInput
              placeholder="Search quote # or customer..."
              value={search}
              onChange={(val) => setSearch(val)}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'draft', label: 'Draft' },
                { value: 'sent', label: 'Sent' },
                { value: 'accepted', label: 'Accepted' },
                { value: 'converted', label: 'Converted' },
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
            <DataTable<SalesQuotation>
              columns={columns}
              data={quotations}
              keyExtractor={(q) => q.id}
              emptyState={
                <EmptyState
                  title="No sales quotations"
                  description="Create a quotation to propose customer-tier pricing."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      {/* Create Quotation Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Sales Quotation"
        description="Customer pricing levels and contracted product discounts load automatically."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={submitting} onClick={() => void handleCreate()}>
              Save Draft Quotation
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Customer" required>
              <Select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                options={customers.map((c) => ({
                  value: c.id,
                  label: `${c.name} (${c.pricing.defaultPriceLevel})`,
                }))}
              />
            </FormField>
            <FormField label="Source Warehouse" required>
              <Select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </FormField>
            <FormField label="Quotation Date" required>
              <Input
                type="date"
                value={quotationDate}
                onChange={(e) => setQuotationDate(e.target.value)}
              />
            </FormField>
            <FormField label="Expiry Date" required>
              <Input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Quoted Line Items</p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                leftIcon={<Plus className="h-3 w-3" />}
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { productId: '', quantity: 10, unitPrice: 0, discountPercent: 0, gstRate: 18 },
                  ])
                }
              >
                Add Item
              </Button>
            </div>
            {items.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 items-end gap-2">
                <div className="col-span-12 sm:col-span-5">
                  <FormField label="Product">
                    <Select
                      value={line.productId}
                      onChange={(e) => {
                        const pricing = resolveCustomerPricing(e.target.value);
                        setItems((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, productId: e.target.value, ...pricing }
                              : row,
                          ),
                        );
                      }}
                      options={[
                        { value: '', label: 'Select product...' },
                        ...products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` })),
                      ]}
                    />
                  </FormField>
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <FormField label="Qty">
                    <Input
                      type="number"
                      min={1}
                      value={line.quantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, quantity: Number(e.target.value) } : r,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <FormField label="Rate">
                    <Input
                      type="number"
                      min={0}
                      value={line.unitPrice}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, unitPrice: Number(e.target.value) } : r,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <FormField label="Disc %">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={line.discountPercent}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, discountPercent: Number(e.target.value) } : r,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-1">
                  {items.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <FormField label="Customer Notes / Terms">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      <PrintableDocumentModal
        open={Boolean(printDoc)}
        onClose={() => setPrintDoc(null)}
        document={printDoc}
      />
    </div>
  );
};
