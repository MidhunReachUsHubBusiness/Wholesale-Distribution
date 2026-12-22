import type {
  CreateScheduledReportPayload,
  CustomReportRunRequest,
  ExportAuditRecord,
  ExportReportPayload,
  ScheduledReportDefinition,
} from '@/features/analytics/types/analytics';
import { hasAnyPermission, hasPermission, type PermissionCode } from '@/lib/permissions';
import type { PlatformIntegrationItem, SubscriptionPlanOverview, TenantSubscriptionRecord } from '@/types/superAdmin';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  buildDemandInventoryForecast,
  buildExecutiveAnalyticsOverview,
  buildOperationsAnalyticsBundle,
  CUSTOM_REPORT_CATALOG,
  evaluateDeterministicInsights,
  runAllowlistedCustomReport,
} from '../phase6AnalyticsEngine';
import { nextDocumentNumber } from '../referenceNumbers';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function handlePhase6MockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // ======================== TENANT INTELLIGENCE & ANALYTICS ========================
  const execMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/executive\/$/);
  if (execMatch && method === 'GET') {
    const tenantId = execMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'analytics.view_executive');
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '2026-12-01';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '2026-12-31';
    return { matched: true, data: buildExecutiveAnalyticsOverview(db, tenantId, dateFrom, dateTo) };
  }

  const opsMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/operations\/$/);
  if (opsMatch && method === 'GET') {
    const tenantId = opsMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'analytics.view_executive');
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '2026-12-01';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '2026-12-31';
    return { matched: true, data: buildOperationsAnalyticsBundle(db, tenantId, dateFrom, dateTo) };
  }

  const forecastMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/forecasting\/$/);
  if (forecastMatch && method === 'GET') {
    const tenantId = forecastMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'analytics.view_forecasting');
    const asOfDate = (params.asOfDate as string | undefined) ?? query.get('asOfDate') ?? '2026-12-22';
    const lookbackDays = Number(params.lookbackDays ?? query.get('lookbackDays') ?? 22);
    const targetCoverDays = Number(params.targetCoverDays ?? query.get('targetCoverDays') ?? 21);
    return {
      matched: true,
      data: buildDemandInventoryForecast(db, tenantId, { asOfDate, lookbackDays, targetCoverDays }),
    };
  }

  const catalogMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/reports\/catalog\/$/);
  if (catalogMatch && method === 'GET') {
    const tenantId = catalogMatch[1]!;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId) as { permissions: PermissionCode[] };
    if (!hasAnyPermission(membership.permissions, ['analytics.build_reports', 'analytics.export_reports'])) {
      throw makeError(config, 403, 'PERMISSION_DENIED', 'Insufficient permission to access report catalog.');
    }
    const visibleDatasets = CUSTOM_REPORT_CATALOG.datasets.filter((d) =>
      hasPermission(membership.permissions, d.requiredPermission as PermissionCode),
    );
    return {
      matched: true,
      data: {
        maxExportRows: CUSTOM_REPORT_CATALOG.maxExportRows,
        datasets: visibleDatasets,
      },
    };
  }

  const runReportMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/reports\/run\/$/);
  if (runReportMatch && method === 'POST') {
    const tenantId = runReportMatch[1]!;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId, 'analytics.build_reports') as {
      permissions: PermissionCode[];
    };
    const body = parseBody<CustomReportRunRequest>(config.data);
    const dsSpec = CUSTOM_REPORT_CATALOG.datasets.find((d) => d.id === body.dataset);
    if (dsSpec && !hasPermission(membership.permissions, dsSpec.requiredPermission as PermissionCode)) {
      throw makeError(
        config,
        403,
        'DATASET_PERMISSION_DENIED',
        `Requires permission "${dsSpec.requiredPermission}" to query ${dsSpec.label}.`,
      );
    }

    const res = runAllowlistedCustomReport(db, tenantId, body);
    if (!res.ok) throw makeError(config, res.status, res.code, res.message);
    return { matched: true, data: res.response };
  }

  const exportReportMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/reports\/export\/$/);
  if (exportReportMatch && method === 'POST') {
    const tenantId = exportReportMatch[1]!;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId, 'analytics.export_reports') as {
      permissions: PermissionCode[];
    };
    const body = parseBody<ExportReportPayload>(config.data);
    const dsSpec = CUSTOM_REPORT_CATALOG.datasets.find((d) => d.id === body.dataset);
    if (dsSpec && !hasPermission(membership.permissions, dsSpec.requiredPermission as PermissionCode)) {
      throw makeError(
        config,
        403,
        'DATASET_PERMISSION_DENIED',
        `Requires permission "${dsSpec.requiredPermission}" to export ${dsSpec.label}.`,
      );
    }

    const res = runAllowlistedCustomReport(db, tenantId, body);
    if (!res.ok) throw makeError(config, res.status, res.code, res.message);

    const headers = res.response.columns.map((c) => c.label);
    const rows = res.response.rows.map((r) => res.response.columns.map((c) => r[c.key] ?? ''));
    const format = body.format === 'json' ? 'json' : 'csv';
    const contentText =
      format === 'json'
        ? JSON.stringify(res.response.rows, null, 2)
        : [headers.map(escapeCsvCell).join(','), ...rows.map((row) => row.map(escapeCsvCell).join(','))].join('\r\n');

    const audit: ExportAuditRecord = {
      id: `exa-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      tenantId,
      exportNumber: nextDocumentNumber(db.docSequences, tenantId, 'EXA'),
      requestedByUserId: user.id,
      requestedByName: user.fullName,
      dataset: res.response.dataset,
      format,
      filtersSummary: `Date: ${body.dateFrom || 'All'}..${body.dateTo || 'All'} • Status: ${body.status || 'all'}`,
      selectedColumns: res.response.columns.map((c) => c.key),
      timezone: res.response.timezone,
      rowCount: rows.length,
      status: 'completed_mock',
      isMockExport: true,
      createdAt: new Date().toISOString(),
    };
    db.exportAudits.unshift(audit);

    return {
      matched: true,
      data: {
        audit,
        filename: `${res.response.dataset}-${new Date().toISOString().slice(0, 10)}.${format}`,
        mimeType: format === 'json' ? 'application/json;charset=utf-8;' : 'text/csv;charset=utf-8;',
        contentText,
        headers,
        rows,
      },
    };
  }

  const exportHistoryMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/exports\/$/);
  if (exportHistoryMatch && method === 'GET') {
    const tenantId = exportHistoryMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'analytics.export_reports');
    return {
      matched: true,
      data: db.exportAudits
        .filter((e) => e.tenantId === tenantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const schedReportsMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/scheduled-reports\/$/);
  if (schedReportsMatch) {
    const tenantId = schedReportsMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'analytics.export_reports');
      return {
        matched: true,
        data: db.scheduledReports.filter((s) => s.tenantId === tenantId),
      };
    }
    if (method === 'POST') {
      const membership = requireTenantMembership(config, user, tenantId, 'analytics.export_reports') as {
        permissions: PermissionCode[];
      };
      const body = parseBody<CreateScheduledReportPayload>(config.data);
      const dsSpec = CUSTOM_REPORT_CATALOG.datasets.find((d) => d.id === body.dataset);
      if (!dsSpec) throw makeError(config, 400, 'INVALID_REPORT_DATASET', 'Invalid dataset selected.');
      if (!hasPermission(membership.permissions, dsSpec.requiredPermission as PermissionCode)) {
        throw makeError(config, 403, 'DATASET_PERMISSION_DENIED', `Missing permission ${dsSpec.requiredPermission}.`);
      }
      const allowedKeys = new Set(dsSpec.fields.map((f) => f.key));
      const badCol = (body.columns ?? []).find((c) => !allowedKeys.has(c));
      if (badCol) throw makeError(config, 400, 'INVALID_REPORT_FIELD', `Invalid column "${badCol}".`);

      const tenant = db.tenants.find((t) => t.id === tenantId);
      const nowIso = new Date().toISOString();
      const created: ScheduledReportDefinition = {
        id: `sch-${tenantId}-${Date.now()}`,
        tenantId,
        scheduleNumber: nextDocumentNumber(db.docSequences, tenantId, 'SCH'),
        name: body.name.trim(),
        dataset: body.dataset,
        columns: body.columns.length > 0 ? body.columns : dsSpec.defaultColumns,
        format: body.format === 'json' ? 'json' : 'csv',
        frequency: body.frequency,
        timezone: tenant?.preferences.timezone ?? 'Asia/Kolkata',
        recipients: body.recipients,
        enabled: true,
        isMockSchedule: true,
        createdByName: user.fullName,
        createdAt: nowIso,
      };
      db.scheduledReports.unshift(created);
      return { matched: true, data: created };
    }
  }

  const schedActionMatch = path.match(
    /^\/tenants\/([^/]+)\/analytics\/scheduled-reports\/([^/]+)\/([^/]+)\/$/,
  );
  if (schedActionMatch && method === 'POST') {
    const [, tenantId, scheduleId, action] = schedActionMatch;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId!, 'analytics.export_reports') as {
      permissions: PermissionCode[];
    };
    const sch = db.scheduledReports.find((s) => s.id === scheduleId && s.tenantId === tenantId);
    if (!sch) throw makeError(config, 404, 'SCHEDULE_NOT_FOUND', 'Scheduled report not found.');

    if (action === 'toggle') {
      sch.enabled = !sch.enabled;
      return { matched: true, data: { schedule: sch } };
    }
    if (action === 'run-now') {
      const dsSpec = CUSTOM_REPORT_CATALOG.datasets.find((d) => d.id === sch.dataset);
      if (dsSpec && !hasPermission(membership.permissions, dsSpec.requiredPermission as PermissionCode)) {
        throw makeError(config, 403, 'DATASET_PERMISSION_DENIED', 'Insufficient permission for scheduled dataset.');
      }
      const res = runAllowlistedCustomReport(db, tenantId!, {
        dataset: sch.dataset,
        columns: sch.columns,
      });
      if (!res.ok) throw makeError(config, res.status, res.code, res.message);
      const nowIso = new Date().toISOString();
      sch.lastRunAt = nowIso;
      const audit: ExportAuditRecord = {
        id: `exa-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        tenantId: tenantId!,
        exportNumber: nextDocumentNumber(db.docSequences, tenantId!, 'EXA'),
        requestedByUserId: user.id,
        requestedByName: `${user.fullName} (Schedule ${sch.scheduleNumber})`,
        dataset: sch.dataset,
        format: sch.format,
        filtersSummary: `Scheduled ${sch.frequency} run (${sch.timezone})`,
        selectedColumns: sch.columns,
        timezone: sch.timezone,
        rowCount: res.response.rows.length,
        status: 'completed_mock',
        isMockExport: true,
        createdAt: nowIso,
      };
      db.exportAudits.unshift(audit);
      return { matched: true, data: { schedule: sch, audit } };
    }
  }

  const insightsMatch = path.match(/^\/tenants\/([^/]+)\/analytics\/insights\/$/);
  if (insightsMatch && method === 'GET') {
    const tenantId = insightsMatch[1]!;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId) as { permissions: PermissionCode[] };
    if (!hasAnyPermission(membership.permissions, ['analytics.view_insights', 'analytics.view_executive'])) {
      throw makeError(config, 403, 'PERMISSION_DENIED', 'Insufficient permission to view business insights.');
    }
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '2026-12-01';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '2026-12-31';
    return { matched: true, data: evaluateDeterministicInsights(db, tenantId, dateFrom, dateTo) };
  }

  // ======================== SUPER ADMIN ADVANCED PLATFORM ROUTES ========================
  if (path.startsWith('/platform/')) {
    const user = requireAuthUser(config);
    if (!user.isPlatformAdmin) {
      throw makeError(config, 403, 'SUPER_ADMIN_REQUIRED', 'Platform administrator privileges are required.');
    }

    if (path === '/platform/plans/' && method === 'GET') {
      return {
        matched: true,
        data: db.subscriptionPlans.map((plan) => ({
          ...plan,
          activeTenantCount: db.tenants.filter((t) => t.planName === plan.name).length,
        })),
      };
    }

    const planDetailMatch = path.match(/^\/platform\/plans\/([^/]+)\/$/);
    if (planDetailMatch && method === 'PATCH') {
      const planId = planDetailMatch[1]!;
      const plan = db.subscriptionPlans.find((p) => p.id === planId);
      if (!plan) throw makeError(config, 404, 'PLAN_NOT_FOUND', 'Subscription plan not found.');
      const body = parseBody<Partial<SubscriptionPlanOverview>>(config.data);
      if (body.monthlyPriceLabel !== undefined) plan.monthlyPriceLabel = body.monthlyPriceLabel;
      if (body.maxEmployeesLimit !== undefined) {
        plan.maxEmployeesLimit = Number(body.maxEmployeesLimit);
        plan.maxEmployees =
          plan.maxEmployeesLimit >= 999 ? 'Unlimited employees' : `Up to ${plan.maxEmployeesLimit} employees`;
      }
      if (body.maxBranchesLimit !== undefined) {
        plan.maxBranchesLimit = Number(body.maxBranchesLimit);
        plan.maxBranches =
          plan.maxBranchesLimit >= 999 ? 'Unlimited branches' : `Up to ${plan.maxBranchesLimit} branches`;
      }
      if (body.enabledFeatures) plan.enabledFeatures = body.enabledFeatures;
      if (body.isActive !== undefined) plan.isActive = Boolean(body.isActive);

      // Propagate limit changes to tenant subscription records referencing this plan
      for (const sub of db.tenantSubscriptions) {
        if (sub.planId === plan.id) {
          sub.seatLimit = plan.maxEmployeesLimit;
          sub.branchLimit = plan.maxBranchesLimit;
          sub.enabledFeatures = [...plan.enabledFeatures];
          sub.updatedAt = new Date().toISOString();
        }
      }

      db.platformAuditLogs.unshift({
        id: `pal-${Date.now()}`,
        eventType: 'plan.updated',
        actorUserId: user.id,
        actorEmail: user.email,
        actorName: user.fullName,
        summary: `Updated SaaS plan "${plan.name}" entitlements & capacity limits.`,
        status: 'success',
        occurredAt: new Date().toISOString(),
      });
      return {
        matched: true,
        data: {
          ...plan,
          activeTenantCount: db.tenants.filter((t) => t.planName === plan.name).length,
        },
      };
    }

    if (path === '/platform/subscriptions/tenants/' && method === 'GET') {
      const list = db.tenantSubscriptions.map((sub) => {
        const tenant = db.tenants.find((t) => t.id === sub.tenantId);
        return {
          ...sub,
          tenantName: tenant?.name ?? sub.tenantName,
          currentSeats: tenant?.employeeCount ?? sub.currentSeats,
          currentBranches: tenant?.branchCount ?? sub.currentBranches,
          billingStatus: tenant?.status === 'suspended' ? 'suspended' : sub.billingStatus,
        };
      });
      return { matched: true, data: list };
    }

    const tenantSubMatch = path.match(/^\/platform\/subscriptions\/tenants\/([^/]+)\/$/);
    if (tenantSubMatch && method === 'PATCH') {
      const tenantId = tenantSubMatch[1]!;
      const tenant = db.tenants.find((t) => t.id === tenantId);
      const sub = db.tenantSubscriptions.find((s) => s.tenantId === tenantId);
      if (!tenant || !sub) {
        throw makeError(config, 404, 'TENANT_SUBSCRIPTION_NOT_FOUND', 'Tenant subscription not found.');
      }
      const body = parseBody<Partial<Pick<TenantSubscriptionRecord, 'planName' | 'billingStatus' | 'billingCycle'>>>(config.data);
      if (body.planName) {
        const targetPlan = db.subscriptionPlans.find((p) => p.name === body.planName);
        if (!targetPlan) throw makeError(config, 404, 'PLAN_NOT_FOUND', 'Selected plan does not exist.');
        tenant.planName = targetPlan.name;
        sub.planId = targetPlan.id;
        sub.planName = targetPlan.name;
        sub.seatLimit = targetPlan.maxEmployeesLimit;
        sub.branchLimit = targetPlan.maxBranchesLimit;
        sub.enabledFeatures = [...targetPlan.enabledFeatures];
      }
      if (body.billingStatus) sub.billingStatus = body.billingStatus;
      if (body.billingCycle) sub.billingCycle = body.billingCycle;
      sub.updatedAt = new Date().toISOString();

      db.platformAuditLogs.unshift({
        id: `pal-${Date.now()}`,
        eventType: 'subscription.updated',
        actorUserId: user.id,
        actorEmail: user.email,
        actorName: user.fullName,
        targetTenantId: tenant.id,
        targetTenantName: tenant.name,
        summary: `Updated "${tenant.name}" plan to ${sub.planName} (${sub.billingStatus}, ${sub.billingCycle}).`,
        status: 'success',
        occurredAt: sub.updatedAt,
      });
      return { matched: true, data: sub };
    }

    // Platform Tenant Usage Monitoring (Strictly aggregate operational counts — NO tenant customer/GL PII)
    if (path === '/platform/usage/' && method === 'GET') {
      const rows = db.tenants.map((t) => {
        const evtDates = db.domainEvents
          .filter((e) => e.tenantId === t.id)
          .map((e) => e.occurredAt)
          .sort();
        return {
          tenantId: t.id,
          tenantName: t.name,
          planName: t.planName,
          status: t.status,
          currency: t.preferences.currency,
          timezone: t.preferences.timezone,
          employeeCount: db.employees.filter((e) => e.tenantId === t.id && e.status === 'active').length,
          branchCount: db.branches.filter((b) => b.tenantId === t.id).length,
          warehouseCount: db.warehouses.filter((w) => w.tenantId === t.id).length,
          skuCount: db.products.filter((p) => p.tenantId === t.id && p.status === 'active').length,
          salesOrderCount: db.salesOrders.filter((o) => o.tenantId === t.id).length,
          purchaseOrderCount: db.purchaseOrders.filter((p) => p.tenantId === t.id).length,
          invoiceCount: db.salesInvoices.filter((i) => i.tenantId === t.id).length,
          deliveryTaskCount: db.deliveryTasks.filter((d) => d.tenantId === t.id).length,
          automationExecutionCount: db.automationExecutions.filter((e) => e.tenantId === t.id).length,
          communicationLogCount: db.communicationLogs.filter((c) => c.tenantId === t.id).length,
          domainEventCount: db.domainEvents.filter((e) => e.tenantId === t.id).length,
          lastActivityAt: evtDates[evtDates.length - 1] ?? t.createdAt,
        };
      });
      return { matched: true, data: rows };
    }

    if (path === '/platform/integrations/' && method === 'GET') {
      return { matched: true, data: db.platformIntegrations };
    }

    const intMatch = path.match(/^\/platform\/integrations\/([^/]+)\/$/);
    if (intMatch && method === 'PATCH') {
      const key = intMatch[1]!;
      const item = db.platformIntegrations.find((i) => i.key === key);
      if (!item) throw makeError(config, 404, 'INTEGRATION_NOT_FOUND', 'Platform integration not found.');
      const body = parseBody<Partial<Pick<PlatformIntegrationItem, 'status'>>>(config.data);
      if (body.status) item.status = body.status;
      item.lastCheckedAt = new Date().toISOString();
      db.platformAuditLogs.unshift({
        id: `pal-${Date.now()}`,
        eventType: 'integration.status_changed',
        actorUserId: user.id,
        actorEmail: user.email,
        actorName: user.fullName,
        summary: `Platform integration "${item.name}" changed to "${item.status}".`,
        status: item.status === 'maintenance' ? 'warning' : 'success',
        occurredAt: item.lastCheckedAt,
      });
      return { matched: true, data: item };
    }

    if (path === '/platform/audit-logs/' && method === 'GET') {
      let logs = [...db.platformAuditLogs];
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (status && status !== 'all') logs = logs.filter((l) => l.status === status);
      if (search) {
        logs = logs.filter(
          (l) =>
            l.eventType.toLowerCase().includes(search) ||
            l.summary.toLowerCase().includes(search) ||
            l.actorEmail.toLowerCase().includes(search) ||
            (l.targetTenantName ?? '').toLowerCase().includes(search),
        );
      }
      return {
        matched: true,
        data: logs.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
      };
    }
  }

  return { matched: false };
}
