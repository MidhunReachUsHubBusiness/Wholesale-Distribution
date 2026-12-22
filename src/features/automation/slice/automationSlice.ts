import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { automationService } from '@/features/automation/services/automationService';
import type {
  AutomationExecution,
  AutomationRule,
  DomainEventRecord,
} from '@/features/automation/types/automation';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';

export interface AutomationState {
  rules: AutomationRule[];
  executions: AutomationExecution[];
  events: DomainEventRecord[];
  loading: boolean;
  error: string | null;
}

const initialState: AutomationState = {
  rules: [],
  executions: [],
  events: [],
  loading: false,
  error: null,
};

export const fetchAutomationRules = createAsyncThunk<
  AutomationRule[],
  string,
  { rejectValue: ApiError }
>('automation/fetchRules', async (tenantId, { rejectWithValue }) => {
  try {
    return await automationService.getRules(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchAutomationExecutions = createAsyncThunk<
  AutomationExecution[],
  { tenantId: string; params?: { status?: string; triggerMode?: string; search?: string } },
  { rejectValue: ApiError }
>('automation/fetchExecutions', async ({ tenantId, params }, { rejectWithValue }) => {
  try {
    return await automationService.getExecutions(tenantId, params);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchDomainEvents = createAsyncThunk<
  DomainEventRecord[],
  string,
  { rejectValue: ApiError }
>('automation/fetchEvents', async (tenantId, { rejectWithValue }) => {
  try {
    return await automationService.getEvents(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const automationSlice = createSlice({
  name: 'automation',
  initialState,
  reducers: {
    resetAutomationState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchAutomationRules.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchAutomationRules.fulfilled, (s, a) => {
        s.loading = false;
        s.rules = a.payload;
      })
      .addCase(fetchAutomationRules.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load automation rules';
      })
      .addCase(fetchAutomationExecutions.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(fetchAutomationExecutions.fulfilled, (s, a) => {
        s.loading = false;
        s.executions = a.payload;
      })
      .addCase(fetchAutomationExecutions.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload?.message ?? 'Failed to load execution logs';
      })
      .addCase(fetchDomainEvents.fulfilled, (s, a) => {
        s.loading = false;
        s.events = a.payload;
      })
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState);
  },
});

export const { resetAutomationState } = automationSlice.actions;
export default automationSlice.reducer;
