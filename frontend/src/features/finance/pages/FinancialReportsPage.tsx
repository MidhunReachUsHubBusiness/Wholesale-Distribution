import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { financeService } from '@/features/finance/services/financeService';
import type {
  CashFlowLineItem,
  FinancialStatementsReport,
  StatementSectionLine,
} from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';

interface FinancialReportsPageProps {
  defaultTab?: 'pnl' | 'bs' | 'cashflow';
}

export const FinancialReportsPage: React.FC<FinancialReportsPageProps> = ({
  defaultTab = 'pnl',
}) => {
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as 'pnl' | 'bs' | 'cashflow' | null) ?? defaultTab;
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState<'pnl' | 'bs' | 'cashflow'>(initialTab);
  const [dateFrom, setDateFrom] = React.useState('2026-04-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');
  const [report, setReport] = React.useState<FinancialStatementsReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setTab((searchParams.get('tab') as 'pnl' | 'bs' | 'cashflow' | null) ?? defaultTab);
  }, [defaultTab, searchParams]);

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

  const renderCashFlowLines = (lines: CashFlowLineItem[]) =>
    lines.length === 0 ? (
      <p className="py-2 text-xs text-slate-400">No posted cash-flow activity in this category.</p>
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
            <span
              className={`font-mono font-medium ${
                line.cashEffectMinor < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {formatCurrency(Number(line.cashEffect), currency)}
            </span>
          </div>
        ))}
      </div>
    );

  const exportCsv = () => {
    if (!report) return;
    const rows: string[][] = [];
    if (tab === 'pnl') {
      rows.push(['Section', 'Code', 'Account', 'Amount']);
      for (const l of report.profitAndLoss.revenueLines) {
        rows.push(['Revenue', l.accountCode, l.accountName, l.amount]);
      }
      rows.push(['Total Net Revenue', '', '', report.profitAndLoss.totalRevenue]);
      for (const l of report.profitAndLoss.cogsLines) {
        rows.push(['COGS & Inventory', l.accountCode, l.accountName, l.amount]);
      }
      rows.push(['Gross Profit', '', '', report.profitAndLoss.grossProfit]);
      for (const l of report.profitAndLoss.operatingExpenseLines) {
        rows.push(['Operating Expense', l.accountCode, l.accountName, l.amount]);
      }
      rows.push(['Net Profit', '', '', report.profitAndLoss.netProfit]);
    } else if (tab === 'bs') {
      rows.push(['Section', 'Code', 'Account', 'Balance']);
      for (const l of report.balanceSheet.assetLines) {
        rows.push(['Asset', l.accountCode, l.accountName, l.amount]);
      }
      rows.push(['Total Assets', '', '', report.balanceSheet.totalAssets]);
      for (const l of report.balanceSheet.liabilityLines) {
        rows.push(['Liability', l.accountCode, l.accountName, l.amount]);
      }
      for (const l of report.balanceSheet.equityLines) {
        rows.push(['Equity', l.accountCode, l.accountName, l.amount]);
      }
      rows.push(['Current Period Earnings', '', '', report.balanceSheet.currentEarnings]);
      rows.push(['Total Liabilities & Equity', '', '', report.balanceSheet.totalLiabilitiesAndEquity]);
    } else {
      const cf = report.cashFlowStatement;
      rows.push(['Cash Flow Section', 'Code', 'Line Item', 'Cash Impact']);
      rows.push(['Operating', '', 'Net Profit', cf.netProfit]);
      for (const l of cf.workingCapitalAdjustments) {
        rows.push(['Operating Working Capital', l.accountCode, l.accountName, l.cashEffect]);
      }
      rows.push(['Net Cash from Operating Activities', '', '', cf.netCashFromOperating]);
      for (const l of cf.investingActivities) {
        rows.push(['Investing', l.accountCode, l.accountName, l.cashEffect]);
      }
      rows.push(['Net Cash from Investing Activities', '', '', cf.netCashFromInvesting]);
      for (const l of cf.financingActivities) {
        rows.push(['Financing', l.accountCode, l.accountName, l.cashEffect]);
      }
      rows.push(['Net Cash from Financing Activities', '', '', cf.netCashFromFinancing]);
      rows.push(['Opening Cash & Bank', '', '', cf.openingCash]);
      rows.push(['Net Cash Change', '', '', cf.netCashChange]);
      rows.push(['Closing Cash & Bank', '', '', cf.closingCash]);
      rows.push(['GL Closing Cash & Bank', '', '', cf.glClosingCash]);
    }
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `financial-${tab}-${dateFrom}-to-${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Statements"
        description="Profit & Loss, Balance Sheet, and Indirect Cash Flow Statement computed dynamically from posted General Ledger entries."
        badge={
          report && (
            <Badge
              variant={
                tab === 'cashflow'
                  ? report.cashFlowStatement.reconcilesToCashAccounts
                    ? 'success'
                    : 'danger'
                  : report.balanceSheet.isBalanced
                    ? 'success'
                    : 'danger'
              }
              dot
            >
              {tab === 'cashflow'
                ? report.cashFlowStatement.reconcilesToCashAccounts
                  ? 'Cash Change Reconciles to GL'
                  : `Cash Variance: ${report.cashFlowStatement.varianceMinor}`
                : report.balanceSheet.isBalanced
                  ? 'Assets = Liabilities + Equity'
                  : `BS Variance: ${report.balanceSheet.varianceMinor}`}
            </Badge>
          )
        }
        actions={
          can('finance.export_reports') && report ? (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={exportCsv}
            >
              Export CSV
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Report Error" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            activeTab={tab}
            onChange={(id) => setTab(id as 'pnl' | 'bs' | 'cashflow')}
            className="border-b-0"
            items={[
              { id: 'pnl', label: 'Profit & Loss' },
              { id: 'bs', label: 'Balance Sheet' },
              { id: 'cashflow', label: 'Cash Flow Statement' },
            ]}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant={dateFrom === '2026-12-01' ? 'primary' : 'outline'}
              onClick={() => {
                setDateFrom('2026-12-01');
                setDateTo('2026-12-31');
              }}
            >
              Dec 2026
            </Button>
            <Button
              size="xs"
              variant={dateFrom === '2026-04-01' ? 'primary' : 'outline'}
              onClick={() => {
                setDateFrom('2026-04-01');
                setDateTo('2026-12-31');
              }}
            >
              FY 2026-27
            </Button>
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
      ) : report && tab === 'bs' ? (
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
      ) : report ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Operating Cash Flow"
              value={formatCurrency(Number(report.cashFlowStatement.netCashFromOperating), currency)}
              hint="Indirect method (Net profit ± WC)"
            />
            <StatCard
              label="Investing Cash Flow"
              value={formatCurrency(Number(report.cashFlowStatement.netCashFromInvesting), currency)}
              hint="Fixed assets & equipment"
            />
            <StatCard
              label="Financing Cash Flow"
              value={formatCurrency(Number(report.cashFlowStatement.netCashFromFinancing), currency)}
              hint="Owner equity & capital"
            />
            <StatCard
              label="Closing Cash & Bank"
              value={formatCurrency(Number(report.cashFlowStatement.glClosingCash), currency)}
              hint={`Opening: ${formatCurrency(Number(report.cashFlowStatement.openingCash), currency)}`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>A. Cash Flows from Operating Activities (Indirect)</CardTitle>
              <CardDescription>
                Reconciles period Net Profit to net cash via working capital changes between {report.cashFlowStatement.dateFrom} and {report.cashFlowStatement.dateTo}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center justify-between border-b border-slate-100 py-2 text-sm font-medium dark:border-zinc-800">
                <span>Net Profit for Period</span>
                <span className="font-mono">
                  {formatCurrency(Number(report.cashFlowStatement.netProfit), currency)}
                </span>
              </div>
              <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Working Capital Adjustments
              </p>
              {renderCashFlowLines(report.cashFlowStatement.workingCapitalAdjustments)}
              <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold dark:border-zinc-700">
                <span>Net Cash Provided by Operating Activities</span>
                <span className="font-mono">
                  {formatCurrency(Number(report.cashFlowStatement.netCashFromOperating), currency)}
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>B. Cash Flows from Investing Activities</CardTitle>
              </CardHeader>
              <CardContent>
                {renderCashFlowLines(report.cashFlowStatement.investingActivities)}
                <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold dark:border-zinc-700">
                  <span>Net Cash Used/Provided by Investing</span>
                  <span className="font-mono">
                    {formatCurrency(Number(report.cashFlowStatement.netCashFromInvesting), currency)}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>C. Cash Flows from Financing Activities</CardTitle>
              </CardHeader>
              <CardContent>
                {renderCashFlowLines(report.cashFlowStatement.financingActivities)}
                <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold dark:border-zinc-700">
                  <span>Net Cash Provided by Financing</span>
                  <span className="font-mono">
                    {formatCurrency(Number(report.cashFlowStatement.netCashFromFinancing), currency)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Cash &amp; Bank Reconciliation Summary</CardTitle>
              <CardDescription>
                Verifies derived Cash Flow equals actual posted Cash-in-Hand and Bank GL balances.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between py-1">
                <span>Opening Cash &amp; Bank Balance (prior to {report.cashFlowStatement.dateFrom})</span>
                <span className="font-mono">{formatCurrency(Number(report.cashFlowStatement.openingCash), currency)}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span>Net Increase / (Decrease) in Cash &amp; Equivalents (A + B + C)</span>
                <span className="font-mono font-medium">
                  {formatCurrency(Number(report.cashFlowStatement.netCashChange), currency)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-bold dark:border-zinc-700">
                <span>Computed Closing Cash &amp; Bank ({report.cashFlowStatement.dateTo})</span>
                <span className="font-mono text-indigo-600 dark:text-indigo-400">
                  {formatCurrency(Number(report.cashFlowStatement.closingCash), currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>General Ledger Cash &amp; Bank Control Total</span>
                <span className="font-mono">
                  {formatCurrency(Number(report.cashFlowStatement.glClosingCash), currency)}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
};
