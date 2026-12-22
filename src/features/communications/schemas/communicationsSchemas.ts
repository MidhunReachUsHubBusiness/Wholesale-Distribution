import { z } from 'zod';

export const sendCommunicationSchema = z.object({
  recipientType: z.enum(['customer', 'supplier']),
  recipientId: z.string().min(1, 'Select a recipient.'),
  channel: z.enum(['whatsapp', 'email', 'sms']),
  templateCode: z.string().min(1, 'Select a template.'),
  subject: z.string().trim().min(3, 'Subject is required.'),
  messageBody: z.string().trim().min(5, 'Message preview is required.'),
  sourceDocumentNumber: z.string().trim().optional(),
});

export type SendCommunicationFormValues = z.infer<typeof sendCommunicationSchema>;
