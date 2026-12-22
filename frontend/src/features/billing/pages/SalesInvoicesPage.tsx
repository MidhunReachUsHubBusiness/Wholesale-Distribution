import * as React from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Plus, Printer, Receipt, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal, type PrintableDocumentData } from '@/components/common/PrintableDocumentModal';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { billingService } from '@/features/billing/services/billingService';
import { fetchSalesInvoices } from '@/features/billing/slice/billingSlice';
import type {
  InvoiceStatus,
  PaymentMethod,
  SalesInvoice,
} from '@/features/billing/types/billing';
import { fetchCustomers } from '@/features/customers/slice/customerSlice';
import { fetchBankAccounts } from '@/features/finance/slice/financeSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const INV_BADGE: Record<InvoiceStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  draft: 'neutral',
  issued: 'info',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'danger',
  cancelled: 'danger',
  credited: 'neutral',
};

export const SalesInvoicesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { invoices, invoicesTotal, invoicesPage, invoicesTotalPages, loading, error } =
    useAppSelector((s) => s.billing);
  const customers = useAppSelector((s) => s.customers.items);
  const orders = useAppSelector((s) => s.sales.orders);
  const bankAccounts = useAppSelector((s) => s.finance.bankAccounts);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [customerId, setCustomerId] = React.useState('all');
  const [page, setPage] = React.useState(1);
  const [acting, setActing] = React.useState(false);

  // Create invoice modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedOrderId, setSelectedOrderId] = React.useState('');
  const [invoiceDate, setInvoiceDate] = React.useState('2026-12-22');
  const [dueDate, setDueDate] = React.useState('2027-01-06');
  const [invoiceLineQtys, setInvoiceLineQtys] = React.useState<Record<string, number>>({});
  const [invoiceNotes, setInvoiceNotes] = React.useState('');

  // Payment modal
  const [payTarget, setPayTarget] = React.useState<SalesInvoice | null>(null);
  const [payAmount, setPayAmount] = React.useState(0);
  const [payMethod, setPayMethod] = React.useState<PaymentMethod>('Bank Transfer');
  const [paymentAccountId, setPaymentAccountId] = React.useState('');
  const [payDate, setPayDate] = React.useState('2026-12-22');
  const [payRef, setPayRef] = React.useState('');
  const [payNotes, setPayNotes] = React.useState('');
  const [payIdempKey, setPayIdempKey] = React.useState('');

  // Print
  const [printDoc, setPrintDoc] = React.useState<PrintableDocumentData | null>(null);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchSalesInvoices({
        tenantId: activeTenantId,
        params: { search, status: statusFilter, customerId, page, pageSize: 10 },
      }),
    );
    void dispatch(fetchSalesOrders({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchCustomers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchBankAccounts(activeTenantId));
  }, [activeTenantId, search, statusFilter, customerId, page, dispatch]);

  const activeBankAccounts = React.useMemo(
    () => bankAccounts.filter((b) => b.status === 'active'),
    [bankAccounts],
  );

  React.useEffect(() => {
    const preferredKind = payMethod === 'Cash' ? 'cash' : 'bank';
    const match =
      activeBankAccounts.find((b) => b.accountKind === preferredKind && b.isDefault) ??
      activeBankAccounts.find((b) => b.accountKind === preferredKind) ??
      activeBankAccounts[0];
    if (match) setPaymentAccountId(match.id);
  }, [payMethod, activeBankAccounts, payTarget]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const invoiceableOrders = React.useMemo(
    () =>
      orders.filter(
        (o) =>
          !['draft', 'pending_approval', 'cancelled'].includes(o.status) &&
          o.items.some((i) => i.quantity - i.invoicedQuantity > 0),
      ),
    [orders],
  );

  React.useEffect(() => {
    if (!selectedOrderId && invoiceableOrders.length > 0) {
      setSelectedOrderId(invoiceableOrders[0]!.id);
    }
  }, [invoiceableOrders, selectedOrderId]);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId);

  React.useEffect(() => {
    if (!selectedOrder) return;
    const init: Record<string, number> = {};
    for (const item of selectedOrder.items) {
      init[item.id] = Math.max(0, item.quantity - item.invoicedQuantity);
    }
    setInvoiceLineQtys(init);
  }, [selectedOrder]);

  const handleCreateInvoice = async (issueImmediately: boolean) => {
    if (!activeTenantId || !selectedOrder) return;
    setActing(true);
    try {
      const created = await billingService.createInvoice(activeTenantId, {
        salesOrderId: selectedOrder.id,
        invoiceDate,
        dueDate,
        issueImmediately,
        notes: invoiceNotes,
        items: selectedOrder.items.map((i) => ({
          salesOrderItemId: i.id,
          quantity: Number(invoiceLineQtys[i.id] ?? 0),
        })),
      });
      toast.success(`Sales Invoice ${created.invoiceNumber} ${issueImmediately ? 'issued' : 'saved'}.`);
      setCreateOpen(false);
      setInvoiceNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create invoice');
    } finally {
      setActing(false);
    }
  };

  const handleInvoiceAction = async (inv: SalesInvoice, action: 'issue' | 'cancel') => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const updated = await billingService.invoiceAction(activeTenantId, inv.id, action);
      toast.success(`Invoice ${updated.invoiceNumber} is now ${updated.status}.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Invoice action failed');
    } finally {
      setActing(false);
    }
  };

  const handleRecordPayment = async () => {
    if (!activeTenantId || !payTarget) return;
    setActing(true);
    try {
      const res = await billingService.recordInvoicePayment(activeTenantId, payTarget.id, {
        amount: Number(payAmount),
        paymentDate: payDate,
        paymentMethod: payMethod,
        paymentAccountId: paymentAccountId || undefined,
        paymentReference: payRef,
        notes: payNotes,
        idempotencyKey: payIdempKey || undefined,
      });
      toast.success(
        `Payment ${res.payment.paymentReference} recorded (${formatCurrency(res.payment.amount, currency)}).`,
      );
      setPayTarget(null);
      setPayRef('');
      setPayNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Payment failed');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<SalesInvoice>[] = [
    {
      key: 'invoice',
      header: 'Invoice #',
      cell: (inv) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {inv.invoiceNumber}
          </p>
          <p className="text-[11px] text-slate-500">
            Order{' '}
            <Link
              to={`/app/sales/orders/${inv.salesOrderId}`}
              className="text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {inv.orderNumber}
            </Link>
          </p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (inv) => inv.customerName },
    {
      key: 'dates',
      header: 'Date / Due',
      cell: (inv) => (
        <div className="text-xs">
          <p>{formatDate(inv.invoiceDate)}</p>
          <p className="text-[11px] text-slate-500">Due {formatDate(inv.dueDate)}</p>
        </div>
      ),
    },
    {
      key: 'gst',
      header: 'GST Split',
      cell: (inv) => (
        <div className="text-[11px] font-mono">
          {inv.supplyType === 'inter_state'
            ? `IGST: ${formatCurrency(inv.igstTotal, currency)}`
            : `CGST+SGST: ${formatCurrency(inv.cgstTotal + inv.sgstTotal, currency)}`}
        </div>
      ),
    },
    {
      key: 'totals',
      header: 'Total / Balance',
      className: 'text-right',
      cell: (inv) => (
        <div className="text-right font-mono">
          <p className="font-semibold">{formatCurrency(inv.grandTotal, currency)}</p>
          <p className="text-[11px] text-slate-500">
            Bal: {formatCurrency(inv.outstandingAmount, currency)}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (inv) => (
        <Badge variant={INV_BADGE[inv.status]}>
          <span className="capitalize">{inv.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (inv) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            size="xs"
            variant="ghost"
            title="Print Tax Invoice"
            onClick={() =>
              setPrintDoc({
                documentType: 'TAX INVOICE',
                referenceNumber: inv.invoiceNumber,
                statusLabel: inv.status.replace(/_/g, ' ').toUpperCase(),
                issueDate: formatDate(inv.invoiceDate),
                dueDateLabel: 'Payment Due',
                dueDateOrValidUntil: formatDate(inv.dueDate),
                companyName: activeTenant?.name ?? 'Wholesale Business',
                companyGstin: activeTenant?.registration.gstin,
                companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}, ${activeTenant?.address.state ?? ''}`,
                leftParty: {
                  title: 'Billed To',
                  name: inv.customerName,
                  gstin: inv.customerGstin,
                  address: `${inv.billingAddress.addressLine1}, ${inv.billingAddress.city}, ${inv.billingAddress.state}`,
                },
                rightParty: {
                  title: 'Place of Supply / Ship To',
                  name: inv.placeOfSupplyState || inv.shippingAddress.state,
                  address: `${inv.shippingAddress.addressLine1}, ${inv.shippingAddress.city}, ${inv.shippingAddress.state}`,
                },
                metaFields: [
                  { label: 'Sales Order', value: inv.orderNumber },
                  { label: 'Tax Mode', value: inv.supplyType === 'inter_state' ? 'IGST' : 'CGST+SGST' },
                  { label: 'Paid', value: formatCurrency(inv.paidAmount, currency) },
                  { label: 'Balance Due', value: formatCurrency(inv.outstandingAmount, currency) },
                ],
                currency,
                lines: inv.items.map((i) => ({
                  sku: i.sku,
                  name: i.productName,
                  hsnCode: i.hsnCode,
                  quantity: i.quantity,
                  unit: i.unitName,
                  unitPrice: i.unitPrice,
                  discountAmount: i.discountAmount,
                  gstRate: i.gstRate,
                  lineTotal: i.lineTotal,
                })),
                subtotal: inv.subtotal,
                discountTotal: inv.discountTotal,
                additionalCharges: inv.additionalCharges,
                taxableValue: inv.taxableValue,
                cgstTotal: inv.cgstTotal,
                sgstTotal: inv.sgstTotal,
                igstTotal: inv.igstTotal,
                roundOff: inv.roundOff,
                grandTotal: inv.grandTotal,
                notes: inv.notes,
                disclaimer:
                  'Frontend GST calculation preview; statutory tax compliance and e-invoicing occur on the Django backend.',
              })
            }
          >
            <Printer className="h-3.5 w-3.5" />
          </Button>
          {inv.status === 'draft' && can('sales.manage_invoices') && (
            <Button size="xs" onClick={() => void handleInvoiceAction(inv, 'issue')}>
              Issue
            </Button>
          )}
          {['issued', 'partially_paid', 'overdue'].includes(inv.status) &&
            inv.outstandingAmount > 0 &&
            can('sales.record_payments') && (
              <Button
                size="xs"
                variant="outline"
                leftIcon={<CreditCard className="h-3.5 w-3.5" />}
                onClick={() => {
                  setPayTarget(inv);
                  setPayAmount(inv.outstandingAmount);
                  setPayIdempKey(`inv-pay-${inv.id}-${Date.now()}`);
                }}
              >
                Record Pay
              </Button>
            )}
          {inv.paidAmount === 0 &&
            inv.creditedAmount === 0 &&
            inv.status !== 'cancelled' &&
            can('sales.manage_invoices') && (
              <Button
                size="xs"
                variant="ghost"
                title="Cancel Invoice"
                onClick={() => void handleInvoiceAction(inv, 'cancel')}
              >
                <XCircle className="h-3.5 w-3.5 text-rose-500" />
              </Button>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Invoices & Collections"
        description="Issue GST-calculated invoices for fulfilled orders, prevent duplicate billing, and track customer payments."
        actions={
          can('sales.manage_invoices') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={invoiceableOrders.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Create Sales Invoice
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading invoices" message={error} />}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
          <SearchInput
            placeholder="Search invoice#, order#, customer..."
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
          />
          <Select
            value={customerId}
            onChange={(e) => {
              setCustomerId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Customers' },
              ...customers.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'issued', label: 'Issued' },
              { value: 'partially_paid', label: 'Partially Paid' },
              { value: 'paid', label: 'Paid' },
              { value: 'credited', label: 'Credited' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<SalesInvoice>
              columns={columns}
              data={invoices}
              keyExtractor={(inv) => inv.id}
              emptyState={
                <EmptyState
                  title="No sales invoices found"
                  description="Confirm a sales order and issue an invoice to bill the customer."
                />
              }
            />
            {invoicesTotal > 0 && (
              <div className="px-4 pb-4">
                <Pagination
                  page={invoicesPage}
                  totalPages={invoicesTotalPages}
                  totalItems={invoicesTotal}
                  pageSize={10}
                  onPageChange={setPage}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Create Sales Invoice Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Sales Invoice"
        description="Partial invoicing supported; already-invoiced quantities are excluded automatically."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={acting}
              onClick={() => void handleCreateInvoice(false)}
            >
              Save Draft
            </Button>
            <Button
              size="sm"
              loading={acting}
              leftIcon={<Receipt className="h-3.5 w-3.5" />}
              onClick={() => void handleCreateInvoice(true)}
            >
              Issue Invoice
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Sales Order" required>
              <Select
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                options={invoiceableOrders.map((o) => ({
                  value: o.id,
                  label: `${o.orderNumber} — ${o.customerName}`,
                }))}
              />
            </FormField>
            <FormField label="Invoice Date" required>
              <Input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
              />
            </FormField>
            <FormField label="Due Date" required>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </FormField>
          </div>

          {selectedOrder && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <p className="font-semibold">Billable Order Lines</p>
              {selectedOrder.items.map((item) => {
                const rem = Math.max(0, item.quantity - item.invoicedQuantity);
                return (
                  <div key={item.id} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{item.productName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} • Ordered {item.quantity} • Already Invoiced {item.invoicedQuantity} • Remaining {rem}
                      </p>
                    </div>
                    <div className="w-28">
                      <Input
                        type="number"
                        min={0}
                        max={rem}
                        value={invoiceLineQtys[item.id] ?? 0}
                        onChange={(e) =>
                          setInvoiceLineQtys((prev) => ({
                            ...prev,
                            [item.id]: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <FormField label="Invoice Notes">
            <Textarea
              rows={2}
              value={invoiceNotes}
              onChange={(e) => setInvoiceNotes(e.target.value)}
            />
          </FormField>
        </div>
      </Modal>

      {/* Record Customer Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={payTarget ? `Record Payment — ${payTarget.invoiceNumber}` : 'Payment'}
        description={
          payTarget
            ? `Customer: ${payTarget.customerName} • Outstanding: ${formatCurrency(payTarget.outstandingAmount, currency)}`
            : ''
        }
        size="sm"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={acting} onClick={() => void handleRecordPayment()}>
              Post Payment
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField label="Payment Amount" required>
            <Input
              type="number"
              min={0.01}
              step="0.01"
              max={payTarget?.outstandingAmount}
              value={payAmount}
              onChange={(e) => setPayAmount(Number(e.target.value))}
            />
          </FormField>
          <FormField label="Payment Method" required>
            <Select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              options={[
                { value: 'Bank Transfer', label: 'Bank Transfer (NEFT / RTGS)' },
                { value: 'UPI', label: 'UPI' },
                { value: 'Cash', label: 'Cash' },
                { value: 'Cheque', label: 'Cheque' },
                { value: 'Card', label: 'Card' },
                { value: 'Other', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField label="Deposit Cash / Bank Account" required>
            <Select
              value={paymentAccountId}
              onChange={(e) => setPaymentAccountId(e.target.value)}
              options={activeBankAccounts.map((b) => ({
                value: b.id,
                label: `${b.accountName} (${b.glAccountCode})`,
              }))}
            />
          </FormField>
          <FormField label="Payment Date" required>
            <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </FormField>
          <FormField label="Transaction Reference">
            <Input
              placeholder="UTR / Cheque # / UPI Ref..."
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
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
