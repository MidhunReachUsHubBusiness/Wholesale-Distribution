import * as React from 'react';
import { Link } from 'react-router-dom';
import { Eye, Plus, Trash2 } from 'lucide-react';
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
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { financeService } from '@/features/finance/services/financeService';
import {
  fetchFiscalPeriods,
  fetchJournals,
  fetchLedgerAccounts,
} from '@/features/finance/slice/financeSlice';
import type { JournalEntry } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';
import { minorToDecimalString, toMinorUnits, validateDoubleEntryLines } from '@/utils/money';

interface ComposerLine {
  key: string;
  accountId: string;
  debitAmount: string;
  creditAmount: string;
  description: string;
}

const STATUS_BADGE: Record<JournalEntry['status'], 'neutral' | 'success' | 'warning'> = {
  draft: 'neutral',
  posted: 'success',
  reversed: 'warning',
};

export const JournalEntriesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const {
    journals,
    journalsTotal,
    journalsPage,
    journalsTotalPages,
    accounts,
    periods,
    loading,
    error,
  } = useAppSelector((s) => s.finance);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [periodFilter, setPeriodFilter] = React.useState('all');
  const [sourceFilter, setSourceFilter] = React.useState('all');
  const [page, setPage] = React.useState(1);

  // Manual Journal Composer Modal
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [entryDate, setEntryDate] = React.useState('2026-12-22');
  const [reference, setReference] = React.useState('');
  const [memo, setMemo] = React.useState('');
  const [postImmediately, setPostImmediately] = React.useState(true);
  const [allowOverride, setAllowOverride] = React.useState(false);
  const [composeIdempKey, setComposeIdempKey] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [lines, setLines] = React.useState<ComposerLine[]>([
    { key: '1', accountId: '', debitAmount: '0.00', creditAmount: '0.00', description: '' },
    { key: '2', accountId: '', debitAmount: '0.00', creditAmount: '0.00', description: '' },
  ]);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchJournals({
        tenantId: activeTenantId,
        params: {
          search,
          status: statusFilter,
          periodId: periodFilter,
          sourceEventType: sourceFilter,
          page,
          pageSize: 12,
        },
      }),
    );
    void dispatch(fetchLedgerAccounts({ tenantId: activeTenantId, params: { activeOnly: true } }));
    void dispatch(fetchFiscalPeriods(activeTenantId));
  }, [activeTenantId, search, statusFilter, periodFilter, sourceFilter, page, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const directPostingAccounts = React.useMemo(
    () => accounts.filter((a) => a.isActive && a.allowDirectPosting),
    [accounts],
  );

  const balanceCheck = React.useMemo(() => {
    return validateDoubleEntryLines(
      lines.map((l) => ({
        debitMinor: toMinorUnits(l.debitAmount),
        creditMinor: toMinorUnits(l.creditAmount),
      })),
    );
  }, [lines]);

  const openComposer = () => {
    setEntryDate('2026-12-22');
    setReference('');
    setMemo('');
    setPostImmediately(can('finance.post_journal'));
    setAllowOverride(false);
    setComposeIdempKey(`je-ui-${Date.now()}-${Math.floor(Math.random() * 10000)}`);
    setLines([
      {
        key: '1',
        accountId: directPostingAccounts[0]?.id ?? '',
        debitAmount: '0.00',
        creditAmount: '0.00',
        description: '',
      },
      {
        key: '2',
        accountId: directPostingAccounts[1]?.id ?? '',
        debitAmount: '0.00',
        creditAmount: '0.00',
        description: '',
      },
    ]);
    setComposeOpen(true);
  };

  const addComposerLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: String(Date.now() + Math.random()),
        accountId: directPostingAccounts[0]?.id ?? '',
        debitAmount: '0.00',
        creditAmount: '0.00',
        description: '',
      },
    ]);
  };

  const updateLine = (key: string, patch: Partial<ComposerLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    if (lines.length <= 2) return;
    setLines((prev) => prev.filter((l) => l.key !== key));
  };

  const handleSaveJournal = async () => {
    if (!activeTenantId) return;
    if (!memo.trim()) {
      toast.error('Journal narration / memo is required.');
      return;
    }
    if (!balanceCheck.balanced) {
      toast.error('Debits must equal credits and exceed zero before saving.');
      return;
    }
    setSaving(true);
    try {
      const created = await financeService.createJournal(activeTenantId, {
        entryDate,
        reference: reference.trim() || undefined,
        memo: memo.trim(),
        postImmediately: postImmediately && can('finance.post_journal'),
        allowSoftClosedOverride: allowOverride && can('finance.manage_periods'),
        idempotencyKey: composeIdempKey || undefined,
        lines: lines.map((l) => ({
          accountId: l.accountId,
          debitAmount: minorToDecimalString(toMinorUnits(l.debitAmount)),
          creditAmount: minorToDecimalString(toMinorUnits(l.creditAmount)),
          description: l.description.trim() || undefined,
        })),
      });
      toast.success(
        `Journal ${created.journalNumber} ${created.status === 'posted' ? 'posted to GL' : 'saved as draft'}.`,
      );
      setComposeOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create journal entry');
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<JournalEntry>[] = [
    {
      key: 'number',
      header: 'Journal #',
      cell: (j) => (
        <div>
          <Link
            to={`/app/finance/journals/${j.id}`}
            className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {j.journalNumber}
          </Link>
          <p className="text-[11px] text-slate-500">{j.periodName}</p>
        </div>
      ),
    },
    { key: 'date', header: 'Entry Date', cell: (j) => formatDate(j.entryDate) },
    {
      key: 'source',
      header: 'Source Event',
      cell: (j) => (
        <div>
          <p className="text-xs font-medium capitalize">{j.sourceEventType.replace(/_/g, ' ')}</p>
          {j.sourceDocumentNumber && (
            <p className="font-mono text-[11px] text-slate-500">{j.sourceDocumentNumber}</p>
          )}
        </div>
      ),
    },
    {
      key: 'memo',
      header: 'Narration',
      cell: (j) => (
        <div className="max-w-xs">
          <p className="truncate text-sm">{j.memo}</p>
          <p className="text-[11px] text-slate-500">{j.lines.length} lines</p>
        </div>
      ),
    },
    {
      key: 'debit',
      header: 'Total Debit',
      className: 'text-right',
      cell: (j) => (
        <span className="font-mono font-medium">
          {formatCurrency(Number(j.totalDebit), currency)}
        </span>
      ),
    },
    {
      key: 'credit',
      header: 'Total Credit',
      className: 'text-right',
      cell: (j) => (
        <span className="font-mono font-medium">
          {formatCurrency(Number(j.totalCredit), currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (j) => (
        <div className="space-y-0.5">
          <Badge variant={STATUS_BADGE[j.status]} dot>
            <span className="capitalize">{j.status}</span>
          </Badge>
          {j.reversedByJournalNumber && (
            <p className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
              Rev: {j.reversedByJournalNumber}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (j) => (
        <Link to={`/app/finance/journals/${j.id}`}>
          <Button size="xs" variant="outline" leftIcon={<Eye className="h-3.5 w-3.5" />}>
            Inspect
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Journal Entries"
        description="Immutable double-entry journals. Posted entries cannot be edited or deleted; use linked reversals."
        actions={
          can('finance.create_journal') ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openComposer}>
              New Manual Journal
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading journals" message={error} />}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder="Search journal #, doc #, account..."
          />
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'posted', label: 'Posted' },
              { value: 'draft', label: 'Draft' },
              { value: 'reversed', label: 'Reversed' },
            ]}
          />
          <Select
            value={periodFilter}
            onChange={(e) => {
              setPeriodFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Fiscal Periods' },
              ...periods.map((p) => ({ value: p.id, label: `${p.name} (${p.status})` })),
            ]}
          />
          <Select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Source Events' },
              { value: 'manual', label: 'Manual Journal' },
              { value: 'opening_balance', label: 'Opening Balance' },
              { value: 'sales_invoice', label: 'Sales Invoice' },
              { value: 'customer_payment', label: 'Customer Payment' },
              { value: 'dispatch_cogs', label: 'Dispatch COGS' },
              { value: 'grn_receipt', label: 'GRN Receipt' },
              { value: 'purchase_bill', label: 'Purchase Bill' },
              { value: 'supplier_payment', label: 'Supplier Payment' },
              { value: 'expense_voucher', label: 'Expense Voucher' },
              { value: 'credit_note', label: 'Credit Note' },
              { value: 'debit_note', label: 'Debit Note' },
              { value: 'journal_reversal', label: 'Journal Reversal' },
            ]}
          />
        </CardContent>
      </Card>

      {loading && journals.length === 0 ? (
        <TableSkeleton />
      ) : (
        <>
          <DataTable<JournalEntry>
            data={journals}
            columns={columns}
            keyExtractor={(j) => j.id}
            emptyState={
              <EmptyState
                title="No journal entries found"
                description="Try clearing filters or create a manual journal entry."
              />
            }
          />
          <Pagination
            page={journalsPage}
            totalPages={journalsTotalPages}
            totalItems={journalsTotal}
            pageSize={12}
            onPageChange={setPage}
          />
        </>
      )}

      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        size="xl"
        title="New Manual Journal Entry"
        description="System control accounts (AR, AP, Inventory, Tax) are locked to subledger workflows to preserve ledger integrity."
        footer={
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 text-xs font-mono">
              <span>Dr: {formatCurrency(Number(minorToDecimalString(balanceCheck.totalDebitMinor)), currency)}</span>
              <span>Cr: {formatCurrency(Number(minorToDecimalString(balanceCheck.totalCreditMinor)), currency)}</span>
              <Badge variant={balanceCheck.balanced ? 'success' : 'danger'}>
                {balanceCheck.balanced
                  ? 'Balanced'
                  : `Diff: ${minorToDecimalString(balanceCheck.varianceMinor)}`}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setComposeOpen(false)}>
                Cancel
              </Button>
              <Button
                loading={saving}
                disabled={!balanceCheck.balanced}
                onClick={() => void handleSaveJournal()}
              >
                {postImmediately && can('finance.post_journal') ? 'Post Journal' : 'Save Draft'}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label="Entry Date" required>
              <Input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </FormField>
            <FormField label="Reference #">
              <Input
                placeholder="e.g. ADJ-DEC-01"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </FormField>
            <FormField label="Narration / Memo" required>
              <Input
                placeholder="Reason for adjustment..."
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
              />
            </FormField>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-zinc-800">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950/50">
                  <th className="px-3 py-2 text-left font-semibold">GL Account</th>
                  <th className="px-3 py-2 text-left font-semibold">Line Description</th>
                  <th className="px-3 py-2 text-right font-semibold w-32">Debit</th>
                  <th className="px-3 py-2 text-right font-semibold w-32">Credit</th>
                  <th className="px-2 py-2 w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {lines.map((line) => (
                  <tr key={line.key}>
                    <td className="p-2 min-w-[210px]">
                      <Select
                        value={line.accountId}
                        onChange={(e) => updateLine(line.key, { accountId: e.target.value })}
                        options={directPostingAccounts.map((a) => ({
                          value: a.id,
                          label: `${a.code} — ${a.name}`,
                        }))}
                      />
                    </td>
                    <td className="p-2">
                      <Input
                        placeholder="Line memo..."
                        value={line.description}
                        onChange={(e) => updateLine(line.key, { description: e.target.value })}
                      />
                    </td>
                    <td className="p-2">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        className="text-right font-mono"
                        value={line.debitAmount}
                        onChange={(e) =>
                          updateLine(line.key, {
                            debitAmount: e.target.value,
                            creditAmount: Number(e.target.value) > 0 ? '0.00' : line.creditAmount,
                          })
                        }
                      />
                    </td>
                    <td className="p-2">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        className="text-right font-mono"
                        value={line.creditAmount}
                        onChange={(e) =>
                          updateLine(line.key, {
                            creditAmount: e.target.value,
                            debitAmount: Number(e.target.value) > 0 ? '0.00' : line.debitAmount,
                          })
                        }
                      />
                    </td>
                    <td className="p-2 text-center">
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={lines.length <= 2}
                        onClick={() => removeLine(line.key)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button size="xs" variant="outline" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addComposerLine}>
              Add Line
            </Button>

            <div className="flex flex-wrap items-center gap-4">
              {can('finance.post_journal') && (
                <Switch
                  checked={postImmediately}
                  onChange={setPostImmediately}
                  label="Post immediately"
                />
              )}
              {can('finance.manage_periods') && postImmediately && (
                <Switch
                  checked={allowOverride}
                  onChange={setAllowOverride}
                  label="Allow soft-closed period"
                />
              )}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
