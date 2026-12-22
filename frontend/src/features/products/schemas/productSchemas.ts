import { z } from 'zod';

export const categorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters'),
  parentId: z.string().nullable().optional(),
  description: z.string().trim().min(4, 'Provide a brief description'),
  imageUrl: z.string().optional(),
  status: z.enum(['active', 'inactive']),
});

export const brandSchema = z.object({
  name: z.string().trim().min(2, 'Brand name must be at least 2 characters'),
  description: z.string().trim().min(4, 'Provide a brief description'),
  logoUrl: z.string().optional(),
  status: z.enum(['active', 'inactive']),
});

export const unitSchema = z.object({
  name: z.string().trim().min(1, 'Unit name is required'),
  shortName: z.string().trim().min(1, 'Abbreviation is required').max(10, 'Max 10 characters'),
  baseUnitId: z.string().nullable().optional(),
  conversionFactor: z.coerce
    .number()
    .positive('Conversion factor must be greater than 0'),
  isActive: z.boolean(),
});

export const productVariantSchema = z.object({
  id: z.string(),
  sku: z.string().trim().min(2, 'Variant SKU is required'),
  barcode: z.string().trim().optional(),
  name: z.string().trim().min(1, 'Variant name is required'),
  attributes: z.record(z.string()),
  purchasePrice: z.coerce.number().min(0, 'Must be >= 0'),
  sellingPrice: z.coerce.number().min(0, 'Must be >= 0'),
  stockTrackingRef: z.string().trim().min(1, 'Tracking reference required'),
  status: z.enum(['active', 'inactive']),
});

export const productFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Product name is required'),
    sku: z.string().trim().min(2, 'SKU is required'),
    barcode: z.string().trim().optional(),
    description: z.string().trim().min(5, 'Provide a product description'),
    imageUrl: z.string().optional(),
    productType: z.enum(['standard', 'variant', 'service']),
    status: z.enum(['active', 'inactive', 'archived']),
    categoryId: z.string().min(1, 'Select a category'),
    subcategoryId: z.string().nullable().optional(),
    brandId: z.string().nullable().optional(),
    tagsInput: z.string().optional(),
    primaryUnitId: z.string().min(1, 'Select a primary unit'),
    purchasePrice: z.coerce.number().min(0, 'Must be >= 0'),
    wholesalePrice: z.coerce.number().min(0, 'Must be >= 0'),
    retailPrice: z.coerce.number().min(0, 'Must be >= 0'),
    minSellingPrice: z.coerce.number().min(0, 'Must be >= 0'),
    mrp: z.coerce.number().min(0, 'Must be >= 0'),
    taxType: z.enum(['GST', 'Exempt', 'Nil Rated']),
    gstRate: z.coerce.number().refine((v) => [0, 5, 12, 18, 28].includes(v), 'Select valid GST rate'),
    hasVariants: z.boolean(),
    trackInventory: z.boolean(),
    trackBatchExpiry: z.boolean(),
    minStockLevel: z.coerce.number().min(0, 'Must be >= 0'),
    reorderLevel: z.coerce.number().min(0, 'Must be >= 0'),
    preferredSupplierId: z.string().nullable().optional(),
    openingStock: z.coerce.number().min(0).optional(),
    openingWarehouseId: z.string().optional(),
  })
  .refine((d) => d.minSellingPrice <= d.wholesalePrice || d.wholesalePrice === 0, {
    path: ['minSellingPrice'],
    message: 'Min selling price cannot exceed wholesale price',
  });

export type CategoryFormValues = z.infer<typeof categorySchema>;
export type BrandFormValues = z.infer<typeof brandSchema>;
export type UnitFormValues = z.infer<typeof unitSchema>;
export type ProductFormValues = z.infer<typeof productFormSchema>;
