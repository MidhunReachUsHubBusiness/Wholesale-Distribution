import * as React from 'react';
import { Plus, Printer, Truck } from 'lucide-react';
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
import { fetchEmployees } from '@/features/employees/slice/employeeSlice';
import { fulfilmentService } from '@/features/fulfilment/services/fulfilmentService';
import { fetchDispatches, fetchPackingRecords } from '@/features/fulfilment/slice/fulfilmentSlice';
import type { DispatchRecord } from '@/features/fulfilment/types/fulfilment';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

export const DispatchPreparationPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { dispatches, packingRecords, loading, error } = useAppSelector((s) => s.fulfilment);
  const orders = useAppSelector((s) => s.sales.orders);
  const employees = useAppSelector((s) => s.employees.items);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [salesOrderId, setSalesOrderId] = React.useState('');
  const [deliveryEmployeeId, setDeliveryEmployeeId] = React.useState('');
  const [transporterName, setTransporterName] = React.useState('Apex Fleet Logistics');
  const [vehicleNumber, setVehicleNumber] = React.useState('MH-01-DL-4410');
  const [trackingReference, setTrackingReference] = React.useState('');
  const [dispatchDate, setDispatchDate] = React.useState('2026-12-22');
  const [deliveryNotes, setDeliveryNotes] = React.useState('');
  const [lineQtys, setLineQtys] = React.useState<Record<string, number>>({});
  const [acting, setActing] = React.useState(false);
  const [printChallan, setPrintChallan] = React.useState<PrintableDocumentData | null>(null);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchDispatches({ tenantId: activeTenantId, status: 'ready_for_dispatch' }));
    void dispatch(fetchPackingRecords(activeTenantId));
    void dispatch(fetchSalesOrders({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchEmployees({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const packableOrders = React.useMemo(
    () =>
      orders.filter((o) =>
        o.items.some((i) => i.packedQuantity - i.dispatchedQuantity > 0 && i.reservedQuantity > 0),
      ),
    [orders],
  );

  React.useEffect(() => {
    if (!salesOrderId && packableOrders.length > 0) setSalesOrderId(packableOrders[0]!.id);
  }, [packableOrders, salesOrderId]);

  const selectedOrder = orders.find((o) => o.id === salesOrderId);

  React.useEffect(() => {
    if (!selectedOrder) return;
    const init: Record<string, number> = {};
    for (const item of selectedOrder.items) {
      init[item.id] = Math.max(0, Math.min(item.packedQuantity - item.dispatchedQuantity, item.reservedQuantity));
    }
    setLineQtys(init);
  }, [selectedOrder]);

  const handlePrepare = async () => {
    if (!activeTenantId || !selectedOrder) return;
    const packRec = packingRecords.find((p) => p.salesOrderId === selectedOrder.id);
    setActing(true);
    try {
      const created = await fulfilmentService.prepareDispatch(activeTenantId, {
        salesOrderId: selectedOrder.id,
        packingRecordId: packRec?.id,
        deliveryEmployeeId: deliveryEmployeeId || undefined,
        transporterName,
        vehicleNumber,
        trackingReference,
        dispatchDate,
        deliveryNotes,
        items: selectedOrder.items.map((item) => ({
          salesOrderItemId: item.id,
          dispatchQuantity: Number(lineQtys[item.id] ?? 0),
        })),
      });
      toast.success(`Dispatch ${created.dispatchNumber} staged (${created.totalDispatchQuantity} units).`);
      setCreateOpen(false);
      setDeliveryNotes('');
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not stage dispatch');
    } finally {
      setActing(false);
    }
  };

  const handleExecuteDispatch = async (d: DispatchRecord) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const updated = await fulfilmentService.dispatchAction(activeTenantId, d.id, 'dispatch');
      toast.success(
        `Shipment ${updated.shipmentNumber} dispatched! Reserved stock deducted & Stock Out logged.`,
      );
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Dispatch failed');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<DispatchRecord>[] = [
    {
      key: 'dsp',
      header: 'Dispatch & Challan',
      cell: (d) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {d.shipmentNumber}
          </p>
          <p className="text-[11px] text-slate-500">
            {d.challanNumber} • Order {d.orderNumber}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Address',
      cell: (d) => (
        <div>
          <p className="font-medium">{d.customerName}</p>
          <p className="text-[11px] text-slate-500">
            {d.deliveryAddress.city}, {d.deliveryAddress.state}
          </p>
        </div>
      ),
    },
    {
      key: 'transport',
      header: 'Carrier / Vehicle',
      cell: (d) => (
        <div className="text-xs">
          <p>{d.deliveryEmployeeName || d.transporterName || 'Assigned Carrier'}</p>
          <p className="font-mono text-[11px] text-slate-500">{d.vehicleNumber || '—'}</p>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Pkg / Qty',
      cell: (d) => `${d.packageCount} pkg • ${d.totalDispatchQuantity} units`,
    },
    {
      key: 'invoice',
      header: 'Invoice Status',
      cell: (d) =>
        d.invoiceNumber ? (
          <Badge variant="info">
            {d.invoiceNumber} ({d.invoiceStatus})
          </Badge>
        ) : (
          <Badge variant="warning">Pending Invoice</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (d) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="xs"
            variant="outline"
            leftIcon={<Printer className="h-3.5 w-3.5" />}
            onClick={() =>
              setPrintChallan({
                documentType: 'DELIVERY CHALLAN',
                referenceNumber: d.challanNumber,
                statusLabel: d.status.replace(/_/g, ' ').toUpperCase(),
                issueDate: formatDate(d.dispatchDate),
                companyName: activeTenant?.name ?? 'Wholesale Business',
                companyGstin: activeTenant?.registration.gstin,
                companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
                leftParty: {
                  title: 'Consignee / Deliver To',
                  name: d.customerName,
                  address: `${d.deliveryAddress.addressLine1}, ${d.deliveryAddress.city}, ${d.deliveryAddress.state}`,
                },
                rightParty: {
                  title: 'Dispatch Warehouse',
                  name: d.warehouseName,
                  address: `Driver / Carrier: ${d.deliveryEmployeeName || d.transporterName || 'Fleet'} • Vehicle: ${d.vehicleNumber || '—'}`,
                },
                metaFields: [
                  { label: 'Shipment #', value: d.shipmentNumber },
                  { label: 'Sales Order', value: d.orderNumber },
                  { label: 'Invoice Ref', value: d.invoiceNumber || 'N/A' },
                  { label: 'Packages', value: String(d.packageCount) },
                ],
                hideFinancials: true,
                lines: d.items.map((i) => ({
                  sku: i.sku,
                  name: i.productName,
                  quantity: i.dispatchQuantity,
                  unit: i.unitName,
                  extraNote: `Ordered: ${i.orderedQuantity} • Remaining after shipment: ${i.remainingQuantity}`,
                })),
                notes: d.deliveryNotes,
              })
            }
          >
            Challan
          </Button>
          {can('fulfilment.dispatch_orders') && (
            <Button
              size="xs"
              loading={acting}
              leftIcon={<Truck className="h-3.5 w-3.5" />}
              onClick={() => void handleExecuteDispatch(d)}
            >
              Dispatch Now
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dispatch Preparation"
        description="Stage full or partial packed shipments, assign drivers/vehicles, print delivery challans, and execute dispatch stock deduction."
        actions={
          can('fulfilment.prepare_dispatch') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={packableOrders.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Prepare Shipment
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading dispatches" message={error} />}

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<DispatchRecord>
              columns={columns}
              data={dispatches}
              keyExtractor={(d) => d.id}
              emptyState={
                <EmptyState
                  title="No staged dispatches awaiting rollout"
                  description="Prepare a shipment from a packed sales order to generate a Delivery Challan."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Prepare Shipment & Delivery Challan"
        description="Supports partial fulfilment across multiple dispatches. Reserved stock deducts when dispatched."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={acting} onClick={() => void handlePrepare()}>
              Stage Dispatch
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Packed Sales Order" required>
              <Select
                value={salesOrderId}
                onChange={(e) => setSalesOrderId(e.target.value)}
                options={packableOrders.map((o) => ({
                  value: o.id,
                  label: `${o.orderNumber} — ${o.customerName}`,
                }))}
              />
            </FormField>
            <FormField label="Delivery Staff">
              <Select
                value={deliveryEmployeeId}
                onChange={(e) => setDeliveryEmployeeId(e.target.value)}
                options={[
                  { value: '', label: 'Select driver / courier...' },
                  ...employees.map((e) => ({ value: e.id, label: `${e.fullName} (${e.roleName})` })),
                ]}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <FormField label="Transporter">
              <Input value={transporterName} onChange={(e) => setTransporterName(e.target.value)} />
            </FormField>
            <FormField label="Vehicle Number">
              <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} />
            </FormField>
            <FormField label="Tracking Ref">
              <Input
                placeholder="TRK-..."
                value={trackingReference}
                onChange={(e) => setTrackingReference(e.target.value)}
              />
            </FormField>
            <FormField label="Dispatch Date" required>
              <Input
                type="date"
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
              />
            </FormField>
          </div>

          {selectedOrder && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-zinc-800">
              <p className="font-semibold">Shipment Quantities (Partial Fulfilment Supported)</p>
              {selectedOrder.items.map((item) => {
                const remaining = Math.max(0, item.packedQuantity - item.dispatchedQuantity);
                return (
                  <div key={item.id} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{item.productName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} • Packed &amp; Undispatched: {remaining} (Reserved: {item.reservedQuantity})
                      </p>
                    </div>
                    <div className="w-28">
                      <Input
                        type="number"
                        min={0}
                        max={remaining}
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
                );
              })}
            </div>
          )}

          <FormField label="Delivery Instructions / Notes">
            <Textarea
              rows={2}
              value={deliveryNotes}
              onChange={(e) => setDeliveryNotes(e.target.value)}
            />
          </FormField>
        </div>
      </Modal>

      <PrintableDocumentModal
        open={Boolean(printChallan)}
        onClose={() => setPrintChallan(null)}
        document={printChallan}
      />
    </div>
  );
};
