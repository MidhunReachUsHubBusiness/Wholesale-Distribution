import type { GstPricingMode, TaxSupplyType } from '@/utils/gst';
import type { BusinessAddress } from '@/types/tenant';

export type InvoiceStatus =
  | 'draft'
  | 'issued'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'cancelled'
  | 'credited';

export type PaymentMethod = 'Cash' | 'Bank Transfer' | 'UPI' | 'Cheque' | 'Card' | 'Other';

export interface InvoiceLineItem {
  id: string;
  salesOrderItemId?: string;
  productId: string;
  productName: string;
  sku: string;
  hsnCode?: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface SalesInvoice {
  id: string;
  tenantId: string;
  invoiceNumber: string;
  salesOrderId: string;
  orderNumber: string;
  dispatchId?: string;
  shipmentNumber?: string;
  customerId: string;
  customerName: string;
  customerGstin?: string;
  billingAddress: BusinessAddress;
  shippingAddress: BusinessAddress;
  placeOfSupplyState?: string;
  supplyType: TaxSupplyType;
  pricingMode: GstPricingMode;
  invoiceDate: string;
  dueDate: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discountTotal: number;
  additionalCharges: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  paidAmount: number;
  creditedAmount: number;
  outstandingAmount: number;
  status: InvoiceStatus;
  notes?: string;
  createdByName: string;
  issuedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSalesInvoicePayload {
  salesOrderId: string;
  dispatchId?: string;
  invoiceDate: string;
  dueDate: string;
  issueImmediately?: boolean;
  notes?: string;
  idempotencyKey?: string;
  items: Array<{
    salesOrderItemId: string;
    quantity: number;
  }>;
}

export type PurchaseBillStatus = 'draft' | 'recorded' | 'partially_paid' | 'paid' | 'cancelled';

export interface PurchaseBillItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  hsnCode?: string;
  unitName: string;
  quantity: number;
  unitCost: number;
  gstRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface PurchaseBill {
  id: string;
  tenantId: string;
  billNumber: string;
  supplierInvoiceNumber: string;
  supplierInvoiceDate: string;
  dueDate: string;
  purchaseOrderId: string;
  poNumber: string;
  grnIds: string[];
  grnNumbers: string[];
  supplierId: string;
  supplierName: string;
  supplierGstin?: string;
  supplyType: TaxSupplyType;
  items: PurchaseBillItem[];
  taxableValue: number;
  additionalCharges: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  paidAmount: number;
  debitedAmount: number;
  outstandingAmount: number;
  status: PurchaseBillStatus;
  notes?: string;
  attachments: string[];
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePurchaseBillPayload {
  purchaseOrderId: string;
  grnIds: string[];
  supplierInvoiceNumber: string;
  supplierInvoiceDate: string;
  dueDate: string;
  additionalCharges?: number;
  notes?: string;
  idempotencyKey?: string;
}

export interface PaymentRecord {
  id: string;
  tenantId: string;
  paymentReference: string;
  direction: 'inbound_customer' | 'outbound_supplier';
  documentId: string;
  documentNumber: string;
  partyId: string;
  partyName: string;
  paymentDate: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentAccountId?: string;
  paymentAccountName?: string;
  notes?: string;
  idempotencyKey?: string;
  recordedByName: string;
  createdAt: string;
}

export interface RecordPaymentPayload {
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  paymentAccountId?: string;
  paymentReference?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface NoteLineItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  taxAmount: number;
  lineTotal: number;
}

export interface CreditNote {
  id: string;
  tenantId: string;
  creditNoteNumber: string;
  customerId: string;
  customerName: string;
  invoiceId?: string;
  invoiceNumber?: string;
  salesReturnId?: string;
  returnNumber?: string;
  reason: string;
  items: NoteLineItem[];
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff?: number;
  grandTotal: number;
  appliedAmount?: number;
  unappliedAmount?: number;
  status: 'draft' | 'issued' | 'applied';
  issueDate: string;
  notes?: string;
  createdByName: string;
  createdAt: string;
}

export interface DebitNote {
  id: string;
  tenantId: string;
  debitNoteNumber: string;
  supplierId: string;
  supplierName: string;
  purchaseBillId?: string;
  billNumber?: string;
  purchaseReturnId?: string;
  returnNumber?: string;
  reason: string;
  items: NoteLineItem[];
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff?: number;
  grandTotal: number;
  appliedAmount?: number;
  unappliedAmount?: number;
  status: 'draft' | 'issued' | 'applied';
  issueDate: string;
  notes?: string;
  createdByName: string;
  createdAt: string;
}
