import * as React from 'react';
import { CheckCircle2, Plus, Truck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchGrns } from '@/features/purchasing/slice/purchasingSlice';
import { returnsService } from '@/features/returns/services/returnsService';
import { fetchPurchaseReturns } from '@/features/returns/slice/returnsSlice';
import type {
  PurchaseReturn,
  PurchaseReturnStatus,
  ReturnReason,
} from '@/features/returns/types/returns';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate } from '@/utils/format';

const PRN_BADGE: Record<PurchaseReturnStatus, 'neutral' | 'warning' | 'info' | 'success' | 'danger'> = {
  draft: 'neutral',
  pending_approval: 'warning',
  approved: 'info',
  prepared: 'info',
  dispatched_to_supplier: 'warning',
  supplier_confirmed: 'info',
  completed: 'success',
  cancelled: 'danger',
};

const RETURN_REASONS: ReturnReason[] = [
  'Damaged goods',
  'Quality issue',
  'Wrong product',
  'Incorrect quantity',
  'Expired product',
  'Other',
];

export const PurchaseReturnsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { purchaseReturns, loading, error } = useAppSelector((s) => s.returns);
  const grns = useAppSelector((s) => s.purchasing.grns);

  const [statusFilter, setStatusFilter] = React.useState('all');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [grnId, setGrnId] = React.useState('');
  const [returnDate, setReturnDate] = React.useState('2026-12-22');
  const [reason, setReason] = React.useState<ReturnReason>('Quality issue');
  const [notes, setNotes] = React.useState('');
  const [lineQtys, setLineQtys] = React.useState<Record<string, number>>({});
  const [deductPool, setDeductPool] = React.useState<'available' | 'damaged'>('available');
  const [acting, setActing] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchPurchaseReturns({ tenantId: activeTenantId, params: { status: statusFilter } }));
    void dispatch(fetchGrns({ tenantId: activeTenantId }));
  }, [activeTenantId, statusFilter, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (!grnId && grns.length > 0) setGrnId(grns[0]!.id);
  }, [grns, grnId]);

  const selectedGrn = grns.find((g) => g.id === grnId);

  React.useEffect(() => {
    if (!selectedGrn) return;
    const init: Record<string, number> = {};
    for (const item of selectedGrn.items) {
      init[item.id] = 0;
    }
    setLineQtys(init);
  }, [selectedGrn]);

  const handleCreate = async () => {
    if (!activeTenantId || !selectedGrn) return;
    setActing(true);
    try {
      const created = await returnsService.createPurchaseReturn(activeTenantId, {
        purchaseOrderId: selectedGrn.purchaseOrderId,
        grnId: selectedGrn.id,
        warehouseId: selectedGrn.warehouseId,
        returnDate,
        reason,
        submitForApproval: true,
        notes,
        items: selectedGrn.items
          .filter((i) => i.acceptedQuantity > 0)
          .map((item) => ({
            productId: item.productId,
            variantId: item.variantId ?? null,
            returnQuantity: Number(lineQtys[item.id] ?? 0),
            batchNumber: item.batchNumber,
            deductFrom: deductPool,
          })),
      });
      toast.success(`Purchase Return ${created.returnNumber} submitted.`);
      setCreateOpen(false);
      setNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create purchase return');
    } finally {
      setActing(false);
    }
  };

  const handleAction = async (
    prn: PurchaseReturn,
    action: 'approve' | 'dispatch' | 'complete' | 'cancel',
  ) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const res = await returnsService.purchaseReturnAction(activeTenantId, prn.id, action);
      if (action === 'dispatch' && res.debitNote) {
        toast.success(
          `${prn.returnNumber} dispatched! Stock deducted & Debit Note ${res.debitNote.debitNoteNumber} issued.`,
        );
      } else {
        toast.success(`Purchase Return ${prn.returnNumber} updated.`);
      }
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Purchase return action failed');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<PurchaseReturn>[] = [
    {
      key: 'prn',
      header: 'Return #',
      cell: (r) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {r.returnNumber}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.poNumber} • {r.grnNumber}
          </p>
        </div>
      ),
    },
    { key: 'supplier', header: 'Supplier', cell: (r) => r.supplierName },
    { key: 'reason', header: 'Reason', cell: (r) => r.reason },
    { key: 'date', header: 'Return Date', cell: (r) => formatDate(r.returnDate) },
    {
      key: 'val',
      header: 'Debit Value',
      className: 'text-right',
      cell: (r) => (
        <span className="font-mono font-semibold">
          {formatCurrency(r.totalReturnValue, currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status & Debit Note',
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          <Badge variant={PRN_BADGE[r.status]}>
            <span className="capitalize">{r.status.replace(/_/g, ' ')}</span>
          </Badge>
          {r.debitNoteNumber && <Badge variant="success">{r.debitNoteNumber}</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          {['draft', 'pending_approval'].includes(r.status) && can('returns.approve') && (
            <Button
              size="xs"
              variant="outline"
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
              onClick={() => void handleAction(r, 'approve')}
            >
              Approve
            </Button>
          )}
          {['approved', 'prepared'].includes(r.status) && can('returns.process') && (
            <Button
              size="xs"
              leftIcon={<Truck className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(r, 'dispatch')}
            >
              Dispatch to Supplier
            </Button>
          )}
          {r.status === 'dispatched_to_supplier' && can('returns.process') && (
            <Button size="xs" variant="secondary" onClick={() => void handleAction(r, 'complete')}>
              Mark Completed
            </Button>
          )}
          {!r.stockDeducted && r.status !== 'cancelled' && can('returns.approve') && (
            <Button
              size="xs"
              variant="ghost"
              title="Cancel Return"
              onClick={() => void handleAction(r, 'cancel')}
            >
              <XCircle className="h-3.5 w-3.5 text-rose-500" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Returns (Return to Supplier)"
        description="Return defective or excess supplier receipts from posted GRNs, deduct warehouse stock upon dispatch, and generate Debit Notes."
        actions={
          can('returns.create') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={grns.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Create Purchase Return
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading purchase returns" message={error} />}

      <Card>
        <CardContent className="flex items-center gap-3 p-4">
          <div className="w-full sm:w-52">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'pending_approval', label: 'Pending Approval' },
                { value: 'approved', label: 'Approved' },
                { value: 'dispatched_to_supplier', label: 'Dispatched' },
                { value: 'completed', label: 'Completed' },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<PurchaseReturn>
              columns={columns}
              data={purchaseReturns}
              keyExtractor={(r) => r.id}
              emptyState={
                <EmptyState
                  title="No supplier purchase returns found"
                  description="Initiate a purchase return against a posted GRN."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Supplier Purchase Return"
        description="Quantities cannot exceed eligible GRN accepted quantities minus previously returned units."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={acting} onClick={() => void handleCreate()}>
              Submit Purchase Return
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Posted GRN" required>
              <Select
                value={grnId}
                onChange={(e) => setGrnId(e.target.value)}
                options={grns.map((g) => ({
                  value: g.id,
                  label: `${g.grnNumber} (${g.poNumber} — ${g.supplierName})`,
                }))}
              />
            </FormField>
            <FormField label="Deduct Stock Pool" required>
              <Select
                value={deductPool}
                onChange={(e) => setDeductPool(e.target.value as 'available' | 'damaged')}
                options={[
                  { value: 'available', label: 'Available Warehouse Stock' },
                  { value: 'damaged', label: 'Damaged / Quarantine Stock' },
                ]}
              />
            </FormField>
            <FormField label="Return Reason" required>
              <Select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReturnReason)}
                options={RETURN_REASONS.map((r) => ({ value: r, label: r }))}
              />
            </FormField>
            <FormField label="Return Date" required>
              <Input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
              />
            </FormField>
          </div>

          {selectedGrn && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <p className="font-semibold">GRN Received Items ({selectedGrn.warehouseName})</p>
              {selectedGrn.items
                .filter((i) => i.acceptedQuantity > 0)
                .map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{item.productName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} • Accepted: {item.acceptedQuantity} {item.unitName}
                      </p>
                    </div>
                    <div className="w-28">
                      <Input
                        type="number"
                        min={0}
                        max={item.acceptedQuantity}
                        value={lineQtys[item.id] ?? 0}
                        onChange={(e) =>
                          setLineQtys((prev) => ({
                            ...prev,
                            [item.id]: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}

          <FormField label="Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>
    </div>
  );
};
