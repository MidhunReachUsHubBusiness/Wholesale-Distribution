export type ProductType = 'standard' | 'variant' | 'service';
export type ProductStatus = 'active' | 'inactive' | 'archived';
export type TaxType = 'GST' | 'Exempt' | 'Nil Rated';
export type GstRate = 0 | 5 | 12 | 18 | 28;

export interface ProductCategory {
  id: string;
  tenantId: string;
  name: string;
  parentId: string | null;
  parentName?: string;
  description: string;
  imageUrl?: string;
  status: 'active' | 'inactive';
  productCount: number;
  createdAt: string;
}

export interface ProductBrand {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  logoUrl?: string;
  status: 'active' | 'inactive';
  productCount: number;
  createdAt: string;
}

export interface UnitOfMeasurement {
  id: string;
  tenantId: string;
  name: string;
  shortName: string;
  baseUnitId?: string | null;
  baseUnitName?: string;
  conversionFactor: number;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface UnitConversionRule {
  id: string;
  fromUnitId: string;
  fromUnitName: string;
  toUnitId: string;
  toUnitName: string;
  factor: number;
}

export interface ProductVariant {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  attributes: Record<string, string>;
  purchasePrice: number;
  sellingPrice: number;
  stockTrackingRef: string;
  status: 'active' | 'inactive';
}

export interface Product {
  id: string;
  tenantId: string;
  name: string;
  sku: string;
  barcode?: string;
  description: string;
  imageUrl?: string;
  productType: ProductType;
  status: ProductStatus;
  categoryId: string;
  categoryName: string;
  subcategoryId?: string | null;
  subcategoryName?: string;
  brandId?: string | null;
  brandName?: string;
  tags: string[];
  primaryUnitId: string;
  primaryUnitName: string;
  unitConversions: UnitConversionRule[];
  purchasePrice: number;
  wholesalePrice: number;
  retailPrice: number;
  minSellingPrice: number;
  mrp: number;
  taxType: TaxType;
  gstRate: GstRate;
  hasVariants: boolean;
  variants: ProductVariant[];
  trackInventory: boolean;
  trackBatchExpiry: boolean;
  minStockLevel: number;
  reorderLevel: number;
  preferredSupplierId?: string | null;
  preferredSupplierName?: string;
  /** Derived from inventory records across warehouses; never edited as single global truth */
  totalAvailableStock?: number;
  stockAvailability?: 'in_stock' | 'low_stock' | 'out_of_stock' | 'not_tracked';
  createdAt: string;
  updatedAt: string;
}

export interface ProductActivity {
  id: string;
  tenantId: string;
  productId: string;
  action: string;
  actorName: string;
  details: string;
  createdAt: string;
}

export interface ProductListParams {
  search?: string;
  categoryId?: string;
  brandId?: string;
  status?: ProductStatus | 'all';
  stockFilter?: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
  sortBy?: 'name' | 'price_asc' | 'price_desc' | 'recent';
  page?: number;
  pageSize?: number;
}

export interface CreateProductPayload {
  name: string;
  sku: string;
  barcode?: string;
  description: string;
  imageUrl?: string;
  productType: ProductType;
  status: ProductStatus;
  categoryId: string;
  subcategoryId?: string | null;
  brandId?: string | null;
  tags: string[];
  primaryUnitId: string;
  unitConversions: UnitConversionRule[];
  purchasePrice: number;
  wholesalePrice: number;
  retailPrice: number;
  minSellingPrice: number;
  mrp: number;
  taxType: TaxType;
  gstRate: GstRate;
  hasVariants: boolean;
  variants: ProductVariant[];
  trackInventory: boolean;
  trackBatchExpiry: boolean;
  minStockLevel: number;
  reorderLevel: number;
  preferredSupplierId?: string | null;
  openingStock?: number;
  openingWarehouseId?: string;
}

export type UpdateProductPayload = Omit<CreateProductPayload, 'openingStock' | 'openingWarehouseId'>;

export interface CategoryPayload {
  name: string;
  parentId?: string | null;
  description: string;
  imageUrl?: string;
  status: 'active' | 'inactive';
}

export interface BrandPayload {
  name: string;
  description: string;
  logoUrl?: string;
  status: 'active' | 'inactive';
}

export interface UnitPayload {
  name: string;
  shortName: string;
  baseUnitId?: string | null;
  conversionFactor: number;
  isActive: boolean;
}
