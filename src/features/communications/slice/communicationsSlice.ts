import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { communicationsService } from '@/features/communications/services/communicationsService';
import type {
  CommunicationChannelProviderConfig,
  CommunicationLog,
  CustomerFollowUpTask,
  RecipientChannelConsent,
} from '@/features/communications/types/communications';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface CommunicationsState {
  history: CommunicationLog[];
  providers: CommunicationChannelProviderConfig[];
  consents: RecipientChannelConsent[];
  followUpTasks: CustomerFollowUpTask[];
  loading: boolean;
  error: string | null;
}

const initialState: CommunicationsState = {
  history: [],
  providers: [],
  consents: [],
  followUpTasks: [],
  loading: false,
  error: null,
};

export const fetchCommunicationHistory = createAsyncThunk<
  CommunicationLog[],
  {
    tenantId: string;
    params?: { channel?: string; recipientType?: string; status?: string; search?: string };
  },
  { rejectValue: ApiError }
>('communications/fetchHistory', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await communicationsService.getHistory(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchChannelProviders = createAsyncThunk<
  CommunicationChannelProviderConfig[],
  string,
  { rejectValue: ApiError }
>('communications/fetchProviders', async (tenantId, { rejectWithValue }) => {
  try {
    return await communicationsService.getProviders(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchRecipientConsents = createAsyncThunk<
  RecipientChannelConsent[],
  string,
  { rejectValue: ApiError }
>('communications/fetchConsents', async (tenantId, { rejectWithValue }) => {
  try {
    return await communicationsService.getConsents(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchFollowUpTasks = createAsyncThunk<
  CustomerFollowUpTask[],
  string,
  { rejectValue: ApiError }
>('communications/fetchFollowUps', async (tenantId, { rejectWithValue }) => {
  try {
    return await communicationsService.getFollowUpTasks(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const communicationsSlice = createSlice({
  name: 'communications',
  initialState,
  reducers: {
    resetCommunicationsState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCommunicationHistory.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchCommunicationHistory.fulfilled, (s, a) => {
        s.loading = false;
        s.history = a.payload;
      })
      .addCase(fetchCommunicationHistory.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load communication history';
      })
      .addCase(fetchChannelProviders.fulfilled, (s, a) => {
        s.loading = false;
        s.providers = a.payload;
      })
      .addCase(fetchRecipientConsents.fulfilled, (s, a) => {
        s.loading = false;
        s.consents = a.payload;
      })
      .addCase(fetchFollowUpTasks.fulfilled, (s, a) => {
        s.loading = false;
        s.followUpTasks = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetCommunicationsState } = communicationsSlice.actions;
export default communicationsSlice.reducer;
