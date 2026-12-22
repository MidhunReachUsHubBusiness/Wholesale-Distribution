import * as React from 'react';
import { ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { returnsService } from '@/features/returns/services/returnsService';
import { fetchSalesReturns } from '@/features/returns/slice/returnsSlice';
import type {
  InspectionCondition,
  ReturnDisposition,
  SalesReturn,
} from '@/features/returns/types/returns';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

interface LineInspectionDraft {
  condition: InspectionCondition;
  disposition: ReturnDisposition;
  inspectionNotes: string;
}

export const ReturnInspectionsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { salesReturns, loading, error } = useAppSelector((s) => s.returns);

  const [target, setTarget] = React.useState<SalesReturn | null>(null);
  const [lineStates, setLineStates] = React.useState<Record<string, LineInspectionDraft>>({});
  const [createCreditNote, setCreateCreditNote] = React.useState(true);
  const [overallNotes, setOverallNotes] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const loadReturns = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchSalesReturns({ tenantId: activeTenantId }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadReturns();
  }, [loadReturns]);

  const openInspection = (sr: SalesReturn) => {
    setTarget(sr);
    const map: Record<string, LineInspectionDraft> = {};
    for (const item of sr.items) {
      map[item.id] = {
        condition: item.inspectionCondition ?? 'good_condition',
        disposition: item.disposition ?? 'restock',
        inspectionNotes: item.inspectionNotes ?? '',
      };
    }
    setLineStates(map);
  };

  const handleProcessInspection = async () => {
    if (!activeTenantId || !target) return;
    setSubmitting(true);
    try {
      const res = await returnsService.salesReturnAction(
        activeTenantId,
        target.id,
        'inspect-process',
        {
          createCreditNote,
          notes: overallNotes,
          items: target.items.map((item) => ({
            itemId: item.id,
            inspectionCondition: lineStates[item.id]?.condition ?? 'good_condition',
            disposition: lineStates[item.id]?.disposition ?? 'restock',
            inspectionNotes: lineStates[item.id]?.inspectionNotes,
          })),
        },
      );
      toast.success(
        `Inspection posted for ${target.returnNumber}${res.creditNote ? ` • Credit Note ${res.creditNote.creditNoteNumber} generated` : ''}.`,
      );
      setTarget(null);
      setOverallNotes('');
      loadReturns();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not post return inspection');
    } finally {
      setSubmitting(false);
    }
  };

  const inspectable = salesReturns.filter((r) =>
    ['approved', 'under_inspection', 'completed'].includes(r.status),
  );

  const columns: TableColumn<SalesReturn>[] = [
    {
      key: 'ret',
      header: 'Return #',
      cell: (sr) => (
        <div>
          <p className="font-mono font-semibold">{sr.returnNumber}</p>
          <p className="text-[11px] text-slate-500">Order {sr.orderNumber}</p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (sr) => sr.customerName },
    { key: 'warehouse', header: 'Receiving Warehouse', cell: (sr) => sr.warehouseName },
    { key: 'reason', header: 'Claimed Reason', cell: (sr) => sr.reason },
    { key: 'date', header: 'Return Date', cell: (sr) => formatDate(sr.returnDate) },
    {
      key: 'status',
      header: 'QC Status',
      cell: (sr) =>
        sr.stockPosted ? (
          <Badge variant="success">QC Completed ({sr.inspectedByName})</Badge>
        ) : (
          <Badge variant="warning">Awaiting QC Inspection</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (sr) =>
        !sr.stockPosted && can('returns.inspect') && can('returns.process') ? (
          <Button
            size="xs"
            leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
            onClick={() => openInspection(sr)}
          >
            Inspect &amp; Post
          </Button>
        ) : (
          <span className="text-xs text-slate-400">
            {sr.creditNoteNumber ? `Issued ${sr.creditNoteNumber}` : 'Processed'}
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Warehouse Return Inspections"
        description="Evaluate physical returned condition, select inventory disposition (restock vs damaged vs reject), and trigger Credit Notes."
      />

      {error && <AlertBanner variant="danger" title="Error loading inspections" message={error} />}

      <Card>
        <CardHeader>
          <CardTitle>Approved Returns Inspection Queue</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <TableSkeleton />
          ) : (
            <DataTable<SalesReturn>
              columns={columns}
              data={inspectable}
              keyExtractor={(sr) => sr.id}
              emptyState={
                <EmptyState
                  title="No approved returns awaiting inspection"
                  description="Approve a sales return request to inspect physical stock and select disposition."
                />
              }
            />
          )}
        </CardContent>
      </Card>

      <Modal
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        title={target ? `QC Inspection — ${target.returnNumber}` : 'Return Inspection'}
        description={
          target
            ? `${target.warehouseName} • Dispositions execute stock movements once and prevent duplicate posting.`
            : ''
        }
        size="xl"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={submitting}
              leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
              onClick={() => void handleProcessInspection()}
            >
              Confirm QC &amp; Post Stock
            </Button>
          </>
        }
      >
        {target && (
          <div className="space-y-4">
            {target.items.map((item) => {
              const draft = lineStates[item.id] ?? {
                condition: 'good_condition',
                disposition: 'restock',
                inspectionNotes: '',
              };
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-200 p-3 space-y-3 text-xs dark:border-zinc-800"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-zinc-100">
                        {item.productName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} • Returned: {item.returnedQuantity} {item.unitName}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <FormField label="Physical Condition">
                      <Select
                        value={draft.condition}
                        onChange={(e) =>
                          setLineStates((prev) => ({
                            ...prev,
                            [item.id]: {
                              ...draft,
                              condition: e.target.value as InspectionCondition,
                            },
                          }))
                        }
                        options={[
                          { value: 'good_condition', label: 'Good Condition' },
                          { value: 'damaged', label: 'Damaged' },
                          { value: 'expired', label: 'Expired' },
                          { value: 'unusable', label: 'Unusable' },
                          { value: 'needs_further_inspection', label: 'Needs Further Inspection' },
                        ]}
                      />
                    </FormField>
                    <FormField label="Warehouse Disposition">
                      <Select
                        value={draft.disposition}
                        onChange={(e) =>
                          setLineStates((prev) => ({
                            ...prev,
                            [item.id]: {
                              ...draft,
                              disposition: e.target.value as ReturnDisposition,
                            },
                          }))
                        }
                        options={[
                          { value: 'restock', label: 'Restock (Add to Available Stock)' },
                          { value: 'damaged_inventory', label: 'Damaged Stock Pool' },
                          { value: 'refund_credit', label: 'Refund / Credit Note Only' },
                          { value: 'replacement', label: 'Eligible for Replacement' },
                          { value: 'supplier_return', label: 'Quarantine for Supplier Return' },
                          { value: 'reject_return', label: 'Reject Return (No Stock Change)' },
                        ]}
                      />
                    </FormField>
                    <FormField label="QC Line Notes">
                      <Input
                        placeholder="Packaging / seal check notes..."
                        value={draft.inspectionNotes}
                        onChange={(e) =>
                          setLineStates((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, inspectionNotes: e.target.value },
                          }))
                        }
                      />
                    </FormField>
                  </div>
                </div>
              );
            })}

            <Checkbox
              label="Automatically generate & apply Credit Note for accepted items"
              checked={createCreditNote}
              onChange={(e) => setCreateCreditNote(e.target.checked)}
            />

            <FormField label="Overall Inspection Summary">
              <Textarea
                rows={2}
                value={overallNotes}
                onChange={(e) => setOverallNotes(e.target.value)}
              />
            </FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
