import * as React from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { financeService } from '@/features/finance/services/financeService';
import type { FinancialStatementsReport, StatementSectionLine } from '@/features/finance/types/accounting';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';

export const FinancialReportsPage: React.FC = () => {
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState('pnl');
  const [dateFrom, setDateFrom] = React.useState('2026-04-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');
  const [report, setReport] = React.useState<FinancialStatementsReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    financeService
      .getFinancialStatements(activeTenantId, { dateFrom, dateTo })
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((err) => {
        if (active) setError((err as ApiError).message || 'Failed to load financial statements');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTenantId, dateFrom, dateTo]);

  const renderLines = (lines: StatementSectionLine[]) =>
    lines.length === 0 ? (
      <p className="py-2 text-xs text-slate-400">No posted activity in this section.</p>
    ) : (
      <div className="divide-y divide-slate-100 dark:divide-zinc-800">
        {lines.map((line) => (
          <div key={line.accountId} className="flex items-center justify-between py-2 text-sm">
            <Link
              to={`/app/finance/ledger?accountId=${line.accountId}`}
              className="text-slate-700 hover:text-indigo-600 dark:text-zinc-300 dark:hover:text-indigo-400"
            >
              <span className="font-mono text-xs text-slate-400 mr-2">{line.accountCode}</span>
              {line.accountName}
            </Link>
            <span className="font-mono font-medium">
              {formatCurrency(Number(line.amount), currency)}
            </span>
          </div>
        ))}
      </div>
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Statements"
        description="Profit & Loss and Balance Sheet computed dynamically from posted General Ledger entries."
        badge={
          report && (
            <Badge variant={report.balanceSheet.isBalanced ? 'success' : 'danger'} dot>
              {report.balanceSheet.isBalanced
                ? 'Assets = Liabilities + Equity'
                : `BS Variance: ${report.balanceSheet.varianceMinor}`}
            </Badge>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Report Error" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            activeTab={tab}
            onChange={setTab}
            className="border-b-0"
            items={[
              { id: 'pnl', label: 'Profit & Loss (Income Statement)' },
              { id: 'bs', label: 'Balance Sheet' },
            ]}
          />
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Date from"
            />
            <span className="text-xs text-slate-400">to</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Date to"
            />
          </div>
        </CardContent>
      </Card>

      {loading && !report ? (
        <TableSkeleton />
      ) : report && tab === 'pnl' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Net Revenue"
              value={formatCurrency(Number(report.profitAndLoss.totalRevenue), currency)}
            />
            <StatCard
              label="Gross Profit"
              value={formatCurrency(Number(report.profitAndLoss.grossProfit), currency)}
            />
            <StatCard
              label="Net Profit"
              value={formatCurrency(Number(report.profitAndLoss.netProfit), currency)}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Operating Revenue</CardTitle>
              <CardDescription>Sales revenue net of returns & allowances</CardDescription>
            </CardHeader>
            <CardContent>
              {renderLines(report.profitAndLoss.revenueLines)}
              <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold dark:border-zinc-700">
                <span>Total Net Revenue</span>
                <span className="font-mono">
                  {formatCurrency(Number(report.profitAndLoss.totalRevenue), currency)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cost of Goods Sold &amp; Inventory Adjustments</CardTitle>
            </CardHeader>
            <CardContent>
              {renderLines(report.profitAndLoss.cogsLines)}
              <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold dark:border-zinc-700">
                <span>Gross Profit</span>
                <span className="font-mono">
                  {formatCurrency(Number(report.profitAndLoss.grossProfit), currency)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Operating Expenses</CardTitle>
            </CardHeader>
            <CardContent>
              {renderLines(report.profitAndLoss.operatingExpenseLines)}
              <div className="mt-2 flex items-center justify-between border-t-2 border-slate-300 pt-3 text-base font-bold dark:border-zinc-600">
                <span>Net Profit</span>
                <span className="font-mono text-indigo-600 dark:text-indigo-400">
                  {formatCurrency(Number(report.profitAndLoss.netProfit), currency)}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : report ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Assets</CardTitle>
              <CardDescription>As of {report.balanceSheet.asOfDate}</CardDescription>
            </CardHeader>
            <CardContent>
              {renderLines(report.balanceSheet.assetLines)}
              <div className="mt-3 flex items-center justify-between border-t-2 border-slate-300 pt-3 text-sm font-bold dark:border-zinc-600">
                <span>Total Assets</span>
                <span className="font-mono">
                  {formatCurrency(Number(report.balanceSheet.totalAssets), currency)}
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Liabilities</CardTitle>
              </CardHeader>
              <CardContent>
                {renderLines(report.balanceSheet.liabilityLines)}
                <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold dark:border-zinc-700">
                  <span>Total Liabilities</span>
                  <span className="font-mono">
                    {formatCurrency(Number(report.balanceSheet.totalLiabilities), currency)}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Equity</CardTitle>
              </CardHeader>
              <CardContent>
                {renderLines(report.balanceSheet.equityLines)}
                <div className="flex items-center justify-between border-t border-slate-100 py-2 text-sm dark:border-zinc-800">
                  <span>Current Period Earnings (Derived)</span>
                  <span className="font-mono font-medium">
                    {formatCurrency(Number(report.balanceSheet.currentEarnings), currency)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between border-t-2 border-slate-300 pt-3 text-sm font-bold dark:border-zinc-600">
                  <span>Total Liabilities &amp; Equity</span>
                  <span className="font-mono">
                    {formatCurrency(
                      Number(report.balanceSheet.totalLiabilitiesAndEquity),
                      currency,
                    )}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
};
