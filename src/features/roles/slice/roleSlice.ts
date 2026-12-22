import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { permissionService } from '@/features/permissions/services/permissionService';
import { roleService } from '@/features/roles/services/roleService';
import {
  clearTenantContext,
  fetchMemberships,
  switchTenantContext,
} from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';
import type {
  CreateRolePayload,
  Role,
  UpdateRolePayload,
  UpdateRolePermissionsPayload,
} from '@/types/rbac';

export interface RoleState {
  items: Role[];
  loading: boolean;
}

const initialState: RoleState = {
  items: [],
  loading: false,
};

export const fetchRoles = createAsyncThunk<
  Role[],
  string,
  { rejectValue: ApiError }
>('roles/fetch', async (tenantId, { rejectWithValue }) => {
  try {
    return await roleService.list(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const createRoleThunk = createAsyncThunk<
  Role,
  { tenantId: string; payload: CreateRolePayload },
  { rejectValue: ApiError }
>('roles/create', async ({ tenantId, payload }, { rejectWithValue }) => {
  try {
    return await roleService.create(tenantId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateRoleThunk = createAsyncThunk<
  Role,
  { tenantId: string; roleId: string; payload: UpdateRolePayload },
  { rejectValue: ApiError }
>('roles/update', async ({ tenantId, roleId, payload }, { rejectWithValue }) => {
  try {
    return await roleService.update(tenantId, roleId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const duplicateRoleThunk = createAsyncThunk<
  Role,
  { tenantId: string; roleId: string },
  { rejectValue: ApiError }
>('roles/duplicate', async ({ tenantId, roleId }, { rejectWithValue }) => {
  try {
    return await roleService.duplicate(tenantId, roleId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const deleteRoleThunk = createAsyncThunk<
  string,
  { tenantId: string; roleId: string },
  { rejectValue: ApiError }
>('roles/delete', async ({ tenantId, roleId }, { rejectWithValue }) => {
  try {
    await roleService.remove(tenantId, roleId);
    return roleId;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const updateRolePermissionsThunk = createAsyncThunk<
  Role,
  { tenantId: string; payload: UpdateRolePermissionsPayload },
  { rejectValue: ApiError }
>('roles/updatePermissions', async ({ tenantId, payload }, { dispatch, rejectWithValue }) => {
  try {
    const updated = await permissionService.updateRolePermissions(tenantId, payload);
    void dispatch(fetchMemberships());
    return updated;
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const roleSlice = createSlice({
  name: 'roles',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchRoles.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchRoles.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload;
      })
      .addCase(fetchRoles.rejected, (state) => {
        state.loading = false;
      })
      .addCase(createRoleThunk.fulfilled, (state, action) => {
        state.items.push(action.payload);
      })
      .addCase(updateRoleThunk.fulfilled, (state, action) => {
        const idx = state.items.findIndex((r) => r.id === action.payload.id);
        if (idx >= 0) state.items[idx] = action.payload;
      })
      .addCase(duplicateRoleThunk.fulfilled, (state, action) => {
        state.items.push(action.payload);
      })
      .addCase(deleteRoleThunk.fulfilled, (state, action) => {
        state.items = state.items.filter((r) => r.id !== action.payload);
      })
      .addCase(updateRolePermissionsThunk.fulfilled, (state, action) => {
        const idx = state.items.findIndex((r) => r.id === action.payload.id);
        if (idx >= 0) state.items[idx] = action.payload;
      });
  },
});

export default roleSlice.reducer;
