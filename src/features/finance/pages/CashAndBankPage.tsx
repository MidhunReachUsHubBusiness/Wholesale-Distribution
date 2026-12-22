import * as React from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { Landmark, Plus, Star } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import {
  cashBankAccountSchema,
  type CashBankAccountFormValues,
} from '@/features/finance/schemas/accountingSchemas';
import { financeService } from '@/features/finance/services/financeService';
import { fetchBankAccounts, fetchLedgerAccounts } from '@/features/finance/slice/financeSlice';
import type { CashBankAccount } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';

export const CashAndBankPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const canManage = can('finance.manage_bank_accounts');
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { bankAccounts, accounts, loading, error } = useAppSelector((s) => s.finance);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchBankAccounts(activeTenantId));
    void dispatch(fetchLedgerAccounts({ tenantId: activeTenantId, params: { type: 'asset' } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const cashGlAccounts = React.useMemo(
    () => accounts.filter((a) => a.subType === 'cash_and_bank' && a.isActive),
    [accounts],
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CashBankAccountFormValues>({
    resolver: zodResolver(cashBankAccountSchema),
    defaultValues: {
      accountName: '',
      accountKind: 'bank',
      bankName: '',
      accountNumberMasked: '',
      ifscCode: '',
      glAccountId: '',
      isDefault: false,
    },
  });

  const kind = watch('accountKind');
  const isDefault = Boolean(watch('isDefault'));

  const openModal = () => {
    reset({
      accountName: '',
      accountKind: 'bank',
      bankName: '',
      accountNumberMasked: '',
      ifscCode: '',
      glAccountId: cashGlAccounts[0]?.id ?? '',
      isDefault: false,
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: CashBankAccountFormValues) => {
    if (!activeTenantId) return;
    setSaving(true);
    try {
      await financeService.createBankAccount(activeTenantId, values);
      toast.success(`Added ${values.accountName}`);
      setModalOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create bank account');
    } finally {
      setSaving(false);
    }
  };

  const setDefaultAccount = async (acc: CashBankAccount) => {
    if (!activeTenantId) return;
    try {
      await financeService.updateBankAccount(activeTenantId, acc.id, { isDefault: true });
      toast.success(`${acc.accountName} set as default ${acc.accountKind} account.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update default account');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cash & Bank Accounts"
        description="Cash drawers and bank accounts linked 1:1 to GL cash/bank asset accounts. Book balances derive from posted journals."
        actions={
          <div className="flex items-center gap-2">
            {can('finance.reconcile') && (
              <Link to="/app/finance/reconciliation">
                <Button variant="outline" size="sm">
                  Bank Reconciliation
                </Button>
              </Link>
            )}
            {canManage && (
              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openModal}>
                Add Account
              </Button>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading bank accounts" message={error} />}

      {loading && bankAccounts.length === 0 ? (
        <TableSkeleton />
      ) : bankAccounts.length === 0 ? (
        <EmptyState
          title="No cash or bank accounts configured"
          description="Add a bank or petty cash account linked to your Chart of Accounts."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {bankAccounts.map((acc) => (
            <Card key={acc.id}>
              <CardHeader className="flex-row items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <CardTitle>{acc.accountName}</CardTitle>
                    {acc.isDefault && <Badge variant="accent">Default</Badge>}
                  </div>
                  <CardDescription className="mt-1">
                    {acc.accountKind === 'bank'
                      ? `${acc.bankName || 'Bank'} • ${acc.accountNumberMasked || '—'} ${acc.ifscCode ? `• ${acc.ifscCode}` : ''}`
                      : 'Cash Drawer / Petty Cash'}
                  </CardDescription>
                </div>
                <Badge variant={acc.status === 'active' ? 'success' : 'neutral'} dot>
                  {acc.status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-500">
                    GL Book Balance ({acc.glAccountCode} {acc.glAccountName})
                  </span>
                  <span className="font-mono text-xl font-bold text-slate-900 dark:text-zinc-100">
                    {formatCurrency(Number(acc.bookBalance), currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-zinc-800">
                  <span className="text-slate-500">
                    {acc.unreconciledStatementCount} unmatched statement line(s)
                  </span>
                  <div className="flex items-center gap-2">
                    {canManage && !acc.isDefault && (
                      <Button
                        size="xs"
                        variant="ghost"
                        leftIcon={<Star className="h-3.5 w-3.5" />}
                        onClick={() => void setDefaultAccount(acc)}
                      >
                        Set Default
                      </Button>
                    )}
                    <Link to={`/app/finance/ledger?accountId=${acc.glAccountId}`}>
                      <Button size="xs" variant="outline">
                        View GL
                      </Button>
                    </Link>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Cash or Bank Account"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="cash-bank-form" loading={saving}>
              Save Account
            </Button>
          </>
        }
      >
        <form id="cash-bank-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Account Kind" required>
              <Select
                options={[
                  { value: 'bank', label: 'Bank Account' },
                  { value: 'cash', label: 'Cash Drawer' },
                ]}
                {...register('accountKind')}
              />
            </FormField>
            <FormField label="Linked GL Asset Account" error={errors.glAccountId?.message} required>
              <Select
                options={cashGlAccounts.map((a) => ({
                  value: a.id,
                  label: `${a.code} — ${a.name}`,
                }))}
                {...register('glAccountId')}
              />
            </FormField>
          </div>

          <FormField label="Account Label" error={errors.accountName?.message} required>
            <Input placeholder="e.g. Axis Bank Collections A/c" {...register('accountName')} />
          </FormField>

          {kind === 'bank' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Bank Name">
                <Input placeholder="Axis Bank" {...register('bankName')} />
              </FormField>
              <FormField label="Masked Account #">
                <Input placeholder="XXXX-9910" className="font-mono" {...register('accountNumberMasked')} />
              </FormField>
              <FormField label="IFSC Code">
                <Input placeholder="UTIB0000100" className="font-mono uppercase" {...register('ifscCode')} />
              </FormField>
            </div>
          )}

          <Switch
            checked={isDefault}
            onChange={(val) => setValue('isDefault', val)}
            label={`Set as default ${kind} account`}
          />
        </form>
      </Modal>
    </div>
  );
};
