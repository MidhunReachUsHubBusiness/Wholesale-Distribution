import type { InventoryBatch, InventoryStock, StockMovement } from '@/features/inventory/types/inventory';
import { nextDocumentNumber } from './referenceNumbers';

export interface InventoryMutationDbView {
  products: Array<{
    id: string;
    tenantId: string;
    name: string;
    sku: string;
    status: string;
    trackBatchExpiry?: boolean;
    variants: Array<{ id: string; sku: string; name: string }>;
  }>;
  warehouses: Array<{ id: string; tenantId: string; name: string }>;
  storageLocations: Array<{ id: string; warehouseId: string; fullPath: string }>;
  suppliers: Array<{ id: string; tenantId: string; name: string }>;
  inventoryStocks: InventoryStock[];
  stockMovements: StockMovement[];
  inventoryBatches: InventoryBatch[];
  docSequences: Record<string, number>;
}

export interface StockAvailabilityInfo {
  availableQuantity: number;
  reservedQuantity: number;
  damagedQuantity: number;
  physicalQuantity: number;
  locationId: string | null;
  locationPath?: string;
}

export function findStockRecord(
  db: InventoryMutationDbView,
  tenantId: string,
  productId: string,
  warehouseId: string,
  variantId?: string | null,
): InventoryStock | undefined {
  return db.inventoryStocks.find(
    (s) =>
      s.tenantId === tenantId &&
      s.productId === productId &&
      s.warehouseId === warehouseId &&
      (s.variantId ?? null) === (variantId ?? null),
  );
}

export function getOrCreateStockRecord(
  db: InventoryMutationDbView,
  tenantId: string,
  productId: string,
  warehouseId: string,
  variantId?: string | null,
  locationId?: string | null,
): InventoryStock {
  let existing = findStockRecord(db, tenantId, productId, warehouseId, variantId);
  if (!existing) {
    existing = {
      id: `stk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      tenantId,
      productId,
      variantId: variantId ?? null,
      warehouseId,
      locationId: locationId ?? null,
      availableQuantity: 0,
      reservedQuantity: 0,
      damagedQuantity: 0,
      updatedAt: new Date().toISOString(),
    };
    db.inventoryStocks.push(existing);
  } else if (locationId && !existing.locationId) {
    existing.locationId = locationId;
  }
  return existing;
}

export function getStockAvailability(
  db: InventoryMutationDbView,
  tenantId: string,
  productId: string,
  warehouseId: string,
  variantId?: string | null,
): StockAvailabilityInfo {
  const stock = findStockRecord(db, tenantId, productId, warehouseId, variantId);
  const availableQuantity = stock?.availableQuantity ?? 0;
  const reservedQuantity = stock?.reservedQuantity ?? 0;
  const damagedQuantity = stock?.damagedQuantity ?? 0;
  const loc = stock?.locationId
    ? db.storageLocations.find((l) => l.id === stock.locationId)
    : undefined;

  return {
    availableQuantity,
    reservedQuantity,
    damagedQuantity,
    physicalQuantity: availableQuantity + reservedQuantity + damagedQuantity,
    locationId: stock?.locationId ?? null,
    locationPath: loc?.fullPath,
  };
}

function appendMovement(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    productId: string;
    variantId?: string | null;
    warehouseId: string;
    locationId?: string | null;
    movementType: StockMovement['movementType'];
    quantityDelta: number;
    quantityAfter: number;
    actorName: string;
    notes: string;
  },
): StockMovement {
  const product = db.products.find(
    (p) => p.id === params.productId && p.tenantId === params.tenantId,
  );
  const variant = params.variantId
    ? product?.variants.find((v) => v.id === params.variantId)
    : undefined;
  const warehouse = db.warehouses.find(
    (w) => w.id === params.warehouseId && w.tenantId === params.tenantId,
  );
  const loc = params.locationId
    ? db.storageLocations.find((l) => l.id === params.locationId)
    : undefined;

  const movement: StockMovement = {
    id: `mov-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    tenantId: params.tenantId,
    referenceNumber: nextDocumentNumber(db.docSequences, params.tenantId, 'MOV'),
    productId: params.productId,
    productName: product?.name ?? 'Unknown Product',
    sku: variant?.sku ?? product?.sku ?? 'SKU',
    variantId: params.variantId ?? null,
    variantName: variant?.name,
    warehouseId: params.warehouseId,
    warehouseName: warehouse?.name ?? 'Warehouse',
    locationId: params.locationId ?? null,
    locationPath: loc?.fullPath,
    movementType: params.movementType,
    quantityDelta: params.quantityDelta,
    quantityAfter: params.quantityAfter,
    performedByName: params.actorName,
    notes: params.notes,
    createdAt: new Date().toISOString(),
  };

  db.stockMovements.unshift(movement);
  return movement;
}

/**
 * Reserves available stock for a sales order confirmation without mutating physical stock.
 */
export function reserveStockForOrderLine(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    productId: string;
    variantId?: string | null;
    warehouseId: string;
    quantityToReserve: number;
    allowPartial?: boolean;
  },
): { reserved: number; shortage: number } {
  const stock = getOrCreateStockRecord(
    db,
    params.tenantId,
    params.productId,
    params.warehouseId,
    params.variantId,
  );
  const req = Math.max(0, Number(params.quantityToReserve));
  if (req === 0) return { reserved: 0, shortage: 0 };

  const available = stock.availableQuantity;
  if (available < req && !params.allowPartial) {
    return { reserved: 0, shortage: req - available };
  }

  const reserveNow = Math.min(available, req);
  stock.availableQuantity -= reserveNow;
  stock.reservedQuantity += reserveNow;
  stock.updatedAt = new Date().toISOString();

  return {
    reserved: reserveNow,
    shortage: req - reserveNow,
  };
}

/**
 * Releases un-dispatched reserved stock back into available inventory on order cancellation.
 */
export function releaseReservedStockForLine(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    productId: string;
    variantId?: string | null;
    warehouseId: string;
    quantityToRelease: number;
  },
): number {
  const stock = findStockRecord(
    db,
    params.tenantId,
    params.productId,
    params.warehouseId,
    params.variantId,
  );
  if (!stock || stock.reservedQuantity <= 0) return 0;

  const releaseQty = Math.min(stock.reservedQuantity, Math.max(0, params.quantityToRelease));
  stock.reservedQuantity -= releaseQty;
  stock.availableQuantity += releaseQty;
  stock.updatedAt = new Date().toISOString();
  return releaseQty;
}

/**
 * Consumes reserved stock exactly once upon physical shipment dispatch.
 */
export function consumeReservedStockOnDispatch(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    productId: string;
    variantId?: string | null;
    warehouseId: string;
    quantity: number;
    actorName: string;
    dispatchNumber: string;
    orderNumber: string;
  },
): { ok: boolean; error?: string } {
  const stock = findStockRecord(
    db,
    params.tenantId,
    params.productId,
    params.warehouseId,
    params.variantId,
  );
  const qty = Math.max(0, Number(params.quantity));
  if (qty === 0) return { ok: true };

  if (!stock || stock.reservedQuantity < qty) {
    return {
      ok: false,
      error: `Insufficient reserved stock (${stock?.reservedQuantity ?? 0}) to dispatch ${qty} units.`,
    };
  }

  stock.reservedQuantity -= qty;
  stock.updatedAt = new Date().toISOString();

  const totalAfter = stock.availableQuantity + stock.reservedQuantity + stock.damagedQuantity;
  appendMovement(db, {
    tenantId: params.tenantId,
    productId: params.productId,
    variantId: params.variantId,
    warehouseId: params.warehouseId,
    locationId: stock.locationId,
    movementType: 'Stock Out',
    quantityDelta: -qty,
    quantityAfter: totalAfter,
    actorName: params.actorName,
    notes: `Dispatched via ${params.dispatchNumber} for Sales Order ${params.orderNumber}.`,
  });

  return { ok: true };
}

/**
 * Atomically posts accepted GRN quantities into warehouse available inventory and emits Stock In + Batch records.
 */
export function postGrnReceiptToInventory(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    grnNumber: string;
    poNumber: string;
    supplierId: string;
    warehouseId: string;
    actorName: string;
    items: Array<{
      productId: string;
      variantId?: string | null;
      acceptedQuantity: number;
      rejectedQuantity: number;
      storageLocationId?: string | null;
      batchNumber?: string;
      expiryDate?: string;
    }>;
  },
): void {
  const supplier = db.suppliers.find(
    (s) => s.id === params.supplierId && s.tenantId === params.tenantId,
  );
  const warehouse = db.warehouses.find(
    (w) => w.id === params.warehouseId && w.tenantId === params.tenantId,
  );

  for (const item of params.items) {
    if (item.acceptedQuantity <= 0 && item.rejectedQuantity <= 0) continue;

    const stock = getOrCreateStockRecord(
      db,
      params.tenantId,
      item.productId,
      params.warehouseId,
      item.variantId,
      item.storageLocationId,
    );

    if (item.acceptedQuantity > 0) {
      stock.availableQuantity += item.acceptedQuantity;
      stock.updatedAt = new Date().toISOString();
      const totalAfter = stock.availableQuantity + stock.reservedQuantity + stock.damagedQuantity;

      appendMovement(db, {
        tenantId: params.tenantId,
        productId: item.productId,
        variantId: item.variantId,
        warehouseId: params.warehouseId,
        locationId: item.storageLocationId ?? stock.locationId,
        movementType: 'Stock In',
        quantityDelta: item.acceptedQuantity,
        quantityAfter: totalAfter,
        actorName: params.actorName,
        notes: `Received via ${params.grnNumber} against PO ${params.poNumber}${item.rejectedQuantity > 0 ? ` (${item.rejectedQuantity} rejected at QC)` : ''}.`,
      });

      if (item.batchNumber?.trim()) {
        const product = db.products.find((p) => p.id === item.productId);
        const loc = item.storageLocationId
          ? db.storageLocations.find((l) => l.id === item.storageLocationId)
          : undefined;
        db.inventoryBatches.unshift({
          id: `bat-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          tenantId: params.tenantId,
          productId: item.productId,
          productName: product?.name ?? 'Product',
          sku: product?.sku ?? 'SKU',
          batchNumber: item.batchNumber.trim().toUpperCase(),
          warehouseId: params.warehouseId,
          warehouseName: warehouse?.name ?? 'Warehouse',
          locationId: item.storageLocationId ?? null,
          locationPath: loc?.fullPath,
          expiryDate: item.expiryDate || undefined,
          quantity: item.acceptedQuantity,
          supplierId: supplier?.id ?? null,
          supplierName: supplier?.name,
          allocationStrategy: 'FEFO',
          status: 'active',
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
}

/**
 * Posts return disposition quantities cleanly after warehouse inspection.
 */
export function postSalesReturnToInventory(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    returnNumber: string;
    warehouseId: string;
    actorName: string;
    productId: string;
    variantId?: string | null;
    quantity: number;
    disposition: 'restock' | 'damaged_inventory' | 'supplier_return' | 'replacement' | 'refund_credit' | 'reject_return';
  },
): void {
  if (params.quantity <= 0) return;
  if (params.disposition !== 'restock' && params.disposition !== 'damaged_inventory') {
    return;
  }

  const stock = getOrCreateStockRecord(
    db,
    params.tenantId,
    params.productId,
    params.warehouseId,
    params.variantId,
  );

  if (params.disposition === 'restock') {
    stock.availableQuantity += params.quantity;
  } else {
    stock.damagedQuantity += params.quantity;
  }
  stock.updatedAt = new Date().toISOString();

  const totalAfter = stock.availableQuantity + stock.reservedQuantity + stock.damagedQuantity;
  appendMovement(db, {
    tenantId: params.tenantId,
    productId: params.productId,
    variantId: params.variantId,
    warehouseId: params.warehouseId,
    locationId: stock.locationId,
    movementType: params.disposition === 'restock' ? 'Return' : 'Damage',
    quantityDelta: params.quantity,
    quantityAfter: totalAfter,
    actorName: params.actorName,
    notes: `Sales Return ${params.returnNumber} processed (${params.disposition === 'restock' ? 'restocked to sellable' : 'moved to damaged stock'}).`,
  });
}

/**
 * Deducts available or damaged stock when a purchase return is dispatched back to supplier.
 */
export function deductPurchaseReturnFromInventory(
  db: InventoryMutationDbView,
  params: {
    tenantId: string;
    returnNumber: string;
    warehouseId: string;
    actorName: string;
    productId: string;
    variantId?: string | null;
    quantity: number;
    deductFrom: 'available' | 'damaged';
  },
): { ok: boolean; error?: string } {
  const stock = findStockRecord(
    db,
    params.tenantId,
    params.productId,
    params.warehouseId,
    params.variantId,
  );
  const qty = Math.max(0, Number(params.quantity));
  if (qty === 0) return { ok: true };

  if (!stock) {
    return { ok: false, error: 'Stock record does not exist in selected warehouse.' };
  }

  if (params.deductFrom === 'damaged') {
    if (stock.damagedQuantity < qty) {
      return {
        ok: false,
        error: `Damaged stock (${stock.damagedQuantity}) is less than return quantity (${qty}).`,
      };
    }
    stock.damagedQuantity -= qty;
  } else {
    if (stock.availableQuantity < qty) {
      return {
        ok: false,
        error: `Available stock (${stock.availableQuantity}) is less than return quantity (${qty}).`,
      };
    }
    stock.availableQuantity -= qty;
  }

  stock.updatedAt = new Date().toISOString();
  const totalAfter = stock.availableQuantity + stock.reservedQuantity + stock.damagedQuantity;

  appendMovement(db, {
    tenantId: params.tenantId,
    productId: params.productId,
    variantId: params.variantId,
    warehouseId: params.warehouseId,
    locationId: stock.locationId,
    movementType: 'Stock Out',
    quantityDelta: -qty,
    quantityAfter: totalAfter,
    actorName: params.actorName,
    notes: `Supplier Purchase Return ${params.returnNumber} dispatched from ${params.deductFrom} stock.`,
  });

  return { ok: true };
}
