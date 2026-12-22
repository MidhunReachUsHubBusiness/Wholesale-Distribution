export type PaymentTerms =
  | 'Immediate'
  | '7 days'
  | '15 days'
  | '30 days'
  | '45 days'
  | '60 days'
  | 'Custom';

export interface SupplierAttachment {
  id: string;
  name: string;
  sizeLabel: string;
  uploadedAt: string;
}

export interface Supplier {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  alternatePhone?: string;
  email: string;
  website?: string;
  address: {
    addressLine1: string;
    addressLine2?: string;
    city: string;
    district?: string;
    state: string;
    postalCode: string;
    country: string;
  };
  tax: {
    gstin?: string;
    pan?: string;
    registrationNumber?: string;
    taxRegistrationType: 'Regular GST' | 'Composition Scheme' | 'Unregistered' | 'VAT / International';
  };
  financial: {
    paymentTerms: PaymentTerms;
    customPaymentDays?: number;
    creditLimit: number;
    openingBalance: number;
    outstandingBalance: number;
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
  };
  category: string;
  notes?: string;
  attachments: SupplierAttachment[];
  status: 'active' | 'inactive';
  suppliedProductCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierProductLink {
  id: string;
  tenantId: string;
  supplierId: string;
  supplierName: string;
  productId: string;
  productName: string;
  productSku: string;
  supplierProductCode: string;
  purchasePrice: number;
  minOrderQuantity: number;
  leadTimeDays: number;
  isPreferred: boolean;
  updatedAt: string;
}

export interface SupplierListParams {
  search?: string;
  category?: string;
  status?: 'all' | 'active' | 'inactive';
  sortBy?: 'name' | 'balance_desc' | 'recent';
  page?: number;
  pageSize?: number;
}

export interface SupplierPayload {
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  alternatePhone?: string;
  email: string;
  website?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  district?: string;
  state: string;
  postalCode: string;
  country: string;
  gstin?: string;
  pan?: string;
  registrationNumber?: string;
  taxRegistrationType: Supplier['tax']['taxRegistrationType'];
  paymentTerms: PaymentTerms;
  customPaymentDays?: number;
  creditLimit: number;
  openingBalance: number;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  category: string;
  notes?: string;
  attachments?: SupplierAttachment[];
  status: 'active' | 'inactive';
}

export interface AssociateSupplierProductPayload {
  productId: string;
  supplierProductCode: string;
  purchasePrice: number;
  minOrderQuantity: number;
  leadTimeDays: number;
  isPreferred: boolean;
}
