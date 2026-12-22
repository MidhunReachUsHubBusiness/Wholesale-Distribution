import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileCheck2, MapPin, Truck } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchDeliveryDetail } from '@/features/logistics/slice/logisticsSlice';
import type { DeliveryTaskItem } from '@/features/logistics/types/logistics';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatDate, formatDateTime } from '@/utils/format';
import { DELIVERY_STATUS_BADGE } from './DeliveriesPage';

export const DeliveryDetailPage: React.FC = () => {
  const { deliveryId } = useParams<{ deliveryId: string }>();
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { activeDelivery: delivery, loading, error } = useAppSelector((s) => s.logistics);

  React.useEffect(() => {
    if (activeTenantId && deliveryId) {
      void dispatch(fetchDeliveryDetail({ tenantId: activeTenantId, deliveryId }));
    }
  }, [activeTenantId, deliveryId, dispatch]);

  if (loading && !delivery) return <PageSkeleton />;

  if (error || !delivery) {
    return (
      <div className="space-y-4">
        <Link to="/app/logistics/deliveries">
          <Button size="sm" variant="ghost" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to Deliveries
          </Button>
        </Link>
        <AlertBanner
          variant="danger"
          title="Delivery not found"
          message={error || 'Selected delivery task could not be found in the active business.'}
        />
      </div>
    );
  }

  const itemCols: TableColumn<DeliveryTaskItem>[] = [
    { key: 'sku', header: 'SKU', cell: (i) => <span className="font-mono text-xs">{i.sku}</span> },
    { key: 'name', header: 'Product', cell: (i) => i.productName },
    {
      key: 'dispatched',
      header: 'Dispatched',
      className: 'text-right',
      cell: (i) => `${i.dispatchedQuantity} ${i.unitName}`,
    },
    {
      key: 'delivered',
      header: 'Delivered',
      className: 'text-right',
      cell: (i) => (
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
          {i.deliveredQuantity} {i.unitName}
        </span>
      ),
    },
    {
      key: 'remaining',
      header: 'Remaining',
      className: 'text-right',
      cell: (i) => `${i.remainingQuantity} ${i.unitName}`,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link to="/app/logistics/deliveries">
          <Button size="sm" variant="ghost" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            All Deliveries
          </Button>
        </Link>
      </div>

      <PageHeader
        title={`${delivery.deliveryNumber} — ${delivery.customerName}`}
        description={`Shipment ${delivery.shipmentNumber} • Challan ${delivery.challanNumber} • Order ${delivery.orderNumber}`}
        badge={
          <Badge variant={DELIVERY_STATUS_BADGE[delivery.status]} dot>
            <span className="capitalize">{delivery.status.replace(/_/g, ' ')}</span>
          </Badge>
        }
        actions={
          <Link to={`/app/sales/orders/${delivery.salesOrderId}`}>
            <Button size="sm" variant="outline">
              View Sales Order
            </Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="h-4 w-4 text-slate-400" />
              Destination &amp; Origin
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="font-medium">{delivery.customerName}</p>
            <p className="text-slate-500">
              {delivery.deliveryAddress.addressLine1}, {delivery.deliveryAddress.city},{' '}
              {delivery.deliveryAddress.state} {delivery.deliveryAddress.postalCode}
            </p>
            <p className="text-xs text-slate-400">Dispatched from {delivery.warehouseName}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-slate-400" />
              Driver &amp; Route Assignment
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <p>
              <span className="text-slate-500">Driver:</span>{' '}
              <span className="font-medium">{delivery.assignedEmployeeName || 'Unassigned'}</span>
            </p>
            <p>
              <span className="text-slate-500">Vehicle / Ref:</span>{' '}
              <span className="font-mono">{delivery.vehicleNumber || '—'}</span>
            </p>
            <p>
              <span className="text-slate-500">Scheduled:</span> {formatDate(delivery.scheduledDate)}{' '}
              ({delivery.timeWindow || 'Standard'})
            </p>
            <p>
              <span className="text-slate-500">Attempts:</span> {delivery.attemptCount}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileCheck2 className="h-4 w-4 text-slate-400" />
              Proof of Delivery (POD)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            {delivery.proof ? (
              <>
                <p>
                  <span className="text-slate-500">Received By:</span>{' '}
                  <span className="font-medium">{delivery.proof.recipientName}</span>
                </p>
                <p>
                  <span className="text-slate-500">Confirmed At:</span>{' '}
                  {formatDateTime(delivery.proof.confirmationTime)}
                </p>
                <p>
                  <span className="text-slate-500">Method:</span>{' '}
                  <span className="capitalize">{delivery.proof.proofType.replace(/_/g, ' ')}</span>
                </p>
                {delivery.proof.attachment && (
                  <div className="rounded-md bg-slate-50 p-2 text-xs dark:bg-zinc-900">
                    <p className="font-mono font-medium">{delivery.proof.attachment.fileName}</p>
                    <p className="text-[11px] text-slate-500">
                      {delivery.proof.attachment.sizeLabel} • Mock Storage Contract
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Proof of delivery has not been captured yet.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Shipment Line Quantities</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable<DeliveryTaskItem>
            data={delivery.items}
            columns={itemCols}
            keyExtractor={(i) => i.salesOrderItemId}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tracking &amp; Audit Checkpoints</CardTitle>
          <CardDescription>
            Chronological status progression and actor attribution for {delivery.shipmentNumber}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {delivery.checkpoints.map((cp) => (
              <div key={cp.id} className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">
                      <span className="capitalize">{cp.status.replace(/_/g, ' ')}</span>
                    </Badge>
                    <span className="font-medium">{cp.checkpointLocation}</span>
                    <span className="text-xs text-slate-400">
                      {formatDateTime(cp.timestamp)} • {cp.actorName}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">{cp.notes}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
