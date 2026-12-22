import { z } from 'zod';
import { phoneSchema } from '@/utils/validators';

export const warehouseFormSchema = z.object({
  name: z.string().trim().min(2, 'Warehouse name is required'),
  code: z.string().trim().min(2, 'Warehouse code is required').max(20),
  type: z.enum(['Main', 'Regional', 'Distribution Centre', 'Retail Store', 'Other']),
  description: z.string().trim().optional(),
  status: z.enum(['active', 'inactive']),
  contactPerson: z.string().trim().min(2, 'Contact person is required'),
  phone: phoneSchema,
  email: z.string().trim().email('Enter a valid email address'),
  addressLine1: z.string().trim().min(3, 'Address line 1 is required'),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required'),
  district: z.string().trim().optional(),
  state: z.string().trim().min(2, 'State is required'),
  postalCode: z.string().trim().min(4, 'Postal code is required'),
  country: z.string().trim().min(2, 'Country is required'),
  managerEmployeeId: z.string().nullable().optional(),
  isDefault: z.boolean(),
  storageCapacity: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export const storageLocationSchema = z
  .object({
    warehouseId: z.string().min(1, 'Select a warehouse'),
    level: z.enum(['zone', 'rack', 'shelf', 'bin']),
    parentId: z.string().nullable().optional(),
    name: z.string().trim().min(2, 'Location name is required'),
    code: z.string().trim().min(2, 'Location code is required').max(20),
    capacityNotes: z.string().trim().optional(),
    status: z.enum(['active', 'inactive']),
  })
  .refine((d) => d.level === 'zone' || Boolean(d.parentId), {
    path: ['parentId'],
    message: 'Select a parent location for this level',
  });

export type WarehouseFormValues = z.infer<typeof warehouseFormSchema>;
export type StorageLocationFormValues = z.infer<typeof storageLocationSchema>;
