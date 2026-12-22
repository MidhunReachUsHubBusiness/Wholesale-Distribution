import { z } from 'zod';

export const scheduledReportSchema = z.object({
  name: z.string().trim().min(3, 'Schedule name is required.'),
  dataset: z.enum([
    'sales_orders',
    'sales_invoices',
    'purchase_orders',
    'inventory_stock',
    'deliveries',
    'general_ledger',
  ]),
  format: z.enum(['csv', 'json']),
  frequency: z.enum(['daily', 'weekly', 'monthly']),
  recipientsText: z.string().trim().min(3, 'Enter at least one recipient email.'),
});

export type ScheduledReportFormValues = z.infer<typeof scheduledReportSchema>;
