import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { fulfilmentService } from '@/features/fulfilment/services/fulfilmentService';
import type {
  DispatchRecord,
  FulfilmentDashboardMetrics,
  PackingRecord,
  PickingList,
} from '@/features/fulfilment/types/fulfilment';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface FulfilmentState {
  dashboard: FulfilmentDashboardMetrics | null;
  pickingLists: PickingList[];
  packingRecords: PackingRecord[];
  dispatches: DispatchRecord[];
  loading: boolean;
  error: string | null;
}

const initialState: FulfilmentState = {
  dashboard: null,
  pickingLists: [],
  packingRecords: [],
  dispatches: [],
  loading: false,
  error: null,
};

export const fetchFulfilmentDashboard = createAsyncThunk<
  FulfilmentDashboardMetrics,
  string,
  { rejectValue: ApiError }
>('fulfilment/fetchDashboard', async (tenantId, { rejectWithValue }) => {
  try {
    return await fulfilmentService.getDashboard(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPickingLists = createAsyncThunk<
  PickingList[],
  { tenantId: string; status?: string },
  { rejectValue: ApiError }
>('fulfilment/fetchPickingLists', async ({ tenantId, status }, { rejectWithValue }) => {
  try {
    return await fulfilmentService.getPickingLists(tenantId, status);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPackingRecords = createAsyncThunk<
  PackingRecord[],
  string,
  { rejectValue: ApiError }
>('fulfilment/fetchPackingRecords', async (tenantId, { rejectWithValue }) => {
  try {
    return await fulfilmentService.getPackingRecords(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchDispatches = createAsyncThunk<
  DispatchRecord[],
  { tenantId: string; status?: string },
  { rejectValue: ApiError }
>('fulfilment/fetchDispatches', async ({ tenantId, status }, { rejectWithValue }) => {
  try {
    return await fulfilmentService.getDispatches(tenantId, status);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const fulfilmentSlice = createSlice({
  name: 'fulfilment',
  initialState,
  reducers: {
    resetFulfilmentState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchFulfilmentDashboard.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchFulfilmentDashboard.fulfilled, (s, a) => {
        s.loading = false;
        s.dashboard = a.payload;
      })
      .addCase(fetchFulfilmentDashboard.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load fulfilment metrics';
      })
      .addCase(fetchPickingLists.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchPickingLists.fulfilled, (s, a) => {
        s.loading = false;
        s.pickingLists = a.payload;
      })
      .addCase(fetchPickingLists.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load picking lists';
      })
      .addCase(fetchPackingRecords.fulfilled, (s, a) => {
        s.loading = false;
        s.packingRecords = a.payload;
      })
      .addCase(fetchDispatches.fulfilled, (s, a) => {
        s.loading = false;
        s.dispatches = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetFulfilmentState } = fulfilmentSlice.actions;
export default fulfilmentSlice.reducer;
