import type { PaymentTerms } from '@/features/suppliers/types/supplier';

export type CustomerType =
  | 'Retailer'
  | 'Wholesaler'
  | 'Distributor'
  | 'Dealer'
  | 'Individual'
  | 'Other';

export type PriceLevel = 'Wholesale' | 'Retail' | 'Distributor' | 'Custom';

export interface CustomerGroup {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  defaultPriceLevel: PriceLevel;
  defaultDiscountPercent: number;
  customerCount: number;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface CustomerProductDiscount {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  discountPercent: number;
  customPrice?: number;
}

export interface CustomerAddress {
  addressLine1: string;
  addressLine2?: string;
  city: string;
  district?: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface Customer {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  customerType: CustomerType;
  groupId?: string | null;
  groupName?: string;
  contactPerson: string;
  phone: string;
  alternatePhone?: string;
  email: string;
  billingAddress: CustomerAddress;
  shippingSameAsBilling: boolean;
  shippingAddress: CustomerAddress;
  tax: {
    gstin?: string;
    pan?: string;
    taxRegistrationType: 'Regular GST' | 'Composition Scheme' | 'Unregistered' | 'VAT / International';
  };
  financial: {
    creditLimit: number;
    paymentTerms: PaymentTerms;
    customPaymentDays?: number;
    openingBalance: number;
    outstandingBalance: number;
    preferredPaymentMethod: 'Bank Transfer' | 'UPI' | 'Cheque' | 'Credit Terms' | 'Cash';
  };
  pricing: {
    defaultPriceLevel: PriceLevel;
    discountPercent: number;
    priceRuleNotes?: string;
    productDiscounts: CustomerProductDiscount[];
  };
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface CustomerListParams {
  search?: string;
  groupId?: string;
  customerType?: CustomerType | 'all';
  status?: 'all' | 'active' | 'inactive';
  sortBy?: 'name' | 'balance_desc' | 'credit_desc' | 'recent';
  page?: number;
  pageSize?: number;
}

export interface CustomerPayload {
  name: string;
  code: string;
  customerType: CustomerType;
  groupId?: string | null;
  contactPerson: string;
  phone: string;
  alternatePhone?: string;
  email: string;
  billingAddress: CustomerAddress;
  shippingSameAsBilling: boolean;
  shippingAddress: CustomerAddress;
  gstin?: string;
  pan?: string;
  taxRegistrationType: Customer['tax']['taxRegistrationType'];
  creditLimit: number;
  paymentTerms: PaymentTerms;
  customPaymentDays?: number;
  openingBalance: number;
  preferredPaymentMethod: Customer['financial']['preferredPaymentMethod'];
  defaultPriceLevel: PriceLevel;
  discountPercent: number;
  priceRuleNotes?: string;
  productDiscounts: CustomerProductDiscount[];
  status: 'active' | 'inactive';
}

export interface CustomerGroupPayload {
  name: string;
  description: string;
  defaultPriceLevel: PriceLevel;
  defaultDiscountPercent: number;
  status: 'active' | 'inactive';
}
