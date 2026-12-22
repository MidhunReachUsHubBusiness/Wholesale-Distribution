import { z } from 'zod';

export const deliveryProofSchema = z.object({
  mode: z.enum(['full', 'partial']),
  recipientName: z.string().trim().min(2, 'Recipient name is required.'),
  recipientPhoneMasked: z.string().trim().optional(),
  confirmationTime: z.string().min(10, 'Confirmation timestamp is required.'),
  proofType: z.enum(['signed_challan', 'photo_mock', 'otp_mock', 'signature_mock']),
  checkpointLocation: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  attachmentFileName: z.string().trim().optional(),
});

export const createRouteSchema = z.object({
  routeName: z.string().trim().min(3, 'Route name is required.'),
  routeDate: z.string().min(8, 'Route date is required.'),
  warehouseId: z.string().min(1, 'Origin warehouse is required.'),
  driverEmployeeId: z.string().optional(),
  vehicleNumber: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export type DeliveryProofFormValues = z.infer<typeof deliveryProofSchema>;
export type CreateRouteFormValues = z.infer<typeof createRouteSchema>;
