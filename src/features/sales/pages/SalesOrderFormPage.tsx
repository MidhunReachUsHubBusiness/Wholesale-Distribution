import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { fetchCustomers } from '@/features/customers/slice/customerSlice';
import { fetchEmployees } from '@/features/employees/slice/employeeSlice';
import { fetchInventoryOverview } from '@/features/inventory/slice/inventorySlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { salesService } from '@/features/sales/services/salesService';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';
import { calculateGstDocumentSummary, type GstPricingMode } from '@/utils/gst';

interface SoLineDraft {
  productId: string;
  variantId: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  gstRate: number;
}

export const SalesOrderFormPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const customers = useAppSelector((s) => s.customers.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);
  const products = useAppSelector((s) => s.products.items);
  const stocks = useAppSelector((s) => s.inventory.stocks);
  const employees = useAppSelector((s) => s.employees.items);

  const [submitting, setSubmitting] = React.useState(false);
  const [customerId, setCustomerId] = React.useState('');
  const [warehouseId, setWarehouseId] = React.useState('');
  const [salesExecutiveId, setSalesExecutiveId] = React.useState('');
  const [orderDate, setOrderDate] = React.useState('2026-12-22');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = React.useState('2026-12-26');
  const [customerReference, setCustomerReference] = React.useState('');
  const [paymentTerms, setPaymentTerms] = React.useState('30 days');
  const [pricingMode, setPricingMode] = React.useState<GstPricingMode>('tax_exclusive');
  const [orderDiscount, setOrderDiscount] = React.useState(0);
  const [additionalCharges, setAdditionalCharges] = React.useState(0);
  const [approveCreditOverride, setApproveCreditOverride] = React.useState(false);
  const [notes, setNotes] = React.useState('');
  const [items, setItems] = React.useState<SoLineDraft[]>([
    { productId: '', variantId: '', quantity: 10, unitPrice: 0, discountPercent: 0, gstRate: 18 },
  ]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchCustomers({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100, status: 'active' } }));
    void dispatch(fetchInventoryOverview({ tenantId: activeTenantId, params: { pageSize: 200 } }));
    void dispatch(fetchEmployees({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!customerId && customers.length > 0) {
      setCustomerId(customers[0]!.id);
      setPaymentTerms(customers[0]!.financial.paymentTerms);
    }
    if (!warehouseId && warehouses.length > 0) {
      const def = warehouses.find((w) => w.isDefault) ?? warehouses[0]!;
      setWarehouseId(def.id);
    }
    if (!salesExecutiveId && employees.length > 0) {
      setSalesExecutiveId(employees[0]!.id);
    }
  }, [customers, warehouses, employees, customerId, warehouseId, salesExecutiveId]);

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const selectedWarehouse = warehouses.find((w) => w.id === warehouseId);

  const gstSummary = React.useMemo(() => {
    return calculateGstDocumentSummary({
      sourceState: selectedWarehouse?.address.state,
      placeOfSupplyState:
        selectedCustomer?.shippingAddress.state || selectedCustomer?.billingAddress.state,
      pricingMode,
      orderDiscountAmount: orderDiscount,
      additionalCharges,
      lines: items.map((i) => ({
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        discountPercent: i.discountPercent,
        gstRate: i.gstRate,
      })),
    });
  }, [selectedWarehouse, selectedCustomer, pricingMode, orderDiscount, additionalCharges, items]);

  const projectedBalance =
    (selectedCustomer?.financial.outstandingBalance ?? 0) + gstSummary.grandTotal;
  const exceedsCredit =
    Boolean(selectedCustomer?.financial.creditLimit) &&
    projectedBalance > (selectedCustomer?.financial.creditLimit ?? 0);

  const getWarehouseAvailable = (prodId: string, varId?: string) => {
    const rec = stocks.find(
      (s) =>
        s.warehouseId === warehouseId &&
        s.productId === prodId &&
        (s.variantId ?? '') === (varId ?? ''),
    );
    return rec?.availableQuantity ?? 0;
  };

  const handleSelectProduct = (idx: number, prodId: string) => {
    const prod = products.find((p) => p.id === prodId);
    const override = selectedCustomer?.pricing.productDiscounts.find((d) => d.productId === prodId);
    const baseRate =
      override?.customPrice ??
      (selectedCustomer?.pricing.defaultPriceLevel === 'Retail'
        ? prod?.retailPrice
        : prod?.wholesalePrice) ??
      0;
    const discPct = override?.discountPercent ?? selectedCustomer?.pricing.discountPercent ?? 0;
    setItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              productId: prodId,
              variantId: prod?.hasVariants && prod.variants[0] ? prod.variants[0].id : '',
              unitPrice: baseRate,
              discountPercent: discPct,
              gstRate: prod?.gstRate ?? 18,
            }
          : row,
      ),
    );
  };

  const handleSubmit = async (confirmImmediately: boolean) => {
    if (!activeTenantId || !customerId || !warehouseId) {
      toast.error('Select both customer and warehouse.');
      return;
    }
    const validItems = items.filter((i) => i.productId && i.quantity > 0);
    if (validItems.length === 0) {
      toast.error('Add at least one valid item line.');
      return;
    }
    setSubmitting(true);
    try {
      const order = await salesService.createOrder(activeTenantId, {
        customerId,
        warehouseId,
        orderDate,
        expectedDeliveryDate,
        salesExecutiveId: salesExecutiveId || undefined,
        customerReference,
        paymentTerms,
        pricingMode,
        orderDiscount: Number(orderDiscount),
        additionalCharges: Number(additionalCharges),
        confirmImmediately,
        approveCreditOverride,
        notes,
        items: validItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId || null,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          discountPercent: Number(i.discountPercent),
          gstRate: Number(i.gstRate),
        })),
      });
      toast.success(
        `Sales Order ${order.orderNumber} ${confirmImmediately ? 'confirmed & reserved!' : 'saved as draft.'}`,
      );
      navigate(`/app/sales/orders/${order.id}`);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create sales order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Sales Order"
        description="Apply customer price tiers, inspect real-time warehouse available stock, validate credit limits, and book wholesale orders."
        actions={
          <Link to="/app/sales/orders">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              All Orders
            </Button>
          </Link>
        }
      />

      {exceedsCredit && (
        <AlertBanner
          variant="warning"
          title="Credit Limit Warning"
          message={`Projected customer balance (${formatCurrency(projectedBalance, currency)}) exceeds configured limit (${formatCurrency(selectedCustomer?.financial.creditLimit ?? 0, currency)}).`}
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Customer &amp; Credit Snapshot</CardTitle>
            <CardDescription>Displays active group, pricing tier, and outstanding balance.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField label="Customer" required>
              <Select
                value={customerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  const cust = customers.find((c) => c.id === id);
                  if (cust) setPaymentTerms(cust.financial.paymentTerms);
                }}
                options={customers.map((c) => ({
                  value: c.id,
                  label: `${c.name} (${c.pricing.defaultPriceLevel})`,
                }))}
              />
            </FormField>

            {selectedCustomer && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/40">
                <div>
                  <span className="text-slate-500">Group / Level:</span>{' '}
                  <span className="font-medium">
                    {selectedCustomer.groupName ?? 'Default'} •{' '}
                    {selectedCustomer.pricing.defaultPriceLevel}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Credit Limit:</span>{' '}
                  <span className="font-mono font-semibold">
                    {formatCurrency(selectedCustomer.financial.creditLimit, currency)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Outstanding:</span>{' '}
                  <span className="font-mono font-semibold">
                    {formatCurrency(selectedCustomer.financial.outstandingBalance, currency)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Ship To:</span>{' '}
                  <span>
                    {selectedCustomer.shippingAddress.city}, {selectedCustomer.shippingAddress.state}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Payment Terms" required>
                <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
              </FormField>
              <FormField label="Customer Reference #">
                <Input
                  placeholder="Buyer PO ref..."
                  value={customerReference}
                  onChange={(e) => setCustomerReference(e.target.value)}
                />
              </FormField>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Fulfilment Warehouse &amp; Schedule</CardTitle>
            <CardDescription>
              Tax mode resolves automatically ({gstSummary.supplyType === 'inter_state' ? 'Inter-State IGST' : 'Intra-State CGST+SGST'}).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField label="Dispatch Warehouse" required>
              <Select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${w.address.state})`,
                }))}
              />
            </FormField>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Order Date" required>
                <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
              </FormField>
              <FormField label="Delivery ETA">
                <Input
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                />
              </FormField>
              <FormField label="Sales Executive">
                <Select
                  value={salesExecutiveId}
                  onChange={(e) => setSalesExecutiveId(e.target.value)}
                  options={employees.map((e) => ({ value: e.id, label: e.fullName }))}
                />
              </FormField>
            </div>
            {exceedsCredit && can('sales.approve_discount') && (
              <Checkbox
                label="Approve credit limit override for immediate confirmation"
                checked={approveCreditOverride}
                onChange={(e) => setApproveCreditOverride(e.target.checked)}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Items */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Order Items &amp; Warehouse Availability</CardTitle>
              <CardDescription>
                Net unit rates below product minimum selling price require discount approval permission.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() =>
                setItems((prev) => [
                  ...prev,
                  {
                    productId: '',
                    variantId: '',
                    quantity: 10,
                    unitPrice: 0,
                    discountPercent: 0,
                    gstRate: 18,
                  },
                ])
              }
            >
              Add Item
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((row, idx) => {
            const prod = products.find((p) => p.id === row.productId);
            const avail = row.productId
              ? getWarehouseAvailable(row.productId, row.variantId)
              : 0;
            const calc = gstSummary.lines[idx];
            const netRate = row.unitPrice * (1 - row.discountPercent / 100);
            const belowFloor = Boolean(prod && netRate < prod.minSellingPrice);
            const hasShortage = Boolean(row.productId && row.quantity > avail);

            return (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 p-3 space-y-2 dark:border-zinc-800"
              >
                <div className="grid grid-cols-12 items-end gap-2">
                  <div className="col-span-12 sm:col-span-4">
                    <FormField label="Product">
                      <Select
                        value={row.productId}
                        onChange={(e) => handleSelectProduct(idx, e.target.value)}
                        options={[
                          { value: '', label: 'Select product...' },
                          ...products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` })),
                        ]}
                      />
                    </FormField>
                  </div>
                  {prod?.hasVariants && (
                    <div className="col-span-6 sm:col-span-2">
                      <FormField label="Variant">
                        <Select
                          value={row.variantId}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, variantId: e.target.value } : l)),
                            )
                          }
                          options={prod.variants.map((v) => ({ value: v.id, label: v.name }))}
                        />
                      </FormField>
                    </div>
                  )}
                  <div className="col-span-4 sm:col-span-1">
                    <FormField label="Qty">
                      <Input
                        type="number"
                        min={1}
                        value={row.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, quantity: Number(e.target.value) } : l,
                            ),
                          )
                        }
                      />
                    </FormField>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <FormField label="Unit Price">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.unitPrice}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, unitPrice: Number(e.target.value) } : l,
                            ),
                          )
                        }
                      />
                    </FormField>
                  </div>
                  <div className="col-span-4 sm:col-span-1">
                    <FormField label="Disc %">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={row.discountPercent}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, discountPercent: Number(e.target.value) } : l,
                            ),
                          )
                        }
                      />
                    </FormField>
                  </div>
                  <div className="col-span-6 sm:col-span-1 text-right">
                    <p className="text-[10px] text-slate-500 uppercase">GST</p>
                    <p className="text-xs font-medium">{row.gstRate}%</p>
                  </div>
                  <div className="col-span-5 sm:col-span-2 text-right">
                    <p className="text-[10px] text-slate-500 uppercase">Line Total</p>
                    <p className="font-mono text-sm font-semibold">
                      {formatCurrency(calc?.lineTotal ?? 0, currency)}
                    </p>
                  </div>
                  <div className="col-span-1 text-right">
                    {items.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
                {prod && (
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <Badge variant={hasShortage ? 'danger' : 'success'}>
                      Warehouse Available: {avail} {prod.primaryUnitName}
                    </Badge>
                    <span className="text-slate-500">
                      Min Floor Price: {formatCurrency(prod.minSellingPrice, currency)}
                    </span>
                    {belowFloor && (
                      <span className="flex items-center gap-1 font-medium text-amber-600">
                        <AlertTriangle className="h-3 w-3" /> Below min floor price
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Financial Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Order Notes &amp; Tax Config</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField label="Pricing Mode">
              <Select
                value={pricingMode}
                onChange={(e) => setPricingMode(e.target.value as GstPricingMode)}
                options={[
                  { value: 'tax_exclusive', label: 'Tax Exclusive (GST added on top)' },
                  { value: 'tax_inclusive', label: 'Tax Inclusive (GST extracted from rate)' },
                ]}
              />
            </FormField>
            <FormField label="Order Notes">
              <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Order Financial Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Order Discount">
                <Input
                  type="number"
                  min={0}
                  value={orderDiscount}
                  onChange={(e) => setOrderDiscount(Number(e.target.value))}
                />
              </FormField>
              <FormField label="Shipping / Additional Charges">
                <Input
                  type="number"
                  min={0}
                  value={additionalCharges}
                  onChange={(e) => setAdditionalCharges(Number(e.target.value))}
                />
              </FormField>
            </div>
            <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-zinc-800">
              <SummaryRow label="Gross Subtotal" value={formatCurrency(gstSummary.subtotalGross, currency)} />
              <SummaryRow label="Total Discounts" value={`-${formatCurrency(gstSummary.itemDiscountTotal + gstSummary.orderDiscountAmount, currency)}`} />
              <SummaryRow label="Taxable Value" value={formatCurrency(gstSummary.taxableValue, currency)} />
              {gstSummary.cgstTotal > 0 && (
                <SummaryRow label="CGST" value={formatCurrency(gstSummary.cgstTotal, currency)} />
              )}
              {gstSummary.sgstTotal > 0 && (
                <SummaryRow label="SGST" value={formatCurrency(gstSummary.sgstTotal, currency)} />
              )}
              {gstSummary.igstTotal > 0 && (
                <SummaryRow label="IGST" value={formatCurrency(gstSummary.igstTotal, currency)} />
              )}
              <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-base font-bold dark:border-zinc-800">
                <span>Grand Total</span>
                <span className="font-mono">{formatCurrency(gstSummary.grandTotal, currency)}</span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3">
              <Button
                variant="outline"
                size="sm"
                loading={submitting}
                leftIcon={<Save className="h-3.5 w-3.5" />}
                onClick={() => void handleSubmit(false)}
              >
                Save Draft Order
              </Button>
              {can('sales.confirm_order') && (
                <Button
                  size="sm"
                  loading={submitting}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => void handleSubmit(true)}
                >
                  Confirm &amp; Reserve Stock
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

const SummaryRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between text-slate-600 dark:text-zinc-400">
    <span>{label}</span>
    <span className="font-mono font-medium text-slate-900 dark:text-zinc-200">{value}</span>
  </div>
);
