import type { GstPricingMode, TaxSupplyType } from '@/utils/gst';
import type { BusinessAddress } from '@/types/tenant';

export interface DocumentActivity {
  id: string;
  action: string;
  actorName: string;
  details: string;
  createdAt: string;
}

export type RequisitionPriority = 'low' | 'normal' | 'high' | 'urgent';

export type RequisitionStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'converted_to_po'
  | 'cancelled';

export interface RequisitionItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unitName: string;
  requestedQuantity: number;
  estimatedUnitCost: number;
  preferredSupplierId?: string | null;
  preferredSupplierName?: string;
}

export interface RequisitionComment {
  id: string;
  authorName: string;
  authorRole: string;
  message: string;
  createdAt: string;
}

export interface PurchaseRequisitionRecord {
  id: string;
  tenantId: string;
  requisitionNumber: string;
  requestedByUserId: string;
  requestedByName: string;
  requiredWarehouseId: string;
  requiredWarehouseName: string;
  requestedDate: string;
  requiredDate: string;
  priority: RequisitionPriority;
  reason: string;
  notes?: string;
  attachments: string[];
  items: RequisitionItem[];
  comments: RequisitionComment[];
  status: RequisitionStatus;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  convertedPurchaseOrderId?: string;
  convertedPurchaseOrderNumber?: string;
  activityHistory: DocumentActivity[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateRequisitionPayload {
  requiredWarehouseId: string;
  requiredDate: string;
  priority: RequisitionPriority;
  reason: string;
  notes?: string;
  submitForApproval?: boolean;
  items: Array<{
    productId: string;
    requestedQuantity: number;
    preferredSupplierId?: string | null;
  }>;
}

export type SupplierQuotationStatus =
  | 'draft'
  | 'received'
  | 'under_review'
  | 'accepted'
  | 'rejected'
  | 'expired';

export interface SupplierQuotationItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  supplierProductCode?: string;
  unitName: string;
  quotedUnitPrice: number;
  gstRate: number;
  minOrderQuantity: number;
  leadTimeDays: number;
}

export interface SupplierQuotation {
  id: string;
  tenantId: string;
  quotationNumber: string;
  supplierId: string;
  supplierName: string;
  supplierGstin?: string;
  paymentTerms: string;
  quoteDate: string;
  validUntil: string;
  deliveryLeadTimeDays: number;
  status: SupplierQuotationStatus;
  requisitionId?: string;
  requisitionNumber?: string;
  notes?: string;
  items: SupplierQuotationItem[];
  convertedPurchaseOrderId?: string;
  convertedPurchaseOrderNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSupplierQuotationPayload {
  supplierId: string;
  quoteDate: string;
  validUntil: string;
  deliveryLeadTimeDays: number;
  paymentTerms: string;
  requisitionId?: string;
  notes?: string;
  status: SupplierQuotationStatus;
  items: Array<{
    productId: string;
    supplierProductCode?: string;
    quotedUnitPrice: number;
    gstRate: number;
    minOrderQuantity: number;
    leadTimeDays: number;
  }>;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'sent_to_supplier'
  | 'confirmed'
  | 'partially_received'
  | 'fully_received'
  | 'closed'
  | 'cancelled';

export interface PurchaseOrderItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  hsnCode?: string;
  variantId?: string | null;
  variantName?: string;
  supplierProductCode?: string;
  unitName: string;
  orderedQuantity: number;
  receivedQuantity: number;
  rejectedQuantity: number;
  purchasePrice: number;
  discountPercent: number;
  gstRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  supplierContact: string;
  supplierEmail: string;
  supplierPhone: string;
  supplierAddress: BusinessAddress;
  supplierGstin?: string;
  paymentTerms: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  deliveryAddress: BusinessAddress;
  orderDate: string;
  expectedDeliveryDate: string;
  shippingMethod?: string;
  deliveryInstructions?: string;
  supplyType: TaxSupplyType;
  pricingMode: GstPricingMode;
  items: PurchaseOrderItem[];
  subtotal: number;
  itemDiscounts: number;
  orderDiscount: number;
  additionalCharges: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  totalOrderedQuantity: number;
  totalReceivedQuantity: number;
  status: PurchaseOrderStatus;
  requisitionId?: string;
  requisitionNumber?: string;
  quotationId?: string;
  quotationNumber?: string;
  referenceNumber?: string;
  notes?: string;
  termsAndConditions?: string;
  attachments: string[];
  createdByName: string;
  approvedByName?: string;
  approvedAt?: string;
  supplierConfirmedAt?: string;
  activityHistory: DocumentActivity[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatePurchaseOrderPayload {
  supplierId: string;
  destinationWarehouseId: string;
  expectedDeliveryDate: string;
  paymentTerms: string;
  shippingMethod?: string;
  deliveryInstructions?: string;
  pricingMode?: GstPricingMode;
  orderDiscount?: number;
  additionalCharges?: number;
  requisitionId?: string;
  quotationId?: string;
  referenceNumber?: string;
  notes?: string;
  termsAndConditions?: string;
  submitForApproval?: boolean;
  items: Array<{
    productId: string;
    variantId?: string | null;
    supplierProductCode?: string;
    orderedQuantity: number;
    purchasePrice: number;
    discountPercent: number;
    gstRate: number;
    hsnCode?: string;
  }>;
}

export interface GoodsReceiptItem {
  id: string;
  poItemId: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  orderedQuantity: number;
  previouslyReceivedQuantity: number;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  storageLocationId?: string | null;
  storageLocationPath?: string;
  batchNumber?: string;
  expiryDate?: string;
  unitCost: number;
  rejectionReason?: string;
}

export interface GoodsReceiptNote {
  id: string;
  tenantId: string;
  grnNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  receivedDate: string;
  receivedByName: string;
  status: 'posted';
  stockPosted: boolean;
  stockPostedAt: string;
  totalAcceptedQuantity: number;
  totalRejectedQuantity: number;
  items: GoodsReceiptItem[];
  notes?: string;
  createdAt: string;
}

export interface CreateGrnPayload {
  purchaseOrderId: string;
  receivedDate: string;
  notes?: string;
  idempotencyKey?: string;
  items: Array<{
    poItemId: string;
    receivedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    storageLocationId?: string | null;
    batchNumber?: string;
    expiryDate?: string;
    rejectionReason?: string;
  }>;
}

export interface PurchaseDashboardMetrics {
  totalOrders: number;
  draftOrders: number;
  pendingApprovals: number;
  awaitingDelivery: number;
  partiallyReceivedOrders: number;
  completedOrders: number;
  totalPurchaseValue: number;
  openRequisitionsCount: number;
  statusDistribution: Array<{ status: string; label: string; count: number; value: number }>;
  purchasesBySupplier: Array<{ supplierId: string; supplierName: string; orderCount: number; totalValue: number }>;
  topPurchasedProducts: Array<{ productId: string; productName: string; sku: string; totalQuantity: number; totalSpend: number }>;
  monthlySpend: Array<{ month: string; value: number }>;
}
