import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Save, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import { supplierService } from '@/features/suppliers/services/supplierService';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import type { SupplierProductLink } from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatCurrency } from '@/utils/format';
import { calculateGstDocumentSummary, type GstPricingMode } from '@/utils/gst';

interface PoLineDraft {
  productId: string;
  variantId: string;
  supplierProductCode: string;
  orderedQuantity: number;
  purchasePrice: number;
  discountPercent: number;
  gstRate: number;
  hsnCode: string;
}

export const PurchaseOrderFormPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const isEdit = Boolean(orderId);
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const suppliers = useAppSelector((s) => s.suppliers.items);
  const warehouses = useAppSelector((s) => s.warehouses.items);
  const products = useAppSelector((s) => s.products.items);

  const [loadingInit, setLoadingInit] = React.useState(isEdit);
  const [submitting, setSubmitting] = React.useState(false);
  const [supplierLinks, setSupplierLinks] = React.useState<SupplierProductLink[]>([]);

  const [supplierId, setSupplierId] = React.useState('');
  const [destinationWarehouseId, setDestinationWarehouseId] = React.useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = React.useState('2026-12-30');
  const [paymentTerms, setPaymentTerms] = React.useState('30 days');
  const [shippingMethod, setShippingMethod] = React.useState('Road Transport');
  const [deliveryInstructions, setDeliveryInstructions] = React.useState('');
  const [pricingMode, setPricingMode] = React.useState<GstPricingMode>('tax_exclusive');
  const [orderDiscount, setOrderDiscount] = React.useState(0);
  const [additionalCharges, setAdditionalCharges] = React.useState(0);
  const [referenceNumber, setReferenceNumber] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [termsAndConditions, setTermsAndConditions] = React.useState('');
  const [items, setItems] = React.useState<PoLineDraft[]>([
    {
      productId: '',
      variantId: '',
      supplierProductCode: '',
      orderedQuantity: 20,
      purchasePrice: 0,
      discountPercent: 0,
      gstRate: 18,
      hsnCode: '',
    },
  ]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100, status: 'active' } }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!isEdit && !supplierId && suppliers.length > 0) {
      setSupplierId(suppliers[0]!.id);
      setPaymentTerms(suppliers[0]!.financial.paymentTerms);
    }
    if (!isEdit && !destinationWarehouseId && warehouses.length > 0) {
      const def = warehouses.find((w) => w.isDefault) ?? warehouses[0]!;
      setDestinationWarehouseId(def.id);
    }
  }, [isEdit, suppliers, warehouses, supplierId, destinationWarehouseId]);

  React.useEffect(() => {
    if (!activeTenantId || !supplierId) {
      setSupplierLinks([]);
      return;
    }
    void supplierService
      .getSupplierProducts(activeTenantId, supplierId)
      .then(setSupplierLinks)
      .catch(() => setSupplierLinks([]));
  }, [activeTenantId, supplierId]);

  React.useEffect(() => {
    if (!isEdit || !activeTenantId || !orderId) return;
    setLoadingInit(true);
    void purchasingService
      .getPurchaseOrderById(activeTenantId, orderId)
      .then(({ order }) => {
        setSupplierId(order.supplierId);
        setDestinationWarehouseId(order.destinationWarehouseId);
        setExpectedDeliveryDate(order.expectedDeliveryDate);
        setPaymentTerms(order.paymentTerms);
        setShippingMethod(order.shippingMethod ?? '');
        setDeliveryInstructions(order.deliveryInstructions ?? '');
        setPricingMode(order.pricingMode);
        setOrderDiscount(order.orderDiscount);
        setAdditionalCharges(order.additionalCharges);
        setReferenceNumber(order.referenceNumber ?? '');
        setNotes(order.notes ?? '');
        setTermsAndConditions(order.termsAndConditions ?? '');
        setItems(
          order.items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId ?? '',
            supplierProductCode: i.supplierProductCode ?? '',
            orderedQuantity: i.orderedQuantity,
            purchasePrice: i.purchasePrice,
            discountPercent: i.discountPercent,
            gstRate: i.gstRate,
            hsnCode: i.hsnCode ?? '',
          })),
        );
      })
      .catch((err) => {
        toast.error((err as ApiError).message || 'Could not load purchase order');
        navigate('/app/purchasing/orders');
      })
      .finally(() => setLoadingInit(false));
  }, [isEdit, activeTenantId, orderId, navigate]);

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const selectedWarehouse = warehouses.find((w) => w.id === destinationWarehouseId);

  const gstSummary = React.useMemo(() => {
    return calculateGstDocumentSummary({
      sourceState: selectedSupplier?.address.state,
      placeOfSupplyState: selectedWarehouse?.address.state,
      pricingMode,
      orderDiscountAmount: orderDiscount,
      additionalCharges,
      lines: items.map((i) => ({
        quantity: i.orderedQuantity,
        unitPrice: i.purchasePrice,
        discountPercent: i.discountPercent,
        gstRate: i.gstRate,
        hsnCode: i.hsnCode,
      })),
    });
  }, [selectedSupplier, selectedWarehouse, pricingMode, orderDiscount, additionalCharges, items]);

  const handleSelectProduct = (idx: number, prodId: string) => {
    const product = products.find((p) => p.id === prodId);
    const link = supplierLinks.find((l) => l.productId === prodId);
    setItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              productId: prodId,
              variantId: product?.hasVariants && product.variants[0] ? product.variants[0].id : '',
              supplierProductCode: link?.supplierProductCode ?? '',
              orderedQuantity: Math.max(row.orderedQuantity, link?.minOrderQuantity ?? 10),
              purchasePrice: link?.purchasePrice ?? product?.purchasePrice ?? 0,
              gstRate: product?.gstRate ?? 18,
            }
          : row,
      ),
    );
  };

  const handleSubmit = async (submitForApproval: boolean) => {
    if (!activeTenantId || !supplierId || !destinationWarehouseId) {
      toast.error('Supplier and destination warehouse are required.');
      return;
    }
    const validItems = items.filter((i) => i.productId && i.orderedQuantity > 0);
    if (validItems.length === 0) {
      toast.error('Add at least one valid product line item.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        supplierId,
        destinationWarehouseId,
        expectedDeliveryDate,
        paymentTerms,
        shippingMethod,
        deliveryInstructions,
        pricingMode,
        orderDiscount: Number(orderDiscount),
        additionalCharges: Number(additionalCharges),
        referenceNumber,
        notes,
        termsAndConditions,
        submitForApproval,
        items: validItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId || null,
          supplierProductCode: i.supplierProductCode || undefined,
          orderedQuantity: Number(i.orderedQuantity),
          purchasePrice: Number(i.purchasePrice),
          discountPercent: Number(i.discountPercent),
          gstRate: Number(i.gstRate),
          hsnCode: i.hsnCode || undefined,
        })),
      };

      const saved =
        isEdit && orderId
          ? await purchasingService.updatePurchaseOrder(activeTenantId, orderId, payload)
          : await purchasingService.createPurchaseOrder(activeTenantId, payload);

      toast.success(`Purchase Order ${saved.poNumber} ${isEdit ? 'updated' : 'created'}.`);
      navigate(`/app/purchasing/orders/${saved.id}`);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not save purchase order');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isEdit ? 'Edit Purchase Order' : 'Create Purchase Order'}
        description="Build vendor purchase orders with negotiated supplier rates, GST breakdown, and warehouse delivery rules."
        actions={
          <Link to="/app/purchasing/orders">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              Back to Orders
            </Button>
          </Link>
        }
      />

      <AlertBanner
        variant="info"
        title="Inventory Posting Policy"
        message="Purchase orders never increase stock on their own. Warehouse inventory updates atomically only when a Goods Received Note (GRN) is posted."
      />

      {/* Supplier & Delivery Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Supplier Information</CardTitle>
            <CardDescription>Auto-populates supplier GSTIN, address, and contracted rates.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField label="Supplier" required>
              <Select
                value={supplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSupplierId(id);
                  const sup = suppliers.find((s) => s.id === id);
                  if (sup) setPaymentTerms(sup.financial.paymentTerms);
                }}
                options={suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))}
              />
            </FormField>
            {selectedSupplier && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/40">
                <p className="font-medium text-slate-900 dark:text-zinc-100">
                  Contact: {selectedSupplier.contactPerson} • {selectedSupplier.phone}
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-zinc-400">
                  {selectedSupplier.address.city}, {selectedSupplier.address.state}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-500">
                  GSTIN: {selectedSupplier.tax.gstin || 'Unregistered'}
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Payment Terms" required>
                <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
              </FormField>
              <FormField label="Vendor Reference #">
                <Input
                  placeholder="Optional quote / ref #"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </FormField>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Delivery &amp; Tax Determination</CardTitle>
            <CardDescription>
              Tax mode resolves automatically ({gstSummary.supplyType === 'inter_state' ? 'Inter-State IGST' : 'Intra-State CGST+SGST'}).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField label="Destination Warehouse" required>
              <Select
                value={destinationWarehouseId}
                onChange={(e) => setDestinationWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${w.address.state})`,
                }))}
              />
            </FormField>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Expected Delivery Date" required>
                <Input
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                />
              </FormField>
              <FormField label="Shipping Method">
                <Input value={shippingMethod} onChange={(e) => setShippingMethod(e.target.value)} />
              </FormField>
            </div>
            <FormField label="Delivery Instructions">
              <Input
                placeholder="e.g., Unload at Dock B between 8 AM - 2 PM"
                value={deliveryInstructions}
                onChange={(e) => setDeliveryInstructions(e.target.value)}
              />
            </FormField>
          </CardContent>
        </Card>
      </div>

      {/* Product Line Items */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Product Line Items</CardTitle>
              <CardDescription>
                Supplier-specific catalog pricing is applied automatically when configured.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={gstSummary.supplyType === 'inter_state' ? 'warning' : 'info'}>
                {gstSummary.supplyType === 'inter_state'
                  ? 'Inter-State (IGST)'
                  : 'Intra-State (CGST + SGST)'}
              </Badge>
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
                      supplierProductCode: '',
                      orderedQuantity: 10,
                      purchasePrice: 0,
                      discountPercent: 0,
                      gstRate: 18,
                      hsnCode: '',
                    },
                  ])
                }
              >
                Add Product
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {items.map((row, idx) => {
            const prod = products.find((p) => p.id === row.productId);
            const calc = gstSummary.lines[idx];
            return (
              <div
                key={idx}
                className="grid grid-cols-12 items-end gap-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800"
              >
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
                      value={row.orderedQuantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, orderedQuantity: Number(e.target.value) } : l,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <FormField label="Rate">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={row.purchasePrice}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, purchasePrice: Number(e.target.value) } : l,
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
                <div className="col-span-4 sm:col-span-1">
                  <FormField label="GST %">
                    <Input
                      type="number"
                      min={0}
                      value={row.gstRate}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, gstRate: Number(e.target.value) } : l,
                          ),
                        )
                      }
                    />
                  </FormField>
                </div>
                <div className="col-span-6 sm:col-span-2 text-right">
                  <p className="text-[10px] text-slate-500 uppercase">Line Total</p>
                  <p className="font-mono text-sm font-semibold">
                    {formatCurrency(calc?.lineTotal ?? 0, currency)}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 text-right">
                  {items.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Summary & Submission */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Terms &amp; Notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FormField label="Order Notes">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
            <FormField label="Supplier Terms & Conditions">
              <Textarea
                rows={2}
                value={termsAndConditions}
                onChange={(e) => setTermsAndConditions(e.target.value)}
              />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Financial Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Order-Level Discount">
                <Input
                  type="number"
                  min={0}
                  value={orderDiscount}
                  onChange={(e) => setOrderDiscount(Number(e.target.value))}
                />
              </FormField>
              <FormField label="Freight / Additional Charges">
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
              <SummaryRow label="Item + Order Discounts" value={`-${formatCurrency(gstSummary.itemDiscountTotal + gstSummary.orderDiscountAmount, currency)}`} />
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
                Save Draft
              </Button>
              <Button
                size="sm"
                loading={submitting}
                leftIcon={<Send className="h-3.5 w-3.5" />}
                onClick={() => void handleSubmit(true)}
              >
                Submit for Approval
              </Button>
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
