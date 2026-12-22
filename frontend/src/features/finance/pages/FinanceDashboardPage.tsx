import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Receipt,
  Scale,
  Wallet,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchFinanceDashboard } from '@/features/finance/slice/financeSlice';
import type { JournalEntry } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency, formatDate } from '@/utils/format';

const STATUS_BADGE: Record<JournalEntry['status'], 'neutral' | 'success' | 'warning'> = {
  draft: 'neutral',
  posted: 'success',
  reversed: 'warning',
};

export const FinanceDashboardPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { dashboard, loading, error } = useAppSelector((s) => s.finance);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchFinanceDashboard(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  if (loading && !dashboard) return <PageSkeleton />;

  const journalCols: TableColumn<JournalEntry>[] = [
    {
      key: 'journalNumber',
      header: 'Journal #',
      cell: (j) => (
        <Link
          to={`/app/finance/journals/${j.id}`}
          className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {j.journalNumber}
        </Link>
      ),
    },
    { key: 'date', header: 'Date', cell: (j) => formatDate(j.entryDate) },
    {
      key: 'source',
      header: 'Source',
      cell: (j) => (
        <div>
          <p className="text-xs font-medium capitalize">{j.sourceEventType.replace(/_/g, ' ')}</p>
          {j.sourceDocumentNumber && (
            <p className="font-mono text-[11px] text-slate-500">{j.sourceDocumentNumber}</p>
          )}
        </div>
      ),
    },
    { key: 'memo', header: 'Memo', cell: (j) => <span className="line-clamp-1">{j.memo}</span> },
    {
      key: 'amount',
      header: 'Dr / Cr',
      className: 'text-right',
      cell: (j) => (
        <span className="font-mono font-semibold">
          {formatCurrency(Number(j.totalDebit), currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (j) => (
        <Badge variant={STATUS_BADGE[j.status]} dot>
          <span className="capitalize">{j.status}</span>
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance & Accounting"
        description="Double-entry general ledger, derived financial statements, AR/AP subledgers, and GST reporting."
        badge={
          dashboard && (
            <Badge
              variant={dashboard.trialBalanceBalanced ? 'success' : 'danger'}
              dot
            >
              {dashboard.trialBalanceBalanced ? 'Trial Balance Reconciled' : 'Ledger Imbalance'}
            </Badge>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {can('finance.view_journals') && (
              <Link to="/app/finance/journals">
                <Button variant="outline" size="sm" leftIcon={<BookOpen className="h-4 w-4" />}>
                  Journal Entries
                </Button>
              </Link>
            )}
            {can('finance.view_reports') && (
              <Link to="/app/finance/trial-balance">
                <Button size="sm" leftIcon={<Scale className="h-4 w-4" />}>
                  Trial Balance
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading finance metrics" message={error} />}

      {dashboard && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Cash & Bank Position"
              value={formatCurrency(Number(dashboard.cashAndBankBalance), currency)}
              hint={`${dashboard.unreconciledBankLinesCount} unmatched bank statement line(s)`}
              icon={<Landmark className="h-4 w-4" />}
            />
            <StatCard
              label="Accounts Receivable (AR)"
              value={formatCurrency(Number(dashboard.accountsReceivable), currency)}
              hint="Derived from GL control 1200"
              icon={<Wallet className="h-4 w-4" />}
            />
            <StatCard
              label="Accounts Payable (AP)"
              value={formatCurrency(Number(dashboard.accountsPayable), currency)}
              hint="Derived from GL control 2100"
              icon={<Receipt className="h-4 w-4" />}
            />
            <StatCard
              label="Inventory Asset (WAC)"
              value={formatCurrency(Number(dashboard.inventoryValuation), currency)}
              hint="Perpetual stock valuation (GL 1300)"
              icon={<FileSpreadsheet className="h-4 w-4" />}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Active Period Summary</CardTitle>
                <CardDescription>
                  {dashboard.currentPeriodName} • Status:{' '}
                  <span className="font-medium capitalize">
                    {dashboard.currentPeriodStatus.replace(/_/g, ' ')}
                  </span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Period Net Revenue</span>
                  <span className="font-mono font-semibold">
                    {formatCurrency(Number(dashboard.periodRevenue), currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">COGS & Operating Expenses</span>
                  <span className="font-mono font-semibold">
                    {formatCurrency(Number(dashboard.periodExpensesAndCogs), currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-zinc-800">
                  <span className="font-medium">Period Net Profit</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {formatCurrency(Number(dashboard.periodNetProfit), currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-zinc-800">
                  <span className="text-slate-500">Net GST Payable (FYTD)</span>
                  <span className="font-mono font-semibold">
                    {formatCurrency(Number(dashboard.netGstPayable), currency)}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Accounting Workspaces</CardTitle>
                <CardDescription>
                  {dashboard.postedJournalsCount} posted journals • {dashboard.draftJournalsCount} draft(s) pending review
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {
                    label: 'Chart of Accounts',
                    desc: 'Manage GL accounts & view live ledger balances',
                    path: '/app/finance/accounts',
                    allowed: can('finance.view') || can('finance.manage_accounts'),
                  },
                  {
                    label: 'General Ledger & Trial Balance',
                    desc: 'Account-level running balances & trial balance',
                    path: '/app/finance/ledger',
                    allowed: can('finance.view_journals') || can('finance.view_reports'),
                  },
                  {
                    label: 'Profit & Loss / Balance Sheet',
                    desc: 'Financial statements derived from posted journals',
                    path: '/app/finance/statements',
                    allowed: can('finance.view_reports'),
                  },
                  {
                    label: 'AR / AP Aging & Control',
                    desc: 'Customer receivables & supplier payables aging',
                    path: '/app/finance/subledgers',
                    allowed: can('finance.view_subledgers'),
                  },
                  {
                    label: 'Banking & Reconciliation',
                    desc: 'Cash/bank accounts & statement matching',
                    path: '/app/finance/reconciliation',
                    allowed: can('finance.reconcile') || can('finance.manage_bank_accounts'),
                  },
                  {
                    label: 'GST Tax Summary',
                    desc: 'Output GST liability vs Input ITC register',
                    path: '/app/finance/tax',
                    allowed: can('finance.view_tax_reports'),
                  },
                ]
                  .filter((item) => item.allowed)
                  .map((item) => (
                    <Link
                      key={item.path}
                      to={item.path}
                      className="flex items-center justify-between rounded-lg border border-slate-200 p-3 transition-colors hover:border-indigo-300 hover:bg-slate-50 dark:border-zinc-800 dark:hover:border-indigo-700 dark:hover:bg-zinc-800/40"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {item.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                          {item.desc}
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </Link>
                  ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Recent Ledger Activity</CardTitle>
                <CardDescription>
                  Automated subledger postings and manual journals in chronological order.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>Every posted entry is balanced</span>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable<JournalEntry>
                data={dashboard.recentJournals}
                columns={journalCols}
                keyExtractor={(j) => j.id}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};
