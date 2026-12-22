import * as React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal, type PrintableDocumentData } from '@/components/common/PrintableDocumentModal';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fulfilmentService } from '@/features/fulfilment/services/fulfilmentService';
import { fetchDispatches } from '@/features/fulfilment/slice/fulfilmentSlice';
import type { DispatchRecord, DispatchStatus } from '@/features/fulfilment/types/fulfilment';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

const SHP_BADGE: Record<DispatchStatus, 'neutral' | 'warning' | 'info' | 'success' | 'danger'> = {
  preparing: 'neutral',
  ready_for_dispatch: 'warning',
  dispatched: 'info',
  in_transit: 'info',
  delivered: 'success',
  cancelled: 'danger',
};

export const ShipmentsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { dispatches, loading, error } = useAppSelector((s) => s.fulfilment);
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [acting, setActing] = React.useState(false);
  const [printChallan, setPrintChallan] = React.useState<PrintableDocumentData | null>(null);

  const loadShipments = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchDispatches({ tenantId: activeTenantId, status: statusFilter }));
  }, [activeTenantId, statusFilter, dispatch]);

  React.useEffect(() => {
    loadShipments();
  }, [loadShipments]);

  const handleMarkDelivered = async (d: DispatchRecord) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const updated = await fulfilmentService.dispatchAction(activeTenantId, d.id, 'deliver');
      toast.success(`Shipment ${updated.shipmentNumber} marked delivered!`);
      loadShipments();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update delivery status');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<DispatchRecord>[] = [
    {
      key: 'shp',
      header: 'Shipment & Challan',
      cell: (d) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {d.shipmentNumber}
          </p>
          <p className="text-[11px] text-slate-500">
            Order{' '}
            <Link
              to={`/app/sales/orders/${d.salesOrderId}`}
              className="text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {d.orderNumber}
            </Link>
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Route',
      cell: (d) => (
        <div>
          <p className="font-medium">{d.customerName}</p>
          <p className="text-[11px] text-slate-500">
            {d.deliveryAddress.addressLine1}, {d.deliveryAddress.city}
          </p>
        </div>
      ),
    },
    {
      key: 'carrier',
      header: 'Driver & Vehicle',
      cell: (d) => (
        <div className="text-xs">
          <p>{d.deliveryEmployeeName || d.transporterName || 'Fleet'}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {d.vehicleNumber || '—'} {d.trackingReference ? `• ${d.trackingReference}` : ''}
          </p>
        </div>
      ),
    },
    { key: 'date', header: 'Dispatch Date', cell: (d) => formatDate(d.dispatchDate) },
    {
      key: 'qty',
      header: 'Dispatched Qty',
      cell: (d) => `${d.totalDispatchQuantity} units (${d.packageCount} pkg)`,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (d) => (
        <Badge variant={SHP_BADGE[d.status]}>
          <span className="capitalize">{d.status.replace(/_/g, ' ')}</span>
        </Badge>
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
                  title: 'Delivered To',
                  name: d.customerName,
                  address: `${d.deliveryAddress.addressLine1}, ${d.deliveryAddress.city}, ${d.deliveryAddress.state}`,
                },
                rightParty: {
                  title: 'Transporter / Driver',
                  name: d.deliveryEmployeeName || d.transporterName || 'Carrier',
                  address: `Vehicle: ${d.vehicleNumber || '—'}`,
                },
                hideFinancials: true,
                lines: d.items.map((i) => ({
                  sku: i.sku,
                  name: i.productName,
                  quantity: i.dispatchQuantity,
                  unit: i.unitName,
                })),
                notes: d.deliveryNotes,
              })
            }
          >
            Challan
          </Button>
          {['dispatched', 'in_transit'].includes(d.status) && can('fulfilment.dispatch_orders') && (
            <Button
              size="xs"
              loading={acting}
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() => void handleMarkDelivered(d)}
            >
              Mark Delivered
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shipments & Delivery Tracking"
        description="Track active wholesale dispatches and record customer proof-of-delivery handoffs."
      />

      {error && <AlertBanner variant="danger" title="Error loading shipments" message={error} />}

      <Card>
        <CardContent className="flex items-center gap-3 p-4">
          <div className="w-full sm:w-52">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Shipments' },
                { value: 'ready_for_dispatch', label: 'Ready for Dispatch' },
                { value: 'dispatched', label: 'Dispatched' },
                { value: 'in_transit', label: 'In Transit' },
                { value: 'delivered', label: 'Delivered' },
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
            <DataTable<DispatchRecord>
              columns={columns}
              data={dispatches}
              keyExtractor={(d) => d.id}
              emptyState={
                <EmptyState
                  title="No shipments found"
                  description="Prepare and dispatch an order to monitor delivery progress here."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <PrintableDocumentModal
        open={Boolean(printChallan)}
        onClose={() => setPrintChallan(null)}
        document={printChallan}
      />
    </div>
  );
};
