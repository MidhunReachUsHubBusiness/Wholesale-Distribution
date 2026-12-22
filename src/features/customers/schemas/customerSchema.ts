import { z } from 'zod';
import { gstinRegex, panRegex, phoneSchema } from '@/utils/validators';

const addressSchema = z.object({
  addressLine1: z.string().trim().min(3, 'Address line 1 is required'),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required'),
  district: z.string().trim().optional(),
  state: z.string().trim().min(2, 'State is required'),
  postalCode: z.string().trim().min(4, 'Postal code is required'),
  country: z.string().trim().min(2, 'Country is required'),
});

export const customerGroupSchema = z.object({
  name: z.string().trim().min(2, 'Group name is required'),
  description: z.string().trim().min(4, 'Provide a brief description'),
  defaultPriceLevel: z.enum(['Wholesale', 'Retail', 'Distributor', 'Custom']),
  defaultDiscountPercent: z.coerce.number().min(0).max(90, 'Discount must be 0–90%'),
  status: z.enum(['active', 'inactive']),
});

export const customerFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Customer name is required'),
    code: z.string().trim().min(2, 'Customer code is required').max(20),
    customerType: z.enum([
      'Retailer',
      'Wholesaler',
      'Distributor',
      'Dealer',
      'Individual',
      'Other',
    ]),
    groupId: z.string().nullable().optional(),
    contactPerson: z.string().trim().min(2, 'Contact person is required'),
    phone: phoneSchema,
    alternatePhone: z.string().trim().optional(),
    email: z.string().trim().email('Enter a valid email address'),
    billingAddress: addressSchema,
    shippingSameAsBilling: z.boolean(),
    shippingAddress: addressSchema.optional(),
    gstin: z
      .string()
      .trim()
      .optional()
      .refine(
        (v) => !v || gstinRegex.test(v.toUpperCase()),
        'Invalid 15-character GSTIN format',
      ),
    pan: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || panRegex.test(v.toUpperCase()), 'Invalid 10-character PAN format'),
    taxRegistrationType: z.enum([
      'Regular GST',
      'Composition Scheme',
      'Unregistered',
      'VAT / International',
    ]),
    creditLimit: z.coerce.number().min(0, 'Must be >= 0'),
    paymentTerms: z.enum(['Immediate', '7 days', '15 days', '30 days', '45 days', '60 days', 'Custom']),
    customPaymentDays: z.coerce.number().min(0).optional(),
    openingBalance: z.coerce.number().min(0, 'Must be >= 0'),
    preferredPaymentMethod: z.enum([
      'Bank Transfer',
      'UPI',
      'Cheque',
      'Credit Terms',
      'Cash',
    ]),
    defaultPriceLevel: z.enum(['Wholesale', 'Retail', 'Distributor', 'Custom']),
    discountPercent: z.coerce.number().min(0).max(90),
    priceRuleNotes: z.string().trim().optional(),
    status: z.enum(['active', 'inactive']),
  })
  .superRefine((data, ctx) => {
    if (!data.shippingSameAsBilling) {
      const result = addressSchema.safeParse(data.shippingAddress);
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['shippingAddress', ...issue.path],
          });
        }
      }
    }
  });

export type CustomerGroupFormValues = z.infer<typeof customerGroupSchema>;
export type CustomerFormValues = z.infer<typeof customerFormSchema>;
