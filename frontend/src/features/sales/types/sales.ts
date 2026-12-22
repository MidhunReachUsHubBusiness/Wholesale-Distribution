import type { GstPricingMode, TaxSupplyType } from '@/utils/gst';
import type { PriceLevel } from '@/features/customers/types/customer';
import type { BusinessAddress } from '@/types/tenant';

export type SalesQuotationStatus =
  | 'draft'
  | 'sent'
  | 'viewed'
  | 'accepted'
  | 'rejected'
  | 'expired'
  | 'converted';

export interface SalesLineItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  hsnCode?: string;
  variantId?: string | null;
  variantName?: string;
  unitName: string;
  quantity: number;
  unitPrice: number;
  minSellingPrice: number;
  discountPercent: number;
  discountAmount: number;
  gstRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  priceOverridden?: boolean;
}

export interface SalesQuotation {
  id: string;
  tenantId: string;
  quotationNumber: string;
  customerId: string;
  customerName: string;
  customerGstin?: string;
  customerGroupName?: string;
  pricingLevel: PriceLevel;
  quotationDate: string;
  expiryDate: string;
  billingAddress: BusinessAddress;
  shippingAddress: BusinessAddress;
  warehouseId: string;
  warehouseName: string;
  supplyType: TaxSupplyType;
  pricingMode: GstPricingMode;
  items: SalesLineItem[];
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
  status: SalesQuotationStatus;
  convertedOrderId?: string;
  convertedOrderNumber?: string;
  notes?: string;
  termsAndConditions?: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSalesQuotationPayload {
  customerId: string;
  warehouseId: string;
  quotationDate: string;
  expiryDate: string;
  billingAddress?: BusinessAddress;
  shippingAddress?: BusinessAddress;
  pricingMode?: GstPricingMode;
  orderDiscount?: number;
  additionalCharges?: number;
  notes?: string;
  termsAndConditions?: string;
  items: Array<{
    productId: string;
    variantId?: string | null;
    quantity: number;
    unitPrice: number;
    discountPercent: number;
    gstRate: number;
    hsnCode?: string;
  }>;
}

export type SalesOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'confirmed'
  | 'picking'
  | 'packing'
  | 'ready_for_dispatch'
  | 'partially_dispatched'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export type SalesPaymentStatus = 'unpaid' | 'partially_paid' | 'paid';

export type SalesFulfilmentStatus =
  | 'unfulfilled'
  | 'reserved'
  | 'picking'
  | 'packed'
  | 'partially_dispatched'
  | 'dispatched'
  | 'delivered';

export interface SalesOrderItem extends SalesLineItem {
  reservedQuantity: number;
  pickedQuantity: number;
  packedQuantity: number;
  dispatchedQuantity: number;
  invoicedQuantity: number;
  availableAtWarehouseSnapshot?: number;
  shortageQuantity?: number;
}

export type OrderTimelineEventType =
  | 'created'
  | 'confirmed'
  | 'stock_reserved'
  | 'picking_started'
  | 'packed'
  | 'invoiced'
  | 'dispatched'
  | 'delivered'
  | 'cancelled'
  | 'reservation_released';

export interface SalesOrderTimelineEvent {
  id: string;
  type: OrderTimelineEventType;
  label: string;
  actorName: string;
  details: string;
  timestamp: string;
}

export interface SalesOrder {
  id: string;
  tenantId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerContact: string;
  customerEmail: string;
  customerPhone: string;
  customerGstin?: string;
  customerGroupName?: string;
  pricingLevel: PriceLevel;
  customerCreditLimit: number;
  customerOutstandingAtOrder: number;
  billingAddress: BusinessAddress;
  shippingAddress: BusinessAddress;
  warehouseId: string;
  warehouseName: string;
  orderDate: string;
  expectedDeliveryDate?: string;
  salesExecutiveId?: string;
  salesExecutiveName: string;
  customerReference?: string;
  paymentTerms: string;
  supplyType: TaxSupplyType;
  pricingMode: GstPricingMode;
  items: SalesOrderItem[];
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
  totalQuantity: number;
  reservedQuantity: number;
  pickedQuantity: number;
  packedQuantity: number;
  dispatchedQuantity: number;
  invoicedQuantity: number;
  status: SalesOrderStatus;
  paymentStatus: SalesPaymentStatus;
  fulfilmentStatus: SalesFulfilmentStatus;
  creditLimitWarning?: string;
  creditOverrideApproved?: boolean;
  creditOverrideByName?: string;
  stockReserved: boolean;
  shortageCount: number;
  quotationId?: string;
  quotationNumber?: string;
  isReplacementOrder?: boolean;
  sourceReturnId?: string;
  notes?: string;
  timeline: SalesOrderTimelineEvent[];
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSalesOrderPayload {
  customerId: string;
  warehouseId: string;
  orderDate: string;
  expectedDeliveryDate?: string;
  salesExecutiveId?: string;
  customerReference?: string;
  paymentTerms: string;
  billingAddress?: BusinessAddress;
  shippingAddress?: BusinessAddress;
  pricingMode?: GstPricingMode;
  orderDiscount?: number;
  additionalCharges?: number;
  quotationId?: string;
  confirmImmediately?: boolean;
  approveCreditOverride?: boolean;
  notes?: string;
  idempotencyKey?: string;
  items: Array<{
    productId: string;
    variantId?: string | null;
    quantity: number;
    unitPrice: number;
    discountPercent: number;
    gstRate: number;
    hsnCode?: string;
  }>;
}

export interface SalesDashboardMetrics {
  totalOrders: number;
  pendingOrders: number;
  confirmedOrders: number;
  awaitingFulfilment: number;
  completedOrders: number;
  totalSalesValue: number;
  outstandingSalesValue: number;
  statusDistribution: Array<{ status: string; label: string; count: number; value: number }>;
  salesByCustomer: Array<{ customerId: string; customerName: string; orderCount: number; totalValue: number }>;
  topSellingProducts: Array<{ productId: string; productName: string; sku: string; totalQuantity: number; totalRevenue: number }>;
  salesByCategory: Array<{ categoryName: string; value: number }>;
  monthlySales: Array<{ month: string; value: number }>;
}
