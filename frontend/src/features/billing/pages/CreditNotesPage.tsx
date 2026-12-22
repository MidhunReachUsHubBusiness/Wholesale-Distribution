import * as React from 'react';
import { Printer } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal, type PrintableDocumentData } from '@/components/common/PrintableDocumentModal';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchBillingNotes } from '@/features/billing/slice/billingSlice';
import type { CreditNote } from '@/features/billing/types/billing';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency, formatDate } from '@/utils/format';

export const CreditNotesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { creditNotes, loading, error } = useAppSelector((s) => s.billing);
  const [printNote, setPrintNote] = React.useState<PrintableDocumentData | null>(null);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchBillingNotes(activeTenantId));
  }, [activeTenantId, dispatch]);

  const columns: TableColumn<CreditNote>[] = [
    {
      key: 'number',
      header: 'Credit Note #',
      cell: (cn) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {cn.creditNoteNumber}
          </p>
          <p className="text-[11px] text-slate-500">{formatDate(cn.issueDate)}</p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (cn) => cn.customerName },
    {
      key: 'refs',
      header: 'Invoice / Return Ref',
      cell: (cn) => (
        <div className="font-mono text-[11px]">
          <p>{cn.returnNumber || '—'}</p>
          <p className="text-slate-500">{cn.invoiceNumber || 'Standalone'}</p>
        </div>
      ),
    },
    { key: 'reason', header: 'Reason', cell: (cn) => cn.reason },
    {
      key: 'total',
      header: 'Credit Amount',
      className: 'text-right',
      cell: (cn) => (
        <span className="font-mono font-semibold">{formatCurrency(cn.grandTotal, currency)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (cn) => (
        <Badge variant={cn.status === 'applied' ? 'success' : 'info'}>
          <span className="capitalize">{cn.status}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (cn) => (
        <Button
          size="xs"
          variant="outline"
          leftIcon={<Printer className="h-3.5 w-3.5" />}
          onClick={() =>
            setPrintNote({
              documentType: 'CREDIT NOTE',
              referenceNumber: cn.creditNoteNumber,
              statusLabel: cn.status.toUpperCase(),
              issueDate: formatDate(cn.issueDate),
              companyName: activeTenant?.name ?? 'Wholesale Business',
              companyGstin: activeTenant?.registration.gstin,
              companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
              leftParty: {
                title: 'Credit Issued To Customer',
                name: cn.customerName,
                address: `Invoice: ${cn.invoiceNumber || 'N/A'} • Return: ${cn.returnNumber || 'N/A'}`,
              },
              currency,
              lines: cn.items.map((i) => ({
                sku: i.sku,
                name: i.productName,
                quantity: i.quantity,
                unit: 'Units',
                unitPrice: i.unitPrice,
                gstRate: i.gstRate,
                lineTotal: i.lineTotal,
              })),
              taxableValue: cn.taxableValue,
              cgstTotal: cn.cgstTotal,
              sgstTotal: cn.sgstTotal,
              igstTotal: cn.igstTotal,
              grandTotal: cn.grandTotal,
              notes: cn.reason,
              disclaimer:
                'Operational Credit Note foundation for Phase 3 returns; statutory GST adjustment filing occurs in Finance Phase.',
            })
          }
        >
          Print Note
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Credit Notes"
        description="Operational credit adjustments generated automatically from approved sales return inspections."
      />

      {error && <AlertBanner variant="danger" title="Error loading credit notes" message={error} />}

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<CreditNote>
              columns={columns}
              data={creditNotes}
              keyExtractor={(cn) => cn.id}
              emptyState={
                <EmptyState
                  title="No credit notes generated yet"
                  description="Process a sales return inspection with refund/credit disposition to issue a Credit Note."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <PrintableDocumentModal
        open={Boolean(printNote)}
        onClose={() => setPrintNote(null)}
        document={printNote}
      />
    </div>
  );
};
