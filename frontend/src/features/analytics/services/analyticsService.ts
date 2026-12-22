import type {
  AnalyticsQueryParams,
  BusinessInsightItem,
  CreateScheduledReportPayload,
  CustomReportCatalog,
  CustomReportRunRequest,
  CustomReportRunResponse,
  DemandInventoryForecastReport,
  ExecutiveAnalyticsOverview,
  ExportAuditRecord,
  ExportReportPayload,
  OperationsAnalyticsBundle,
  ScheduledReportDefinition,
} from '@/features/analytics/types/analytics';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';

export const analyticsService = {
  async getExecutiveOverview(
    tenantId: string,
    params?: AnalyticsQueryParams,
  ): Promise<ExecutiveAnalyticsOverview> {
    return apiGet<ExecutiveAnalyticsOverview>(API_ENDPOINTS.analytics.executive(tenantId), {
      params,
    });
  },

  async getOperationsBundle(
    tenantId: string,
    params?: AnalyticsQueryParams,
  ): Promise<OperationsAnalyticsBundle> {
    return apiGet<OperationsAnalyticsBundle>(API_ENDPOINTS.analytics.operations(tenantId), {
      params,
    });
  },

  async getDemandForecasting(
    tenantId: string,
    params?: AnalyticsQueryParams,
  ): Promise<DemandInventoryForecastReport> {
    return apiGet<DemandInventoryForecastReport>(API_ENDPOINTS.analytics.forecasting(tenantId), {
      params,
    });
  },

  async getReportCatalog(tenantId: string): Promise<CustomReportCatalog> {
    return apiGet<CustomReportCatalog>(API_ENDPOINTS.analytics.reportCatalog(tenantId));
  },

  async runCustomReport(
    tenantId: string,
    payload: CustomReportRunRequest,
  ): Promise<CustomReportRunResponse> {
    return apiPost<CustomReportRunResponse, CustomReportRunRequest>(
      API_ENDPOINTS.analytics.runReport(tenantId),
      payload,
    );
  },

  async exportCustomReport(
    tenantId: string,
    payload: ExportReportPayload,
  ): Promise<{
    audit: ExportAuditRecord;
    filename: string;
    mimeType: string;
    contentText: string;
    headers: string[];
    rows: (string | number | null)[][];
  }> {
    return apiPost(API_ENDPOINTS.analytics.exportReport(tenantId), payload);
  },

  async getExportHistory(tenantId: string): Promise<ExportAuditRecord[]> {
    return apiGet<ExportAuditRecord[]>(API_ENDPOINTS.analytics.exportHistory(tenantId));
  },

  async getScheduledReports(tenantId: string): Promise<ScheduledReportDefinition[]> {
    return apiGet<ScheduledReportDefinition[]>(
      API_ENDPOINTS.analytics.scheduledReports(tenantId),
    );
  },

  async createScheduledReport(
    tenantId: string,
    payload: CreateScheduledReportPayload,
  ): Promise<ScheduledReportDefinition> {
    return apiPost<ScheduledReportDefinition, CreateScheduledReportPayload>(
      API_ENDPOINTS.analytics.scheduledReports(tenantId),
      payload,
    );
  },

  async scheduledReportAction(
    tenantId: string,
    scheduleId: string,
    action: 'toggle' | 'run-now',
  ): Promise<{ schedule: ScheduledReportDefinition; audit?: ExportAuditRecord }> {
    return apiPost(
      API_ENDPOINTS.analytics.scheduledReportAction(tenantId, scheduleId, action),
      {},
    );
  },

  async getInsights(
    tenantId: string,
    params?: AnalyticsQueryParams,
  ): Promise<BusinessInsightItem[]> {
    return apiGet<BusinessInsightItem[]>(API_ENDPOINTS.analytics.insights(tenantId), { params });
  },
};
