import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  Printer,
  Receipt,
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
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { billingService } from '@/features/billing/services/billingService';
import type { PaymentRecord, SalesInvoice } from '@/features/billing/types/billing';
import type { Customer } from '@/features/customers/types/customer';
import { fulfilmentService } from '@/features/fulfilment/services/fulfilmentService';
import type { DispatchRecord, PackingRecord, PickingList } from '@/features/fulfilment/types/fulfilment';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import { salesService } from '@/features/sales/services/salesService';
import type { SalesOrder } from '@/features/sales/types/sales';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';

export const SalesOrderDetailPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState('overview');
  const [order, setOrder] = React.useState<SalesOrder | null>(null);
  const [customer, setCustomer] = React.useState<Customer | undefined>();
  const [invoices, setInvoices] = React.useState<SalesInvoice[]>([]);
  const [dispatches, setDispatches] = React.useState<DispatchRecord[]>([]);
  const [pickingLists, setPickingLists] = React.useState<PickingList[]>([]);
  const [packingRecords, setPackingRecords] = React.useState<PackingRecord[]>([]);
  const [payments, setPayments] = React.useState<PaymentRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [acting, setActing] = React.useState(false);

  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [shortagePromptOpen, setShortagePromptOpen] = React.useState(false);
  const [shortageErrorMsg, setShortageErrorMsg] = React.useState('');
  const [printOpen, setPrintOpen] = React.useState(false);

  const loadDetail = React.useCallback(async () => {
    if (!activeTenantId || !orderId) return;
    setLoading(true);
    try {
      const res = await salesService.getOrderDetail(activeTenantId, orderId);
      setOrder(res.order);
      setCustomer(res.customer);
      setInvoices(res.invoices);
      setDispatches(res.dispatches);
      setPickingLists(res.pickingLists);
      setPackingRecords(res.packingRecords);
      setPayments(res.payments);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not load sales order');
      navigate('/app/sales/orders');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, orderId, navigate]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleConfirm = async (allowPartial = false, approveCreditOverride = false) => {
    if (!activeTenantId || !order) return;
    setActing(true);
    try {
      await salesService.orderAction(activeTenantId, order.id, 'confirm', {
        allowPartialReservation: allowPartial,
        approveCreditOverride,
      });
      toast.success(`Sales Order ${order.orderNumber} confirmed & warehouse stock reserved!`);
      setShortagePromptOpen(false);
      await loadDetail();
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.code === 'INSUFFICIENT_STOCK') {
        setShortageErrorMsg(apiErr.message);
        setShortagePromptOpen(true);
      } else {
        toast.error(apiErr.message || 'Could not confirm sales order');
      }
    } finally {
      setActing(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!activeTenantId || !order) return;
    setActing(true);
    try {
      await salesService.orderAction(activeTenantId, order.id, 'cancel');
      toast.success(`Order ${order.orderNumber} cancelled and reserved stock released.`);
      setCancelOpen(false);
      await loadDetail();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not cancel order');
    } finally {
      setActing(false);
    }
  };

  const handleGeneratePicking = async () => {
    if (!activeTenantId || !order) return;
    setActing(true);
    try {
      const pck = await fulfilmentService.createPickingList(activeTenantId, {
        salesOrderId: order.id,
      });
      toast.success(`Picking List ${pck.pickingNumber} generated.`);
      navigate('/app/fulfilment/picking');
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not generate picking list');
    } finally {
      setActing(false);
    }
  };

  const handleGenerateInvoice = async () => {
    if (!activeTenantId || !order) return;
    const uninvoiced = order.items
      .filter((i) => i.quantity - i.invoicedQuantity > 0)
      .map((i) => ({ salesOrderItemId: i.id, quantity: i.quantity - i.invoicedQuantity }));
    if (uninvoiced.length === 0) {
      toast.info('All items on this order are already invoiced.');
      return;
    }
    setActing(true);
    try {
      const inv = await billingService.createInvoice(activeTenantId, {
        salesOrderId: order.id,
        invoiceDate: '2026-12-22',
        dueDate: '2027-01-06',
        issueImmediately: true,
        items: uninvoiced,
      });
      toast.success(`Tax Invoice ${inv.invoiceNumber} issued.`);
      await loadDetail();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not generate invoice');
    } finally {
      setActing(false);
    }
  };

  const handleRaiseShortageRequisition = async () => {
    if (!activeTenantId || !order) return;
    const shortageItems = order.items.filter(
      (i) => (i.shortageQuantity ?? Math.max(0, i.quantity - (i.availableAtWarehouseSnapshot ?? i.quantity))) > 0,
    );
    const itemsToReq = (shortageItems.length > 0 ? shortageItems : order.items).map((i) => ({
      productId: i.productId,
      requestedQuantity: i.shortageQuantity && i.shortageQuantity > 0 ? i.shortageQuantity : i.quantity,
    }));
    setActing(true);
    try {
      const req = await purchasingService.createRequisition(activeTenantId, {
        requiredWarehouseId: order.warehouseId,
        requiredDate: '2026-12-28',
        priority: 'high',
        reason: `Stock shortage triggered from Sales Order ${order.orderNumber}`,
        submitForApproval: true,
        items: itemsToReq,
      });
      toast.success(`Purchase Requisition ${req.requisitionNumber} created for shortages.`);
      setShortagePromptOpen(false);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not raise requisition');
    } finally {
      setActing(false);
    }
  };

  if (loading || !order) return <PageSkeleton />;

  const canConfirm = ['draft', 'pending_approval'].includes(order.status) && !order.stockReserved;
  const canGeneratePick =
    order.status === 'confirmed' && pickingLists.every((p) => p.status === 'cancelled');
  const canCancel =
    order.dispatchedQuantity === 0 && !['dispatched', 'delivered', 'cancelled'].includes(order.status);
  const canInvoice =
    !['draft', 'pending_approval', 'cancelled'].includes(order.status) &&
    order.items.some((i) => i.quantity - i.invoicedQuantity > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${order.orderNumber} — ${order.customerName}`}
        description={`Fulfilment Warehouse: ${order.warehouseName} • Executive: ${order.salesExecutiveName}`}
        badge={
          <div className="flex items-center gap-1.5">
            <Badge variant={order.status === 'delivered' ? 'success' : order.status === 'cancelled' ? 'danger' : 'info'}>
              <span className="capitalize">{order.status.replace(/_/g, ' ')}</span>
            </Badge>
            <Badge variant={order.paymentStatus === 'paid' ? 'success' : 'warning'}>
              <span className="capitalize">{order.paymentStatus.replace(/_/g, ' ')}</span>
            </Badge>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/sales/orders">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All Orders
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Printer className="h-3.5 w-3.5" />}
              onClick={() => setPrintOpen(true)}
            >
              Print Confirmation
            </Button>
            {canConfirm && can('sales.confirm_order') && (
              <Button
                size="sm"
                loading={acting}
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() =>
                  void handleConfirm(
                    false,
                    Boolean(order.creditLimitWarning && can('sales.approve_discount')),
                  )
                }
              >
                Confirm &amp; Reserve Stock
              </Button>
            )}
            {canGeneratePick && can('fulfilment.assign_picking') && (
              <Button
                size="sm"
                loading={acting}
                leftIcon={<ClipboardList className="h-3.5 w-3.5" />}
                onClick={() => void handleGeneratePicking()}
              >
                Start Picking
              </Button>
            )}
            {canInvoice && can('sales.manage_invoices') && (
              <Button
                size="sm"
                variant="secondary"
                loading={acting}
                leftIcon={<Receipt className="h-3.5 w-3.5" />}
                onClick={() => void handleGenerateInvoice()}
              >
                Generate Invoice
              </Button>
            )}
            {canCancel && can('sales.cancel_order') && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                onClick={() => setCancelOpen(true)}
              >
                Cancel Order
              </Button>
            )}
          </div>
        }
      />

      {order.creditLimitWarning && !order.creditOverrideApproved && (
        <AlertBanner
          variant="warning"
          title="Credit Override Pending"
          message={order.creditLimitWarning}
        />
      )}

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'products', label: 'Products', badge: order.items.length },
          { id: 'fulfilment', label: 'Fulfilment', badge: pickingLists.length + dispatches.length },
          { id: 'invoices', label: 'Invoices', badge: invoices.length },
          { id: 'payments', label: 'Payments', badge: payments.length },
          { id: 'customer', label: 'Customer Info' },
          { id: 'activity', label: 'Activity History', badge: order.timeline.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Order &amp; Warehouse</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <DetailRow label="Order Date" value={formatDate(order.orderDate)} />
                <DetailRow
                  label="Expected Delivery"
                  value={order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate) : 'TBD'}
                />
                <DetailRow label="Warehouse" value={order.warehouseName} />
                <DetailRow label="Stock Reserved" value={order.stockReserved ? 'Yes' : 'No'} />
                <DetailRow
                  label="Quantities"
                  value={`${order.reservedQuantity} rsvd / ${order.dispatchedQuantity} disp / ${order.totalQuantity} total`}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Billing &amp; Shipping</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <DetailRow label="Customer" value={order.customerName} />
                <DetailRow label="GSTIN" value={order.customerGstin || 'Unregistered'} />
                <DetailRow
                  label="Billing"
                  value={`${order.billingAddress.city}, ${order.billingAddress.state}`}
                />
                <DetailRow
                  label="Shipping"
                  value={`${order.shippingAddress.city}, ${order.shippingAddress.state}`}
                />
                <DetailRow
                  label="Tax Mode"
                  value={order.supplyType === 'inter_state' ? 'Inter-State IGST' : 'Intra-State CGST+SGST'}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Financial Summary</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <DetailRow label="Gross Subtotal" value={formatCurrency(order.subtotal, currency)} />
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

          {/* Visual Order Timeline (only actual occurred events!) */}
          <Card>
            <CardHeader>
              <CardTitle>Order Fulfilment Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative space-y-4 border-l border-slate-200 pl-5 text-xs dark:border-zinc-800">
                {order.timeline.map((evt) => (
                  <li key={evt.id} className="relative">
                    <span className="absolute -left-[25px] top-0.5 flex h-3 w-3 rounded-full bg-indigo-600 ring-4 ring-white dark:ring-zinc-900" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900 dark:text-zinc-100">{evt.label}</p>
                      <span className="text-[11px] text-slate-500">
                        {evt.actorName} • {formatDateTime(evt.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-600 dark:text-zinc-400">{evt.details}</p>
                  </li>
                ))}
              </ol>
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
                  <th className="px-4 py-2.5 text-right">Reserved</th>
                  <th className="px-4 py-2.5 text-right">Picked</th>
                  <th className="px-4 py-2.5 text-right">Packed</th>
                  <th className="px-4 py-2.5 text-right">Dispatched</th>
                  <th className="px-4 py-2.5 text-right">Invoiced</th>
                  <th className="px-4 py-2.5 text-right">Rate</th>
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
                      <p className="font-mono text-[11px] text-slate-500">{item.sku}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{item.quantity}</td>
                    <td className="px-4 py-3 text-right text-indigo-600 font-medium">
                      {item.reservedQuantity}
                    </td>
                    <td className="px-4 py-3 text-right">{item.pickedQuantity}</td>
                    <td className="px-4 py-3 text-right">{item.packedQuantity}</td>
                    <td className="px-4 py-3 text-right text-emerald-600 font-medium">
                      {item.dispatchedQuantity}
                    </td>
                    <td className="px-4 py-3 text-right">{item.invoicedQuantity}</td>
                    <td className="px-4 py-3 text-right font-mono">
                      {formatCurrency(item.unitPrice, currency)}
                    </td>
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

      {tab === 'fulfilment' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Picking Lists</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {pickingLists.length === 0 ? (
                <p className="text-slate-500">No picking lists generated.</p>
              ) : (
                pickingLists.map((p) => (
                  <div key={p.id} className="rounded border border-slate-200 p-2.5 dark:border-zinc-800">
                    <div className="flex justify-between">
                      <span className="font-mono font-semibold">{p.pickingNumber}</span>
                      <Badge variant="info">{p.status}</Badge>
                    </div>
                    <p className="mt-1 text-slate-500">
                      Assignee: {p.assignedEmployeeName || 'Unassigned'}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Packing Records</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {packingRecords.length === 0 ? (
                <p className="text-slate-500">No packing records created.</p>
              ) : (
                packingRecords.map((pk) => (
                  <div key={pk.id} className="rounded border border-slate-200 p-2.5 dark:border-zinc-800">
                    <div className="flex justify-between">
                      <span className="font-mono font-semibold">{pk.packingNumber}</span>
                      <Badge variant="success">{pk.packageCount} pkg</Badge>
                    </div>
                    <p className="mt-1 text-slate-500">Total weight: {pk.totalWeightKg} kg</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Shipments &amp; Dispatches</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {dispatches.length === 0 ? (
                <p className="text-slate-500">No dispatches prepared.</p>
              ) : (
                dispatches.map((d) => (
                  <div key={d.id} className="rounded border border-slate-200 p-2.5 dark:border-zinc-800">
                    <div className="flex justify-between">
                      <span className="font-mono font-semibold">{d.shipmentNumber}</span>
                      <Badge variant={d.status === 'delivered' ? 'success' : 'info'}>
                        {d.status.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    <p className="mt-1 text-slate-500">
                      Qty: {d.totalDispatchQuantity} • {d.vehicleNumber || d.transporterName || 'Courier'}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'invoices' && (
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {invoices.length === 0 ? (
              <p className="p-6 text-slate-500">No tax invoices issued for this order yet.</p>
            ) : (
              invoices.map((inv) => (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
                  <div>
                    <Link
                      to={`/app/sales/invoices`}
                      className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {inv.invoiceNumber}
                    </Link>
                    <p className="text-slate-500">
                      Issued {formatDate(inv.invoiceDate)} • Due {formatDate(inv.dueDate)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono">
                      <p className="font-semibold">{formatCurrency(inv.grandTotal, currency)}</p>
                      <p className="text-[11px] text-slate-500">
                        Bal: {formatCurrency(inv.outstandingAmount, currency)}
                      </p>
                    </div>
                    <Badge variant={inv.status === 'paid' ? 'success' : 'warning'}>
                      {inv.status.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'payments' && (
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {payments.length === 0 ? (
              <p className="p-6 text-slate-500">No payments recorded against this order yet.</p>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between p-4">
                  <div>
                    <p className="font-mono font-semibold">{p.paymentReference}</p>
                    <p className="text-slate-500">
                      {p.paymentMethod} • {formatDate(p.paymentDate)} • {p.documentNumber}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-emerald-600">
                    {formatCurrency(p.amount, currency)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'customer' && (
        <Card>
          <CardContent className="space-y-2 p-5 text-xs">
            <DetailRow label="Customer Name" value={order.customerName} />
            <DetailRow label="Contact" value={`${order.customerContact} • ${order.customerPhone}`} />
            <DetailRow label="Credit Limit" value={formatCurrency(order.customerCreditLimit, currency)} />
            <DetailRow
              label="Current Live Balance"
              value={formatCurrency(customer?.financial.outstandingBalance ?? order.customerOutstandingAtOrder, currency)}
            />
            <div className="pt-2">
              <Link to={`/app/customers/${order.customerId}`}>
                <Button size="xs" variant="outline">
                  Open Full Customer Profile
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'activity' && (
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
            {order.timeline.map((evt) => (
              <div key={evt.id} className="flex items-start justify-between p-4">
                <div>
                  <p className="font-semibold">{evt.label}</p>
                  <p className="text-slate-500">{evt.details}</p>
                </div>
                <span className="text-slate-500">
                  {evt.actorName} • {formatDateTime(evt.timestamp)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={() => void handleCancelOrder()}
        title={`Cancel ${order.orderNumber}?`}
        description="Cancelling before dispatch releases all reserved inventory back into warehouse available stock."
        confirmLabel="Cancel Order & Release Stock"
        variant="danger"
        loading={acting}
      />

      <Modal
        open={shortagePromptOpen}
        onClose={() => setShortagePromptOpen(false)}
        title="Warehouse Stock Shortage Detected"
        description="Available inventory cannot cover the full order quantity."
        size="md"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setShortagePromptOpen(false)}>
              Close
            </Button>
            {can('inventory.create_requisition') && (
              <Button
                variant="secondary"
                size="sm"
                loading={acting}
                onClick={() => void handleRaiseShortageRequisition()}
              >
                Create Purchase Requisition
              </Button>
            )}
            <Button
              size="sm"
              loading={acting}
              leftIcon={<PackageCheck className="h-3.5 w-3.5" />}
              onClick={() => void handleConfirm(true, Boolean(order.creditLimitWarning))}
            >
              Confirm Partial Reservation
            </Button>
          </>
        }
      >
        <AlertBanner variant="danger" title="Shortage Summary" message={shortageErrorMsg} />
      </Modal>

      <PrintableDocumentModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        document={{
          documentType: 'SALES ORDER',
          referenceNumber: order.orderNumber,
          statusLabel: order.status.replace(/_/g, ' ').toUpperCase(),
          issueDate: formatDate(order.orderDate),
          dueDateLabel: 'Delivery ETA',
          dueDateOrValidUntil: order.expectedDeliveryDate
            ? formatDate(order.expectedDeliveryDate)
            : 'TBD',
          companyName: activeTenant?.name ?? 'Wholesale Business',
          companyGstin: activeTenant?.registration.gstin,
          companyAddress: `${activeTenant?.address.addressLine1 ?? ''}, ${activeTenant?.address.city ?? ''}`,
          leftParty: {
            title: 'Bill To',
            name: order.customerName,
            gstin: order.customerGstin,
            address: `${order.billingAddress.addressLine1}, ${order.billingAddress.city}, ${order.billingAddress.state}`,
            contact: `${order.customerContact} • ${order.customerPhone}`,
          },
          rightParty: {
            title: 'Ship To',
            name: order.customerName,
            address: `${order.shippingAddress.addressLine1}, ${order.shippingAddress.city}, ${order.shippingAddress.state}`,
            contact: `Warehouse: ${order.warehouseName}`,
          },
          currency,
          lines: order.items.map((i) => ({
            sku: i.sku,
            name: i.productName,
            hsnCode: i.hsnCode,
            quantity: i.quantity,
            unit: i.unitName,
            unitPrice: i.unitPrice,
            discountAmount: i.discountAmount,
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
