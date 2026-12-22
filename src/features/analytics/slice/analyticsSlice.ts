import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { analyticsService } from '@/features/analytics/services/analyticsService';
import type {
  AnalyticsQueryParams,
  BusinessInsightItem,
  CustomReportCatalog,
  DemandInventoryForecastReport,
  ExecutiveAnalyticsOverview,
  ExportAuditRecord,
  OperationsAnalyticsBundle,
  ScheduledReportDefinition,
} from '@/features/analytics/types/analytics';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface AnalyticsState {
  executive: ExecutiveAnalyticsOverview | null;
  operations: OperationsAnalyticsBundle | null;
  forecasting: DemandInventoryForecastReport | null;
  catalog: CustomReportCatalog | null;
  exportHistory: ExportAuditRecord[];
  scheduledReports: ScheduledReportDefinition[];
  insights: BusinessInsightItem[];
  loading: boolean;
  error: string | null;
}

const initialState: AnalyticsState = {
  executive: null,
  operations: null,
  forecasting: null,
  catalog: null,
  exportHistory: [],
  scheduledReports: [],
  insights: [],
  loading: false,
  error: null,
};

export const fetchExecutiveAnalytics = createAsyncThunk<
  ExecutiveAnalyticsOverview,
  { tenantId: string; params?: AnalyticsQueryParams },
  { rejectValue: ApiError }
>('analytics/fetchExecutive', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await analyticsService.getExecutiveOverview(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchOperationsAnalytics = createAsyncThunk<
  OperationsAnalyticsBundle,
  { tenantId: string; params?: AnalyticsQueryParams },
  { rejectValue: ApiError }
>('analytics/fetchOperations', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await analyticsService.getOperationsBundle(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchDemandForecasting = createAsyncThunk<
  DemandInventoryForecastReport,
  { tenantId: string; params?: AnalyticsQueryParams },
  { rejectValue: ApiError }
>('analytics/fetchForecasting', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await analyticsService.getDemandForecasting(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchReportResources = createAsyncThunk<
  {
    catalog: CustomReportCatalog;
    exportHistory: ExportAuditRecord[];
    scheduledReports: ScheduledReportDefinition[];
  },
  string,
  { rejectValue: ApiError }
>('analytics/fetchReportResources', async (tenantId, { rejectWithValue }) => {
  try {
    const [catalog, exportHistory, scheduledReports] = await Promise.all([
      analyticsService.getReportCatalog(tenantId),
      analyticsService.getExportHistory(tenantId),
      analyticsService.getScheduledReports(tenantId),
    ]);
    return { catalog, exportHistory, scheduledReports };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchBusinessInsights = createAsyncThunk<
  BusinessInsightItem[],
  { tenantId: string; params?: AnalyticsQueryParams },
  { rejectValue: ApiError }
>('analytics/fetchInsights', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await analyticsService.getInsights(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const analyticsSlice = createSlice({
  name: 'analytics',
  initialState,
  reducers: {
    resetAnalyticsState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchExecutiveAnalytics.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchExecutiveAnalytics.fulfilled, (s, a) => {
        s.loading = false;
        s.executive = a.payload;
      })
      .addCase(fetchExecutiveAnalytics.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load executive analytics';
      })
      .addCase(fetchOperationsAnalytics.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchOperationsAnalytics.fulfilled, (s, a) => {
        s.loading = false;
        s.operations = a.payload;
      })
      .addCase(fetchOperationsAnalytics.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load operational analytics';
      })
      .addCase(fetchDemandForecasting.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchDemandForecasting.fulfilled, (s, a) => {
        s.loading = false;
        s.forecasting = a.payload;
      })
      .addCase(fetchDemandForecasting.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load demand & reorder report';
      })
      .addCase(fetchReportResources.fulfilled, (s, a) => {
        s.loading = false;
        s.catalog = a.payload.catalog;
        s.exportHistory = a.payload.exportHistory;
        s.scheduledReports = a.payload.scheduledReports;
      })
      .addCase(fetchBusinessInsights.fulfilled, (s, a) => {
        s.loading = false;
        s.insights = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetAnalyticsState } = analyticsSlice.actions;
export default analyticsSlice.reducer;
