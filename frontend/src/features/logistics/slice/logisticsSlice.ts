import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { logisticsService } from '@/features/logistics/services/logisticsService';
import type {
  DeliveryRoute,
  DeliveryStaffSummary,
  DeliveryTask,
} from '@/features/logistics/types/logistics';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface LogisticsState {
  deliveries: DeliveryTask[];
  activeDelivery: DeliveryTask | null;
  routes: DeliveryRoute[];
  drivers: DeliveryStaffSummary[];
  loading: boolean;
  error: string | null;
}

const initialState: LogisticsState = {
  deliveries: [],
  activeDelivery: null,
  routes: [],
  drivers: [],
  loading: false,
  error: null,
};

export const fetchDeliveries = createAsyncThunk<
  DeliveryTask[],
  { tenantId: string; params?: { status?: string; assignedEmployeeId?: string; search?: string } },
  { rejectValue: ApiError }
>('logistics/fetchDeliveries', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await logisticsService.getDeliveries(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchDeliveryDetail = createAsyncThunk<
  DeliveryTask,
  { tenantId: string; deliveryId: string },
  { rejectValue: ApiError }
>('logistics/fetchDeliveryDetail', async ({ tenantId, deliveryId }, { rejectWithValue }) => {
  try {
    return await logisticsService.getDeliveryById(tenantId, deliveryId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchRoutes = createAsyncThunk<
  DeliveryRoute[],
  string,
  { rejectValue: ApiError }
>('logistics/fetchRoutes', async (tenantId, { rejectWithValue }) => {
  try {
    return await logisticsService.getRoutes(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchDeliveryDrivers = createAsyncThunk<
  DeliveryStaffSummary[],
  string,
  { rejectValue: ApiError }
>('logistics/fetchDrivers', async (tenantId, { rejectWithValue }) => {
  try {
    return await logisticsService.getDrivers(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const logisticsSlice = createSlice({
  name: 'logistics',
  initialState,
  reducers: {
    resetLogisticsState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchDeliveries.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchDeliveries.fulfilled, (s, a) => {
        s.loading = false;
        s.deliveries = a.payload;
      })
      .addCase(fetchDeliveries.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load deliveries';
      })
      .addCase(fetchDeliveryDetail.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchDeliveryDetail.fulfilled, (s, a) => {
        s.loading = false;
        s.activeDelivery = a.payload;
      })
      .addCase(fetchDeliveryDetail.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load delivery detail';
      })
      .addCase(fetchRoutes.fulfilled, (s, a) => {
        s.loading = false;
        s.routes = a.payload;
      })
      .addCase(fetchDeliveryDrivers.fulfilled, (s, a) => {
        s.loading = false;
        s.drivers = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetLogisticsState } = logisticsSlice.actions;
export default logisticsSlice.reducer;
