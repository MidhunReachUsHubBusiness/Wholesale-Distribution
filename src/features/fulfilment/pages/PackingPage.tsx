import * as React from 'react';
import { Package, Plus, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal, type PrintableDocumentData } from '@/components/common/PrintableDocumentModal';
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
import { fulfilmentService } from '@/features/fulfilment/services/fulfilmentService';
import { fetchPackingRecords, fetchPickingLists } from '@/features/fulfilment/slice/fulfilmentSlice';
import type { PackingRecord } from '@/features/fulfilment/types/fulfilment';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

export const PackingPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { packingRecords, pickingLists, loading, error } = useAppSelector((s) => s.fulfilment);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [pickingListId, setPickingListId] = React.useState('');
  const [packingDate, setPackingDate] = React.useState('2026-12-22');
  const [packageLabel, setPackageLabel] = React.useState('Master Carton Box #1');
  const [boxType, setBoxType] = React.useState('Corrugated Master Carton');
  const [weightKg, setWeightKg] = React.useState(45);
  const [dimensions, setDimensions] = React.useState('60 x 40 x 40 cm');
  const [notes, setNotes] = React.useState('');
  const [lineQtys, setLineQtys] = React.useState<Record<string, number>>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [printSlip, setPrintSlip] = React.useState<PrintableDocumentData | null>(null);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchPackingRecords(activeTenantId));
    void dispatch(fetchPickingLists({ tenantId: activeTenantId, status: 'completed' }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const completedPickings = React.useMemo(
    () =>
      pickingLists.filter(
        (p) =>
          p.status === 'completed' &&
          !packingRecords.some((pk) => pk.pickingListId === p.id && pk.status === 'packed'),
      ),
    [pickingLists, packingRecords],
  );

  React.useEffect(() => {
    if (!pickingListId && completedPickings.length > 0) {
      setPickingListId(completedPickings[0]!.id);
    }
  }, [completedPickings, pickingListId]);

  const activePick = pickingLists.find((p) => p.id === pickingListId);

  React.useEffect(() => {
    if (!activePick) return;
    const init: Record<string, number> = {};
    for (const item of activePick.items) {
      init[item.salesOrderItemId] = item.pickedQuantity;
    }
    setLineQtys(init);
  }, [activePick]);

  const handleCreatePacking = async () => {
    if (!activeTenantId || !activePick) return;
    setSubmitting(true);
    try {
      const created = await fulfilmentService.createPackingRecord(activeTenantId, {
        pickingListId: activePick.id,
        packingDate,
        notes,
        packages: [
          {
            packageLabel,
            boxType,
            weightKg: Number(weightKg),
            dimensions,
            items: activePick.items.map((item) => ({
              salesOrderItemId: item.salesOrderItemId,
              quantity: Number(lineQtys[item.salesOrderItemId] ?? 0),
            })),
          },
        ],
      });
      toast.success(`Packing Record ${created.packingNumber} completed.`);
      setCreateOpen(false);
      setNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create packing record');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<PackingRecord>[] = [
    {
      key: 'pack',
      header: 'Packing #',
      cell: (pk) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {pk.packingNumber}
          </p>
          <p className="text-[11px] text-slate-500">Order {pk.orderNumber}</p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (pk) => pk.customerName },
    { key: 'warehouse', header: 'Warehouse', cell: (pk) => pk.warehouseName },
    {
      key: 'metrics',
      header: 'Packages & Weight',
      cell: (pk) => `${pk.packageCount} box(es) • ${pk.totalWeightKg} kg`,
    },
    { key: 'date', header: 'Packed Date', cell: (pk) => formatDate(pk.packingDate) },
    {
      key: 'status',
      header: 'Status',
      cell: (pk) => (
        <Badge variant={pk.status === 'packed' ? 'success' : 'warning'}>
          <span className="capitalize">{pk.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (pk) => (
        <Button
          size="xs"
          variant="outline"
          leftIcon={<Printer className="h-3.5 w-3.5" />}
          onClick={() =>
            setPrintSlip({
              documentType: 'PACKING SLIP',
              referenceNumber: pk.packingNumber,
              statusLabel: pk.status.toUpperCase(),
              issueDate: formatDate(pk.packingDate),
              companyName: activeTenant?.name ?? 'Wholesale Business',
              companyGstin: activeTenant?.registration.gstin,
              companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
              leftParty: {
                title: 'Customer',
                name: pk.customerName,
                address: `Sales Order Ref: ${pk.orderNumber}`,
              },
              rightParty: {
                title: 'Packing Warehouse',
                name: pk.warehouseName,
                address: `Picking Ref: ${pk.pickingNumber}`,
              },
              metaFields: [
                { label: 'Package Count', value: String(pk.packageCount) },
                { label: 'Total Weight', value: `${pk.totalWeightKg} kg` },
                { label: 'Packed By', value: pk.packingEmployeeName || 'Staff' },
              ],
              hideFinancials: true,
              lines: pk.packages.flatMap((box) =>
                box.items.map((i) => ({
                  sku: i.sku,
                  name: i.productName,
                  hsnCode: box.packageLabel,
                  quantity: i.quantity,
                  unit: i.unitName,
                  extraNote: `${box.boxType} (${box.weightKg} kg)`,
                })),
              ),
              notes: pk.notes,
            })
          }
        >
          Print Slip
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Packing Management"
        description="Assign picked inventory into physical cartons or pallets, verify package weights, and generate packing slips."
        actions={
          can('fulfilment.manage_packing') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={completedPickings.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Pack Completed Pick
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading packing records" message={error} />}

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<PackingRecord>
              columns={columns}
              data={packingRecords}
              keyExtractor={(pk) => pk.id}
              emptyState={
                <EmptyState
                  title="No packing records yet"
                  description="Complete a picking list before packing goods for shipment."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Packing Record"
        description="Assign picked quantities to packages. Packed quantities cannot exceed picked quantities."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={submitting}
              leftIcon={<Package className="h-3.5 w-3.5" />}
              onClick={() => void handleCreatePacking()}
            >
              Complete Packing
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Completed Picking List" required>
              <Select
                value={pickingListId}
                onChange={(e) => setPickingListId(e.target.value)}
                options={completedPickings.map((p) => ({
                  value: p.id,
                  label: `${p.pickingNumber} — ${p.orderNumber} (${p.customerName})`,
                }))}
              />
            </FormField>
            <FormField label="Packing Date" required>
              <Input
                type="date"
                value={packingDate}
                onChange={(e) => setPackingDate(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <FormField label="Package Label" required>
              <Input value={packageLabel} onChange={(e) => setPackageLabel(e.target.value)} />
            </FormField>
            <FormField label="Box / Pallet Type" required>
              <Input value={boxType} onChange={(e) => setBoxType(e.target.value)} />
            </FormField>
            <FormField label="Weight (kg)" required>
              <Input
                type="number"
                min={0.1}
                step="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(Number(e.target.value))}
              />
            </FormField>
            <FormField label="Dimensions">
              <Input value={dimensions} onChange={(e) => setDimensions(e.target.value)} />
            </FormField>
          </div>

          {activePick && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <p className="font-semibold">Pack Quantities (Max = Picked Qty)</p>
              {activePick.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{item.productName}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {item.sku} • Picked: {item.pickedQuantity} {item.unitName}
                    </p>
                  </div>
                  <div className="w-28">
                    <Input
                      type="number"
                      min={0}
                      max={item.pickedQuantity}
                      value={lineQtys[item.salesOrderItemId] ?? item.pickedQuantity}
                      onChange={(e) =>
                        setLineQtys((prev) => ({
                          ...prev,
                          [item.salesOrderItemId]: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <FormField label="Packing Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      <PrintableDocumentModal
        open={Boolean(printSlip)}
        onClose={() => setPrintSlip(null)}
        document={printSlip}
      />
    </div>
  );
};
