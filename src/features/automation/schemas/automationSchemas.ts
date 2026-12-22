import { z } from 'zod';

export const automationRuleSchema = z.object({
  name: z.string().trim().min(3, 'Rule name is required.'),
  description: z.string().trim().min(5, 'Describe when this rule executes.'),
  triggerMode: z.enum(['event', 'scheduled']),
  triggerType: z.enum([
    'order.confirmed',
    'grn.completed',
    'order.dispatched',
    'inventory.low_stock',
    'delivery.completed',
    'delivery.failed',
    'schedule.invoice_overdue',
    'schedule.customer_inactive',
    'schedule.supplier_delivery_delayed',
    'schedule.low_inventory_scan',
  ]),
  enabled: z.boolean(),
  daysThreshold: z.coerce.number().min(0).max(365).optional(),
  minOrderValue: z.coerce.number().min(0).optional(),
  actionType: z.enum([
    'notify_employee_role',
    'notify_customer',
    'notify_supplier',
    'create_purchase_requisition',
    'create_customer_followup',
    'update_order_delivery_status',
  ]),
  targetRoleName: z.string().optional(),
  channel: z.enum(['in_app', 'email', 'sms', 'whatsapp']).optional(),
  templateCode: z.string().optional(),
  maxRetries: z.coerce.number().min(0).max(10),
  scheduleFrequency: z.enum(['hourly', 'daily', 'weekly']).optional(),
});

export type AutomationRuleFormValues = z.infer<typeof automationRuleSchema>;
