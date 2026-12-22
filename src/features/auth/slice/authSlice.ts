import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { authService } from '@/features/auth/services/authService';
import type { ApiError } from '@/types/api';
import type {
  LoginPayload,
  RegisterPayload,
  UpdateProfilePayload,
  User,
  VerifyEmailPayload,
} from '@/types/auth';
import type { UserBusinessMembership } from '@/types/tenant';

export type AuthStatus =
  | 'idle'
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'session_expired';

export interface AuthState {
  user: User | null;
  status: AuthStatus;
  pendingVerificationEmail: string | null;
  submitting: boolean;
  error: string | null;
}

const initialState: AuthState = {
  user: null,
  status: 'idle',
  pendingVerificationEmail: null,
  submitting: false,
  error: null,
};

export const hydrateSession = createAsyncThunk<
  { user: User; memberships: UserBusinessMembership[] },
  void,
  { rejectValue: ApiError }
>('auth/hydrateSession', async (_, { rejectWithValue }) => {
  try {
    return await authService.getSession();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const loginUser = createAsyncThunk<
  { user: User; memberships: UserBusinessMembership[] },
  LoginPayload,
  { rejectValue: ApiError }
>('auth/login', async (payload, { rejectWithValue }) => {
  try {
    await authService.login(payload);
    return await authService.getSession();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const registerUser = createAsyncThunk<
  { email: string; message: string },
  RegisterPayload,
  { rejectValue: ApiError }
>('auth/register', async (payload, { rejectWithValue }) => {
  try {
    const res = await authService.register(payload);
    return { email: res.user.email, message: res.message };
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const verifyUserEmail = createAsyncThunk<
  { user: User; memberships: UserBusinessMembership[] },
  VerifyEmailPayload,
  { rejectValue: ApiError }
>('auth/verifyEmail', async (payload, { rejectWithValue }) => {
  try {
    await authService.verifyEmail(payload);
    return await authService.getSession();
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

export const logoutUser = createAsyncThunk('auth/logout', async () => {
  await authService.logout();
});

export const updateUserProfile = createAsyncThunk<
  User,
  UpdateProfilePayload,
  { rejectValue: ApiError }
>('auth/updateProfile', async (payload, { rejectWithValue }) => {
  try {
    return await authService.updateProfile(payload);
  } catch (err) {
    return rejectWithValue(err as ApiError);
  }
});

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null;
    },
    markSessionExpired(state) {
      state.user = null;
      state.status = 'session_expired';
    },
    setPendingVerificationEmail(state, action: PayloadAction<string | null>) {
      state.pendingVerificationEmail = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(hydrateSession.pending, (state) => {
        state.status = 'loading';
      })
      .addCase(hydrateSession.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.error = null;
      })
      .addCase(hydrateSession.rejected, (state) => {
        state.user = null;
        state.status = 'unauthenticated';
      })
      .addCase(loginUser.pending, (state) => {
        state.submitting = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.submitting = false;
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.error = null;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.submitting = false;
        state.error = action.payload?.message ?? 'Unable to sign in.';
      })
      .addCase(registerUser.pending, (state) => {
        state.submitting = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.submitting = false;
        state.pendingVerificationEmail = action.payload.email;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.submitting = false;
        state.error = action.payload?.message ?? 'Registration failed.';
      })
      .addCase(verifyUserEmail.pending, (state) => {
        state.submitting = true;
        state.error = null;
      })
      .addCase(verifyUserEmail.fulfilled, (state, action) => {
        state.submitting = false;
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.pendingVerificationEmail = null;
      })
      .addCase(verifyUserEmail.rejected, (state, action) => {
        state.submitting = false;
        state.error = action.payload?.message ?? 'Verification failed.';
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.status = 'unauthenticated';
        state.error = null;
      })
      .addCase(updateUserProfile.fulfilled, (state, action) => {
        state.user = action.payload;
      });
  },
});

export const { clearAuthError, markSessionExpired, setPendingVerificationEmail } = authSlice.actions;
export default authSlice.reducer;
