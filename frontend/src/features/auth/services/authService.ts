import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import { tokenManager } from '@/services/api/tokenManager';
import type {
  AuthSessionResponse,
  ChangePasswordPayload,
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  RegisterResponse,
  ResetPasswordPayload,
  UpdateProfilePayload,
  User,
  VerifyEmailPayload,
} from '@/types/auth';
import type { UserBusinessMembership } from '@/types/tenant';

export interface MeResponse {
  user: User;
  memberships: UserBusinessMembership[];
}

export const authService = {
  async login(payload: LoginPayload): Promise<AuthSessionResponse> {
    const res = await apiPost<AuthSessionResponse, LoginPayload>(
      API_ENDPOINTS.auth.login,
      payload,
    );
    if (res.accessToken) {
      tokenManager.setAccessToken(res.accessToken);
    }
    return res;
  },

  async register(payload: RegisterPayload): Promise<RegisterResponse> {
    return apiPost<RegisterResponse, RegisterPayload>(
      API_ENDPOINTS.auth.register,
      payload,
    );
  },

  async verifyEmail(payload: VerifyEmailPayload): Promise<AuthSessionResponse> {
    const res = await apiPost<AuthSessionResponse, VerifyEmailPayload>(
      API_ENDPOINTS.auth.verifyEmail,
      payload,
    );
    if (res.accessToken) {
      tokenManager.setAccessToken(res.accessToken);
    }
    return res;
  },

  async resendVerification(email: string): Promise<{ message: string }> {
    return apiPost<{ message: string }, { email: string }>(
      API_ENDPOINTS.auth.resendVerification,
      { email },
    );
  },

  async forgotPassword(payload: ForgotPasswordPayload): Promise<{ message: string; demoResetToken?: string }> {
    return apiPost<{ message: string; demoResetToken?: string }, ForgotPasswordPayload>(
      API_ENDPOINTS.auth.forgotPassword,
      payload,
    );
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<{ message: string }> {
    return apiPost<{ message: string }, ResetPasswordPayload>(
      API_ENDPOINTS.auth.resetPassword,
      payload,
    );
  },

  async logout(): Promise<void> {
    try {
      await apiPost<{ success: boolean }>(API_ENDPOINTS.auth.logout);
    } finally {
      tokenManager.clearAccessToken();
      tokenManager.setActiveTenantId(null);
    }
  },

  async getSession(): Promise<MeResponse> {
    return apiGet<MeResponse>(API_ENDPOINTS.auth.me);
  },

  async updateProfile(payload: UpdateProfilePayload): Promise<User> {
    return apiPatch<User, UpdateProfilePayload>(
      API_ENDPOINTS.auth.updateProfile,
      payload,
    );
  },

  async changePassword(payload: ChangePasswordPayload): Promise<{ message: string }> {
    return apiPost<{ message: string }, ChangePasswordPayload>(
      API_ENDPOINTS.auth.changePassword,
      payload,
    );
  },
};
