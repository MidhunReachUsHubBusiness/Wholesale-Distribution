import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Pencil,
  Printer,
  Send,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { PrintableDocumentModal } from '@/components/common/PrintableDocumentModal';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Tabs } from '@/components/ui/Tabs';
import type { PurchaseBill } from '@/features/billing/types/billing';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import type { GoodsReceiptNote, PurchaseOrder } from '@/features/purchasing/types/purchasing';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';

export const PurchaseOrderDetailPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState('overview');
  const [order, setOrder] = React.useState<PurchaseOrder | null>(null);
  const [grns, setGrns] = React.useState<GoodsReceiptNote[]>([]);
  const [bills, setBills] = React.useState<PurchaseBill[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [acting, setActing] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [printOpen, setPrintOpen] = React.useState(false);

  const loadOrder = React.useCallback(async () => {
    if (!activeTenantId || !orderId) return;
    setLoading(true);
    try {
      const res = await purchasingService.getPurchaseOrderById(activeTenantId, orderId);
      setOrder(res.order);
      setGrns(res.grns);
      setBills(res.bills);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not load purchase order');
      navigate('/app/purchasing/orders');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, orderId, navigate]);

  React.useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const handleWorkflowAction = async (
    action: 'submit' | 'approve' | 'reject' | 'send' | 'confirm' | 'cancel',
  ) => {
    if (!activeTenantId || !order) return;
    setActing(true);
    try {
      const updated = await purchasingService.orderAction(activeTenantId, order.id, action);
      setOrder(updated);
      setCancelOpen(false);
      toast.success(`PO ${updated.poNumber} is now ${updated.status.replace(/_/g, ' ')}.`);
    } catch (err) {
      toast.error((err as ApiError).message || 'Order action failed');
    } finally {
      setActing(false);
    }
  };

  if (loading || !order) return <PageSkeleton />;

  const canEdit = !['partially_received', 'fully_received', 'closed', 'cancelled'].includes(
    order.status,
  );
  const canReceive = ['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(
    order.status,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${order.poNumber} — ${order.supplierName}`}
        description={`Created by ${order.createdByName} on ${formatDate(order.orderDate)} • Destination: ${order.destinationWarehouseName}`}
        badge={
          <Badge variant={order.status === 'fully_received' ? 'success' : order.status === 'cancelled' ? 'danger' : 'info'}>
            <span className="capitalize">{order.status.replace(/_/g, ' ')}</span>
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/purchasing/orders">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All POs
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Printer className="h-3.5 w-3.5" />}
              onClick={() => setPrintOpen(true)}
            >
              Print PO
            </Button>
            {canEdit && can('purchases.create_order') && (
              <Link to={`/app/purchasing/orders/${order.id}/edit`}>
                <Button variant="outline" size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                  Edit
                </Button>
              </Link>
            )}
            {order.status === 'draft' && can('purchases.create_order') && (
              <Button size="sm" loading={acting} onClick={() => void handleWorkflowAction('submit')}>
                Submit for Approval
              </Button>
            )}
            {['draft', 'pending_approval'].includes(order.status) &&
              can('purchases.approve_order') && (
                <Button
                  size="sm"
                  loading={acting}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => void handleWorkflowAction('approve')}
                >
                  Approve
                </Button>
              )}
            {order.status === 'approved' && can('purchases.send_order') && (
              <Button
                size="sm"
                loading={acting}
                leftIcon={<Send className="h-3.5 w-3.5" />}
                onClick={() => void handleWorkflowAction('send')}
              >
                Send to Supplier
              </Button>
            )}
            {order.status === 'sent_to_supplier' && can('purchases.send_order') && (
              <Button
                size="sm"
                loading={acting}
                onClick={() => void handleWorkflowAction('confirm')}
              >
                Record Supplier Confirmation
              </Button>
            )}
            {canReceive && can('purchases.receive_goods') && (
              <Link to={`/app/purchasing/grn?poId=${order.id}`}>
                <Button size="sm" leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}>
                  Receive Goods (GRN)
                </Button>
              </Link>
            )}
            {order.totalReceivedQuantity === 0 &&
              order.status !== 'cancelled' &&
              can('purchases.approve_order') && (
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<XCircle className="h-3.5 w-3.5" />}
                  onClick={() => setCancelOpen(true)}
                >
                  Cancel PO
                </Button>
              )}
          </div>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'products', label: 'Products', badge: order.items.length },
          { id: 'receiving', label: 'Receiving History', badge: grns.length },
          { id: 'communication', label: 'Supplier Communication' },
          { id: 'documents', label: 'Documents & Bills', badge: bills.length },
          { id: 'activity', label: 'Activity History', badge: order.activityHistory.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Supplier Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <DetailRow label="Supplier" value={order.supplierName} />
              <DetailRow label="Contact" value={order.supplierContact} />
              <DetailRow label="Email" value={order.supplierEmail} />
              <DetailRow label="GSTIN" value={order.supplierGstin || '—'} />
              <DetailRow label="Payment Terms" value={order.paymentTerms} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Warehouse Delivery</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <DetailRow label="Warehouse" value={order.destinationWarehouseName} />
              <DetailRow label="Expected ETA" value={formatDate(order.expectedDeliveryDate)} />
              <DetailRow label="Shipping Method" value={order.shippingMethod || 'Standard'} />
              <DetailRow
                label="Tax Supply Type"
                value={order.supplyType === 'inter_state' ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)'}
              />
              <DetailRow
                label="Fulfilled Progress"
                value={`${order.totalReceivedQuantity} / ${order.totalOrderedQuantity} units`}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Financial Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <DetailRow label="Subtotal" value={formatCurrency(order.subtotal, currency)} />
              <DetailRow
                label="Discounts"
                value={`-${formatCurrency(order.itemDiscounts + order.orderDiscount, currency)}`}
              />
              <DetailRow label="Taxable Value" value={formatCurrency(order.taxableValue, currency)} />
              {order.cgstTotal > 0 && (
                <DetailRow label="CGST" value={formatCurrency(order.cgstTotal, currency)} />
              )}
              {order.sgstTotal > 0 && (
                <DetailRow label="SGST" value={formatCurrency(order.sgstTotal, currency)} />
              )}
              {order.igstTotal > 0 && (
                <DetailRow label="IGST" value={formatCurrency(order.igstTotal, currency)} />
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold dark:border-zinc-800">
                <span>Grand Total</span>
                <span className="font-mono">{formatCurrency(order.grandTotal, currency)}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'products' && (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-2.5">Product &amp; SKU</th>
                  <th className="px-4 py-2.5 text-right">Ordered</th>
                  <th className="px-4 py-2.5 text-right">Received</th>
                  <th className="px-4 py-2.5 text-right">Pending</th>
                  <th className="px-4 py-2.5 text-right">Rejected</th>
                  <th className="px-4 py-2.5 text-right">Unit Cost</th>
                  <th className="px-4 py-2.5 text-right">GST</th>
                  <th className="px-4 py-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-zinc-100">
                        {item.productName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} {item.variantName ? `• ${item.variantName}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.orderedQuantity} {item.unitName}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-emerald-600">
                      {item.receivedQuantity}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">
                      {Math.max(0, item.orderedQuantity - item.receivedQuantity)}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-600">{item.rejectedQuantity}</td>
                    <td className="px-4 py-3 text-right font-mono">
                      {formatCurrency(item.purchasePrice, currency)}
                    </td>
                    <td className="px-4 py-3 text-right">{item.gstRate}%</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      {formatCurrency(item.lineTotal, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {tab === 'receiving' && (
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {grns.length === 0 ? (
              <p className="p-6 text-slate-500">
                No goods receipts posted against this PO yet. Inventory remains unchanged.
              </p>
            ) : (
              grns.map((grn) => (
                <div key={grn.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                  <div>
                    <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                      {grn.grnNumber}
                    </p>
                    <p className="text-slate-500">
                      Received on {formatDate(grn.receivedDate)} by {grn.receivedByName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="success">{grn.totalAcceptedQuantity} accepted</Badge>
                    {grn.totalRejectedQuantity > 0 && (
                      <Badge variant="danger">{grn.totalRejectedQuantity} rejected</Badge>
                    )}
                    <Badge variant="info">Stock Posted</Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'communication' && (
        <Card>
          <CardContent className="space-y-3 p-5 text-xs">
            <AlertBanner
              variant="info"
              title="Supplier Transmission Foundation"
              message={`Dispatch notifications and portal confirmations target ${order.supplierEmail} via mock event audit in Phase 3.`}
            />
            <DetailRow label="Order Sent Status" value={order.status === 'draft' ? 'Not Sent Yet' : 'Transmitted'} />
            <DetailRow
              label="Supplier Confirmed"
              value={order.supplierConfirmedAt ? formatDateTime(order.supplierConfirmedAt) : 'Pending confirmation'}
            />
          </CardContent>
        </Card>
      )}

      {tab === 'documents' && (
        <Card>
          <CardContent className="space-y-3 p-5 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
              <div>
                <p className="font-semibold">Purchase Order PDF Preview</p>
                <p className="text-slate-500">{order.poNumber}</p>
              </div>
              <Button size="xs" variant="outline" onClick={() => setPrintOpen(true)}>
                Open Print Layout
              </Button>
            </div>
            {bills.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-zinc-800"
              >
                <div>
                  <p className="font-mono font-semibold">{b.billNumber}</p>
                  <p className="text-slate-500">Supplier Inv: {b.supplierInvoiceNumber}</p>
                </div>
                <Badge variant={b.status === 'paid' ? 'success' : 'warning'}>
                  {formatCurrency(b.grandTotal, currency)} ({b.status})
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === 'activity' && (
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {order.activityHistory.map((act) => (
              <div key={act.id} className="flex items-start justify-between gap-4 px-5 py-3">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-zinc-100">{act.action}</p>
                  <p className="text-slate-600 dark:text-zinc-400">{act.details}</p>
                </div>
                <div className="text-right text-slate-500">
                  <p>{act.actorName}</p>
                  <p>{formatDateTime(act.createdAt)}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={() => void handleWorkflowAction('cancel')}
        title={`Cancel ${order.poNumber}?`}
        description="Cancelling a Purchase Order permanently closes it against goods receiving."
        confirmLabel="Cancel Order"
        variant="danger"
        loading={acting}
      />

      <PrintableDocumentModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        document={{
          documentType: 'PURCHASE ORDER',
          referenceNumber: order.poNumber,
          statusLabel: order.status.replace(/_/g, ' ').toUpperCase(),
          issueDate: formatDate(order.orderDate),
          dueDateLabel: 'Expected Delivery',
          dueDateOrValidUntil: formatDate(order.expectedDeliveryDate),
          companyName: activeTenant?.name ?? 'Wholesale Business',
          companyGstin: activeTenant?.registration.gstin,
          companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}, ${activeTenant?.address.state ?? ''}`,
          companyContact: `${activeTenant?.email ?? ''} • ${activeTenant?.phone ?? ''}`,
          leftParty: {
            title: 'Vendor / Supplier',
            name: order.supplierName,
            gstin: order.supplierGstin,
            address: `${order.supplierAddress.addressLine1}, ${order.supplierAddress.city}, ${order.supplierAddress.state}`,
            contact: `${order.supplierContact} • ${order.supplierPhone}`,
          },
          rightParty: {
            title: 'Deliver To (Warehouse)',
            name: order.destinationWarehouseName,
            address: `${order.deliveryAddress.addressLine1}, ${order.deliveryAddress.city}, ${order.deliveryAddress.state}`,
          },
          metaFields: [
            { label: 'Payment Terms', value: order.paymentTerms },
            { label: 'Shipping Method', value: order.shippingMethod || 'Standard' },
            { label: 'Reference', value: order.referenceNumber || '—' },
            { label: 'Supply Type', value: order.supplyType === 'inter_state' ? 'IGST' : 'CGST+SGST' },
          ],
          currency,
          lines: order.items.map((i) => ({
            sku: i.sku,
            name: i.productName,
            hsnCode: i.hsnCode,
            quantity: i.orderedQuantity,
            unit: i.unitName,
            unitPrice: i.purchasePrice,
            discountAmount: Math.round(i.orderedQuantity * i.purchasePrice * (i.discountPercent / 100) * 100) / 100,
            gstRate: i.gstRate,
            lineTotal: i.lineTotal,
          })),
          subtotal: order.subtotal,
          discountTotal: order.itemDiscounts + order.orderDiscount,
          additionalCharges: order.additionalCharges,
          taxableValue: order.taxableValue,
          cgstTotal: order.cgstTotal,
          sgstTotal: order.sgstTotal,
          igstTotal: order.igstTotal,
          roundOff: order.roundOff,
          grandTotal: order.grandTotal,
          notes: order.notes,
          terms: order.termsAndConditions,
        }}
      />
    </div>
  );
};

const DetailRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-slate-500 dark:text-zinc-400">{label}</span>
    <span className="font-medium text-slate-900 dark:text-zinc-100 text-right">{value}</span>
  </div>
);
