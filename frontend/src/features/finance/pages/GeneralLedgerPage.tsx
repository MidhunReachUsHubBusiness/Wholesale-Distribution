import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { financeService } from '@/features/finance/services/financeService';
import { fetchLedgerAccounts } from '@/features/finance/slice/financeSlice';
import type { GeneralLedgerResponse, GeneralLedgerRow } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

export const GeneralLedgerPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { accounts } = useAppSelector((s) => s.finance);
  const [accountId, setAccountId] = React.useState(searchParams.get('accountId') ?? 'all');
  const [dateFrom, setDateFrom] = React.useState('2026-04-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');
  const [search, setSearch] = React.useState('');

  const [ledger, setLedger] = React.useState<GeneralLedgerResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchLedgerAccounts({ tenantId: activeTenantId }));
    }
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    const paramAcc = searchParams.get('accountId');
    if (paramAcc && paramAcc !== accountId) {
      setAccountId(paramAcc);
    }
  }, [searchParams, accountId]);

  const loadLedger = React.useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await financeService.getGeneralLedger(activeTenantId, {
        accountId,
        dateFrom,
        dateTo,
        search,
      });
      setLedger(data);
    } catch (err) {
      setError((err as ApiError).message || 'Failed to load General Ledger');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, accountId, dateFrom, dateTo, search]);

  React.useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const exportCsv = () => {
    if (!ledger) return;
    const header = ['Date', 'Journal #', 'Account Code', 'Account Name', 'Party', 'Description', 'Debit', 'Credit', 'Running Balance'];
    const rows = ledger.rows.map((r) => [
      r.entryDate,
      r.journalNumber,
      r.accountCode,
      `"${r.accountName.replace(/"/g, '""')}"`,
      `"${(r.partyName ?? '').replace(/"/g, '""')}"`,
      `"${r.description.replace(/"/g, '""')}"`,
      r.debitAmount,
      r.creditAmount,
      r.runningBalance,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `general-ledger-${ledger.accountCode ?? 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: TableColumn<GeneralLedgerRow>[] = [
    { key: 'date', header: 'Date', cell: (r) => formatDate(r.entryDate) },
    {
      key: 'journal',
      header: 'Journal #',
      cell: (r) => (
        <Link
          to={`/app/finance/journals/${r.journalId}`}
          className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {r.journalNumber}
        </Link>
      ),
    },
    {
      key: 'account',
      header: 'Account',
      cell: (r) => (
        <div>
          <span className="font-mono text-xs font-semibold mr-1.5">{r.accountCode}</span>
          <span className="text-xs">{r.accountName}</span>
        </div>
      ),
    },
    {
      key: 'desc',
      header: 'Description / Party',
      cell: (r) => (
        <div>
          <p className="text-xs">{r.description}</p>
          {r.partyName && <p className="text-[11px] text-slate-500">{r.partyName}</p>}
        </div>
      ),
    },
    {
      key: 'debit',
      header: 'Debit',
      className: 'text-right',
      cell: (r) => (
        <span className="font-mono">
          {r.debitMinor > 0 ? formatCurrency(Number(r.debitAmount), currency) : '—'}
        </span>
      ),
    },
    {
      key: 'credit',
      header: 'Credit',
      className: 'text-right',
      cell: (r) => (
        <span className="font-mono">
          {r.creditMinor > 0 ? formatCurrency(Number(r.creditAmount), currency) : '—'}
        </span>
      ),
    },
    {
      key: 'running',
      header: accountId !== 'all' ? 'Running Balance' : 'Net Line',
      className: 'text-right',
      cell: (r) => (
        <span className="font-mono font-semibold">
          {formatCurrency(Number(r.runningBalance), currency)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="General Ledger"
        description="Chronological audit trail of every posted debit and credit line derived from posted journals."
        actions={
          can('finance.export_reports') && ledger ? (
            <Button size="sm" variant="outline" leftIcon={<Download className="h-4 w-4" />} onClick={exportCsv}>
              Export CSV
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading General Ledger" message={error} />}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            value={accountId}
            onChange={(e) => {
              const next = e.target.value;
              setAccountId(next);
              setSearchParams(next === 'all' ? {} : { accountId: next });
            }}
            options={[
              { value: 'all', label: 'All GL Accounts' },
              ...accounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
            ]}
          />
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          <SearchInput value={search} onChange={setSearch} placeholder="Filter narration, doc #, party..." />
        </CardContent>
      </Card>

      {ledger && accountId !== 'all' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label={`Opening Balance (${ledger.accountCode})`}
            value={formatCurrency(Number(ledger.openingBalance), currency)}
            hint={`Before ${formatDate(dateFrom)}`}
          />
          <StatCard
            label="Posted Lines in Range"
            value={ledger.rows.length}
            hint={`Normal balance: ${ledger.normalBalance?.toUpperCase()}`}
          />
          <StatCard
            label="Closing Balance"
            value={formatCurrency(Number(ledger.closingBalance), currency)}
            hint={`As of ${formatDate(dateTo)}`}
          />
        </div>
      )}

      {loading && !ledger ? (
        <TableSkeleton />
      ) : (
        <DataTable<GeneralLedgerRow>
          data={ledger?.rows ?? []}
          columns={columns}
          keyExtractor={(r) => r.id}
          emptyState={
            <EmptyState
              title="No posted ledger lines in range"
              description="Adjust the account or date range filters to inspect posted transactions."
            />
          }
        />
      )}
    </div>
  );
};
