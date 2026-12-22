import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { salesService } from '@/features/sales/services/salesService';
import type {
  SalesDashboardMetrics,
  SalesOrder,
  SalesQuotation,
} from '@/features/sales/types/sales';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface SalesState {
  dashboard: SalesDashboardMetrics | null;
  quotations: SalesQuotation[];
  orders: SalesOrder[];
  ordersTotal: number;
  ordersPage: number;
  ordersTotalPages: number;
  loading: boolean;
  error: string | null;
}

const initialState: SalesState = {
  dashboard: null,
  quotations: [],
  orders: [],
  ordersTotal: 0,
  ordersPage: 1,
  ordersTotalPages: 1,
  loading: false,
  error: null,
};

export const fetchSalesDashboard = createAsyncThunk<
  SalesDashboardMetrics,
  { tenantId: string; params?: { dateFrom?: string; dateTo?: string } },
  { rejectValue: ApiError }
>('sales/fetchDashboard', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await salesService.getDashboard(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchSalesQuotations = createAsyncThunk<
  SalesQuotation[],
  { tenantId: string; params?: { search?: string; status?: string } },
  { rejectValue: ApiError }
>('sales/fetchQuotations', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await salesService.getQuotations(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchSalesOrders = createAsyncThunk<
  Awaited<ReturnType<typeof salesService.getOrders>>,
  { tenantId: string; params?: Parameters<typeof salesService.getOrders>[1] },
  { rejectValue: ApiError }
>('sales/fetchOrders', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await salesService.getOrders(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const salesSlice = createSlice({
  name: 'sales',
  initialState,
  reducers: {
    resetSalesState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSalesDashboard.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchSalesDashboard.fulfilled, (s, a) => {
        s.loading = false;
        s.dashboard = a.payload;
      })
      .addCase(fetchSalesDashboard.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load sales dashboard';
      })
      .addCase(fetchSalesQuotations.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchSalesQuotations.fulfilled, (s, a) => {
        s.loading = false;
        s.quotations = a.payload;
      })
      .addCase(fetchSalesQuotations.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load quotations';
      })
      .addCase(fetchSalesOrders.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchSalesOrders.fulfilled, (s, a) => {
        s.loading = false;
        s.orders = a.payload.items;
        s.ordersTotal = a.payload.total;
        s.ordersPage = a.payload.page;
        s.ordersTotalPages = a.payload.totalPages;
      })
      .addCase(fetchSalesOrders.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load sales orders';
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetSalesState } = salesSlice.actions;
export default salesSlice.reducer;
