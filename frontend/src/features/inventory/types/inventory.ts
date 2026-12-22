export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface InventoryStock {
  id: string;
  tenantId: string;
  productId: string;
  variantId?: string | null;
  warehouseId: string;
  locationId?: string | null;
  availableQuantity: number;
  reservedQuantity: number;
  damagedQuantity: number;
  updatedAt: string;
}

export interface InventoryStockView extends InventoryStock {
  productName: string;
  sku: string;
  variantName?: string;
  categoryId: string;
  categoryName: string;
  warehouseName: string;
  locationPath?: string;
  unitShortName: string;
  reorderLevel: number;
  minStockLevel: number;
  unitCost: number;
  /** Physical sellable quantity (available + reserved) used in perpetual WAC valuation */
  sellableQuantity: number;
  /** Derived: availableQuantity + reservedQuantity + damagedQuantity */
  totalQuantity: number;
  valuationMethod: 'WAC';
  valuationNote?: string;
  stockValue: number;
  stockStatus: StockStatus;
}

export interface InventorySummaryMetrics {
  totalTrackedProducts: number;
  totalStockQuantity: number;
  totalInventoryValue: number;
  valuationMethod: 'WAC';
  valuationLimitationNote: string;
  lowStockCount: number;
  outOfStockCount: number;
  expiringBatchesCount: number;
}

export type MovementType =
  | 'Opening Stock'
  | 'Stock In'
  | 'Stock Out'
  | 'Adjustment'
  | 'Transfer In'
  | 'Transfer Out'
  | 'Return'
  | 'Damage';

export interface StockMovement {
  id: string;
  tenantId: string;
  referenceNumber: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  warehouseId: string;
  warehouseName: string;
  locationId?: string | null;
  locationPath?: string;
  movementType: MovementType;
  quantityDelta: number;
  quantityAfter: number;
  performedByName: string;
  notes?: string;
  createdAt: string;
}

export type AdjustmentReason =
  | 'Physical stock correction'
  | 'Damaged goods'
  | 'Missing goods'
  | 'Data correction'
  | 'Other';

export interface CreateStockAdjustmentPayload {
  warehouseId: string;
  locationId?: string | null;
  productId: string;
  variantId?: string | null;
  countedPhysicalQuantity: number;
  damagedDelta?: number;
  reason: AdjustmentReason;
  notes?: string;
}

export type TransferStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'in_transit'
  | 'completed'
  | 'cancelled';

export interface StockTransfer {
  id: string;
  tenantId: string;
  transferNumber: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  sourceLocationId?: string | null;
  sourceLocationPath?: string;
  destinationLocationId?: string | null;
  destinationLocationPath?: string;
  quantity: number;
  status: TransferStatus;
  notes?: string;
  createdByName: string;
  approvedByName?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateStockTransferPayload {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  productId: string;
  variantId?: string | null;
  sourceLocationId?: string | null;
  destinationLocationId?: string | null;
  quantity: number;
  notes?: string;
  initialStatus: 'draft' | 'pending';
}

export interface LowStockItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  warehouseId: string;
  warehouseName: string;
  availableQuantity: number;
  reorderLevel: number;
  minStockLevel: number;
  preferredSupplierId?: string | null;
  preferredSupplierName?: string;
  unitShortName: string;
}

export type BatchStatus = 'active' | 'expiring_soon' | 'expired' | 'depleted';

export interface InventoryBatch {
  id: string;
  tenantId: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string;
  warehouseId: string;
  warehouseName: string;
  locationId?: string | null;
  locationPath?: string;
  manufacturingDate?: string;
  expiryDate?: string;
  quantity: number;
  supplierId?: string | null;
  supplierName?: string;
  allocationStrategy: 'FIFO' | 'FEFO';
  status: BatchStatus;
  createdAt: string;
}

export interface CreateBatchPayload {
  productId: string;
  batchNumber: string;
  warehouseId: string;
  locationId?: string | null;
  manufacturingDate?: string;
  expiryDate?: string;
  quantity: number;
  supplierId?: string | null;
  allocationStrategy: 'FIFO' | 'FEFO';
}

export interface PurchaseRequisition {
  id: string;
  tenantId: string;
  requisitionNumber: string;
  productId: string;
  productName: string;
  sku: string;
  warehouseId: string;
  warehouseName: string;
  requestedQuantity: number;
  preferredSupplierId?: string | null;
  preferredSupplierName?: string;
  notes?: string;
  status: 'draft_mock';
  createdByName: string;
  createdAt: string;
}

export interface StockOverviewParams {
  search?: string;
  productId?: string;
  warehouseId?: string;
  categoryId?: string;
  stockStatus?: StockStatus | 'all';
  sortBy?: 'product' | 'qty_asc' | 'qty_desc' | 'updated';
  page?: number;
  pageSize?: number;
}

export interface StockMovementParams {
  search?: string;
  productId?: string;
  warehouseId?: string;
  movementType?: MovementType | 'all';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export interface BatchListParams {
  productId?: string;
  warehouseId?: string;
  status?: BatchStatus | 'all';
  expiringWithinDays?: number;
  warningThresholdDays?: number;
}
