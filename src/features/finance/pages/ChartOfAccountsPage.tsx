import * as React from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { BookOpen, Edit3, Lock, Plus, Power } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import {
  ledgerAccountSchema,
  type LedgerAccountFormValues,
} from '@/features/finance/schemas/accountingSchemas';
import { financeService } from '@/features/finance/services/financeService';
import { fetchLedgerAccounts } from '@/features/finance/slice/financeSlice';
import type {
  AccountSubType,
  AccountType,
  LedgerAccountBalanceView,
} from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';

const SUBTYPES_BY_TYPE: Record<AccountType, Array<{ value: AccountSubType; label: string }>> = {
  asset: [
    { value: 'cash_and_bank', label: 'Cash & Bank' },
    { value: 'accounts_receivable', label: 'Accounts Receivable' },
    { value: 'inventory_asset', label: 'Inventory Asset' },
    { value: 'input_tax_credit', label: 'Input Tax Credit' },
    { value: 'other_current_asset', label: 'Other Current Asset' },
    { value: 'fixed_asset', label: 'Fixed Asset' },
  ],
  liability: [
    { value: 'accounts_payable', label: 'Accounts Payable' },
    { value: 'grn_clearing', label: 'GRN Clearing' },
    { value: 'output_tax_payable', label: 'Output Tax Payable' },
    { value: 'other_current_liability', label: 'Other Current Liability' },
  ],
  equity: [
    { value: 'owner_equity', label: "Owner's Equity" },
    { value: 'retained_earnings', label: 'Retained Earnings' },
    { value: 'opening_balance_equity', label: 'Opening Balance Equity' },
  ],
  revenue: [
    { value: 'sales_revenue', label: 'Sales Revenue' },
    { value: 'sales_returns_contra', label: 'Sales Returns (Contra)' },
    { value: 'other_income', label: 'Other Income' },
  ],
  expense: [
    { value: 'cogs', label: 'Cost of Goods Sold' },
    { value: 'inventory_adjustment', label: 'Inventory Adjustment' },
    { value: 'operating_expense', label: 'Operating Expense' },
    { value: 'rounding_adjustment', label: 'Rounding Adjustment' },
  ],
};

const TYPE_BADGE: Record<AccountType, 'info' | 'warning' | 'accent' | 'success' | 'neutral'> = {
  asset: 'info',
  liability: 'warning',
  equity: 'accent',
  revenue: 'success',
  expense: 'neutral',
};

export const ChartOfAccountsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const canManage = can('finance.manage_accounts');
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { accounts, loading, error } = useAppSelector((s) => s.finance);
  const [search, setSearch] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('all');

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LedgerAccountBalanceView | null>(null);
  const [toggleTarget, setToggleTarget] = React.useState<LedgerAccountBalanceView | null>(null);
  const [acting, setActing] = React.useState(false);

  const loadAccounts = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchLedgerAccounts({
        tenantId: activeTenantId,
        params: { type: typeFilter, search },
      }),
    );
  }, [activeTenantId, typeFilter, search, dispatch]);

  React.useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<LedgerAccountFormValues>({
    resolver: zodResolver(ledgerAccountSchema),
    defaultValues: {
      code: '',
      name: '',
      description: '',
      accountType: 'expense',
      subType: 'operating_expense',
      allowDirectPosting: true,
    },
  });

  const selectedType = watch('accountType');
  const allowDirect = watch('allowDirectPosting');

  const openCreate = () => {
    setEditing(null);
    reset({
      code: '',
      name: '',
      description: '',
      accountType: 'expense',
      subType: 'operating_expense',
      allowDirectPosting: true,
    });
    setModalOpen(true);
  };

  const openEdit = (acc: LedgerAccountBalanceView) => {
    setEditing(acc);
    reset({
      code: acc.code,
      name: acc.name,
      description: acc.description ?? '',
      accountType: acc.accountType,
      subType: acc.subType,
      allowDirectPosting: acc.allowDirectPosting,
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: LedgerAccountFormValues) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      if (editing) {
        await financeService.updateAccount(activeTenantId, editing.id, {
          name: values.name,
          description: values.description,
          allowDirectPosting: editing.isSystemControl ? false : values.allowDirectPosting,
        });
        toast.success(`Updated account ${editing.code}`);
      } else {
        await financeService.createAccount(activeTenantId, values);
        toast.success(`Created account ${values.code.toUpperCase()}`);
      }
      setModalOpen(false);
      loadAccounts();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to save account');
    } finally {
      setActing(false);
    }
  };

  const handleToggleActive = async () => {
    if (!activeTenantId || !toggleTarget) return;
    setActing(true);
    try {
      await financeService.updateAccount(activeTenantId, toggleTarget.id, {
        isActive: !toggleTarget.isActive,
      });
      toast.success(
        `${toggleTarget.code} ${toggleTarget.isActive ? 'deactivated' : 'activated'}.`,
      );
      setToggleTarget(null);
      loadAccounts();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update account status');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<LedgerAccountBalanceView>[] = [
    {
      key: 'code',
      header: 'Code',
      cell: (a) => <span className="font-mono font-semibold">{a.code}</span>,
    },
    {
      key: 'name',
      header: 'Account',
      cell: (a) => (
        <div>
          <div className="flex items-center gap-2">
            <Link
              to={`/app/finance/ledger?accountId=${a.id}`}
              className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {a.name}
            </Link>
            {a.isSystemControl && (
              <Badge variant="neutral">
                <Lock className="h-3 w-3" />
                System Control
              </Badge>
            )}
          </div>
          {a.description && <p className="text-[11px] text-slate-500">{a.description}</p>}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      cell: (a) => (
        <div className="space-y-0.5">
          <Badge variant={TYPE_BADGE[a.accountType]}>
            <span className="capitalize">{a.accountType}</span>
          </Badge>
          <p className="text-[11px] capitalize text-slate-500">{a.subType.replace(/_/g, ' ')}</p>
        </div>
      ),
    },
    {
      key: 'normal',
      header: 'Normal',
      cell: (a) => <span className="text-xs uppercase text-slate-500">{a.normalBalance}</span>,
    },
    {
      key: 'balance',
      header: 'Derived Balance',
      className: 'text-right',
      cell: (a) => (
        <div className="text-right font-mono">
          <p className="font-semibold">{formatCurrency(Number(a.netBalance), currency)}</p>
          <p className="text-[11px] text-slate-500">{a.journalLineCount} GL lines</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (a) => (
        <Badge variant={a.isActive ? 'success' : 'neutral'} dot>
          {a.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (a) => (
        <div className="flex items-center justify-end gap-1">
          <Link to={`/app/finance/ledger?accountId=${a.id}`}>
            <Button size="xs" variant="ghost" title="View General Ledger">
              <BookOpen className="h-3.5 w-3.5" />
            </Button>
          </Link>
          {canManage && (
            <>
              <Button size="xs" variant="ghost" title="Edit Account" onClick={() => openEdit(a)}>
                <Edit3 className="h-3.5 w-3.5" />
              </Button>
              {!a.isSystemControl && (
                <Button
                  size="xs"
                  variant="ghost"
                  title={a.isActive ? 'Deactivate Account' : 'Activate Account'}
                  onClick={() => setToggleTarget(a)}
                >
                  <Power className="h-3.5 w-3.5" />
                </Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chart of Accounts"
        description="Tenant-scoped general ledger accounts. All balances are computed live from posted journal entries."
        actions={
          canManage ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              New Account
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading accounts" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by code, name, or subtype..."
            className="sm:max-w-xs"
          />
          <Select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="sm:w-48"
            options={[
              { value: 'all', label: 'All Account Types' },
              { value: 'asset', label: 'Assets' },
              { value: 'liability', label: 'Liabilities' },
              { value: 'equity', label: 'Equity' },
              { value: 'revenue', label: 'Revenue' },
              { value: 'expense', label: 'Expenses & COGS' },
            ]}
          />
        </CardContent>
      </Card>

      {loading && accounts.length === 0 ? (
        <TableSkeleton />
      ) : (
        <DataTable<LedgerAccountBalanceView>
          data={accounts}
          columns={columns}
          keyExtractor={(a) => a.id}
          emptyState={
            <EmptyState
              title="No ledger accounts matched"
              description="Adjust filters or create a custom general ledger account."
            />
          }
        />
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Account ${editing.code}` : 'Create Ledger Account'}
        description="Custom accounts inherit double-entry normal balance rules from their account type."
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="coa-account-form" loading={acting}>
              {editing ? 'Save Changes' : 'Create Account'}
            </Button>
          </>
        }
      >
        <form id="coa-account-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Account Code" error={errors.code?.message} required>
              <Input
                disabled={Boolean(editing)}
                placeholder="e.g. 5810"
                className="font-mono uppercase"
                error={Boolean(errors.code)}
                {...register('code')}
              />
            </FormField>
            <FormField label="Account Type" error={errors.accountType?.message} required>
              <Select
                disabled={Boolean(editing)}
                options={[
                  { value: 'asset', label: 'Asset' },
                  { value: 'liability', label: 'Liability' },
                  { value: 'equity', label: 'Equity' },
                  { value: 'revenue', label: 'Revenue' },
                  { value: 'expense', label: 'Expense / COGS' },
                ]}
                {...register('accountType', {
                  onChange: (e) => {
                    const nextType = e.target.value as AccountType;
                    setValue('subType', SUBTYPES_BY_TYPE[nextType][0]!.value);
                  },
                })}
              />
            </FormField>
          </div>

          <FormField label="Account Name" error={errors.name?.message} required>
            <Input
              placeholder="e.g. Delivery Fuel & Fleet Maintenance"
              error={Boolean(errors.name)}
              {...register('name')}
            />
          </FormField>

          <FormField label="Account Sub-Type" error={errors.subType?.message} required>
            <Select
              disabled={Boolean(editing)}
              options={SUBTYPES_BY_TYPE[selectedType]}
              {...register('subType')}
            />
          </FormField>

          <FormField label="Description" error={errors.description?.message}>
            <Textarea
              placeholder="Optional usage policy or audit notes..."
              {...register('description')}
            />
          </FormField>

          <Switch
            checked={editing?.isSystemControl ? false : allowDirect}
            disabled={Boolean(editing?.isSystemControl)}
            onChange={(val) => setValue('allowDirectPosting', val)}
            label="Allow Direct Manual Journals"
            description="Disable for control accounts that must only receive automated subledger entries."
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleActive}
        loading={acting}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
        title={toggleTarget?.isActive ? 'Deactivate Ledger Account?' : 'Activate Ledger Account?'}
        description={
          toggleTarget?.isActive
            ? `Deactivating ${toggleTarget.code} ${toggleTarget.name} prevents future postings. Accounts with non-zero balances cannot be deactivated.`
            : `Re-enable ${toggleTarget?.code} ${toggleTarget?.name} for postings.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
};
