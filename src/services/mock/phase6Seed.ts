import type {
  ExportAuditRecord,
  ScheduledReportDefinition,
} from '@/features/analytics/types/analytics';
import type { User } from '@/types/auth';
import type {
  PlatformAuditLogEntry,
  PlatformIntegrationItem,
  SubscriptionPlanOverview,
  TenantSubscriptionRecord,
} from '@/types/superAdmin';
import type { Tenant } from '@/types/tenant';

export interface Phase6DatabaseSlice {
  scheduledReports: ScheduledReportDefinition[];
  exportAudits: ExportAuditRecord[];
  tenantSubscriptions: TenantSubscriptionRecord[];
  platformIntegrations: PlatformIntegrationItem[];
  platformAuditLogs: PlatformAuditLogEntry[];
}

export interface Phase6SeedDbInput extends Phase6DatabaseSlice {
  tenants: Tenant[];
  users: User[];
  subscriptionPlans: SubscriptionPlanOverview[];
}

export function createEmptyPhase6Slice(): Phase6DatabaseSlice {
  return {
    scheduledReports: [],
    exportAudits: [],
    tenantSubscriptions: [],
    platformIntegrations: [],
    platformAuditLogs: [],
  };
}

export function initializePhase6ForTenant(
  db: Phase6SeedDbInput,
  tenant: Tenant,
  nowIso: string,
): void {
  const plan =
    db.subscriptionPlans.find((p) => p.name === tenant.planName) ?? db.subscriptionPlans[0];

  if (!db.tenantSubscriptions.some((s) => s.tenantId === tenant.id)) {
    db.tenantSubscriptions.push({
      id: `sub-${tenant.id}`,
      tenantId: tenant.id,
      tenantName: tenant.name,
      planId: plan?.id ?? 'plan-starter',
      planName: tenant.planName,
      billingStatus: tenant.status === 'suspended' ? 'suspended' : 'active_mock',
      billingCycle: 'monthly',
      seatLimit: plan?.maxEmployeesLimit ?? 10,
      branchLimit: plan?.maxBranchesLimit ?? 1,
      currentSeats: tenant.employeeCount,
      currentBranches: tenant.branchCount,
      renewalDate: '2027-01-22',
      enabledFeatures: plan?.enabledFeatures ?? ['fulfilment', 'double_entry_accounting'],
      isMockBilling: true,
      updatedAt: nowIso,
    });
  }

  if (!db.scheduledReports.some((r) => r.tenantId === tenant.id)) {
    db.scheduledReports.push({
      id: `sch-${tenant.id}-1`,
      tenantId: tenant.id,
      scheduleNumber: 'SCH-2026-0101',
      name: 'Weekly Sales Invoices Register',
      dataset: 'sales_invoices',
      columns: ['invoiceNumber', 'customerName', 'invoiceDate', 'dueDate', 'grandTotal', 'outstandingAmount', 'status'],
      format: 'csv',
      frequency: 'weekly',
      timezone: tenant.preferences.timezone || 'Asia/Kolkata',
      recipients: [tenant.email],
      enabled: true,
      isMockSchedule: true,
      createdByName: tenant.contactPerson,
      createdAt: nowIso,
    });
  }
}

export function seedInitialPhase6State(db: Phase6SeedDbInput): void {
  const nowIso = '2026-12-22T09:00:00.000Z';

  db.platformIntegrations.push(
    {
      key: 'whatsapp_mock',
      name: 'WhatsApp Business Cloud API',
      category: 'messaging',
      status: 'mock_active',
      isMockIntegration: true,
      enabledTenantsCount: db.tenants.filter((t) => t.status === 'active').length,
      description: 'Mock boundary for order dispatch, delivery confirmation, and overdue reminders.',
      lastCheckedAt: nowIso,
    },
    {
      key: 'smtp_email_mock',
      name: 'Transactional SMTP Mailer',
      category: 'messaging',
      status: 'mock_active',
      isMockIntegration: true,
      enabledTenantsCount: db.tenants.filter((t) => t.status === 'active').length,
      description: 'Mock boundary for billing statements, invitations, and scheduled report emails.',
      lastCheckedAt: nowIso,
    },
    {
      key: 'sms_gateway_mock',
      name: 'DLT SMS Gateway Boundary',
      category: 'messaging',
      status: 'mock_active',
      isMockIntegration: true,
      enabledTenantsCount: db.tenants.filter((t) => t.status === 'active').length,
      description: 'Mock boundary for delivery OTP & dispatch alerts.',
      lastCheckedAt: nowIso,
    },
    {
      key: 'saas_billing_gateway',
      name: 'SaaS Billing Gateway (Stripe / Razorpay)',
      category: 'billing',
      status: 'not_connected',
      isMockIntegration: true,
      enabledTenantsCount: 0,
      description: 'Payment gateway webhook and automated subscription invoicing not connected yet.',
      lastCheckedAt: nowIso,
    },
    {
      key: 'django_webhook_bus',
      name: 'Django REST Outbox / Celery Worker',
      category: 'erp_sync',
      status: 'not_connected',
      isMockIntegration: true,
      enabledTenantsCount: 0,
      description: 'Backend API server and asynchronous task queue pending deployment.',
      lastCheckedAt: nowIso,
    },
  );

  for (const tenant of db.tenants) {
    initializePhase6ForTenant(db, tenant, nowIso);
  }

  const admin = db.users.find((u) => u.isPlatformAdmin);
  db.platformAuditLogs.push(
    {
      id: 'pal-seed-1',
      eventType: 'platform.initialized',
      actorUserId: admin?.id ?? 'user-admin-1',
      actorEmail: admin?.email ?? 'admin@vantix.io',
      actorName: admin?.fullName ?? 'Platform Owner',
      summary: `Platform initialized with ${db.tenants.length} registered tenant workspaces across 3 subscription plans.`,
      status: 'success',
      occurredAt: '2026-12-01T09:00:00.000Z',
    },
  );
}
