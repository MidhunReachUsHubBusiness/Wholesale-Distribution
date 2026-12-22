import * as React from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Plus, Send, XCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import {
  expenseVoucherSchema,
  type ExpenseVoucherFormValues,
} from '@/features/finance/schemas/accountingSchemas';
import { financeService } from '@/features/finance/services/financeService';
import {
  fetchBankAccounts,
  fetchExpenses,
  fetchLedgerAccounts,
} from '@/features/finance/slice/financeSlice';
import type { ExpenseVoucher, ExpenseVoucherStatus } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const EXP_BADGE: Record<ExpenseVoucherStatus, 'neutral' | 'info' | 'success' | 'danger'> = {
  draft: 'neutral',
  approved: 'info',
  posted: 'success',
  cancelled: 'danger',
};

export const ExpensesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { expenses, accounts, bankAccounts, loading, error } = useAppSelector((s) => s.finance);
  const suppliers = useAppSelector((s) => s.suppliers.items);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [acting, setActing] = React.useState(false);
  const [postNow, setPostNow] = React.useState(true);
  const [expIdempKey, setExpIdempKey] = React.useState('');

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchExpenses({ tenantId: activeTenantId, params: { search, status: statusFilter } }));
    void dispatch(fetchLedgerAccounts({ tenantId: activeTenantId, params: { type: 'expense' } }));
    void dispatch(fetchBankAccounts(activeTenantId));
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, search, statusFilter, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const expenseCategories = React.useMemo(
    () => accounts.filter((a) => a.accountType === 'expense' && a.allowDirectPosting && a.isActive),
    [accounts],
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<ExpenseVoucherFormValues>({
    resolver: zodResolver(expenseVoucherSchema),
    defaultValues: {
      expenseDate: '2026-12-22',
      categoryAccountId: '',
      vendorName: '',
      vendorGstin: '',
      description: '',
      supplyType: 'intra_state',
      taxableAmount: '0.00',
      gstRate: 18,
      taxEligibleForItc: true,
      settlementMode: 'paid_immediately',
      paymentAccountId: '',
      supplierId: '',
    },
  });

  const settlementMode = watch('settlementMode');
  const taxEligibleForItc = watch('taxEligibleForItc');

  const openCreate = () => {
    reset({
      expenseDate: '2026-12-22',
      categoryAccountId: expenseCategories[0]?.id ?? '',
      vendorName: '',
      vendorGstin: '',
      description: '',
      supplyType: 'intra_state',
      taxableAmount: '1000.00',
      gstRate: 18,
      taxEligibleForItc: true,
      settlementMode: 'paid_immediately',
      paymentAccountId: bankAccounts[0]?.id ?? '',
      supplierId: '',
    });
    setPostNow(can('finance.approve_expenses'));
    setExpIdempKey(`exp-ui-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
    setCreateOpen(true);
  };

  const onSubmit = async (values: ExpenseVoucherFormValues) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const created = await financeService.createExpense(activeTenantId, {
        ...values,
        postImmediately: postNow && can('finance.approve_expenses'),
        idempotencyKey: expIdempKey || undefined,
      });
      toast.success(
        `Expense ${created.voucherNumber} ${created.status === 'posted' ? 'posted to GL' : 'saved as draft'}.`,
      );
      setCreateOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not record expense');
    } finally {
      setActing(false);
    }
  };

  const handleAction = async (exp: ExpenseVoucher, action: 'approve' | 'post' | 'cancel') => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const updated = await financeService.expenseAction(activeTenantId, exp.id, action);
      toast.success(`Expense ${updated.voucherNumber} is now ${updated.status}.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Action failed');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<ExpenseVoucher>[] = [
    {
      key: 'voucher',
      header: 'Voucher #',
      cell: (e) => (
        <div>
          <p className="font-mono font-semibold">{e.voucherNumber}</p>
          <p className="text-[11px] text-slate-500">{formatDate(e.expenseDate)}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Expense Account & Vendor',
      cell: (e) => (
        <div>
          <p className="font-medium text-xs">
            {e.categoryAccountCode} — {e.categoryAccountName}
          </p>
          <p className="text-xs text-slate-500">
            {e.vendorName} • {e.description}
          </p>
        </div>
      ),
    },
    {
      key: 'tax',
      header: 'GST / ITC',
      cell: (e) => (
        <div className="font-mono text-[11px]">
          <p>{e.gstRate}% GST</p>
          <p className="text-slate-500">
            {e.taxEligibleForItc ? 'ITC Eligible' : 'Non-ITC (Expensed)'}
          </p>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      className: 'text-right',
      cell: (e) => (
        <span className="font-mono font-semibold">
          {formatCurrency(Number(e.totalAmount), currency)}
        </span>
      ),
    },
    {
      key: 'journal',
      header: 'GL Journal',
      cell: (e) =>
        e.postedJournalId ? (
          <Link
            to={`/app/finance/journals/${e.postedJournalId}`}
            className="font-mono text-xs text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {e.postedJournalNumber}
          </Link>
        ) : (
          <span className="text-xs text-slate-400">Unposted</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => (
        <Badge variant={EXP_BADGE[e.status]} dot>
          <span className="capitalize">{e.status}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (e) => (
        <div className="flex items-center justify-end gap-1">
          {e.status === 'draft' && can('finance.approve_expenses') && (
            <Button
              size="xs"
              variant="outline"
              disabled={acting}
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(e, 'approve')}
            >
              Approve
            </Button>
          )}
          {['draft', 'approved'].includes(e.status) && can('finance.manage_expenses') && (
            <Button
              size="xs"
              disabled={acting}
              leftIcon={<Send className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(e, 'post')}
            >
              Post GL
            </Button>
          )}
          {['draft', 'approved'].includes(e.status) && can('finance.manage_expenses') && (
            <Button
              size="xs"
              variant="ghost"
              disabled={acting}
              onClick={() => void handleAction(e, 'cancel')}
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
        title="Operating Expenses"
        description="Record indirect operating expenses with optional GST ITC split and post directly to Cash/Bank or Accounts Payable."
        actions={
          can('finance.manage_expenses') ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              New Expense Voucher
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading expenses" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search voucher #, vendor, or description..."
            className="sm:max-w-xs"
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="sm:w-44"
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'approved', label: 'Approved' },
              { value: 'posted', label: 'Posted' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        </CardContent>
      </Card>

      {loading && expenses.length === 0 ? (
        <TableSkeleton />
      ) : (
        <DataTable<ExpenseVoucher>
          data={expenses}
          columns={columns}
          keyExtractor={(e) => e.id}
          emptyState={
            <EmptyState
              title="No expense vouchers recorded"
              description="Record utilities, freight, or administrative bills to update your Profit & Loss."
            />
          }
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        title="New Operating Expense Voucher"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="expense-form" loading={acting}>
              {postNow && can('finance.approve_expenses') ? 'Record & Post to GL' : 'Save Draft'}
            </Button>
          </>
        }
      >
        <form id="expense-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Expense Date" error={errors.expenseDate?.message} required>
              <Input type="date" {...register('expenseDate')} />
            </FormField>
            <FormField label="Expense GL Account" error={errors.categoryAccountId?.message} required>
              <Select
                options={expenseCategories.map((a) => ({
                  value: a.id,
                  label: `${a.code} — ${a.name}`,
                }))}
                {...register('categoryAccountId')}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Vendor / Payee Name" error={errors.vendorName?.message} required>
              <Input placeholder="e.g. SafePack Logistics" {...register('vendorName')} />
            </FormField>
            <FormField label="Vendor GSTIN (Optional)" error={errors.vendorGstin?.message}>
              <Input placeholder="27AABCS1129K1Z4" className="font-mono uppercase" {...register('vendorGstin')} />
            </FormField>
          </div>

          <FormField label="Description" error={errors.description?.message} required>
            <Input placeholder="Details of expense..." {...register('description')} />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Taxable Amount" error={errors.taxableAmount?.message} required>
              <Input type="number" step="0.01" className="font-mono" {...register('taxableAmount')} />
            </FormField>
            <FormField label="GST Rate (%)">
              <Select
                options={[
                  { value: '0', label: '0% (Exempt / Nil)' },
                  { value: '5', label: '5%' },
                  { value: '12', label: '12%' },
                  { value: '18', label: '18%' },
                  { value: '28', label: '28%' },
                ]}
                {...register('gstRate')}
              />
            </FormField>
            <FormField label="Supply Type">
              <Select
                options={[
                  { value: 'intra_state', label: 'Intra-State (CGST+SGST)' },
                  { value: 'inter_state', label: 'Inter-State (IGST)' },
                ]}
                {...register('supplyType')}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Settlement Mode" required>
              <Select
                options={[
                  { value: 'paid_immediately', label: 'Paid Immediately (Cash / Bank)' },
                  { value: 'accounts_payable', label: 'Accrue to Accounts Payable (2100)' },
                ]}
                {...register('settlementMode')}
              />
            </FormField>

            {settlementMode === 'paid_immediately' ? (
              <FormField label="Payment Account">
                <Select
                  options={bankAccounts.map((b) => ({ value: b.id, label: b.accountName }))}
                  {...register('paymentAccountId')}
                />
              </FormField>
            ) : (
              <FormField label="Linked Supplier (Optional)">
                <Select
                  options={[
                    { value: '', label: 'Unlinked Vendor Payee' },
                    ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                  {...register('supplierId')}
                />
              </FormField>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Switch
              checked={taxEligibleForItc}
              onChange={(v) => setValue('taxEligibleForItc', v)}
              label="Eligible for GST Input Tax Credit (ITC)"
            />
            {can('finance.approve_expenses') && (
              <Switch
                checked={postNow}
                onChange={setPostNow}
                label="Approve & post immediately"
              />
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
};
