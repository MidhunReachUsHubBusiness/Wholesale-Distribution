export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  status: 'active' | 'inactive' | 'suspended';
  createdAt: string;
  lastLoginAt?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ResetPasswordPayload {
  token: string;
  password: string;
  confirmPassword: string;
}

export interface VerifyEmailPayload {
  email: string;
  code: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface UpdateProfilePayload {
  fullName: string;
  phone: string;
  avatarUrl?: string;
}

export interface AuthSessionResponse {
  user: User;
  /** Used only when VITE_AUTH_TOKEN_STRATEGY='memory'. Omitted in HttpOnly cookie mode. */
  accessToken?: string;
}

export interface RegisterResponse {
  user: User;
  verificationRequired: boolean;
  message: string;
}
