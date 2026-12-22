export type ReturnReason =
  | 'Damaged goods'
  | 'Wrong product'
  | 'Incorrect quantity'
  | 'Quality issue'
  | 'Expired product'
  | 'Customer rejection'
  | 'Other';

export type SalesReturnStatus =
  | 'draft'
  | 'submitted'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'under_inspection'
  | 'completed'
  | 'cancelled';

export type InspectionCondition =
  | 'good_condition'
  | 'damaged'
  | 'expired'
  | 'unusable'
  | 'needs_further_inspection';

export type ReturnDisposition =
  | 'restock'
  | 'damaged_inventory'
  | 'supplier_return'
  | 'replacement'
  | 'refund_credit'
  | 'reject_return';

export interface SalesReturnItem {
  id: string;
  salesOrderItemId?: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  returnedQuantity: number;
  unitPrice: number;
  gstRate: number;
  lineTotal: number;
  inspectionCondition?: InspectionCondition;
  disposition?: ReturnDisposition;
  inspectionNotes?: string;
}

export interface SalesReturn {
  id: string;
  tenantId: string;
  returnNumber: string;
  customerId: string;
  customerName: string;
  salesOrderId: string;
  orderNumber: string;
  invoiceId?: string;
  invoiceNumber?: string;
  warehouseId: string;
  warehouseName: string;
  returnDate: string;
  reason: ReturnReason;
  status: SalesReturnStatus;
  items: SalesReturnItem[];
  totalReturnValue: number;
  stockPosted: boolean;
  stockPostedAt?: string;
  creditNoteId?: string;
  creditNoteNumber?: string;
  replacementOrderId?: string;
  replacementNumber?: string;
  notes?: string;
  attachments: string[];
  createdByName: string;
  approvedByName?: string;
  inspectedByName?: string;
  inspectedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSalesReturnPayload {
  salesOrderId: string;
  invoiceId?: string;
  warehouseId: string;
  returnDate: string;
  reason: ReturnReason;
  submitForApproval?: boolean;
  notes?: string;
  idempotencyKey?: string;
  items: Array<{
    salesOrderItemId?: string;
    productId: string;
    variantId?: string | null;
    returnedQuantity: number;
    unitPrice: number;
    gstRate: number;
  }>;
}

export interface InspectAndProcessSalesReturnPayload {
  createCreditNote?: boolean;
  notes?: string;
  idempotencyKey?: string;
  items: Array<{
    itemId: string;
    inspectionCondition: InspectionCondition;
    disposition: ReturnDisposition;
    inspectionNotes?: string;
  }>;
}

export type ReplacementStatus =
  | 'pending'
  | 'reserved'
  | 'in_fulfilment'
  | 'dispatched'
  | 'completed'
  | 'cancelled';

export interface ReplacementOrder {
  id: string;
  tenantId: string;
  replacementNumber: string;
  salesReturnId: string;
  returnNumber: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  linkedSalesOrderId: string;
  linkedSalesOrderNumber: string;
  items: Array<{
    productId: string;
    productName: string;
    sku: string;
    variantId?: string | null;
    variantName?: string;
    quantity: number;
  }>;
  status: ReplacementStatus;
  notes?: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type PurchaseReturnStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'prepared'
  | 'dispatched_to_supplier'
  | 'supplier_confirmed'
  | 'completed'
  | 'cancelled';

export interface PurchaseReturnItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  receivedQuantity: number;
  previouslyReturnedQuantity: number;
  returnQuantity: number;
  unitCost: number;
  gstRate: number;
  lineTotal: number;
  batchNumber?: string;
  deductFrom: 'available' | 'damaged';
}

export interface PurchaseReturn {
  id: string;
  tenantId: string;
  returnNumber: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderId: string;
  poNumber: string;
  grnId: string;
  grnNumber: string;
  purchaseBillId?: string;
  billNumber?: string;
  warehouseId: string;
  warehouseName: string;
  returnDate: string;
  reason: ReturnReason;
  status: PurchaseReturnStatus;
  items: PurchaseReturnItem[];
  totalReturnValue: number;
  stockDeducted: boolean;
  stockDeductedAt?: string;
  debitNoteId?: string;
  debitNoteNumber?: string;
  notes?: string;
  createdByName: string;
  approvedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePurchaseReturnPayload {
  purchaseOrderId: string;
  grnId: string;
  purchaseBillId?: string;
  warehouseId: string;
  returnDate: string;
  reason: ReturnReason;
  submitForApproval?: boolean;
  notes?: string;
  idempotencyKey?: string;
  items: Array<{
    productId: string;
    variantId?: string | null;
    returnQuantity: number;
    batchNumber?: string;
    deductFrom: 'available' | 'damaged';
  }>;
}
