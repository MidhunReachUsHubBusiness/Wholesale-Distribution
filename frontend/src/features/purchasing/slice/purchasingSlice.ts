import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { purchasingService } from '@/features/purchasing/services/purchasingService';
import type {
  GoodsReceiptNote,
  PurchaseDashboardMetrics,
  PurchaseOrder,
  PurchaseRequisitionRecord,
  SupplierQuotation,
} from '@/features/purchasing/types/purchasing';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface PurchasingState {
  dashboard: PurchaseDashboardMetrics | null;
  requisitions: PurchaseRequisitionRecord[];
  requisitionsTotal: number;
  requisitionsPage: number;
  requisitionsTotalPages: number;
  quotations: SupplierQuotation[];
  orders: PurchaseOrder[];
  ordersTotal: number;
  ordersPage: number;
  ordersTotalPages: number;
  grns: GoodsReceiptNote[];
  loading: boolean;
  error: string | null;
}

const initialState: PurchasingState = {
  dashboard: null,
  requisitions: [],
  requisitionsTotal: 0,
  requisitionsPage: 1,
  requisitionsTotalPages: 1,
  quotations: [],
  orders: [],
  ordersTotal: 0,
  ordersPage: 1,
  ordersTotalPages: 1,
  grns: [],
  loading: false,
  error: null,
};

export const fetchPurchaseDashboard = createAsyncThunk<
  PurchaseDashboardMetrics,
  { tenantId: string; params?: { supplierId?: string; dateFrom?: string; dateTo?: string } },
  { rejectValue: ApiError }
>('purchasing/fetchDashboard', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await purchasingService.getDashboard(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPurchaseRequisitions = createAsyncThunk<
  Awaited<ReturnType<typeof purchasingService.getRequisitions>>,
  { tenantId: string; params?: { search?: string; status?: string; priority?: string; page?: number; pageSize?: number } },
  { rejectValue: ApiError }
>('purchasing/fetchRequisitions', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await purchasingService.getRequisitions(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchSupplierQuotations = createAsyncThunk<
  SupplierQuotation[],
  { tenantId: string; params?: { search?: string; status?: string } },
  { rejectValue: ApiError }
>('purchasing/fetchQuotations', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await purchasingService.getSupplierQuotations(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPurchaseOrders = createAsyncThunk<
  Awaited<ReturnType<typeof purchasingService.getPurchaseOrders>>,
  { tenantId: string; params?: Parameters<typeof purchasingService.getPurchaseOrders>[1] },
  { rejectValue: ApiError }
>('purchasing/fetchOrders', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await purchasingService.getPurchaseOrders(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchGrns = createAsyncThunk<
  GoodsReceiptNote[],
  { tenantId: string; params?: { purchaseOrderId?: string; search?: string } },
  { rejectValue: ApiError }
>('purchasing/fetchGrns', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await purchasingService.getGrns(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const purchasingSlice = createSlice({
  name: 'purchasing',
  initialState,
  reducers: {
    resetPurchasingState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPurchaseDashboard.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPurchaseDashboard.fulfilled, (s, a) => {
        s.loading = false;
        s.dashboard = a.payload;
      })
      .addCase(fetchPurchaseDashboard.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load purchasing dashboard';
      })
      .addCase(fetchPurchaseRequisitions.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPurchaseRequisitions.fulfilled, (s, a) => {
        s.loading = false;
        s.requisitions = a.payload.items;
        s.requisitionsTotal = a.payload.total;
        s.requisitionsPage = a.payload.page;
        s.requisitionsTotalPages = a.payload.totalPages;
      })
      .addCase(fetchPurchaseRequisitions.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load requisitions';
      })
      .addCase(fetchSupplierQuotations.fulfilled, (s, a) => {
        s.loading = false;
        s.quotations = a.payload;
      })
      .addCase(fetchPurchaseOrders.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPurchaseOrders.fulfilled, (s, a) => {
        s.loading = false;
        s.orders = a.payload.items;
        s.ordersTotal = a.payload.total;
        s.ordersPage = a.payload.page;
        s.ordersTotalPages = a.payload.totalPages;
      })
      .addCase(fetchPurchaseOrders.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load purchase orders';
      })
      .addCase(fetchGrns.fulfilled, (s, a) => {
        s.loading = false;
        s.grns = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetPurchasingState } = purchasingSlice.actions;
export default purchasingSlice.reducer;
