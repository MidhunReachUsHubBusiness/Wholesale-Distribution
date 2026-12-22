import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import type { AdjustmentReason, InventoryStockView } from '@/features/inventory/types/inventory';
import { fetchProducts } from '@/features/products/slice/productSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchStorageLocations, fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';

const REASONS: AdjustmentReason[] = [
  'Physical stock correction',
  'Damaged goods',
  'Missing goods',
  'Data correction',
  'Other',
];

export const StockAdjustmentsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();

  const products = useAppSelector((s) => s.products.items).filter(
    (p) => p.status === 'active' && p.trackInventory,
  );
  const { items: warehouses, locations } = useAppSelector((s) => s.warehouses);

  const [warehouseId, setWarehouseId] = React.useState('');
  const [locationId, setLocationId] = React.useState('');
  const [productId, setProductId] = React.useState('');
  const [variantId, setVariantId] = React.useState('');
  const [currentStockList, setCurrentStockList] = React.useState<InventoryStockView[]>([]);
  const [countedQty, setCountedQty] = React.useState<number>(0);
  const [damagedDelta, setDamagedDelta] = React.useState<number>(0);
  const [reason, setReason] = React.useState<AdjustmentReason>('Physical stock correction');
  const [notes, setNotes] = React.useState('');
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchProducts({ tenantId: activeTenantId, params: { pageSize: 100 } }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchStorageLocations({ tenantId: activeTenantId }));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!warehouseId && warehouses.length > 0) {
      setWarehouseId(warehouses[0]!.id);
    }
  }, [warehouseId, warehouses]);

  React.useEffect(() => {
    if (!productId && products.length > 0) {
      setProductId(products[0]!.id);
    }
  }, [productId, products]);

  React.useEffect(() => {
    if (!activeTenantId || !productId) return;
    void inventoryService
      .getStockByProduct(activeTenantId, productId)
      .then(setCurrentStockList)
      .catch(() => setCurrentStockList([]));
  }, [activeTenantId, productId]);

  const selectedProduct = products.find((p) => p.id === productId);
  const warehouseLocations = locations.filter((l) => l.warehouseId === warehouseId);

  const matchingStock = React.useMemo(() => {
    return currentStockList.find(
      (s) =>
        s.warehouseId === warehouseId &&
        (s.variantId ?? '') === (selectedProduct?.hasVariants ? variantId : ''),
    );
  }, [currentStockList, warehouseId, variantId, selectedProduct?.hasVariants]);

  React.useEffect(() => {
    setCountedQty(matchingStock?.availableQuantity ?? 0);
  }, [matchingStock]);

  const currentAvailable = matchingStock?.availableQuantity ?? 0;
  const difference = countedQty - currentAvailable;

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!warehouseId || !productId) {
      toast.error('Select a warehouse and an active tracked product.');
      return;
    }
    if (countedQty < 0) {
      toast.error('Negative stock is not permitted.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleApplyAdjustment = async () => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const res = await inventoryService.createStockAdjustment(activeTenantId, {
        warehouseId,
        locationId: locationId || null,
        productId,
        variantId: selectedProduct?.hasVariants && variantId ? variantId : null,
        countedPhysicalQuantity: countedQty,
        damagedDelta,
        reason,
        notes,
      });
      toast.success(`Stock adjusted. Movement ${res.movement.referenceNumber} recorded.`);
      setConfirmOpen(false);
      navigate('/app/inventory');
    } catch (err) {
      toast.error((err as ApiError).message || 'Adjustment failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Stock Adjustment"
        description="Reconcile counted physical inventory in a specific warehouse and emit an audit movement record."
      />

      <AlertBanner
        variant="info"
        message="Only active inventory-tracked products can be adjusted. Negative stock quantities are blocked."
      />

      <form onSubmit={handleOpenConfirm}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-400" />
              Physical Count Reconciliation
            </CardTitle>
            <CardDescription>
              Select warehouse, storage bin, and SKU to preview the quantity delta before applying.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Warehouse" required>
                <Select
                  value={warehouseId}
                  onChange={(e) => {
                    setWarehouseId(e.target.value);
                    setLocationId('');
                  }}
                  options={warehouses.map((w) => ({
                    value: w.id,
                    label: `${w.name} (${w.code})`,
                  }))}
                />
              </FormField>

              <FormField label="Storage Location (optional)">
                <Select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  options={[
                    { value: '', label: 'General Warehouse Floor' },
                    ...warehouseLocations.map((l) => ({
                      value: l.id,
                      label: `${l.fullPath} (${l.code})`,
                    })),
                  ]}
                />
              </FormField>

              <FormField label="Active Product" required>
                <Select
                  value={productId}
                  onChange={(e) => {
                    setProductId(e.target.value);
                    setVariantId('');
                  }}
                  options={products.map((p) => ({
                    value: p.id,
                    label: `${p.name} (${p.sku})`,
                  }))}
                />
              </FormField>

              {selectedProduct?.hasVariants && selectedProduct.variants.length > 0 && (
                <FormField label="Product Variant" required>
                  <Select
                    value={variantId}
                    onChange={(e) => setVariantId(e.target.value)}
                    options={[
                      { value: '', label: 'Select variant...' },
                      ...selectedProduct.variants.map((v) => ({
                        value: v.id,
                        label: `${v.name} (${v.sku})`,
                      })),
                    ]}
                  />
                </FormField>
              )}
            </div>

            {/* Current Stock Preview */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div>
                <p className="text-[11px] text-slate-500">Current Available</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900 dark:text-zinc-100">
                  {currentAvailable}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Reserved</p>
                <p className="mt-0.5 text-base font-semibold text-slate-700 dark:text-zinc-300">
                  {matchingStock?.reservedQuantity ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Damaged</p>
                <p className="mt-0.5 text-base font-semibold text-rose-600 dark:text-rose-400">
                  {matchingStock?.damagedQuantity ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Adjustment Delta</p>
                <div className="mt-0.5">
                  <Badge variant={difference === 0 ? 'neutral' : difference > 0 ? 'success' : 'danger'}>
                    {difference > 0 ? `+${difference}` : difference}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Counted Physical Available Stock" required>
                <Input
                  type="number"
                  min={0}
                  value={countedQty}
                  onChange={(e) => setCountedQty(Number(e.target.value))}
                />
              </FormField>

              <FormField label="Damaged Qty Change (optional)">
                <Input
                  type="number"
                  min={0}
                  value={damagedDelta}
                  onChange={(e) => setDamagedDelta(Number(e.target.value))}
                />
              </FormField>

              <FormField label="Adjustment Reason" required>
                <Select
                  value={reason}
                  onChange={(e) => setReason(e.target.value as AdjustmentReason)}
                  options={REASONS.map((r) => ({ value: r, label: r }))}
                />
              </FormField>
            </div>

            <FormField label="Audit Notes">
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Document count sheet reference or damage details..."
              />
            </FormField>
          </CardContent>

          <CardFooter className="justify-end">
            <Button type="submit" leftIcon={<Check className="h-4 w-4" />}>
              Preview &amp; Apply Adjustment
            </Button>
          </CardFooter>
        </Card>
      </form>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleApplyAdjustment}
        loading={submitting}
        variant="primary"
        title="Confirm stock adjustment?"
        description={`Adjust "${selectedProduct?.name ?? 'product'}" available stock from ${currentAvailable} to ${countedQty} (${difference >= 0 ? `+${difference}` : difference}) due to ${reason}. This appends an immutable stock movement record.`}
        confirmLabel="Apply Adjustment"
      />
    </div>
  );
};
