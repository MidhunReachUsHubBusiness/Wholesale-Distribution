import { z } from 'zod';
import { gstinRegex, panRegex, phoneSchema } from '@/utils/validators';

export const supplierFormSchema = z.object({
  name: z.string().trim().min(2, 'Supplier business name is required'),
  code: z.string().trim().min(2, 'Supplier code is required').max(20, 'Max 20 characters'),
  contactPerson: z.string().trim().min(2, 'Contact person is required'),
  phone: phoneSchema,
  alternatePhone: z.string().trim().optional(),
  email: z.string().trim().email('Enter a valid email address'),
  website: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => !v || /^https?:\/\/.+/.test(v),
      'Website must begin with http:// or https://',
    ),
  addressLine1: z.string().trim().min(3, 'Address line 1 is required'),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required'),
  district: z.string().trim().optional(),
  state: z.string().trim().min(2, 'State is required'),
  postalCode: z.string().trim().min(4, 'Postal code is required'),
  country: z.string().trim().min(2, 'Country is required'),
  gstin: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => !v || gstinRegex.test(v.toUpperCase()),
      'Invalid 15-character GSTIN format (e.g. 27AABCS4412M1Z8)',
    ),
  pan: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => !v || panRegex.test(v.toUpperCase()),
      'Invalid 10-character PAN format (e.g. AABCS4412M)',
    ),
  registrationNumber: z.string().trim().optional(),
  taxRegistrationType: z.enum([
    'Regular GST',
    'Composition Scheme',
    'Unregistered',
    'VAT / International',
  ]),
  paymentTerms: z.enum(['Immediate', '7 days', '15 days', '30 days', '45 days', '60 days', 'Custom']),
  customPaymentDays: z.coerce.number().min(0).optional(),
  creditLimit: z.coerce.number().min(0, 'Must be >= 0'),
  openingBalance: z.coerce.number().min(0, 'Must be >= 0'),
  bankName: z.string().trim().optional(),
  accountNumber: z.string().trim().optional(),
  ifscCode: z.string().trim().optional(),
  category: z.string().trim().min(2, 'Supplier category is required'),
  notes: z.string().trim().optional(),
  status: z.enum(['active', 'inactive']),
});

export const associateProductSchema = z.object({
  productId: z.string().min(1, 'Select a product'),
  supplierProductCode: z.string().trim().min(2, 'Supplier product code is required'),
  purchasePrice: z.coerce.number().positive('Purchase price must be greater than 0'),
  minOrderQuantity: z.coerce.number().int().min(1, 'MOQ must be at least 1'),
  leadTimeDays: z.coerce.number().int().min(0, 'Lead time must be >= 0'),
  isPreferred: z.boolean(),
});

export type SupplierFormValues = z.infer<typeof supplierFormSchema>;
export type AssociateProductFormValues = z.infer<typeof associateProductSchema>;
