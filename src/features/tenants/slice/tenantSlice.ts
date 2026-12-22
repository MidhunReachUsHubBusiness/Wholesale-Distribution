import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import {
  hydrateSession,
  loginUser,
  logoutUser,
  markSessionExpired,
  verifyUserEmail,
} from '@/features/auth/slice/authSlice';
import { tenantService } from '@/features/tenants/services/tenantService';
import { tokenManager } from '@/services/api/tokenManager';
import type { ApiError, AppNotification } from '@/types/api';
import type {
  Branch,
  BranchPayload,
  CreateBusinessPayload,
  Tenant,
  UserBusinessMembership,
} from '@/types/tenant';

const ACTIVE_TENANT_SESSION_KEY = 'vantix_active_tenant_id';

function readStoredTenantHint(): string | null {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage.getItem(ACTIVE_TENANT_SESSION_KEY);
}

function writeStoredTenantHint(tenantId: string | null): void {
  if (typeof window === 'undefined') return;
  if (tenantId) {
    window.sessionStorage.setItem(ACTIVE_TENANT_SESSION_KEY, tenantId);
  } else {
    window.sessionStorage.removeItem(ACTIVE_TENANT_SESSION_KEY);
  }
}

export interface TenantState {
  memberships: UserBusinessMembership[];
  activeTenantId: string | null;
  activeTenant: Tenant | null;
  branches: Branch[];
  notifications: AppNotification[];
  loadingMemberships: boolean;
  loadingContext: boolean;
  loadingBranches: boolean;
}

const initialState: TenantState = {
  memberships: [],
  activeTenantId: null,
  activeTenant: null,
  branches: [],
  notifications: [],
  loadingMemberships: false,
  loadingContext: false,
  loadingBranches: false,
};

export const fetchMemberships = createAsyncThunk<
  UserBusinessMembership[],
  void,
  { rejectValue: ApiError }
>('tenant/fetchMemberships', async (_, { rejectWithValue }) => {
  try {
    return await tenantService.listMyBusinesses();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchTenantContext = createAsyncThunk<
  { tenant: Tenant; notifications: AppNotification[] },
  string,
  { rejectValue: ApiError }
>('tenant/fetchContext', async (tenantId, { rejectWithValue }) => {
  try {
    const [tenant, notifications] = await Promise.all([
      tenantService.getBusinessDetails(tenantId),
      tenantService.listNotifications(tenantId),
    ]);
    return { tenant, notifications };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const createBusinessThunk = createAsyncThunk<
  { tenant: Tenant; membership: UserBusinessMembership },
  CreateBusinessPayload,
  { rejectValue: ApiError }
>('tenant/createBusiness', async (payload, { rejectWithValue }) => {
  try {
    return await tenantService.createBusiness(payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const fetchBranches = createAsyncThunk<
  Branch[],
  string,
  { rejectValue: ApiError }
>('tenant/fetchBranches', async (tenantId, { rejectWithValue }) => {
  try {
    return await tenantService.listBranches(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const createBranchThunk = createAsyncThunk<
  Branch,
  { tenantId: string; payload: BranchPayload },
  { rejectValue: ApiError }
>('tenant/createBranch', async ({ tenantId, payload }, { rejectWithValue }) => {
  try {
    return await tenantService.createBranch(tenantId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateBranchThunk = createAsyncThunk<
  Branch,
  { tenantId: string; branchId: string; payload: Partial<BranchPayload> },
  { rejectValue: ApiError }
>('tenant/updateBranch', async ({ tenantId, branchId, payload }, { rejectWithValue }) => {
  try {
    return await tenantService.updateBranch(tenantId, branchId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const deleteBranchThunk = createAsyncThunk<
  string,
  { tenantId: string; branchId: string },
  { rejectValue: ApiError }
>('tenant/deleteBranch', async ({ tenantId, branchId }, { rejectWithValue }) => {
  try {
    await tenantService.deleteBranch(tenantId, branchId);
    return branchId;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const markNotificationReadThunk = createAsyncThunk<
  string,
  { tenantId: string; notificationId: string }
>('tenant/markNotificationRead', async ({ tenantId, notificationId }) => {
  await tenantService.markNotificationRead(tenantId, notificationId);
  return notificationId;
});

function syncMembershipSelection(state: TenantState, memberships: UserBusinessMembership[]) {
  state.memberships = memberships;
  const storedId = state.activeTenantId ?? readStoredTenantHint();
  const validStored = storedId && memberships.some((m) => m.tenantId === storedId);

  if (validStored) {
    state.activeTenantId = storedId;
    tokenManager.setActiveTenantId(storedId);
    writeStoredTenantHint(storedId);
  } else if (memberships.length === 1) {
    const onlyId = memberships[0]!.tenantId;
    state.activeTenantId = onlyId;
    tokenManager.setActiveTenantId(onlyId);
    writeStoredTenantHint(onlyId);
  } else {
    state.activeTenantId = null;
    tokenManager.setActiveTenantId(null);
    writeStoredTenantHint(null);
  }
}

const tenantSlice = createSlice({
  name: 'tenant',
  initialState,
  reducers: {
    switchTenantContext(state, action: PayloadAction<string>) {
      const targetId = action.payload;
      state.activeTenantId = targetId;
      state.activeTenant = null;
      state.branches = [];
      state.notifications = [];
      tokenManager.setActiveTenantId(targetId);
      writeStoredTenantHint(targetId);
    },
    clearTenantContext(state) {
      state.activeTenantId = null;
      state.activeTenant = null;
      state.branches = [];
      state.notifications = [];
      tokenManager.setActiveTenantId(null);
      writeStoredTenantHint(null);
    },
    syncActiveTenantInfo(state, action: PayloadAction<Tenant>) {
      state.activeTenant = action.payload;
      const membership = state.memberships.find((m) => m.tenantId === action.payload.id);
      if (membership) {
        membership.tenantName = action.payload.name;
        membership.tenantLogoUrl = action.payload.logoUrl;
        membership.tenantCategory = action.payload.category;
        membership.tenantStatus = action.payload.status;
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(hydrateSession.fulfilled, (state, action) => {
        syncMembershipSelection(state, action.payload.memberships);
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.activeTenantId = null;
        state.activeTenant = null;
        state.branches = [];
        state.notifications = [];
        syncMembershipSelection(state, action.payload.memberships);
      })
      .addCase(verifyUserEmail.fulfilled, (state, action) => {
        syncMembershipSelection(state, action.payload.memberships);
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.memberships = [];
        state.activeTenantId = null;
        state.activeTenant = null;
        state.branches = [];
        state.notifications = [];
        writeStoredTenantHint(null);
      })
      .addCase(markSessionExpired, (state) => {
        state.memberships = [];
        state.activeTenantId = null;
        state.activeTenant = null;
        state.branches = [];
        state.notifications = [];
        writeStoredTenantHint(null);
      })
      .addCase(fetchMemberships.pending, (state) => {
        state.loadingMemberships = true;
      })
      .addCase(fetchMemberships.fulfilled, (state, action) => {
        state.loadingMemberships = false;
        syncMembershipSelection(state, action.payload);
      })
      .addCase(fetchMemberships.rejected, (state) => {
        state.loadingMemberships = false;
      })
      .addCase(fetchTenantContext.pending, (state) => {
        state.loadingContext = true;
      })
      .addCase(fetchTenantContext.fulfilled, (state, action) => {
        state.loadingContext = false;
        if (state.activeTenantId === action.payload.tenant.id) {
          state.activeTenant = action.payload.tenant;
          state.notifications = action.payload.notifications;
        }
      })
      .addCase(fetchTenantContext.rejected, (state) => {
        state.loadingContext = false;
      })
      .addCase(createBusinessThunk.fulfilled, (state, action) => {
        state.memberships.push(action.payload.membership);
        state.activeTenantId = action.payload.tenant.id;
        state.activeTenant = action.payload.tenant;
        state.branches = [];
        state.notifications = [];
        tokenManager.setActiveTenantId(action.payload.tenant.id);
        writeStoredTenantHint(action.payload.tenant.id);
      })
      .addCase(fetchBranches.pending, (state) => {
        state.loadingBranches = true;
      })
      .addCase(fetchBranches.fulfilled, (state, action) => {
        state.loadingBranches = false;
        state.branches = action.payload;
      })
      .addCase(fetchBranches.rejected, (state) => {
        state.loadingBranches = false;
      })
      .addCase(createBranchThunk.fulfilled, (state, action) => {
        if (action.payload.isPrimary) {
          state.branches.forEach((b) => {
            b.isPrimary = false;
          });
        }
        state.branches.push(action.payload);
      })
      .addCase(updateBranchThunk.fulfilled, (state, action) => {
        if (action.payload.isPrimary) {
          state.branches.forEach((b) => {
            b.isPrimary = b.id === action.payload.id;
          });
        }
        const idx = state.branches.findIndex((b) => b.id === action.payload.id);
        if (idx >= 0) state.branches[idx] = action.payload;
      })
      .addCase(deleteBranchThunk.fulfilled, (state, action) => {
        state.branches = state.branches.filter((b) => b.id !== action.payload);
      })
      .addCase(markNotificationReadThunk.fulfilled, (state, action) => {
        const target = state.notifications.find((n) => n.id === action.payload);
        if (target) target.read = true;
      });
  },
});

export const { switchTenantContext, clearTenantContext, syncActiveTenantInfo } = tenantSlice.actions;
export default tenantSlice.reducer;
