import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { fetchBillingPayments } from '@/features/billing/slice/billingSlice';
import type { PaymentRecord } from '@/features/billing/types/billing';
import { financeService } from '@/features/finance/services/financeService';
import type {
  SubledgerOpenDocument,
  SubledgerPartyRow,
  SubledgerSummaryReport,
} from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

interface ReceivablesPayablesPageProps {
  defaultTab?: 'receivable' | 'payable' | 'payments';
}

export const ReceivablesPayablesPage: React.FC<ReceivablesPayablesPageProps> = ({
  defaultTab = 'receivable',
}) => {
  const dispatch = useAppDispatch();
  const [searchParams] = useSearchParams();
  const initialTab =
    (searchParams.get('tab') as 'receivable' | 'payable' | 'payments' | null) ?? defaultTab;
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const payments = useAppSelector((s) => s.billing.payments);
  const paymentsLoading = useAppSelector((s) => s.billing.loading);

  const [tab, setTab] = React.useState<'receivable' | 'payable' | 'payments'>(initialTab);
  const [asOfDate, setAsOfDate] = React.useState('2026-12-22');
  const [paymentDirection, setPaymentDirection] = React.useState('all');
  const [paymentSearch, setPaymentSearch] = React.useState('');
  const [report, setReport] = React.useState<SubledgerSummaryReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setTab(
      (searchParams.get('tab') as 'receivable' | 'payable' | 'payments' | null) ?? defaultTab,
    );
  }, [defaultTab, searchParams]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    if (tab === 'payments') {
      void dispatch(
        fetchBillingPayments({
          tenantId: activeTenantId,
          params: { direction: paymentDirection },
        }),
      );
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    financeService
      .getSubledger(activeTenantId, { type: tab, asOfDate })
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
  }, [activeTenantId, tab, asOfDate, paymentDirection, dispatch]);

  const filteredPayments = React.useMemo(() => {
    const q = paymentSearch.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter(
      (p) =>
        p.paymentReference.toLowerCase().includes(q) ||
        p.partyName.toLowerCase().includes(q) ||
        p.documentNumber.toLowerCase().includes(q) ||
        (p.paymentAccountName ?? '').toLowerCase().includes(q),
    );
  }, [payments, paymentSearch]);

  const inboundTotal = React.useMemo(
    () =>
      payments
        .filter((p) => p.direction === 'inbound_customer')
        .reduce((sum, p) => sum + Number(p.amount), 0),
    [payments],
  );
  const outboundTotal = React.useMemo(
    () =>
      payments
        .filter((p) => p.direction === 'outbound_supplier')
        .reduce((sum, p) => sum + Number(p.amount), 0),
    [payments],
  );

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

  const paymentColumns: TableColumn<PaymentRecord>[] = [
    {
      key: 'ref',
      header: 'Payment Ref',
      cell: (p) => (
        <div>
          <p className="font-mono font-semibold text-xs text-slate-900 dark:text-zinc-100">
            {p.paymentReference}
          </p>
          <p className="text-[11px] text-slate-500">{formatDate(p.paymentDate)}</p>
        </div>
      ),
    },
    {
      key: 'direction',
      header: 'Flow',
      cell: (p) =>
        p.direction === 'inbound_customer' ? (
          <Badge variant="success">
            <span className="inline-flex items-center gap-1">
              <ArrowDownLeft className="h-3 w-3" />
              Customer Collection
            </span>
          </Badge>
        ) : (
          <Badge variant="warning">
            <span className="inline-flex items-center gap-1">
              <ArrowUpRight className="h-3 w-3" />
              Supplier Payout
            </span>
          </Badge>
        ),
    },
    { key: 'party', header: 'Partner', cell: (p) => p.partyName },
    {
      key: 'doc',
      header: 'Source Document',
      cell: (p) => <span className="font-mono text-xs">{p.documentNumber}</span>,
    },
    {
      key: 'account',
      header: 'Method & Account',
      cell: (p) => (
        <div className="text-xs">
          <p className="font-medium">{p.paymentMethod}</p>
          <p className="text-slate-500">{p.paymentAccountName || 'Default Cash/Bank'}</p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      className: 'text-right',
      cell: (p) => (
        <span
          className={`font-mono font-semibold ${
            p.direction === 'inbound_customer'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {formatCurrency(p.amount, currency)}
        </span>
      ),
    },
    { key: 'by', header: 'Recorded By', cell: (p) => <span className="text-xs">{p.recordedByName}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AR / AP Subledgers, Aging &amp; Payments"
        description="Customer collections, supplier payouts, and aged balances reconciled to GL AR (1200) and AP (2100)."
        badge={
          tab !== 'payments' &&
          report && (
            <Badge variant={report.reconciled ? 'success' : 'warning'} dot>
              {report.reconciled
                ? `Reconciled to GL ${report.controlAccountCode}`
                : `Control Variance: ${report.varianceMinor}`}
            </Badge>
          )
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {can('sales.record_payments') && (
              <Link to="/app/sales/invoices">
                <Button size="sm" variant="outline">
                  Record Customer Collection
                </Button>
              </Link>
            )}
            {can('purchases.record_payments') && (
              <Link to="/app/purchasing/bills">
                <Button size="sm" variant="outline">
                  Pay Supplier Bill
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading subledger" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            activeTab={tab}
            onChange={(id) => setTab(id as 'receivable' | 'payable' | 'payments')}
            className="border-b-0"
            items={[
              { id: 'receivable', label: 'Accounts Receivable' },
              { id: 'payable', label: 'Accounts Payable' },
              { id: 'payments', label: 'Collections & Payments Register' },
            ]}
          />
          {tab !== 'payments' ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Aging as of</span>
              <Input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                aria-label="Aging as of date"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={paymentDirection}
                onChange={(e) => setPaymentDirection(e.target.value)}
                className="w-48"
                options={[
                  { value: 'all', label: 'All Flows' },
                  { value: 'inbound_customer', label: 'Customer Collections' },
                  { value: 'outbound_supplier', label: 'Supplier Payouts' },
                ]}
              />
              <SearchInput
                value={paymentSearch}
                onChange={setPaymentSearch}
                placeholder="Search ref, partner, doc #..."
              />
            </div>
          )}
        </CardContent>
      </Card>

      {tab === 'payments' ? (
        paymentsLoading && payments.length === 0 ? (
          <TableSkeleton />
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <StatCard
                label="Customer Collections"
                value={formatCurrency(inboundTotal, currency)}
                hint="Dr Cash/Bank, Cr AR Control"
              />
              <StatCard
                label="Supplier Disbursements"
                value={formatCurrency(outboundTotal, currency)}
                hint="Dr AP Control, Cr Cash/Bank"
              />
              <StatCard
                label="Net Cash Settlement"
                value={formatCurrency(inboundTotal - outboundTotal, currency)}
                hint={`${filteredPayments.length} matching records`}
              />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Collections &amp; Disbursements Register</CardTitle>
                <CardDescription>
                  Each payment links cleanly to a Sales Invoice or Purchase Bill, bank/cash account, and automated GL journal.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <DataTable<PaymentRecord>
                  data={filteredPayments}
                  columns={paymentColumns}
                  keyExtractor={(p) => p.id}
                  emptyState={
                    <EmptyState
                      title="No payments found"
                      description="Record customer collections on Sales Invoices or supplier payouts on Purchase Bills."
                    />
                  }
                />
              </CardContent>
            </Card>
          </div>
        )
      ) : loading && !report ? (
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
