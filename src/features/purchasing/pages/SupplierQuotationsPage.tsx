import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRightCircle, CheckCircle2, Plus, Scale, Trash2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import { fetchSupplierQuotations } from '@/features/purchasing/slice/purchasingSlice';
import type {
  SupplierQuotation,
  SupplierQuotationStatus,
} from '@/features/purchasing/types/purchasing';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const QUOTE_BADGE: Record<SupplierQuotationStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  draft: 'neutral',
  received: 'info',
  under_review: 'warning',
  accepted: 'success',
  rejected: 'danger',
  expired: 'neutral',
};

export const SupplierQuotationsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { quotations, loading, error } = useAppSelector((s) => s.purchasing);
  const suppliers = useAppSelector((s) => s.suppliers.items);
  const products = useAppSelector((s) => s.products.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);

  const [tab, setTab] = React.useState('list');
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [compareProductId, setCompareProductId] = React.useState('');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  // Create form state
  const [supplierId, setSupplierId] = React.useState('');
  const [quoteDate, setQuoteDate] = React.useState('2026-12-22');
  const [validUntil, setValidUntil] = React.useState('2027-01-10');
  const [leadTimeDays, setLeadTimeDays] = React.useState(3);
  const [paymentTerms, setPaymentTerms] = React.useState('30 days');
  const [notes, setNotes] = React.useState('');
  const [items, setItems] = React.useState<
    Array<{
      productId: string;
      quotedUnitPrice: number;
      gstRate: number;
      minOrderQuantity: number;
      leadTimeDays: number;
    }>
  >([{ productId: '', quotedUnitPrice: 0, gstRate: 18, minOrderQuantity: 10, leadTimeDays: 3 }]);

  const loadQuotations = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchSupplierQuotations({ tenantId: activeTenantId, params: { search, status: statusFilter } }),
    );
  }, [activeTenantId, search, statusFilter, dispatch]);

  React.useEffect(() => {
    loadQuotations();
  }, [loadQuotations]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100, status: 'active' } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!supplierId && suppliers.length > 0) {
      setSupplierId(suppliers[0]!.id);
      setPaymentTerms(suppliers[0]!.financial.paymentTerms);
    }
  }, [suppliers, supplierId]);

  React.useEffect(() => {
    if (!compareProductId && quotations.length > 0 && quotations[0]!.items.length > 0) {
      setCompareProductId(quotations[0]!.items[0]!.productId);
    }
  }, [quotations, compareProductId]);

  const handleCreate = async () => {
    if (!activeTenantId || !supplierId) return;
    const validLines = items.filter((i) => i.productId && i.quotedUnitPrice > 0);
    if (validLines.length === 0) {
      toast.error('Select a product and enter a quoted price.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await purchasingService.createSupplierQuotation(activeTenantId, {
        supplierId,
        quoteDate,
        validUntil,
        deliveryLeadTimeDays: Number(leadTimeDays),
        paymentTerms,
        notes,
        status: 'received',
        items: validLines,
      });
      toast.success(`Supplier Quotation ${created.quotationNumber} recorded.`);
      setCreateOpen(false);
      setNotes('');
      setItems([
        { productId: '', quotedUnitPrice: 0, gstRate: 18, minOrderQuantity: 10, leadTimeDays: 3 },
      ]);
      loadQuotations();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not record quotation');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuoteAction = async (
    quote: SupplierQuotation,
    action: 'accept' | 'reject' | 'convert-to-po',
  ) => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const res = (await purchasingService.quotationAction(activeTenantId, quote.id, action, {
        destinationWarehouseId: warehouses[0]?.id,
      })) as { purchaseOrder?: { id: string; poNumber: string } };
      if (action === 'convert-to-po' && res.purchaseOrder) {
        toast.success(`Converted ${quote.quotationNumber} to draft PO ${res.purchaseOrder.poNumber}.`);
        navigate(`/app/purchasing/orders/${res.purchaseOrder.id}`);
      } else {
        toast.success(`Quotation ${quote.quotationNumber} updated.`);
        loadQuotations();
      }
    } catch (err) {
      toast.error((err as ApiError).message || 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  // Comparison rows for selected product
  const comparisonRows = React.useMemo(() => {
    if (!compareProductId) return [];
    return quotations
      .filter((q) => q.items.some((i) => i.productId === compareProductId))
      .map((q) => {
        const line = q.items.find((i) => i.productId === compareProductId)!;
        return { quote: q, line };
      })
      .sort((a, b) => a.line.quotedUnitPrice - b.line.quotedUnitPrice);
  }, [quotations, compareProductId]);

  const lowestPrice = comparisonRows.length > 0 ? comparisonRows[0]!.line.quotedUnitPrice : null;

  const columns: TableColumn<SupplierQuotation>[] = [
    {
      key: 'number',
      header: 'Quotation #',
      cell: (q) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {q.quotationNumber}
          </p>
          <p className="text-[11px] text-slate-500">
            Quoted {formatDate(q.quoteDate)}
          </p>
        </div>
      ),
    },
    { key: 'supplier', header: 'Supplier', cell: (q) => q.supplierName },
    {
      key: 'items',
      header: 'Quoted SKUs & Rate',
      cell: (q) => (
        <div className="space-y-0.5 text-xs">
          {q.items.map((i) => (
            <p key={i.id}>
              <span className="font-mono text-[11px]">{i.sku}</span> —{' '}
              <span className="font-semibold">{formatCurrency(i.quotedUnitPrice, currency)}</span> (MOQ{' '}
              {i.minOrderQuantity})
            </p>
          ))}
        </div>
      ),
    },
    { key: 'terms', header: 'Terms & ETA', cell: (q) => `${q.paymentTerms} • ${q.deliveryLeadTimeDays}d` },
    { key: 'valid', header: 'Valid Until', cell: (q) => formatDate(q.validUntil) },
    {
      key: 'status',
      header: 'Status',
      cell: (q) => (
        <Badge variant={QUOTE_BADGE[q.status]}>
          <span className="capitalize">{q.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (q) => (
        <div className="flex items-center justify-end gap-1">
          {can('purchases.manage_quotations') &&
            !['accepted', 'rejected', 'expired'].includes(q.status) && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => void handleQuoteAction(q, 'accept')}
                  title="Accept quotation"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => void handleQuoteAction(q, 'reject')}
                  title="Reject quotation"
                >
                  <XCircle className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              </>
            )}
          {can('purchases.create_order') &&
            !['rejected', 'expired'].includes(q.status) &&
            !q.convertedPurchaseOrderId && (
              <Button
                size="xs"
                variant="outline"
                leftIcon={<ArrowRightCircle className="h-3.5 w-3.5" />}
                onClick={() => void handleQuoteAction(q, 'convert-to-po')}
              >
                Create PO
              </Button>
            )}
          {q.convertedPurchaseOrderNumber && (
            <Badge variant="success">{q.convertedPurchaseOrderNumber}</Badge>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Supplier Quotations"
        description="Record incoming vendor quotes, benchmark landed pricing & MOQ side-by-side, and convert winning quotes to Purchase Orders."
        actions={
          can('purchases.manage_quotations') && (
            <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreateOpen(true)}>
              Record Quotation
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading quotations" message={error} />}

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'list', label: 'All Supplier Quotations', badge: quotations.length },
          { id: 'compare', label: 'Side-by-Side Comparison', icon: <Scale className="h-3.5 w-3.5" /> },
        ]}
      />

      {tab === 'list' && (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-4">
              <div className="w-full sm:w-64">
                <SearchInput
                  placeholder="Search quote #, supplier, SKU..."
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
                    { value: 'received', label: 'Received' },
                    { value: 'under_review', label: 'Under Review' },
                    { value: 'accepted', label: 'Accepted' },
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
                <DataTable<SupplierQuotation>
                  columns={columns}
                  data={quotations}
                  keyExtractor={(q) => q.id}
                  emptyState={
                    <EmptyState
                      title="No supplier quotations recorded"
                      description="Record quotes from vendors to compare pricing and convert to PO."
                    />
                  }
                />
              </CardContent>
            </Card>
          )}
        </>
      )}

      {tab === 'compare' && (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Quotation Comparison Matrix</CardTitle>
                <CardDescription>
                  Compare unit rate, GST, MOQ, lead time, and credit terms across competing suppliers.
                </CardDescription>
              </div>
              <div className="w-full sm:w-72">
                <Select
                  value={compareProductId}
                  onChange={(e) => setCompareProductId(e.target.value)}
                  options={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {comparisonRows.length === 0 ? (
              <p className="px-6 py-8 text-xs text-slate-500">
                No supplier quotations found for this product yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 dark:bg-zinc-900">
                  <tr>
                    <th className="px-4 py-2.5">Quote # &amp; Supplier</th>
                    <th className="px-4 py-2.5 text-right">Quoted Rate</th>
                    <th className="px-4 py-2.5 text-right">GST</th>
                    <th className="px-4 py-2.5 text-right">MOQ</th>
                    <th className="px-4 py-2.5 text-right">Lead Time</th>
                    <th className="px-4 py-2.5">Payment Terms</th>
                    <th className="px-4 py-2.5">Validity</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {comparisonRows.map(({ quote, line }) => {
                    const isBestPrice = lowestPrice !== null && line.quotedUnitPrice === lowestPrice;
                    return (
                      <tr key={quote.id}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-zinc-100">
                              {quote.supplierName}
                            </span>
                            {isBestPrice && <Badge variant="success">Lowest Rate</Badge>}
                          </div>
                          <p className="font-mono text-[11px] text-slate-500">{quote.quotationNumber}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold">
                          {formatCurrency(line.quotedUnitPrice, currency)}
                        </td>
                        <td className="px-4 py-3 text-right">{line.gstRate}%</td>
                        <td className="px-4 py-3 text-right">
                          {line.minOrderQuantity} {line.unitName}
                        </td>
                        <td className="px-4 py-3 text-right">{line.leadTimeDays} days</td>
                        <td className="px-4 py-3">{quote.paymentTerms}</td>
                        <td className="px-4 py-3">{formatDate(quote.validUntil)}</td>
                        <td className="px-4 py-3 text-right">
                          {can('purchases.create_order') &&
                            !['rejected', 'expired'].includes(quote.status) &&
                            !quote.convertedPurchaseOrderId && (
                              <Button
                                size="xs"
                                loading={submitting}
                                onClick={() => void handleQuoteAction(quote, 'convert-to-po')}
                              >
                                Select &amp; Create PO
                              </Button>
                            )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Record Supplier Quotation Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record Supplier Quotation"
        description="Log vendor price offer for comparison and optional conversion to PO."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={submitting} onClick={() => void handleCreate()}>
              Save Quotation
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Supplier" required>
              <Select
                value={supplierId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSupplierId(nextId);
                  const sup = suppliers.find((s) => s.id === nextId);
                  if (sup) setPaymentTerms(sup.financial.paymentTerms);
                }}
                options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              />
            </FormField>
            <FormField label="Payment Terms" required>
              <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
            </FormField>
            <FormField label="Quote Date" required>
              <Input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} />
            </FormField>
            <FormField label="Valid Until" required>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300">Quoted Products</p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                leftIcon={<Plus className="h-3 w-3" />}
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { productId: '', quotedUnitPrice: 0, gstRate: 18, minOrderQuantity: 10, leadTimeDays: 3 },
                  ])
                }
              >
                Add Line
              </Button>
            </div>
            {items.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 items-end gap-2">
                <div className="col-span-12 sm:col-span-5">
                  <FormField label="Product">
                    <Select
                      value={row.productId}
                      onChange={(e) => {
                        const prod = products.find((p) => p.id === e.target.value);
                        setItems((prev) =>
                          prev.map((line, i) =>
                            i === idx
                              ? {
                                  ...line,
                                  productId: e.target.value,
                                  quotedUnitPrice: prod?.purchasePrice ?? 0,
                                  gstRate: prod?.gstRate ?? 18,
                                }
                              : line,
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
                  <FormField label="Quoted Rate">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={row.quotedUnitPrice}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((line, i) =>
                            i === idx ? { ...line, quotedUnitPrice: Number(e.target.value) } : line,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <FormField label="MOQ">
                    <Input
                      type="number"
                      min={1}
                      value={row.minOrderQuantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((line, i) =>
                            i === idx ? { ...line, minOrderQuantity: Number(e.target.value) } : line,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-3 sm:col-span-2">
                  <FormField label="Lead (d)">
                    <Input
                      type="number"
                      min={1}
                      value={row.leadTimeDays}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((line, i) =>
                            i === idx ? { ...line, leadTimeDays: Number(e.target.value) } : line,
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Overall Lead Time (Days)">
              <Input
                type="number"
                min={1}
                value={leadTimeDays}
                onChange={(e) => setLeadTimeDays(Number(e.target.value))}
              />
            </FormField>
            <FormField label="Notes">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
          </div>
        </div>
      </Modal>
    </div>
  );
};
