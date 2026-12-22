import * as React from 'react';
import { CreditCard, Plus, Receipt, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { billingService } from '@/features/billing/services/billingService';
import { fetchPurchaseBills } from '@/features/billing/slice/billingSlice';
import type {
  PaymentMethod,
  PurchaseBill,
  PurchaseBillStatus,
} from '@/features/billing/types/billing';
import { fetchBankAccounts } from '@/features/finance/slice/financeSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchGrns, fetchPurchaseOrders } from '@/features/purchasing/slice/purchasingSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const BILL_BADGE: Record<PurchaseBillStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  draft: 'neutral',
  recorded: 'info',
  partially_paid: 'warning',
  paid: 'success',
  cancelled: 'danger',
};

export const PurchaseBillsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { purchaseBills, loading, error } = useAppSelector((s) => s.billing);
  const { orders, grns } = useAppSelector((s) => s.purchasing);
  const bankAccounts = useAppSelector((s) => s.finance.bankAccounts);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [acting, setActing] = React.useState(false);
  const [cancelTarget, setCancelTarget] = React.useState<PurchaseBill | null>(null);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [purchaseOrderId, setPurchaseOrderId] = React.useState('');
  const [selectedGrnIds, setSelectedGrnIds] = React.useState<string[]>([]);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = React.useState('');
  const [supplierInvoiceDate, setSupplierInvoiceDate] = React.useState('2026-12-22');
  const [dueDate, setDueDate] = React.useState('2027-01-21');
  const [additionalCharges, setAdditionalCharges] = React.useState(0);
  const [notes, setNotes] = React.useState('');

  const [payTarget, setPayTarget] = React.useState<PurchaseBill | null>(null);
  const [payAmount, setPayAmount] = React.useState(0);
  const [payMethod, setPayMethod] = React.useState<PaymentMethod>('Bank Transfer');
  const [paymentAccountId, setPaymentAccountId] = React.useState('');
  const [payDate, setPayDate] = React.useState('2026-12-22');
  const [payRef, setPayRef] = React.useState('');
  const [payNotes, setPayNotes] = React.useState('');
  const [payIdempKey, setPayIdempKey] = React.useState('');

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchPurchaseBills({ tenantId: activeTenantId, params: { search, status: statusFilter } }),
    );
    void dispatch(fetchPurchaseOrders({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchGrns({ tenantId: activeTenantId }));
    void dispatch(fetchBankAccounts(activeTenantId));
  }, [activeTenantId, search, statusFilter, dispatch]);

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

  const billedGrnIdSet = React.useMemo(
    () =>
      new Set(
        purchaseBills
          .filter((b) => b.status !== 'cancelled')
          .flatMap((b) => b.grnIds),
      ),
    [purchaseBills],
  );

  const unbilledGrns = React.useMemo(
    () => grns.filter((g) => !billedGrnIdSet.has(g.id)),
    [grns, billedGrnIdSet],
  );

  const eligiblePos = React.useMemo(
    () =>
      orders.filter((po) => unbilledGrns.some((g) => g.purchaseOrderId === po.id)),
    [orders, unbilledGrns],
  );

  React.useEffect(() => {
    if (!purchaseOrderId && eligiblePos.length > 0) {
      setPurchaseOrderId(eligiblePos[0]!.id);
    }
  }, [eligiblePos, purchaseOrderId]);

  const poGrns = unbilledGrns.filter((g) => g.purchaseOrderId === purchaseOrderId);

  React.useEffect(() => {
    setSelectedGrnIds(poGrns.map((g) => g.id));
  }, [purchaseOrderId, poGrns.length]);

  const handleRecordBill = async () => {
    if (!activeTenantId || !purchaseOrderId || !supplierInvoiceNumber.trim() || selectedGrnIds.length === 0) {
      toast.error('Select PO, at least one unbilled GRN, and supplier invoice number.');
      return;
    }
    setActing(true);
    try {
      const created = await billingService.createPurchaseBill(activeTenantId, {
        purchaseOrderId,
        grnIds: selectedGrnIds,
        supplierInvoiceNumber,
        supplierInvoiceDate,
        dueDate,
        additionalCharges: Number(additionalCharges),
        notes,
      });
      toast.success(`Purchase Bill ${created.billNumber} recorded (inventory untouched).`);
      setCreateOpen(false);
      setSupplierInvoiceNumber('');
      setNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not record bill');
    } finally {
      setActing(false);
    }
  };

  const handlePaySupplier = async () => {
    if (!activeTenantId || !payTarget) return;
    setActing(true);
    try {
      const res = await billingService.recordBillPayment(activeTenantId, payTarget.id, {
        amount: Number(payAmount),
        paymentDate: payDate,
        paymentMethod: payMethod,
        paymentAccountId: paymentAccountId || undefined,
        paymentReference: payRef,
        notes: payNotes,
        idempotencyKey: payIdempKey || undefined,
      });
      toast.success(`Supplier payment ${res.payment.paymentReference} posted.`);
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

  const handleCancelBill = async () => {
    if (!activeTenantId || !cancelTarget) return;
    setActing(true);
    try {
      const updated = await billingService.cancelPurchaseBill(activeTenantId, cancelTarget.id);
      toast.success(`Purchase Bill ${updated.billNumber} cancelled and GL entry reversed.`);
      setCancelTarget(null);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not cancel purchase bill');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<PurchaseBill>[] = [
    {
      key: 'bill',
      header: 'Bill & Supplier Inv #',
      cell: (b) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {b.billNumber}
          </p>
          <p className="font-mono text-[11px] text-slate-500">Supp Inv: {b.supplierInvoiceNumber}</p>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier & PO',
      cell: (b) => (
        <div>
          <p className="font-medium">{b.supplierName}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {b.poNumber} • {b.grnNumbers.join(', ')}
          </p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Inv / Due Date',
      cell: (b) => (
        <div className="text-xs">
          <p>{formatDate(b.supplierInvoiceDate)}</p>
          <p className="text-[11px] text-slate-500">Due {formatDate(b.dueDate)}</p>
        </div>
      ),
    },
    {
      key: 'amounts',
      header: 'Total / Outstanding',
      className: 'text-right',
      cell: (b) => (
        <div className="text-right font-mono">
          <p className="font-semibold">{formatCurrency(b.grandTotal, currency)}</p>
          <p className="text-[11px] text-slate-500">
            Bal: {formatCurrency(b.outstandingAmount, currency)}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (b) => (
        <Badge variant={BILL_BADGE[b.status]}>
          <span className="capitalize">{b.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (b) => (
        <div className="flex items-center justify-end gap-1">
          {b.outstandingAmount > 0 && b.status !== 'cancelled' && can('purchases.record_payments') ? (
            <Button
              size="xs"
              variant="outline"
              leftIcon={<CreditCard className="h-3.5 w-3.5" />}
              onClick={() => {
                setPayTarget(b);
                setPayAmount(b.outstandingAmount);
                setPayIdempKey(`bill-pay-${b.id}-${Date.now()}`);
              }}
            >
              Pay Supplier
            </Button>
          ) : (
            <span className="text-xs text-slate-400 capitalize mr-1">
              {b.status === 'cancelled' ? 'Cancelled' : 'Settled'}
            </span>
          )}
          {b.paidAmount === 0 &&
            b.debitedAmount === 0 &&
            b.status !== 'cancelled' &&
            can('purchases.manage_bills') && (
              <Button
                size="xs"
                variant="ghost"
                title="Cancel & Reverse Purchase Bill"
                onClick={() => setCancelTarget(b)}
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
        title="Purchase Bills & Supplier Payments"
        description="Match supplier invoices strictly against posted Goods Receipt Notes (GRNs) without duplicating inventory updates."
        actions={
          can('purchases.manage_bills') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={eligiblePos.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Record Purchase Bill
            </Button>
          )
        }
      />

      <AlertBanner
        variant="info"
        title="3-Way Matching Policy"
        message="Purchase bills derive line quantities strictly from accepted GRN units and track supplier payables only; stock was already updated when the GRN posted."
      />

      {error && <AlertBanner variant="danger" title="Error loading purchase bills" message={error} />}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="w-full sm:w-64">
            <SearchInput
              placeholder="Search bill#, supplier inv#, PO#..."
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
                { value: 'recorded', label: 'Recorded' },
                { value: 'partially_paid', label: 'Partially Paid' },
                { value: 'paid', label: 'Paid' },
                { value: 'cancelled', label: 'Cancelled' },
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
            <DataTable<PurchaseBill>
              columns={columns}
              data={purchaseBills}
              keyExtractor={(b) => b.id}
              emptyState={
                <EmptyState
                  title="No purchase bills recorded"
                  description="Post a GRN against a Purchase Order to record a supplier bill."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      {/* Record Purchase Bill Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record Supplier Purchase Bill"
        description="Bills lock to accepted GRN quantities and never alter physical stock."
        size="md"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={acting}
              leftIcon={<Receipt className="h-3.5 w-3.5" />}
              onClick={() => void handleRecordBill()}
            >
              Record Bill
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Purchase Order" required>
            <Select
              value={purchaseOrderId}
              onChange={(e) => setPurchaseOrderId(e.target.value)}
              options={eligiblePos.map((po) => ({
                value: po.id,
                label: `${po.poNumber} — ${po.supplierName}`,
              }))}
            />
          </FormField>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-zinc-800">
            <p className="font-semibold">Unbilled Posted GRNs</p>
            {poGrns.map((g) => (
              <Checkbox
                key={g.id}
                label={`${g.grnNumber} (${g.totalAcceptedQuantity} accepted on ${formatDate(g.receivedDate)})`}
                checked={selectedGrnIds.includes(g.id)}
                onChange={(e) =>
                  setSelectedGrnIds((prev) =>
                    e.target.checked ? [...prev, g.id] : prev.filter((id) => id !== g.id),
                  )
                }
              />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Supplier Invoice #" required>
              <Input
                placeholder="e.g., INV/26-27/992"
                value={supplierInvoiceNumber}
                onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
              />
            </FormField>
            <FormField label="Additional Freight / Charges">
              <Input
                type="number"
                min={0}
                value={additionalCharges}
                onChange={(e) => setAdditionalCharges(Number(e.target.value))}
              />
            </FormField>
            <FormField label="Supplier Inv Date" required>
              <Input
                type="date"
                value={supplierInvoiceDate}
                onChange={(e) => setSupplierInvoiceDate(e.target.value)}
              />
            </FormField>
            <FormField label="Payment Due Date" required>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </FormField>
          </div>

          <FormField label="Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={payTarget ? `Pay Supplier — ${payTarget.billNumber}` : 'Supplier Payment'}
        description={
          payTarget
            ? `${payTarget.supplierName} • Outstanding: ${formatCurrency(payTarget.outstandingAmount, currency)}`
            : ''
        }
        size="sm"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={acting} onClick={() => void handlePaySupplier()}>
              Record Payment
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField label="Amount" required>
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
                { value: 'Bank Transfer', label: 'Bank Transfer (RTGS / NEFT)' },
                { value: 'UPI', label: 'UPI' },
                { value: 'Cheque', label: 'Cheque' },
                { value: 'Cash', label: 'Cash' },
                { value: 'Card', label: 'Card' },
                { value: 'Other', label: 'Other' },
              ]}
            />
          </FormField>
          <FormField label="Disbursement Cash / Bank Account" required>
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
          <FormField label="Reference #">
            <Input
              placeholder="UTR / Cheque #"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </FormField>
          <FormField label="Notes">
            <Textarea rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelBill}
        loading={acting}
        title="Cancel & Reverse Purchase Bill?"
        description={
          cancelTarget
            ? `Cancelling ${cancelTarget.billNumber} posts a balanced reversal journal for the recorded AP/GRN clearing entry and releases linked GRNs for re-billing.`
            : ''
        }
        confirmLabel="Reverse & Cancel Bill"
      />
    </div>
  );
};
