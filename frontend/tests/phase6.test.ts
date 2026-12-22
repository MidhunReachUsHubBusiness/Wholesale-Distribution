import assert from 'node:assert/strict';
import test from 'node:test';
import type { AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import { getMockDb, resetMockDb, setMockActiveUserId } from '../src/services/mock/mockDb.ts';
import { mockApiAdapter } from '../src/services/mock/mockAdapter.ts';
import { buildFinancialStatements } from '../src/services/mock/phase4PostingEngine.ts';
import type {
  BusinessInsightItem,
  CustomReportCatalog,
  CustomReportRunResponse,
  DemandInventoryForecastReport,
  ExecutiveAnalyticsOverview,
  ExportAuditRecord,
  OperationsAnalyticsBundle,
  ScheduledReportDefinition,
} from '../src/features/analytics/types/analytics.ts';
import type {
  PlatformAuditLogEntry,
  PlatformIntegrationItem,
  PlatformTenantUsageRow,
  SubscriptionPlanOverview,
  TenantSubscriptionRecord,
} from '../src/types/superAdmin.ts';

function makeReqConfig(
  method: string,
  url: string,
  data?: unknown,
  tenantId = 'tenant-1',
  params?: Record<string, unknown>,
): InternalAxiosRequestConfig {
  return {
    method: method.toLowerCase(),
    url,
    data,
    params,
    headers: {
      'X-Tenant-ID': tenantId,
    } as unknown as AxiosHeaders,
  };
}

test('Phase 6 analytics tenant isolation across executive, operations, forecasting, and exports', async () => {
  resetMockDb();
  const db = getMockDb();

  const t2 = db.tenants.find((t) => t.id === 'tenant-2')!;
  setMockActiveUserId(t2.ownerId);

  for (const path of [
    '/tenants/tenant-1/analytics/executive/',
    '/tenants/tenant-1/analytics/operations/',
    '/tenants/tenant-1/analytics/forecasting/',
    '/tenants/tenant-1/analytics/exports/',
    '/tenants/tenant-1/analytics/scheduled-reports/',
  ]) {
    await assert.rejects(
      () => mockApiAdapter(makeReqConfig('GET', path, undefined, 'tenant-1')),
      (err: { response?: { status?: number } }) => err.response?.status === 403,
    );
  }

  // Tenant-2 Owner can query Tenant-2 analytics and never sees Tenant-1 records
  const t2Exec = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-2/analytics/executive/', undefined, 'tenant-2'),
  )) as ExecutiveAnalyticsOverview;
  assert.equal(t2Exec.currency, t2.preferences.currency);
  assert.equal(t2Exec.timezone, t2.preferences.timezone);

  const t2Ops = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-2/analytics/operations/', undefined, 'tenant-2'),
  )) as OperationsAnalyticsBundle;
  const t1CustomerIds = new Set(db.customers.filter((c) => c.tenantId === 'tenant-1').map((c) => c.id));
  assert.equal(
    t2Ops.customers.customers.some((c) => t1CustomerIds.has(c.customerId)),
    false,
  );
});

test('Phase 6 GL-backed executive revenue excludes drafts/cancelled orders and updates only on invoice issue', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const execBefore = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/executive/', undefined, 'tenant-1', {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    }),
  )) as ExecutiveAnalyticsOverview;

  const glStmts = buildFinancialStatements(db, 'tenant-1', '2026-12-01', '2026-12-31');
  assert.equal(execBefore.kpis.glRecognizedRevenue, glStmts.profitAndLoss.totalRevenue);
  assert.equal(execBefore.kpis.glGrossProfit, glStmts.profitAndLoss.grossProfit);
  assert.equal(execBefore.kpis.glNetProfit, glStmts.profitAndLoss.netProfit);

  // Create a Draft invoice on an existing SO (or fresh confirmed SO) -> draft MUST NOT change GL revenue
  const so = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/sales/orders/', {
      customerId: 'cust-t1-1',
      warehouseId: 'wh-t1-1',
      orderDate: '2026-12-22',
      paymentTerms: '15 days',
      confirmImmediately: true,
      approveCreditOverride: true,
      items: [{ productId: 'prod-t1-1', quantity: 2, unitPrice: 2500, discountPercent: 0, gstRate: 18 }],
    }),
  )) as { id: string; items: Array<{ id: string }> };

  const draftInv = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/billing/invoices/', {
      salesOrderId: so.id,
      invoiceDate: '2026-12-22',
      dueDate: '2027-01-06',
      issueImmediately: false,
      items: [{ salesOrderItemId: so.items[0]!.id, quantity: 2 }],
    }),
  )) as { id: string; status: string };
  assert.equal(draftInv.status, 'draft');

  const execWithDraft = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/executive/', undefined, 'tenant-1', {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    }),
  )) as ExecutiveAnalyticsOverview;
  assert.equal(execWithDraft.kpis.glRecognizedRevenue, execBefore.kpis.glRecognizedRevenue);

  // Issue the invoice -> GL Revenue MUST increase by net 5000.00 (2 * 2500)
  await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/billing/invoices/${draftInv.id}/issue/`, {
      idempotencyKey: 'phase6-issue-test-1',
    }),
  );

  const execAfterIssue = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/executive/', undefined, 'tenant-1', {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    }),
  )) as ExecutiveAnalyticsOverview;
  assert.ok(Number(execAfterIssue.kpis.glRecognizedRevenue) > Number(execBefore.kpis.glRecognizedRevenue));
  assert.equal(
    (Number(execAfterIssue.kpis.glRecognizedRevenue) - Number(execBefore.kpis.glRecognizedRevenue)).toFixed(2),
    '5000.00',
  );
});

test('Phase 6 deterministic demand run-rate forecasting & reorder edge cases', async () => {
  resetMockDb();
  setMockActiveUserId('user-owner-1');

  const forecast = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/forecasting/', undefined, 'tenant-1', {
      asOfDate: '2026-12-31',
      lookbackDays: 30,
      targetCoverDays: 21,
    }),
  )) as DemandInventoryForecastReport;

  assert.equal(forecast.lookbackDays, 30);
  assert.equal(forecast.targetCoverDays, 21);
  assert.equal(forecast.methodology.calculatedBy, 'mock_analytics_engine_client_side');
  assert.ok(forecast.rows.length > 0);

  for (const row of forecast.rows) {
    assert.ok(row.recommendedOrderQty >= 0);
    assert.ok(
      row.confidenceLevel === 'low_limited_history' ||
        row.confidenceLevel === 'moderate' ||
        row.confidenceLevel === 'insufficient_history',
    );
    if (row.observedOutwardUnits === 0) {
      assert.equal(row.avgDailyDemand, 0);
      assert.equal(row.daysOfCover, null);
    } else {
      assert.ok(row.avgDailyDemand > 0);
    }
  }
});

test('Phase 6 custom report allowlist, dataset permission isolation, audited exports & rule insights', async () => {
  resetMockDb();
  setMockActiveUserId('user-emp-4'); // Accountant: has finance.view, sales.view, analytics.build_reports; lacks logistics.view

  const acctCatalog = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/reports/catalog/', undefined, 'tenant-1'),
  )) as CustomReportCatalog;
  assert.equal(acctCatalog.datasets.some((d) => d.id === 'general_ledger'), true);
  assert.equal(acctCatalog.datasets.some((d) => d.id === 'deliveries'), false);

  // Attempting to query unauthorized dataset must reject with 403 DATASET_PERMISSION_DENIED
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/analytics/reports/run/', {
          dataset: 'deliveries',
          columns: ['deliveryNumber'],
        }),
      ),
    (err: { response?: { status?: number; data?: { code?: string } } }) =>
      err.response?.status === 403 && err.response?.data?.code === 'DATASET_PERMISSION_DENIED',
  );

  // Attempting to query unallowlisted field must reject with 400 INVALID_REPORT_FIELD
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/analytics/reports/run/', {
          dataset: 'general_ledger',
          columns: ['journalNumber', 'tenantSecretToken'],
        }),
      ),
    (err: { response?: { status?: number; data?: { code?: string } } }) =>
      err.response?.status === 400 && err.response?.data?.code === 'INVALID_REPORT_FIELD',
  );

  // Warehouse Manager lacks analytics.build_reports -> 403
  setMockActiveUserId('user-emp-3');
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/analytics/reports/run/', {
          dataset: 'inventory_stock',
          columns: ['sku'],
        }),
      ),
    (err: { response?: { status?: number } }) => err.response?.status === 403,
  );

  // Owner exports CSV and executes a scheduled report -> ExportAuditRecord created both times
  setMockActiveUserId('user-owner-1');
  const runGl = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/analytics/reports/run/', {
      dataset: 'general_ledger',
      columns: ['journalNumber', 'entryDate', 'sourceEventType', 'totalDebit', 'status'],
    }),
  )) as CustomReportRunResponse;
  assert.ok(runGl.rows.length > 0);

  const exportRes = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/analytics/reports/export/', {
      dataset: 'sales_orders',
      columns: ['orderNumber', 'orderDate', 'status', 'grandTotal'],
      format: 'csv',
    }),
  )) as { audit: ExportAuditRecord; contentText: string };
  assert.equal(exportRes.audit.format, 'csv');
  assert.equal(exportRes.audit.isMockExport, true);
  assert.ok(exportRes.contentText.includes('Order #'));

  const sch = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/analytics/scheduled-reports/', {
      name: 'Daily AR Invoices Mock Snapshot',
      dataset: 'sales_invoices',
      columns: ['invoiceNumber', 'invoiceDate', 'status', 'grandTotal'],
      format: 'csv',
      frequency: 'daily',
      recipients: ['finance@apexwholesale.in'],
    }),
  )) as ScheduledReportDefinition;
  assert.equal(sch.isMockSchedule, true);

  const runSch = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/analytics/scheduled-reports/${sch.id}/run-now/`, {}),
  )) as { schedule: ScheduledReportDefinition; audit: ExportAuditRecord };
  assert.ok(runSch.schedule.lastRunAt);
  assert.ok(runSch.audit.exportNumber.startsWith('EXA-'));

  const history = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/exports/', undefined, 'tenant-1'),
  )) as ExportAuditRecord[];
  assert.ok(history.some((h) => h.id === exportRes.audit.id));
  assert.ok(history.some((h) => h.id === runSch.audit.id));

  const insights = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/analytics/insights/', undefined, 'tenant-1'),
  )) as BusinessInsightItem[];
  assert.ok(insights.length > 0);
  for (const item of insights) {
    assert.equal(item.isMockRuleInsight, true);
    assert.ok(item.supportingMetrics.length > 0);
    assert.ok(item.ruleBasis.length > 0);
  }
});

test('Phase 6 Super Admin RBAC, zero-PII tenant usage monitoring, mock plans/subscriptions & audit logs', async () => {
  resetMockDb();
  const db = getMockDb();

  // Tenant Owner is NOT a Super Admin -> 403 SUPER_ADMIN_REQUIRED
  setMockActiveUserId('user-owner-1');
  for (const path of [
    '/platform/plans/',
    '/platform/subscriptions/tenants/',
    '/platform/usage/',
    '/platform/integrations/',
    '/platform/audit-logs/',
  ]) {
    await assert.rejects(
      () => mockApiAdapter(makeReqConfig('GET', path)),
      (err: { response?: { status?: number; data?: { code?: string } } }) =>
        err.response?.status === 403 && err.response?.data?.code === 'SUPER_ADMIN_REQUIRED',
    );
  }

  // Platform Admin
  setMockActiveUserId('user-admin-1');
  const usage = (await mockApiAdapter(makeReqConfig('GET', '/platform/usage/'))) as PlatformTenantUsageRow[];
  assert.equal(usage.length, db.tenants.length);

  // Verify zero tenant PII or financial amounts leak in /platform/usage/
  const usageSerialized = JSON.stringify(usage);
  const t1Customer = db.customers.find((c) => c.tenantId === 'tenant-1')!;
  assert.equal(usageSerialized.includes(t1Customer.name), false);
  assert.equal(usageSerialized.includes('rohan@apexwholesale.in'), false);
  assert.equal(usageSerialized.includes('glRecognizedRevenue'), false);

  // Update plan limit & verify propagation + audit log entry
  const updatedPlan = (await mockApiAdapter(
    makeReqConfig('PATCH', '/platform/plans/plan-starter/', {
      maxEmployeesLimit: 20,
    }),
  )) as SubscriptionPlanOverview;
  assert.equal(updatedPlan.maxEmployeesLimit, 20);
  assert.equal(updatedPlan.isMockBilling, true);

  // Assign Tenant-2 to Enterprise annual plan & verify sync + audit log entry
  const updatedSub = (await mockApiAdapter(
    makeReqConfig('PATCH', '/platform/subscriptions/tenants/tenant-2/', {
      planName: 'Enterprise',
      billingCycle: 'annual',
      billingStatus: 'active_mock',
    }),
  )) as TenantSubscriptionRecord;
  assert.equal(updatedSub.planName, 'Enterprise');
  assert.equal(updatedSub.billingCycle, 'annual');
  assert.equal(db.tenants.find((t) => t.id === 'tenant-2')?.planName, 'Enterprise');

  // Toggle platform integration boundary
  const updatedInt = (await mockApiAdapter(
    makeReqConfig('PATCH', '/platform/integrations/whatsapp_mock/', {
      status: 'maintenance',
    }),
  )) as PlatformIntegrationItem;
  assert.equal(updatedInt.status, 'maintenance');
  assert.equal(updatedInt.isMockIntegration, true);

  const logs = (await mockApiAdapter(
    makeReqConfig('GET', '/platform/audit-logs/'),
  )) as PlatformAuditLogEntry[];
  assert.ok(logs.some((l) => l.eventType === 'plan.updated'));
  assert.ok(logs.some((l) => l.eventType === 'subscription.updated' && l.targetTenantId === 'tenant-2'));
  assert.ok(logs.some((l) => l.eventType === 'integration.status_changed'));
});
