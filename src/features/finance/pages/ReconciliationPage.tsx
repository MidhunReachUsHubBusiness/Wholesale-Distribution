import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Link2, Plus, Slash, Unlink } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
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
import { DataTable, type TableColumn } from '@/components/ui/Table';
import {
  bankStatementLineSchema,
  type BankStatementLineFormValues,
} from '@/features/finance/schemas/accountingSchemas';
import { financeService } from '@/features/finance/services/financeService';
import { fetchBankAccounts } from '@/features/finance/slice/financeSlice';
import type { BankStatementLine, JournalEntry } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

export const ReconciliationPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const canReconcile = can('finance.reconcile');
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const bankAccounts = useAppSelector((s) => s.finance.bankAccounts);
  const [selectedBankId, setSelectedBankId] = React.useState('all');
  const [lines, setLines] = React.useState<BankStatementLine[]>([]);
  const [candidates, setCandidates] = React.useState<JournalEntry[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [addOpen, setAddOpen] = React.useState(false);
  const [matchTarget, setMatchTarget] = React.useState<BankStatementLine | null>(null);
  const [selectedJournalId, setSelectedJournalId] = React.useState('');
  const [acting, setActing] = React.useState(false);

  const loadData = React.useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setError(null);
    try {
      void dispatch(fetchBankAccounts(activeTenantId));
      const res = await financeService.getReconciliationLines(activeTenantId, selectedBankId);
      setLines(res.lines);
      setCandidates(res.candidateJournals);
    } catch (err) {
      setError((err as ApiError).message || 'Failed to load reconciliation data');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, selectedBankId, dispatch]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<BankStatementLineFormValues>({
    resolver: zodResolver(bankStatementLineSchema),
    defaultValues: {
      bankAccountId: '',
      statementDate: '2026-12-22',
      description: '',
      reference: '',
      direction: 'deposit',
      amount: '0.00',
    },
  });

  const openAdd = () => {
    reset({
      bankAccountId: bankAccounts[0]?.id ?? '',
      statementDate: '2026-12-22',
      description: '',
      reference: '',
      direction: 'deposit',
      amount: '0.00',
    });
    setAddOpen(true);
  };

  const onAddStatement = async (values: BankStatementLineFormValues) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      await financeService.addStatementLine(activeTenantId, values);
      toast.success('Bank statement line recorded.');
      setAddOpen(false);
      await loadData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to add statement line');
    } finally {
      setActing(false);
    }
  };

  const handleMatch = async () => {
    if (!activeTenantId || !matchTarget || !selectedJournalId) return;
    setActing(true);
    try {
      await financeService.reconciliationAction(activeTenantId, matchTarget.id, 'match', {
        journalId: selectedJournalId,
      });
      toast.success('Statement line matched to posted journal.');
      setMatchTarget(null);
      await loadData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Reconciliation match failed');
    } finally {
      setActing(false);
    }
  };

  const handleUnmatch = async (line: BankStatementLine) => {
    if (!activeTenantId) return;
    try {
      await financeService.reconciliationAction(activeTenantId, line.id, 'unmatch');
      toast.success('Statement line unmatched.');
      await loadData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to unmatch');
    }
  };

  const handleExclude = async (line: BankStatementLine) => {
    if (!activeTenantId) return;
    try {
      await financeService.reconciliationAction(activeTenantId, line.id, 'exclude');
      toast.success('Statement line marked as excluded.');
      await loadData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to exclude line');
    }
  };

  const eligibleCandidates = React.useMemo(() => {
    if (!matchTarget) return candidates;
    const bank = bankAccounts.find((b) => b.id === matchTarget.bankAccountId);
    return candidates.filter((j) =>
      j.lines.some(
        (l) =>
          (!bank || l.accountId === bank.glAccountId) &&
          (matchTarget.direction === 'deposit' ? l.debitMinor > 0 : l.creditMinor > 0),
      ),
    );
  }, [matchTarget, candidates, bankAccounts]);

  const columns: TableColumn<BankStatementLine>[] = [
    { key: 'date', header: 'Stmt Date', cell: (l) => formatDate(l.statementDate) },
    {
      key: 'desc',
      header: 'Description & Reference',
      cell: (l) => (
        <div>
          <p className="font-medium text-xs">{l.description}</p>
          <p className="font-mono text-[11px] text-slate-500">{l.reference}</p>
        </div>
      ),
    },
    {
      key: 'dir',
      header: 'Type',
      cell: (l) => (
        <Badge variant={l.direction === 'deposit' ? 'success' : 'warning'}>
          <span className="capitalize">{l.direction}</span>
        </Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      className: 'text-right',
      cell: (l) => (
        <span className="font-mono font-semibold">
          {formatCurrency(Number(l.amount), currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (l) => (
        <div>
          <Badge
            variant={
              l.status === 'matched' ? 'success' : l.status === 'excluded' ? 'neutral' : 'warning'
            }
            dot
          >
            <span className="capitalize">{l.status}</span>
          </Badge>
          {l.matchedJournalNumber && (
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
              {l.matchedJournalNumber}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (l) =>
        canReconcile ? (
          l.status === 'unmatched' ? (
            <div className="inline-flex items-center gap-1">
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Link2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  const bank = bankAccounts.find((b) => b.id === l.bankAccountId);
                  const firstMatch = candidates.find((j) =>
                    j.lines.some(
                      (jl) =>
                        (!bank || jl.accountId === bank.glAccountId) &&
                        (l.direction === 'deposit'
                          ? jl.debitMinor === l.amountMinor
                          : jl.creditMinor === l.amountMinor),
                    ),
                  );
                  setMatchTarget(l);
                  setSelectedJournalId(firstMatch?.id ?? candidates[0]?.id ?? '');
                }}
              >
                Match GL
              </Button>
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<Slash className="h-3.5 w-3.5" />}
                onClick={() => void handleExclude(l)}
              >
                Exclude
              </Button>
            </div>
          ) : l.status === 'matched' ? (
            <Button
              size="xs"
              variant="ghost"
              leftIcon={<Unlink className="h-3.5 w-3.5" />}
              onClick={() => void handleUnmatch(l)}
            >
              Unmatch
            </Button>
          ) : null
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Reconciliation"
        description="Match bank statement deposits and withdrawals against posted GL cash/bank journals with exact paisa validation."
        actions={
          canReconcile ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openAdd}>
              Add Statement Line
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Reconciliation Error" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Select
            value={selectedBankId}
            onChange={(e) => setSelectedBankId(e.target.value)}
            className="sm:max-w-xs"
            options={[
              { value: 'all', label: 'All Cash & Bank Accounts' },
              ...bankAccounts.map((b) => ({
                value: b.id,
                label: `${b.accountName} (${formatCurrency(Number(b.bookBalance), currency)})`,
              })),
            ]}
          />
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <span>
              {lines.filter((l) => l.status === 'matched').length} matched •{' '}
              {lines.filter((l) => l.status === 'unmatched').length} unmatched
            </span>
          </div>
        </CardContent>
      </Card>

      {loading && lines.length === 0 ? (
        <TableSkeleton />
      ) : (
        <DataTable<BankStatementLine>
          data={lines}
          columns={columns}
          keyExtractor={(l) => l.id}
          emptyState={
            <EmptyState
              title="No bank statement lines"
              description="Record a statement entry to begin matching cleared cash/bank transactions."
            />
          }
        />
      )}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Record Bank Statement Line"
        footer={
          <>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="stmt-line-form" loading={acting}>
              Save Line
            </Button>
          </>
        }
      >
        <form id="stmt-line-form" onSubmit={handleSubmit(onAddStatement)} className="space-y-4">
          <FormField label="Bank / Cash Account" error={errors.bankAccountId?.message} required>
            <Select
              options={bankAccounts.map((b) => ({ value: b.id, label: b.accountName }))}
              {...register('bankAccountId')}
            />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Statement Date" error={errors.statementDate?.message} required>
              <Input type="date" {...register('statementDate')} />
            </FormField>
            <FormField label="Direction" required>
              <Select
                options={[
                  { value: 'deposit', label: 'Deposit (Credit in Bank)' },
                  { value: 'withdrawal', label: 'Withdrawal (Debit in Bank)' },
                ]}
                {...register('direction')}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Reference" error={errors.reference?.message} required>
              <Input placeholder="NEFT / UTR / Cheque #" className="font-mono" {...register('reference')} />
            </FormField>
            <FormField label="Amount" error={errors.amount?.message} required>
              <Input type="number" step="0.01" className="font-mono" {...register('amount')} />
            </FormField>
          </div>
          <FormField label="Bank Narration" error={errors.description?.message} required>
            <Input placeholder="Narration printed on bank statement" {...register('description')} />
          </FormField>
        </form>
      </Modal>

      <Modal
        open={Boolean(matchTarget)}
        onClose={() => setMatchTarget(null)}
        title="Match Statement Line to GL Journal"
        description={
          matchTarget
            ? `${matchTarget.reference} • ${matchTarget.direction.toUpperCase()} ${formatCurrency(Number(matchTarget.amount), currency)}`
            : ''
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setMatchTarget(null)}>
              Cancel
            </Button>
            <Button
              loading={acting}
              disabled={!selectedJournalId || eligibleCandidates.length === 0}
              onClick={() => void handleMatch()}
            >
              Confirm Match
            </Button>
          </>
        }
      >
        {eligibleCandidates.length === 0 ? (
          <AlertBanner
            variant="warning"
            title="No unmatched GL candidates"
            message="All posted cash/bank journals matching this bank account and transaction direction are already reconciled."
          />
        ) : (
          <FormField label="Select Unmatched Posted Cash/Bank Journal Entry" required>
            <Select
              value={selectedJournalId}
              onChange={(e) => setSelectedJournalId(e.target.value)}
              options={eligibleCandidates.map((j) => ({
                value: j.id,
                label: `${j.journalNumber} (${formatDate(j.entryDate)}) — ${j.memo} — ${formatCurrency(Number(j.totalDebit), currency)}`,
              }))}
            />
          </FormField>
        )}
      </Modal>
    </div>
  );
};
