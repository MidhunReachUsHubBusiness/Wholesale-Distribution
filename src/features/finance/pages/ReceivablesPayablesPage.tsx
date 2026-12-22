import * as React from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { financeService } from '@/features/finance/services/financeService';
import type {
  SubledgerOpenDocument,
  SubledgerPartyRow,
  SubledgerSummaryReport,
} from '@/features/finance/types/accounting';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

export const ReceivablesPayablesPage: React.FC = () => {
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState<'receivable' | 'payable'>('receivable');
  const [report, setReport] = React.useState<SubledgerSummaryReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    financeService
      .getSubledger(activeTenantId, { type: tab })
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((err) => {
        if (active) setError((err as ApiError).message || 'Failed to load subledger report');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTenantId, tab]);

  const partyColumns: TableColumn<SubledgerPartyRow>[] = [
    {
      key: 'party',
      header: tab === 'receivable' ? 'Customer' : 'Supplier',
      cell: (p) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{p.partyName}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {p.partyCode} {p.gstin ? `• ${p.gstin}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'opening',
      header: 'Opening',
      className: 'text-right',
      cell: (p) => <span className="font-mono">{formatCurrency(Number(p.openingBalance), currency)}</span>,
    },
    {
      key: 'billed',
      header: tab === 'receivable' ? 'Invoiced' : 'Billed',
      className: 'text-right',
      cell: (p) => <span className="font-mono">{formatCurrency(Number(p.billedTotal), currency)}</span>,
    },
    {
      key: 'paid',
      header: 'Payments',
      className: 'text-right',
      cell: (p) => <span className="font-mono">{formatCurrency(Number(p.paidTotal), currency)}</span>,
    },
    {
      key: 'notes',
      header: tab === 'receivable' ? 'Credit Notes' : 'Debit Notes',
      className: 'text-right',
      cell: (p) => <span className="font-mono">{formatCurrency(Number(p.notesTotal), currency)}</span>,
    },
    {
      key: 'aging1',
      header: 'Current',
      className: 'text-right',
      cell: (p) => <span className="font-mono text-xs">{formatCurrency(Number(p.aging.current), currency)}</span>,
    },
    {
      key: 'aging30',
      header: '1-30d',
      className: 'text-right',
      cell: (p) => <span className="font-mono text-xs">{formatCurrency(Number(p.aging.days1To30), currency)}</span>,
    },
    {
      key: 'aging60',
      header: '31+d',
      className: 'text-right',
      cell: (p) => (
        <span className="font-mono text-xs">
          {formatCurrency(
            Number(p.aging.days31To60) + Number(p.aging.days61To90) + Number(p.aging.days90Plus),
            currency,
          )}
        </span>
      ),
    },
    {
      key: 'closing',
      header: 'Closing Balance',
      className: 'text-right',
      cell: (p) => (
        <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
          {formatCurrency(Number(p.closingBalance), currency)}
        </span>
      ),
    },
  ];

  const docColumns: TableColumn<SubledgerOpenDocument>[] = [
    {
      key: 'doc',
      header: tab === 'receivable' ? 'Invoice #' : 'Bill #',
      cell: (d) => <span className="font-mono font-semibold">{d.documentNumber}</span>,
    },
    { key: 'party', header: 'Party', cell: (d) => d.partyName },
    { key: 'date', header: 'Document Date', cell: (d) => formatDate(d.documentDate) },
    {
      key: 'due',
      header: 'Due Date',
      cell: (d) => (
        <div>
          <p>{formatDate(d.dueDate)}</p>
          {d.daysOverdue > 0 && (
            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {d.daysOverdue}d overdue
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      className: 'text-right',
      cell: (d) => <span className="font-mono">{formatCurrency(Number(d.grandTotal), currency)}</span>,
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      className: 'text-right',
      cell: (d) => (
        <span className="font-mono font-semibold">
          {formatCurrency(Number(d.outstandingAmount), currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (d) => (
        <Badge variant="warning">
          <span className="capitalize">{d.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AR / AP Subledgers & Aging"
        description="Customer receivables and supplier payables derived from posted invoices, bills, payments, and notes."
        badge={
          report && (
            <Badge variant={report.reconciled ? 'success' : 'warning'} dot>
              {report.reconciled
                ? `Reconciled to GL ${report.controlAccountCode}`
                : `Control Variance: ${report.varianceMinor}`}
            </Badge>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading subledger" message={error} />}

      <Tabs
        activeTab={tab}
        onChange={(id) => setTab(id as 'receivable' | 'payable')}
        items={[
          { id: 'receivable', label: 'Accounts Receivable (Customers)' },
          { id: 'payable', label: 'Accounts Payable (Suppliers)' },
        ]}
      />

      {loading && !report ? (
        <TableSkeleton />
      ) : report ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label={`GL Control (${report.controlAccountCode})`}
              value={formatCurrency(Number(report.controlAccountBalance), currency)}
              hint={report.controlAccountName}
            />
            <StatCard
              label="Subledger Total"
              value={formatCurrency(Number(report.subledgerTotal), currency)}
              hint={`${report.parties.length} partner accounts`}
            />
            <StatCard
              label="Open Documents"
              value={report.openDocuments.length}
              hint={`As of ${formatDate(report.asOfDate)}`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Partner Aging Summary</CardTitle>
              <CardDescription>
                Partner closing balances sync directly with customer credit checks and supplier payables.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable<SubledgerPartyRow>
                data={report.parties}
                columns={partyColumns}
                keyExtractor={(p) => p.partyId}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Open Unpaid Documents</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable<SubledgerOpenDocument>
                data={report.openDocuments}
                columns={docColumns}
                keyExtractor={(d) => d.documentId}
                emptyState={
                  <EmptyState
                    title="No open balances"
                    description="All posted documents in this subledger are settled."
                  />
                }
              />
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
};
