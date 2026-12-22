import * as React from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { financeService } from '@/features/finance/services/financeService';
import { fetchFiscalPeriods } from '@/features/finance/slice/financeSlice';
import type { TrialBalanceReport } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';

export const TrialBalancePage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';
  const periods = useAppSelector((s) => s.finance.periods);

  const [asOfDate, setAsOfDate] = React.useState('2027-03-31');
  const [periodId, setPeriodId] = React.useState('all');
  const [report, setReport] = React.useState<TrialBalanceReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchFiscalPeriods(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const loadTb = React.useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await financeService.getTrialBalance(activeTenantId, { asOfDate, periodId });
      setReport(data);
    } catch (err) {
      setError((err as ApiError).message || 'Failed to compute Trial Balance');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, asOfDate, periodId]);

  React.useEffect(() => {
    void loadTb();
  }, [loadTb]);

  const exportCsv = () => {
    if (!report) return;
    const header = ['Code', 'Account Name', 'Type', 'Debit Balance', 'Credit Balance'];
    const lines = report.rows.map((r) => [
      r.accountCode,
      `"${r.accountName.replace(/"/g, '""')}"`,
      r.accountType,
      r.debitAmount,
      r.creditAmount,
    ]);
    lines.push(['TOTAL', '', '', report.totalDebit, report.totalCredit]);
    const csv = [header.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trial-balance-${asOfDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trial Balance"
        description="Net debit and credit balances derived strictly from posted GL journal entries."
        badge={
          report && (
            <Badge variant={report.isBalanced ? 'success' : 'danger'} dot>
              {report.isBalanced ? 'Debits = Credits' : 'Out of Balance'}
            </Badge>
          )
        }
        actions={
          can('finance.export_reports') && report ? (
            <Button size="sm" variant="outline" leftIcon={<Download className="h-4 w-4" />} onClick={exportCsv}>
              Export CSV
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Trial Balance Error" message={error} />}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:max-w-xl">
          <Input
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            aria-label="As of date"
          />
          <Select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            options={[
              { value: 'all', label: 'Cumulative Through As-Of Date' },
              ...periods.map((p) => ({ value: p.id, label: `${p.name} Only` })),
            ]}
          />
        </CardContent>
      </Card>

      {loading && !report ? (
        <TableSkeleton />
      ) : report ? (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/50">
                    <th className="px-4 py-2.5 text-left">Code</th>
                    <th className="px-4 py-2.5 text-left">Account Name</th>
                    <th className="px-4 py-2.5 text-left">Type</th>
                    <th className="px-4 py-2.5 text-right">Debit</th>
                    <th className="px-4 py-2.5 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {report.rows.map((r) => (
                    <tr key={r.accountId} className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/30">
                      <td className="px-4 py-2.5 font-mono font-semibold">{r.accountCode}</td>
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/app/finance/ledger?accountId=${r.accountId}`}
                          className="text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          {r.accountName}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-xs capitalize text-slate-500">
                        {r.accountType}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        {r.debitMinor > 0 ? formatCurrency(Number(r.debitAmount), currency) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        {r.creditMinor > 0 ? formatCurrency(Number(r.creditAmount), currency) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-mono font-bold dark:border-zinc-700 dark:bg-zinc-950/50">
                    <td colSpan={3} className="px-4 py-3 text-right text-xs uppercase text-slate-500">
                      Total Trial Balance
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatCurrency(Number(report.totalDebit), currency)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {formatCurrency(Number(report.totalCredit), currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
};
