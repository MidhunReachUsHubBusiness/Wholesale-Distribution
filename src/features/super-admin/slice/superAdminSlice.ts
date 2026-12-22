import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import {
  superAdminService,
  type PlatformBusinessDetailResponse,
} from '@/features/super-admin/services/superAdminService';
import type { ApiError } from '@/types/api';
import type {
  PlatformMetrics,
  PlatformSettings,
  PlatformTenantSummary,
  PlatformUserSummary,
  SubscriptionPlanOverview,
} from '@/types/superAdmin';
import type { BusinessStatus, Tenant } from '@/types/tenant';

export interface SuperAdminState {
  metrics: PlatformMetrics | null;
  businesses: PlatformTenantSummary[];
  selectedBusinessDetail: PlatformBusinessDetailResponse | null;
  users: PlatformUserSummary[];
  subscriptions: SubscriptionPlanOverview[];
  platformSettings: PlatformSettings | null;
  loading: boolean;
}

const initialState: SuperAdminState = {
  metrics: null,
  businesses: [],
  selectedBusinessDetail: null,
  users: [],
  subscriptions: [],
  platformSettings: null,
  loading: false,
};

export const fetchPlatformDashboard = createAsyncThunk<
  { metrics: PlatformMetrics; businesses: PlatformTenantSummary[] },
  void,
  { rejectValue: ApiError }
>('superAdmin/fetchDashboard', async (_, { rejectWithValue }) => {
  try {
    const [metrics, businesses] = await Promise.all([
      superAdminService.getMetrics(),
      superAdminService.listBusinesses(),
    ]);
    return { metrics, businesses };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPlatformBusinesses = createAsyncThunk<
  PlatformTenantSummary[],
  void,
  { rejectValue: ApiError }
>('superAdmin/fetchBusinesses', async (_, { rejectWithValue }) => {
  try {
    return await superAdminService.listBusinesses();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPlatformBusinessDetail = createAsyncThunk<
  PlatformBusinessDetailResponse,
  string,
  { rejectValue: ApiError }
>('superAdmin/fetchBusinessDetail', async (tenantId, { rejectWithValue }) => {
  try {
    return await superAdminService.getBusinessDetail(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updatePlatformBusinessStatusThunk = createAsyncThunk<
  Tenant,
  { tenantId: string; status: BusinessStatus },
  { rejectValue: ApiError }
>('superAdmin/updateBusinessStatus', async ({ tenantId, status }, { rejectWithValue }) => {
  try {
    return await superAdminService.updateBusinessStatus(tenantId, status);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPlatformUsers = createAsyncThunk<
  PlatformUserSummary[],
  void,
  { rejectValue: ApiError }
>('superAdmin/fetchUsers', async (_, { rejectWithValue }) => {
  try {
    return await superAdminService.listUsers();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPlatformSubscriptions = createAsyncThunk<
  SubscriptionPlanOverview[],
  void,
  { rejectValue: ApiError }
>('superAdmin/fetchSubscriptions', async (_, { rejectWithValue }) => {
  try {
    return await superAdminService.listSubscriptions();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchPlatformSettings = createAsyncThunk<
  PlatformSettings,
  void,
  { rejectValue: ApiError }
>('superAdmin/fetchSettings', async (_, { rejectWithValue }) => {
  try {
    return await superAdminService.getPlatformSettings();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updatePlatformSettingsThunk = createAsyncThunk<
  PlatformSettings,
  PlatformSettings,
  { rejectValue: ApiError }
>('superAdmin/updateSettings', async (payload, { rejectWithValue }) => {
  try {
    return await superAdminService.updatePlatformSettings(payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const superAdminSlice = createSlice({
  name: 'superAdmin',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchPlatformDashboard.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchPlatformDashboard.fulfilled, (state, action) => {
        state.loading = false;
        state.metrics = action.payload.metrics;
        state.businesses = action.payload.businesses;
      })
      .addCase(fetchPlatformDashboard.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchPlatformBusinesses.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchPlatformBusinesses.fulfilled, (state, action) => {
        state.loading = false;
        state.businesses = action.payload;
      })
      .addCase(fetchPlatformBusinesses.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchPlatformBusinessDetail.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchPlatformBusinessDetail.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedBusinessDetail = action.payload;
      })
      .addCase(fetchPlatformBusinessDetail.rejected, (state) => {
        state.loading = false;
      })
      .addCase(updatePlatformBusinessStatusThunk.fulfilled, (state, action) => {
        if (state.selectedBusinessDetail?.tenant.id === action.payload.id) {
          state.selectedBusinessDetail.tenant = action.payload;
        }
        const idx = state.businesses.findIndex((b) => b.id === action.payload.id);
        if (idx >= 0) {
          state.businesses[idx]!.status = action.payload.status;
        }
      })
      .addCase(fetchPlatformUsers.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchPlatformUsers.fulfilled, (state, action) => {
        state.loading = false;
        state.users = action.payload;
      })
      .addCase(fetchPlatformUsers.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchPlatformSubscriptions.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchPlatformSubscriptions.fulfilled, (state, action) => {
        state.loading = false;
        state.subscriptions = action.payload;
      })
      .addCase(fetchPlatformSubscriptions.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchPlatformSettings.fulfilled, (state, action) => {
        state.platformSettings = action.payload;
      })
      .addCase(updatePlatformSettingsThunk.fulfilled, (state, action) => {
        state.platformSettings = action.payload;
      });
  },
});

export default superAdminSlice.reducer;
