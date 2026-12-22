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
import type { DebitNote } from '@/features/billing/types/billing';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency, formatDate } from '@/utils/format';

export const DebitNotesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { debitNotes, loading, error } = useAppSelector((s) => s.billing);
  const [printNote, setPrintNote] = React.useState<PrintableDocumentData | null>(null);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchBillingNotes(activeTenantId));
  }, [activeTenantId, dispatch]);

  const columns: TableColumn<DebitNote>[] = [
    {
      key: 'number',
      header: 'Debit Note #',
      cell: (dn) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {dn.debitNoteNumber}
          </p>
          <p className="text-[11px] text-slate-500">{formatDate(dn.issueDate)}</p>
        </div>
      ),
    },
    { key: 'supplier', header: 'Supplier', cell: (dn) => dn.supplierName },
    {
      key: 'refs',
      header: 'Bill / Return Ref',
      cell: (dn) => (
        <div className="font-mono text-[11px]">
          <p>{dn.returnNumber || '—'}</p>
          <p className="text-slate-500">{dn.billNumber || 'Standalone'}</p>
        </div>
      ),
    },
    { key: 'reason', header: 'Reason', cell: (dn) => dn.reason },
    {
      key: 'total',
      header: 'Debit Amount',
      className: 'text-right',
      cell: (dn) => (
        <span className="font-mono font-semibold">{formatCurrency(dn.grandTotal, currency)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (dn) => (
        <Badge variant={dn.status === 'applied' ? 'success' : 'info'}>
          <span className="capitalize">{dn.status}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (dn) => (
        <Button
          size="xs"
          variant="outline"
          leftIcon={<Printer className="h-3.5 w-3.5" />}
          onClick={() =>
            setPrintNote({
              documentType: 'DEBIT NOTE',
              referenceNumber: dn.debitNoteNumber,
              statusLabel: dn.status.toUpperCase(),
              issueDate: formatDate(dn.issueDate),
              companyName: activeTenant?.name ?? 'Wholesale Business',
              companyGstin: activeTenant?.registration.gstin,
              companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
              leftParty: {
                title: 'Debit Issued To Supplier',
                name: dn.supplierName,
                address: `Bill: ${dn.billNumber || 'N/A'} • Return: ${dn.returnNumber || 'N/A'}`,
              },
              currency,
              lines: dn.items.map((i) => ({
                sku: i.sku,
                name: i.productName,
                quantity: i.quantity,
                unit: 'Units',
                unitPrice: i.unitPrice,
                gstRate: i.gstRate,
                lineTotal: i.lineTotal,
              })),
              taxableValue: dn.taxableValue,
              cgstTotal: dn.cgstTotal,
              sgstTotal: dn.sgstTotal,
              igstTotal: dn.igstTotal,
              grandTotal: dn.grandTotal,
              notes: dn.reason,
              disclaimer:
                'Operational Debit Note foundation for supplier returns; accounting ledger reconciliation happens in Finance Phase.',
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
        title="Supplier Debit Notes"
        description="Operational debit adjustments generated when purchase returns are dispatched back to suppliers."
      />

      {error && <AlertBanner variant="danger" title="Error loading debit notes" message={error} />}

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<DebitNote>
              columns={columns}
              data={debitNotes}
              keyExtractor={(dn) => dn.id}
              emptyState={
                <EmptyState
                  title="No debit notes generated yet"
                  description="Dispatch an approved purchase return back to a supplier to automatically generate a Debit Note."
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
