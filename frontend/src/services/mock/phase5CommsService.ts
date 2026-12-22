import type {
  CommunicationChannel,
  CommunicationDeliveryStatus,
  CommunicationLog,
} from '@/features/communications/types/communications';
import type { AppNotification } from '@/types/api';
import type { NotificationPreferences } from '@/types/settings';
import type { Phase5DbView } from './phase5Seed';
import { nextDocumentNumber } from './referenceNumbers';

/**
 * Redacts credentials, PAN/GSTIN identifiers, bank accounts, and token strings so sensitive
 * tenant/customer data is never leaked into outbound or internal notification previews.
 */
export function sanitizeNotificationMessage(rawText: string): string {
  return rawText
    .replace(/\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[Z\d][A-Z\d]\b/gi, '[REDACTED-TAX-ID]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[REDACTED-PAN]')
    .replace(/\b(?:\d[\s-]?){11,18}\b/g, (match) =>
      match.replace(/\d/g, '').length >= 0 ? `****${match.replace(/\D/g, '').slice(-4)}` : match,
    )
    .replace(/(bearer\s+[a-z0-9._-]+|sk_[a-z0-9]+|token[=:]\S+)/gi, '[REDACTED-SECRET]')
    .trim();
}

function isTenantNotificationPrefEnabled(
  prefs: NotificationPreferences | undefined,
  channel: CommunicationChannel,
  category?: 'order' | 'payment' | 'employee' | 'system',
): boolean {
  if (!prefs) return true;
  if (channel === 'in_app' && !prefs.inAppNotifications) return false;
  if (channel === 'email' && !prefs.emailNotifications) return false;
  if (category === 'order' && !prefs.orderNotifications) return false;
  if (category === 'payment' && !prefs.paymentNotifications) return false;
  if (category === 'employee' && !prefs.employeeNotifications) return false;
  if (category === 'system' && !prefs.systemNotifications) return false;
  return true;
}

export interface DispatchExternalCommsParams {
  tenantId: string;
  recipientType: 'customer' | 'supplier';
  recipientId: string;
  channel: Exclude<CommunicationChannel, 'in_app'>;
  templateCode: string;
  subject: string;
  messageBody: string;
  preferenceCategory?: 'order' | 'payment' | 'system';
  sourceEventType?: string;
  sourceEntityId?: string;
  sourceDocumentNumber?: string;
  automationExecutionId?: string;
  actorName: string;
  nowIso?: string;
}

/**
 * Simulates WhatsApp, Email, and SMS boundaries strictly as a mock adapter.
 * Respects tenant notification preferences, provider enablement, and recipient consent.
 * Records every attempt (mock_sent, skipped, failed) in tenant-scoped communicationLogs.
 */
export function dispatchExternalMockCommunication(
  db: Phase5DbView,
  params: DispatchExternalCommsParams,
): CommunicationLog {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const recipient =
    params.recipientType === 'customer'
      ? db.customers.find((c) => c.id === params.recipientId && c.tenantId === params.tenantId)
      : db.suppliers.find((s) => s.id === params.recipientId && s.tenantId === params.tenantId);

  if (!recipient) {
    throw new Error(`CROSS_TENANT_RECIPIENT:${params.recipientType}:${params.recipientId}`);
  }

  const provider = db.channelProviders.find(
    (p) => p.tenantId === params.tenantId && p.channel === params.channel,
  );
  const consent = db.recipientConsents.find(
    (c) =>
      c.tenantId === params.tenantId &&
      c.recipientType === params.recipientType &&
      c.recipientId === params.recipientId,
  );
  const tenantSettings = db.settingsByTenant[params.tenantId]?.notifications;

  const recipientContact = params.channel === 'email' ? recipient.email : recipient.phone;

  let deliveryStatus: CommunicationDeliveryStatus = 'mock_sent';
  let failureReason: string | undefined;

  if (!provider || !provider.enabled) {
    deliveryStatus = 'skipped';
    failureReason = `PROVIDER_DISABLED: Mock ${params.channel} channel is disabled for this business.`;
  } else if (!isTenantNotificationPrefEnabled(tenantSettings, params.channel, params.preferenceCategory)) {
    deliveryStatus = 'skipped';
    failureReason = `TENANT_PREF_DISABLED: Business notification settings disabled ${params.channel}/${params.preferenceCategory ?? 'general'} alerts.`;
  } else if (
    consent &&
    ((params.channel === 'email' && !consent.emailOptIn) ||
      (params.channel === 'sms' && !consent.smsOptIn) ||
      (params.channel === 'whatsapp' && !consent.whatsappOptIn))
  ) {
    deliveryStatus = 'skipped';
    failureReason = `RECIPIENT_OPTED_OUT: Recipient opted out of ${params.channel} messages.`;
  } else if (!recipientContact || recipientContact.trim().length < 5) {
    deliveryStatus = 'failed';
    failureReason = `MISSING_CONTACT: Recipient has no valid ${params.channel === 'email' ? 'email address' : 'phone number'}.`;
  }

  const cleanSubject = sanitizeNotificationMessage(params.subject);
  const cleanPreview = sanitizeNotificationMessage(params.messageBody);

  const entry: CommunicationLog = {
    id: `msg-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    tenantId: params.tenantId,
    messageNumber: nextDocumentNumber(db.docSequences, params.tenantId, 'MSG'),
    recipientType: params.recipientType,
    recipientId: recipient.id,
    recipientName: recipient.name,
    recipientContact: recipientContact || 'Not on file',
    channel: params.channel,
    deliveryStatus,
    isMockDelivery: true,
    providerLabel: provider?.displayProviderName ?? `${params.channel.toUpperCase()} (Mock Boundary)`,
    templateCode: params.templateCode,
    subject: cleanSubject,
    bodyPreview:
      deliveryStatus === 'mock_sent'
        ? `[MOCK ${params.channel.toUpperCase()}] ${cleanPreview}`
        : cleanPreview,
    sourceEventType: params.sourceEventType,
    sourceEntityId: params.sourceEntityId,
    sourceDocumentNumber: params.sourceDocumentNumber,
    automationExecutionId: params.automationExecutionId,
    failureReason,
    createdByName: params.actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.communicationLogs.unshift(entry);
  return entry;
}

export interface InternalEmployeeAlertParams {
  tenantId: string;
  targetRoleName?: string;
  title: string;
  description: string;
  category: AppNotification['category'];
  preferenceCategory?: 'order' | 'payment' | 'employee' | 'system';
  actionUrl?: string;
  sourceEventType?: string;
  sourceEntityId?: string;
  sourceDocumentNumber?: string;
  automationExecutionId?: string;
  actorName: string;
  nowIso?: string;
}

/**
 * Routes internal employee notifications into the existing tenant in-app NotificationMenu
 * and logs an auditable communication attempt for active employees matching targetRoleName.
 */
export function pushInternalEmployeeNotification(
  db: Phase5DbView,
  params: InternalEmployeeAlertParams,
): { notification?: AppNotification; logs: CommunicationLog[] } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const prefs = db.settingsByTenant[params.tenantId]?.notifications;
  const provider = db.channelProviders.find(
    (p) => p.tenantId === params.tenantId && p.channel === 'in_app',
  );

  const cleanTitle = sanitizeNotificationMessage(params.title);
  const cleanDescription = sanitizeNotificationMessage(params.description);

  const matchingEmployees = db.employees.filter(
    (e) =>
      e.tenantId === params.tenantId &&
      e.status === 'active' &&
      (!params.targetRoleName ||
        e.roleName.toLowerCase() === params.targetRoleName.toLowerCase() ||
        e.roleName === 'Business Owner'),
  );

  const canSendInApp =
    (!provider || provider.enabled) &&
    isTenantNotificationPrefEnabled(prefs, 'in_app', params.preferenceCategory);

  let notification: AppNotification | undefined;
  if (canSendInApp) {
    notification = {
      id: `notif-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      tenantId: params.tenantId,
      title: cleanTitle,
      description: cleanDescription,
      category: params.category,
      read: false,
      createdAt: nowIso,
      actionUrl: params.actionUrl,
      targetRoleNames: params.targetRoleName ? [params.targetRoleName] : undefined,
      sourceEventType: params.sourceEventType,
      sourceEventId: params.sourceEntityId,
    };
    db.notifications.unshift(notification);
  }

  const targetEmp = matchingEmployees[0];
  const log: CommunicationLog = {
    id: `msg-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    tenantId: params.tenantId,
    messageNumber: nextDocumentNumber(db.docSequences, params.tenantId, 'MSG'),
    recipientType: 'employee',
    recipientId: targetEmp?.id ?? params.targetRoleName ?? 'role-group',
    recipientName: params.targetRoleName
      ? `${params.targetRoleName} (${matchingEmployees.length} active)`
      : targetEmp?.fullName ?? 'Workspace Team',
    recipientContact: 'In-App Workspace Bell',
    channel: 'in_app',
    deliveryStatus: canSendInApp ? 'mock_sent' : 'skipped',
    isMockDelivery: true,
    providerLabel: provider?.displayProviderName ?? 'Workspace Internal Notification Bus (Local Mock)',
    templateCode: 'internal_role_alert',
    subject: cleanTitle,
    bodyPreview: cleanDescription,
    sourceEventType: params.sourceEventType,
    sourceEntityId: params.sourceEntityId,
    sourceDocumentNumber: params.sourceDocumentNumber,
    automationExecutionId: params.automationExecutionId,
    failureReason: canSendInApp
      ? undefined
      : 'TENANT_PREF_DISABLED: In-App or category notification preference disabled.',
    createdByName: params.actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.communicationLogs.unshift(log);

  return { notification, logs: [log] };
}
