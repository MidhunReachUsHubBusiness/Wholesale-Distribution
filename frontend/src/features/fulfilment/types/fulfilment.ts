import type { BusinessAddress } from '@/types/tenant';

export type PickingStatus =
  | 'pending'
  | 'assigned'
  | 'in_progress'
  | 'partially_picked'
  | 'completed'
  | 'cancelled';

export interface PickingItem {
  id: string;
  salesOrderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  storageLocationId?: string | null;
  storageLocationPath?: string;
  requiredQuantity: number;
  pickedQuantity: number;
  remainingQuantity: number;
  status: 'pending' | 'picked' | 'partial' | 'unavailable';
  unavailabilityReason?: string;
}

export interface PickingList {
  id: string;
  tenantId: string;
  pickingNumber: string;
  salesOrderId: string;
  orderNumber: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  status: PickingStatus;
  notes?: string;
  items: PickingItem[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type PackingStatus = 'pending' | 'in_progress' | 'partially_packed' | 'packed';

export interface PackageItemLine {
  salesOrderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  quantity: number;
}

export interface PackingPackage {
  id: string;
  packageLabel: string;
  boxType: string;
  weightKg: number;
  dimensions?: string;
  items: PackageItemLine[];
}

export interface PackingRecord {
  id: string;
  tenantId: string;
  packingNumber: string;
  salesOrderId: string;
  orderNumber: string;
  pickingListId: string;
  pickingNumber: string;
  warehouseId: string;
  warehouseName: string;
  customerName: string;
  packingEmployeeId?: string;
  packingEmployeeName?: string;
  packingDate: string;
  packageCount: number;
  totalWeightKg: number;
  status: PackingStatus;
  packages: PackingPackage[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type DispatchStatus =
  | 'preparing'
  | 'ready_for_dispatch'
  | 'dispatched'
  | 'in_transit'
  | 'delivered'
  | 'cancelled';

export interface DispatchItem {
  salesOrderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  orderedQuantity: number;
  packedQuantity: number;
  previouslyDispatchedQuantity: number;
  dispatchQuantity: number;
  remainingQuantity: number;
}

export interface DispatchRecord {
  id: string;
  tenantId: string;
  dispatchNumber: string;
  shipmentNumber: string;
  challanNumber: string;
  salesOrderId: string;
  orderNumber: string;
  packingRecordId?: string;
  packingNumber?: string;
  customerId: string;
  customerName: string;
  deliveryAddress: BusinessAddress;
  warehouseId: string;
  warehouseName: string;
  deliveryEmployeeId?: string;
  deliveryEmployeeName?: string;
  transporterName?: string;
  vehicleNumber?: string;
  trackingReference?: string;
  dispatchDate: string;
  invoiceId?: string;
  invoiceNumber?: string;
  invoiceStatus?: string;
  packageCount: number;
  totalDispatchQuantity: number;
  status: DispatchStatus;
  stockDeducted: boolean;
  stockDeductedAt?: string;
  deliveredAt?: string;
  deliveryNotes?: string;
  items: DispatchItem[];
  createdAt: string;
  updatedAt: string;
}

export interface FulfilmentDashboardMetrics {
  awaitingPicking: number;
  pickingInProgress: number;
  awaitingPacking: number;
  packedOrders: number;
  readyForDispatch: number;
  partiallyFulfilled: number;
  inTransitOrDispatched: number;
  deliveredCount: number;
}
