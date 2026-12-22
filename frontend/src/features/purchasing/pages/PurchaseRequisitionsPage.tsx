import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightCircle,
  CheckCircle2,
  ClipboardList,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Textarea } from '@/components/ui/Textarea';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import { fetchPurchaseRequisitions } from '@/features/purchasing/slice/purchasingSlice';
import type {
  PurchaseRequisitionRecord,
  RequisitionPriority,
  RequisitionStatus,
} from '@/features/purchasing/types/purchasing';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatDate, formatNumber } from '@/utils/format';

const STATUS_BADGE: Record<RequisitionStatus, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  draft: 'neutral',
  pending_approval: 'warning',
  approved: 'info',
  rejected: 'danger',
  converted_to_po: 'success',
  cancelled: 'neutral',
};

const PRIORITY_BADGE: Record<RequisitionPriority, 'neutral' | 'info' | 'warning' | 'danger'> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'danger',
};

export const PurchaseRequisitionsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const {
    requisitions,
    requisitionsTotal,
    requisitionsPage,
    requisitionsTotalPages,
    loading,
    error,
  } = useAppSelector((s) => s.purchasing);
  const warehouses = useAppSelector((s) => s.warehouses.items);
  const products = useAppSelector((s) => s.products.items);
  const suppliers = useAppSelector((s) => s.suppliers.items);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [priorityFilter, setPriorityFilter] = React.useState('all');
  const [page, setPage] = React.useState(1);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedReq, setSelectedReq] = React.useState<PurchaseRequisitionRecord | null>(null);
  const [convertTarget, setConvertTarget] = React.useState<PurchaseRequisitionRecord | null>(null);
  const [convertSupplierId, setConvertSupplierId] = React.useState('');
  const [commentText, setCommentText] = React.useState('');
  const [rejectReason, setRejectReason] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  // Create form state
  const [warehouseId, setWarehouseId] = React.useState('');
  const [requiredDate, setRequiredDate] = React.useState('2026-12-30');
  const [priority, setPriority] = React.useState<RequisitionPriority>('normal');
  const [reason, setReason] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [draftItems, setDraftItems] = React.useState<
    Array<{ productId: string; requestedQuantity: number; preferredSupplierId: string }>
  >([{ productId: '', requestedQuantity: 20, preferredSupplierId: '' }]);

  const loadRequisitions = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchPurchaseRequisitions({
        tenantId: activeTenantId,
        params: { search, status: statusFilter, priority: priorityFilter, page, pageSize: 10 },
      }),
    );
  }, [activeTenantId, search, statusFilter, priorityFilter, page, dispatch]);

  React.useEffect(() => {
    loadRequisitions();
  }, [loadRequisitions]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100, status: 'active' } }));
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!warehouseId && warehouses.length > 0) {
      setWarehouseId(warehouses[0]!.id);
    }
  }, [warehouses, warehouseId]);

  const handleCreate = async (submitForApproval: boolean) => {
    if (!activeTenantId || !warehouseId) return;
    const validLines = draftItems.filter((l) => l.productId && l.requestedQuantity > 0);
    if (!reason.trim() || validLines.length === 0) {
      toast.error('Provide a reason and at least one product line.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await purchasingService.createRequisition(activeTenantId, {
        requiredWarehouseId: warehouseId,
        requiredDate,
        priority,
        reason,
        notes,
        submitForApproval,
        items: validLines.map((l) => ({
          productId: l.productId,
          requestedQuantity: Number(l.requestedQuantity),
          preferredSupplierId: l.preferredSupplierId || null,
        })),
      });
      toast.success(`Requisition ${created.requisitionNumber} created.`);
      setCreateOpen(false);
      setReason('');
      setNotes('');
      setDraftItems([{ productId: '', requestedQuantity: 20, preferredSupplierId: '' }]);
      loadRequisitions();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create requisition');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (
    req: PurchaseRequisitionRecord,
    action: 'submit' | 'approve' | 'reject' | 'cancel',
    payload?: Record<string, unknown>,
  ) => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const updated = (await purchasingService.requisitionAction(
        activeTenantId,
        req.id,
        action,
        payload,
      )) as PurchaseRequisitionRecord;
      toast.success(`Requisition ${updated.requisitionNumber} updated (${updated.status.replace(/_/g, ' ')}).`);
      if (selectedReq?.id === req.id) setSelectedReq(updated);
      setRejectReason('');
      loadRequisitions();
    } catch (err) {
      toast.error((err as ApiError).message || 'Requisition action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddComment = async () => {
    if (!activeTenantId || !selectedReq || !commentText.trim()) return;
    setSubmitting(true);
    try {
      const updated = (await purchasingService.requisitionAction(
        activeTenantId,
        selectedReq.id,
        'comments',
        { message: commentText.trim() },
      )) as PurchaseRequisitionRecord;
      setSelectedReq(updated);
      setCommentText('');
      toast.success('Comment added.');
      loadRequisitions();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to add comment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertToPo = async () => {
    if (!activeTenantId || !convertTarget) return;
    setSubmitting(true);
    try {
      const res = (await purchasingService.requisitionAction(
        activeTenantId,
        convertTarget.id,
        'convert-to-po',
        { supplierId: convertSupplierId || undefined },
      )) as { purchaseOrder: { id: string; poNumber: string } };
      toast.success(`Draft PO ${res.purchaseOrder.poNumber} generated.`);
      setConvertTarget(null);
      loadRequisitions();
      navigate(`/app/purchasing/orders/${res.purchaseOrder.id}`);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not convert requisition');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<PurchaseRequisitionRecord>[] = [
    {
      key: 'number',
      header: 'Requisition #',
      cell: (r) => (
        <div>
          <button
            type="button"
            onClick={() => setSelectedReq(r)}
            className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
          >
            {r.requisitionNumber}
          </button>
          <p className="text-[11px] text-slate-500">By {r.requestedByName}</p>
        </div>
      ),
    },
    { key: 'warehouse', header: 'Warehouse', cell: (r) => r.requiredWarehouseName },
    {
      key: 'items',
      header: 'Requested Items',
      cell: (r) => (
        <div className="max-w-xs truncate text-xs">
          {r.items.map((i) => `${i.sku} (${formatNumber(i.requestedQuantity)})`).join(', ')}
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      cell: (r) => (
        <Badge variant={PRIORITY_BADGE[r.priority]}>
          <span className="capitalize">{r.priority}</span>
        </Badge>
      ),
    },
    {
      key: 'required',
      header: 'Required By',
      cell: (r) => formatDate(r.requiredDate),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <Badge variant={STATUS_BADGE[r.status]}>
          <span className="capitalize">{r.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button size="xs" variant="ghost" onClick={() => setSelectedReq(r)}>
            Inspect
          </Button>
          {r.status === 'approved' && can('purchases.create_order') && (
            <Button
              size="xs"
              variant="outline"
              leftIcon={<ArrowRightCircle className="h-3.5 w-3.5" />}
              onClick={() => {
                setConvertTarget(r);
                setConvertSupplierId(
                  r.items.find((i) => i.preferredSupplierId)?.preferredSupplierId ||
                    suppliers[0]?.id ||
                    '',
                );
              }}
            >
              Convert to PO
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Requisitions"
        description="Internal replenishment requests raised manually or via Low Stock alerts."
        actions={
          can('purchases.create_requisition') && (
            <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreateOpen(true)}>
              New Requisition
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading requisitions" message={error} />}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="w-full sm:w-64">
            <SearchInput
              placeholder="Search number, SKU, reason..."
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'draft', label: 'Draft' },
                { value: 'pending_approval', label: 'Pending Approval' },
                { value: 'approved', label: 'Approved' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'converted_to_po', label: 'Converted to PO' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
          </div>
          <div className="w-full sm:w-40">
            <Select
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All Priorities' },
                { value: 'low', label: 'Low' },
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' },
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
            <DataTable<PurchaseRequisitionRecord>
              columns={columns}
              data={requisitions}
              keyExtractor={(r) => r.id}
              emptyState={
                <EmptyState
                  title="No purchase requisitions found"
                  description="Create an internal purchase requisition or raise one from Low Stock Monitoring."
                />
              }
            />
            {requisitionsTotal > 0 && (
              <div className="px-4 pb-4">
                <Pagination
                  page={requisitionsPage}
                  totalPages={requisitionsTotalPages}
                  totalItems={requisitionsTotal}
                  pageSize={10}
                  onPageChange={setPage}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Create Requisition Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Purchase Requisition"
        description="Request procurement quantities for a target warehouse."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={submitting}
              onClick={() => void handleCreate(false)}
            >
              Save Draft
            </Button>
            <Button
              size="sm"
              loading={submitting}
              leftIcon={<Send className="h-3.5 w-3.5" />}
              onClick={() => void handleCreate(true)}
            >
              Submit for Approval
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Target Warehouse" required>
              <Select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </FormField>
            <FormField label="Required By Date" required>
              <Input
                type="date"
                value={requiredDate}
                onChange={(e) => setRequiredDate(e.target.value)}
              />
            </FormField>
            <FormField label="Priority" required>
              <Select
                value={priority}
                onChange={(e) => setPriority(e.target.value as RequisitionPriority)}
                options={[
                  { value: 'low', label: 'Low' },
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'High' },
                  { value: 'urgent', label: 'Urgent' },
                ]}
              />
            </FormField>
          </div>

          <FormField label="Justification / Reason" required>
            <Input
              placeholder="e.g., Festival safety stock replenishment for Mumbai hub"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Requested Products
              </p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                leftIcon={<Plus className="h-3 w-3" />}
                onClick={() =>
                  setDraftItems((prev) => [
                    ...prev,
                    { productId: '', requestedQuantity: 10, preferredSupplierId: '' },
                  ])
                }
              >
                Add Row
              </Button>
            </div>
            {draftItems.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <div className="col-span-12 sm:col-span-5">
                  <Select
                    value={line.productId}
                    onChange={(e) =>
                      setDraftItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, productId: e.target.value } : row,
                        ),
                      )
                    }
                    options={[
                      { value: '', label: 'Select product...' },
                      ...products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` })),
                    ]}
                  />
                </div>
                <div className="col-span-5 sm:col-span-2">
                  <Input
                    type="number"
                    min={1}
                    value={line.requestedQuantity}
                    onChange={(e) =>
                      setDraftItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, requestedQuantity: Number(e.target.value) } : row,
                        ),
                      )
                    }
                  />
                </div>
                <div className="col-span-6 sm:col-span-4">
                  <Select
                    value={line.preferredSupplierId}
                    onChange={(e) =>
                      setDraftItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, preferredSupplierId: e.target.value } : row,
                        ),
                      )
                    }
                    options={[
                      { value: '', label: 'Preferred / Any Supplier' },
                      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                  />
                </div>
                <div className="col-span-1 text-right">
                  {draftItems.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <FormField label="Additional Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      {/* Requisition Inspection & Approval Modal */}
      <Modal
        open={Boolean(selectedReq)}
        onClose={() => setSelectedReq(null)}
        title={selectedReq ? `Requisition ${selectedReq.requisitionNumber}` : 'Requisition'}
        description={
          selectedReq
            ? `${selectedReq.requiredWarehouseName} • Required ${formatDate(selectedReq.requiredDate)}`
            : ''
        }
        size="lg"
        footer={
          selectedReq && (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div className="flex flex-wrap gap-2">
                {selectedReq.status === 'draft' && can('purchases.create_requisition') && (
                  <Button
                    size="sm"
                    loading={submitting}
                    onClick={() => void handleAction(selectedReq, 'submit')}
                  >
                    Submit for Approval
                  </Button>
                )}
                {selectedReq.status === 'pending_approval' && can('purchases.approve_requisition') && (
                  <>
                    <Button
                      size="sm"
                      loading={submitting}
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => void handleAction(selectedReq, 'approve')}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      loading={submitting}
                      leftIcon={<XCircle className="h-3.5 w-3.5" />}
                      onClick={() =>
                        void handleAction(selectedReq, 'reject', { reason: rejectReason || 'Declined' })
                      }
                    >
                      Reject
                    </Button>
                  </>
                )}
                {selectedReq.status === 'approved' && can('purchases.create_order') && (
                  <Button
                    size="sm"
                    leftIcon={<ArrowRightCircle className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setConvertTarget(selectedReq);
                      setConvertSupplierId(
                        selectedReq.items.find((i) => i.preferredSupplierId)?.preferredSupplierId ||
                          suppliers[0]?.id ||
                          '',
                      );
                      setSelectedReq(null);
                    }}
                  >
                    Convert to PO
                  </Button>
                )}
              </div>
              <Button variant="outline" size="sm" onClick={() => setSelectedReq(null)}>
                Close
              </Button>
            </div>
          )
        }
      >
        {selectedReq && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_BADGE[selectedReq.status]}>
                {selectedReq.status.replace(/_/g, ' ')}
              </Badge>
              <Badge variant={PRIORITY_BADGE[selectedReq.priority]}>
                Priority: {selectedReq.priority}
              </Badge>
              {selectedReq.convertedPurchaseOrderNumber && (
                <Badge variant="success">
                  Converted to {selectedReq.convertedPurchaseOrderNumber}
                </Badge>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
              <p className="font-semibold text-slate-700 dark:text-zinc-300">Reason</p>
              <p className="mt-1 text-slate-600 dark:text-zinc-400">{selectedReq.reason}</p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-zinc-800">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-[11px] uppercase dark:bg-zinc-900">
                  <tr>
                    <th className="px-3 py-2">Product</th>
                    <th className="px-3 py-2">Preferred Supplier</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {selectedReq.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2">
                        <p className="font-medium">{item.productName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{item.sku}</p>
                      </td>
                      <td className="px-3 py-2">{item.preferredSupplierName || 'Unassigned'}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {item.requestedQuantity} {item.unitName}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedReq.status === 'pending_approval' && can('purchases.approve_requisition') && (
              <FormField label="Optional Rejection Reason">
                <Input
                  placeholder="Enter reason if rejecting..."
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </FormField>
            )}

            {/* Comments & History */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-zinc-300">
                  <MessageSquare className="h-3.5 w-3.5" /> Comments ({selectedReq.comments.length})
                </p>
                <div className="space-y-2 max-h-36 overflow-y-auto">
                  {selectedReq.comments.map((c) => (
                    <div key={c.id} className="rounded border border-slate-100 p-2 dark:border-zinc-800">
                      <p className="font-medium">{c.authorName}</p>
                      <p className="text-slate-600 dark:text-zinc-400">{c.message}</p>
                    </div>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <Input
                    placeholder="Add review comment..."
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                  />
                  <Button size="xs" variant="outline" loading={submitting} onClick={() => void handleAddComment()}>
                    Post
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-zinc-300">
                  <ClipboardList className="h-3.5 w-3.5" /> Requisition History
                </p>
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {selectedReq.activityHistory.map((act) => (
                    <div key={act.id} className="rounded border border-slate-100 p-2 dark:border-zinc-800">
                      <p className="font-medium">{act.action}</p>
                      <p className="text-slate-500">
                        {act.actorName} — {act.details}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Convert to PO Modal */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        title="Convert Requisition to Purchase Order"
        description={`Select supplier for ${convertTarget?.requisitionNumber ?? ''}`}
        size="sm"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConvertTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={submitting} onClick={() => void handleConvertToPo()}>
              Create Draft PO
            </Button>
          </>
        }
      >
        <FormField label="Target Supplier" required>
          <Select
            value={convertSupplierId}
            onChange={(e) => setConvertSupplierId(e.target.value)}
            options={suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.financial.paymentTerms})` }))}
          />
        </FormField>
      </Modal>
    </div>
  );
};
