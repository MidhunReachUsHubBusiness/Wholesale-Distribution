import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { logoutUser, markSessionExpired } from '@/features/auth/slice/authSlice';
import { invitationService } from '@/features/invitations/services/invitationService';
import { clearTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';
import type { CreateInvitationPayload, Invitation } from '@/types/invitation';

export interface InvitationState {
  items: Invitation[];
  loading: boolean;
}

const initialState: InvitationState = {
  items: [],
  loading: false,
};

export const fetchInvitations = createAsyncThunk<
  Invitation[],
  string,
  { rejectValue: ApiError }
>('invitations/fetch', async (tenantId, { rejectWithValue }) => {
  try {
    return await invitationService.listForTenant(tenantId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const createInvitationThunk = createAsyncThunk<
  Invitation,
  { tenantId: string; payload: CreateInvitationPayload },
  { rejectValue: ApiError }
>('invitations/create', async ({ tenantId, payload }, { rejectWithValue }) => {
  try {
    return await invitationService.createForTenant(tenantId, payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const revokeInvitationThunk = createAsyncThunk<
  Invitation,
  { tenantId: string; invitationId: string },
  { rejectValue: ApiError }
>('invitations/revoke', async ({ tenantId, invitationId }, { rejectWithValue }) => {
  try {
    return await invitationService.revoke(tenantId, invitationId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const resendInvitationThunk = createAsyncThunk<
  Invitation,
  { tenantId: string; invitationId: string },
  { rejectValue: ApiError }
>('invitations/resend', async ({ tenantId, invitationId }, { rejectWithValue }) => {
  try {
    return await invitationService.resend(tenantId, invitationId);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const invitationSlice = createSlice({
  name: 'invitations',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(switchTenantContext, () => initialState)
      .addCase(clearTenantContext, () => initialState)
      .addCase(logoutUser.fulfilled, () => initialState)
      .addCase(markSessionExpired, () => initialState)
      .addCase(fetchInvitations.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchInvitations.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload;
      })
      .addCase(fetchInvitations.rejected, (state) => {
        state.loading = false;
      })
      .addCase(createInvitationThunk.fulfilled, (state, action) => {
        state.items.unshift(action.payload);
      })
      .addCase(revokeInvitationThunk.fulfilled, (state, action) => {
        const idx = state.items.findIndex((i) => i.id === action.payload.id);
        if (idx >= 0) state.items[idx] = action.payload;
      })
      .addCase(resendInvitationThunk.fulfilled, (state, action) => {
        const idx = state.items.findIndex((i) => i.id === action.payload.id);
        if (idx >= 0) state.items[idx] = action.payload;
      });
  },
});

export default invitationSlice.reducer;
