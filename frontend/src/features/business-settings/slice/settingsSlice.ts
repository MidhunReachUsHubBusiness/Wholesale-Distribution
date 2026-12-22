import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { businessSettingsService } from '@/features/business-settings/services/businessSettingsService';
import {
  clearTenantContext,
  fetchTenantContext,
  switchTenantContext,
} from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';
import type {
  BusinessSettings,
  UpdateAddressSettingsPayload,
  UpdateGeneralSettingsPayload,
  UpdateNotificationSettingsPayload,
  UpdateRegionalSettingsPayload,
  UpdateTaxSettingsPayload,
} from '@/types/settings';

export interface SettingsState {
  data: BusinessSettings | null;
  loading: boolean;
}

const initialState: SettingsState = {
  data: null,
  loading: false,
};

export const fetchBusinessSettings = createAsyncThunk<
  BusinessSettings,
  string,
  { rejectValue: ApiError }
>('settings/fetch', async (tenantId, { rejectWithValue }) => {
  try {
    return await businessSettingsService.get(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateGeneralSettingsThunk = createAsyncThunk<
  BusinessSettings,
  { tenantId: string; payload: UpdateGeneralSettingsPayload },
  { rejectValue: ApiError }
>('settings/updateGeneral', async ({ tenantId, payload }, { dispatch, rejectWithValue }) => {
  try {
    const res = await businessSettingsService.updateGeneral(tenantId, payload);
    void dispatch(fetchTenantContext(tenantId));
    return res;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateAddressSettingsThunk = createAsyncThunk<
  BusinessSettings,
  { tenantId: string; payload: UpdateAddressSettingsPayload },
  { rejectValue: ApiError }
>('settings/updateAddress', async ({ tenantId, payload }, { dispatch, rejectWithValue }) => {
  try {
    const res = await businessSettingsService.updateAddress(tenantId, payload);
    void dispatch(fetchTenantContext(tenantId));
    return res;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateTaxSettingsThunk = createAsyncThunk<
  BusinessSettings,
  { tenantId: string; payload: UpdateTaxSettingsPayload },
  { rejectValue: ApiError }
>('settings/updateTax', async ({ tenantId, payload }, { dispatch, rejectWithValue }) => {
  try {
    const res = await businessSettingsService.updateTax(tenantId, payload);
    void dispatch(fetchTenantContext(tenantId));
    return res;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateRegionalSettingsThunk = createAsyncThunk<
  BusinessSettings,
  { tenantId: string; payload: UpdateRegionalSettingsPayload },
  { rejectValue: ApiError }
>('settings/updateRegional', async ({ tenantId, payload }, { dispatch, rejectWithValue }) => {
  try {
    const res = await businessSettingsService.updateRegional(tenantId, payload);
    void dispatch(fetchTenantContext(tenantId));
    return res;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateNotificationSettingsThunk = createAsyncThunk<
  BusinessSettings,
  { tenantId: string; payload: UpdateNotificationSettingsPayload },
  { rejectValue: ApiError }
>('settings/updateNotifications', async ({ tenantId, payload }, { rejectWithValue }) => {
  try {
    return await businessSettingsService.updateNotifications(tenantId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchBusinessSettings.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchBusinessSettings.fulfilled, (state, action) => {
        state.loading = false;
        state.data = action.payload;
      })
      .addCase(fetchBusinessSettings.rejected, (state) => {
        state.loading = false;
      })
      .addCase(updateGeneralSettingsThunk.fulfilled, (state, action) => {
        state.data = action.payload;
      })
      .addCase(updateAddressSettingsThunk.fulfilled, (state, action) => {
        state.data = action.payload;
      })
      .addCase(updateTaxSettingsThunk.fulfilled, (state, action) => {
        state.data = action.payload;
      })
      .addCase(updateRegionalSettingsThunk.fulfilled, (state, action) => {
        state.data = action.payload;
      })
      .addCase(updateNotificationSettingsThunk.fulfilled, (state, action) => {
        state.data = action.payload;
      });
  },
});

export default settingsSlice.reducer;
