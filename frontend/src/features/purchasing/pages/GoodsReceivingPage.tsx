import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, Plus, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal, type PrintableDocumentData } from '@/components/common/PrintableDocumentModal';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import { fetchGrns, fetchPurchaseOrders } from '@/features/purchasing/slice/purchasingSlice';
import type { GoodsReceiptNote, PurchaseOrder } from '@/features/purchasing/types/purchasing';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchStorageLocations } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

interface GrnLineInput {
  poItemId: string;
  productName: string;
  sku: string;
  orderedQuantity: number;
  previouslyReceived: number;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  storageLocationId: string;
  batchNumber: string;
  expiryDate: string;
  rejectionReason: string;
}

export const GoodsReceivingPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const [searchParams] = useSearchParams();
  const preselectPoId = searchParams.get('poId') ?? '';
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { grns, orders, loading, error } = useAppSelector((s) => s.purchasing);
  const storageLocations = useAppSelector((s) => s.warehouses.locations);

  const [createOpen, setCreateOpen] = React.useState(Boolean(preselectPoId));
  const [selectedPoId, setSelectedPoId] = React.useState(preselectPoId);
  const [receivedDate, setReceivedDate] = React.useState('2026-12-22');
  const [notes, setNotes] = React.useState('');
  const [idempotencyKey, setIdempotencyKey] = React.useState(`grn-${Date.now()}`);
  const [lines, setLines] = React.useState<GrnLineInput[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [printGrn, setPrintGrn] = React.useState<PrintableDocumentData | null>(null);

  const eligibleOrders = React.useMemo(
    () =>
      orders.filter((po) =>
        ['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(po.status),
      ),
    [orders],
  );

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchGrns({ tenantId: activeTenantId }));
    void dispatch(fetchPurchaseOrders({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchStorageLocations({ tenantId: activeTenantId }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const initLinesFromPo = React.useCallback(
    (po: PurchaseOrder | undefined) => {
      if (!po) {
        setLines([]);
        return;
      }
      const whLocs = storageLocations.filter((l) => l.warehouseId === po.destinationWarehouseId);
      setLines(
        po.items
          .filter((i) => i.orderedQuantity - i.receivedQuantity > 0)
          .map((item) => {
            const pending = item.orderedQuantity - item.receivedQuantity;
            return {
              poItemId: item.id,
              productName: item.productName,
              sku: item.sku,
              orderedQuantity: item.orderedQuantity,
              previouslyReceived: item.receivedQuantity,
              receivedQuantity: pending,
              acceptedQuantity: pending,
              rejectedQuantity: 0,
              storageLocationId: whLocs[0]?.id ?? '',
              batchNumber: `LOT-${item.sku.slice(0, 6)}-2612`,
              expiryDate: '2027-09-30',
              rejectionReason: '',
            };
          }),
      );
    },
    [storageLocations],
  );

  React.useEffect(() => {
    if (!selectedPoId && eligibleOrders.length > 0) {
      setSelectedPoId(eligibleOrders[0]!.id);
    }
  }, [eligibleOrders, selectedPoId]);

  React.useEffect(() => {
    const po = orders.find((p) => p.id === selectedPoId);
    initLinesFromPo(po);
  }, [selectedPoId, orders, initLinesFromPo]);

  const handleOpenCreate = () => {
    setIdempotencyKey(`grn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const po = eligibleOrders.find((p) => p.id === selectedPoId) ?? eligibleOrders[0];
    if (po) {
      setSelectedPoId(po.id);
      initLinesFromPo(po);
    }
    setCreateOpen(true);
  };

  const handlePostGrn = async () => {
    if (!activeTenantId || !selectedPoId) return;
    setSubmitting(true);
    try {
      const created = await purchasingService.createGrn(activeTenantId, {
        purchaseOrderId: selectedPoId,
        receivedDate,
        notes,
        idempotencyKey,
        items: lines.map((l) => ({
          poItemId: l.poItemId,
          receivedQuantity: Number(l.receivedQuantity),
          acceptedQuantity: Number(l.acceptedQuantity),
          rejectedQuantity: Number(l.rejectedQuantity),
          storageLocationId: l.storageLocationId || null,
          batchNumber: l.batchNumber || undefined,
          expiryDate: l.expiryDate || undefined,
          rejectionReason: l.rejectionReason || undefined,
        })),
      });
      toast.success(
        `GRN ${created.grnNumber} posted! Accepted ${created.totalAcceptedQuantity} units added to stock.`,
      );
      setCreateOpen(false);
      setNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not post GRN');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedPo = orders.find((p) => p.id === selectedPoId);
  const warehouseLocations = selectedPo
    ? storageLocations.filter((l) => l.warehouseId === selectedPo.destinationWarehouseId)
    : [];

  const columns: TableColumn<GoodsReceiptNote>[] = [
    {
      key: 'grn',
      header: 'GRN #',
      cell: (g) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">{g.grnNumber}</p>
          <p className="text-[11px] text-slate-500">Posted by {g.receivedByName}</p>
        </div>
      ),
    },
    {
      key: 'po',
      header: 'Purchase Order',
      cell: (g) => (
        <Link
          to={`/app/purchasing/orders/${g.purchaseOrderId}`}
          className="font-mono text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {g.poNumber}
        </Link>
      ),
    },
    { key: 'supplier', header: 'Supplier', cell: (g) => g.supplierName },
    { key: 'wh', header: 'Warehouse', cell: (g) => g.warehouseName },
    { key: 'date', header: 'Received Date', cell: (g) => formatDate(g.receivedDate) },
    {
      key: 'qty',
      header: 'Accepted / Rejected',
      cell: (g) => (
        <div className="flex items-center gap-1.5">
          <Badge variant="success">{g.totalAcceptedQuantity} accepted</Badge>
          {g.totalRejectedQuantity > 0 && (
            <Badge variant="danger">{g.totalRejectedQuantity} rejected</Badge>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (g) => (
        <Button
          size="xs"
          variant="outline"
          leftIcon={<Printer className="h-3.5 w-3.5" />}
          onClick={() =>
            setPrintGrn({
              documentType: 'GOODS RECEIPT NOTE',
              referenceNumber: g.grnNumber,
              statusLabel: 'STOCK POSTED',
              issueDate: formatDate(g.receivedDate),
              companyName: activeTenant?.name ?? 'Wholesale Business',
              companyGstin: activeTenant?.registration.gstin,
              companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
              leftParty: {
                title: 'Supplier',
                name: g.supplierName,
                address: `Purchase Order Ref: ${g.poNumber}`,
              },
              rightParty: {
                title: 'Receiving Warehouse',
                name: g.warehouseName,
                address: `Received by: ${g.receivedByName}`,
              },
              hideFinancials: true,
              lines: g.items.map((i) => ({
                sku: i.sku,
                name: i.productName,
                hsnCode: i.batchNumber || '—',
                quantity: i.acceptedQuantity,
                unit: i.unitName,
                extraNote: `Ordered: ${i.orderedQuantity} • Rejected: ${i.rejectedQuantity} • Loc: ${i.storageLocationPath || 'Default'}`,
              })),
              notes: g.notes,
            })
          }
        >
          Print GRN
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Goods Receiving (GRN)"
        description="Inspect arriving supplier shipments, log batch/expiry details, and atomically post accepted stock into warehouse inventory."
        actions={
          can('purchases.receive_goods') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={eligibleOrders.length === 0}
              onClick={handleOpenCreate}
            >
              Post New GRN
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading GRNs" message={error} />}

      {eligibleOrders.length === 0 && (
        <AlertBanner
          variant="info"
          title="No POs Ready for Receiving"
          message="Approve or confirm a Purchase Order before posting a Goods Receipt Note."
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Posted Goods Receipt Notes</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <TableSkeleton />
          ) : (
            <DataTable<GoodsReceiptNote>
              columns={columns}
              data={grns}
              keyExtractor={(g) => g.id}
              emptyState={
                <EmptyState
                  title="No GRNs posted yet"
                  description="Post goods received against an approved Purchase Order to increase stock."
                />
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Post GRN Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record Goods Received Note (GRN)"
        description="Accepted quantities post atomically to warehouse inventory with Stock In movements and batch logs."
        size="xl"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={submitting}
              leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
              onClick={() => void handlePostGrn()}
            >
              Confirm &amp; Post Stock
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Purchase Order" required>
              <Select
                value={selectedPoId}
                onChange={(e) => setSelectedPoId(e.target.value)}
                options={eligibleOrders.map((po) => ({
                  value: po.id,
                  label: `${po.poNumber} — ${po.supplierName} (${po.destinationWarehouseName})`,
                }))}
              />
            </FormField>
            <FormField label="Received Date" required>
              <Input
                type="date"
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
              />
            </FormField>
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => {
              const pending = Math.max(0, line.orderedQuantity - line.previouslyReceived);
              return (
                <div
                  key={line.poItemId}
                  className="rounded-lg border border-slate-200 p-3 text-xs space-y-2 dark:border-zinc-800"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-zinc-100">
                        {line.productName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {line.sku} • Ordered: {line.orderedQuantity} • Previously Rcvd:{' '}
                        {line.previouslyReceived} • Pending: {pending}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <FormField label="Received">
                      <Input
                        type="number"
                        min={0}
                        max={pending}
                        value={line.receivedQuantity}
                        onChange={(e) => {
                          const rcvd = Math.max(0, Number(e.target.value));
                          setLines((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    receivedQuantity: rcvd,
                                    acceptedQuantity: Math.max(0, rcvd - row.rejectedQuantity),
                                  }
                                : row,
                            ),
                          );
                        }}
                      />
                    </FormField>
                    <FormField label="Accepted">
                      <Input
                        type="number"
                        min={0}
                        max={pending}
                        value={line.acceptedQuantity}
                        onChange={(e) => {
                          const acc = Math.max(0, Number(e.target.value));
                          setLines((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    acceptedQuantity: acc,
                                    rejectedQuantity: Math.max(0, row.receivedQuantity - acc),
                                  }
                                : row,
                            ),
                          );
                        }}
                      />
                    </FormField>
                    <FormField label="Rejected">
                      <Input
                        type="number"
                        min={0}
                        value={line.rejectedQuantity}
                        onChange={(e) => {
                          const rej = Math.max(0, Number(e.target.value));
                          setLines((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    rejectedQuantity: rej,
                                    acceptedQuantity: Math.max(0, row.receivedQuantity - rej),
                                  }
                                : row,
                            ),
                          );
                        }}
                      />
                    </FormField>
                    <FormField label="Putaway Bin / Loc">
                      <Select
                        value={line.storageLocationId}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, storageLocationId: e.target.value } : row,
                            ),
                          )
                        }
                        options={[
                          { value: '', label: 'General Warehouse Floor' },
                          ...warehouseLocations.map((l) => ({ value: l.id, label: l.fullPath })),
                        ]}
                      />
                    </FormField>
                    <FormField label="Batch / Expiry">
                      <Input
                        placeholder="LOT-XXX"
                        value={line.batchNumber}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, batchNumber: e.target.value } : row,
                            ),
                          )
                        }
                      />
                    </FormField>
                  </div>
                </div>
              );
            })}
          </div>

          <FormField label="Receiving / QC Inspection Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      <PrintableDocumentModal
        open={Boolean(printGrn)}
        onClose={() => setPrintGrn(null)}
        document={printGrn}
      />
    </div>
  );
};
