import * as React from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { financeService } from '@/features/finance/services/financeService';
import type { GstTaxReport, GstTaxTransactionRow } from '@/features/finance/types/accounting';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

export const GstTaxReportPage: React.FC = () => {
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [dateFrom, setDateFrom] = React.useState('2026-04-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');
  const [report, setReport] = React.useState<GstTaxReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    setLoading(true);
    setError(null);
    financeService
      .getGstTaxSummary(activeTenantId, { dateFrom, dateTo })
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((err) => {
        if (active) setError((err as ApiError).message || 'Failed to load GST tax report');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTenantId, dateFrom, dateTo]);

  const columns: TableColumn<GstTaxTransactionRow>[] = [
    { key: 'date', header: 'Date', cell: (r) => formatDate(r.date) },
    {
      key: 'doc',
      header: 'Document',
      cell: (r) => (
        <div>
          <p className="font-mono font-semibold text-xs">{r.documentNumber}</p>
          <p className="text-[11px] text-slate-500">{r.documentType}</p>
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Counterparty / GSTIN',
      cell: (r) => (
        <div>
          <p className="text-xs font-medium">{r.partyName}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.partyGstin || 'Unregistered'}</p>
        </div>
      ),
    },
    {
      key: 'taxable',
      header: 'Taxable',
      className: 'text-right',
      cell: (r) => <span className="font-mono">{formatCurrency(Number(r.taxableAmount), currency)}</span>,
    },
    {
      key: 'cgstSgst',
      header: 'CGST + SGST',
      className: 'text-right',
      cell: (r) => (
        <span className="font-mono text-xs">
          {formatCurrency(Number(r.cgstAmount) + Number(r.sgstAmount), currency)}
        </span>
      ),
    },
    {
      key: 'igst',
      header: 'IGST',
      className: 'text-right',
      cell: (r) => <span className="font-mono text-xs">{formatCurrency(Number(r.igstAmount), currency)}</span>,
    },
    {
      key: 'effect',
      header: 'Tax Register Impact',
      cell: (r) => (
        <Badge
          variant={
            r.taxEffect === 'output_liability'
              ? 'warning'
              : r.taxEffect === 'input_itc'
                ? 'success'
                : r.taxEffect === 'blocked_itc'
                  ? 'danger'
                  : 'info'
          }
        >
          <span className="capitalize">{r.taxEffect.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="GST Tax Summary & ITC Register"
        description="Operational Output GST vs Input Tax Credit derived from posted invoices, bills, notes, and eligible expenses."
        badge={
          report && (
            <Badge variant={report.tenantTaxType === 'Regular GST' ? 'info' : 'warning'}>
              {report.tenantTaxType} {report.tenantGstin ? `• ${report.tenantGstin}` : ''}
            </Badge>
          )
        }
      />

      <AlertBanner
        variant={report?.tenantTaxType === 'VAT / International' ? 'warning' : 'info'}
        title={
          report?.tenantTaxType === 'VAT / International'
            ? 'Tax Regime Deferred (VAT / International)'
            : 'Tax Regime & Statutory Compliance Notice'
        }
        message={
          report
            ? `${report.regimeNote} Final GSTR-1 / GSTR-3B return validation and statutory e-invoicing occur on the Django backend.`
            : 'This GST summary reflects internal accounting registers for reconciliation. Final statutory return validation occurs on the Django backend.'
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading GST report" message={error} />}

      {report?.tenantTaxType === 'VAT / International' ? (
        <EmptyState
          title="Indian GST Registers Disabled for VAT / International Tenants"
          description={report.regimeNote}
        />
      ) : (
        <>
          <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-44"
          />
          <span className="text-xs text-slate-400">to</span>
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-44"
          />
        </CardContent>
      </Card>

      {loading && !report ? (
        <TableSkeleton />
      ) : report ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Net Output GST Liability"
              value={formatCurrency(Number(report.netOutputTax), currency)}
              hint={`Credit Note adj: ${formatCurrency(Number(report.outputCreditNoteAdjustment), currency)}`}
            />
            <StatCard
              label="Net Eligible Input ITC"
              value={formatCurrency(Number(report.netEligibleItc), currency)}
              hint={`Debit Note adj: ${formatCurrency(Number(report.inputDebitNoteAdjustment), currency)}`}
            />
            <StatCard
              label="Blocked / Non-ITC Tax"
              value={formatCurrency(Number(report.blockedItcTax), currency)}
              hint="Absorbed into cost/expense"
            />
            <StatCard
              label="Net GST Payable / (Credit)"
              value={formatCurrency(Number(report.netGstPayable), currency)}
              hint={`GL Output ${formatCurrency(Number(report.glOutputTaxBalance), currency)} / ITC ${formatCurrency(Number(report.glInputItcBalance), currency)}`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Tax Transaction Register</CardTitle>
              <CardDescription>
                CGST {formatCurrency(Number(report.outputCgst), currency)} • SGST{' '}
                {formatCurrency(Number(report.outputSgst), currency)} • IGST{' '}
                {formatCurrency(Number(report.outputIgst), currency)} (Net Output)
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable<GstTaxTransactionRow>
                data={report.transactions}
                columns={columns}
                keyExtractor={(r) => `${r.documentType}-${r.id}`}
                emptyState={
                  <EmptyState
                    title="No tax transactions in period"
                    description="Issue invoices or record purchase bills with GST to populate this register."
                  />
                }
              />
            </CardContent>
          </Card>
        </>
      ) : null}
        </>
      )}
    </div>
  );
};
