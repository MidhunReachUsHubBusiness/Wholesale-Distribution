import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import { env } from '@/config/env';
import type { ApiError } from '@/types/api';
import { API_ENDPOINTS } from './endpoints';
import { tokenManager } from './tokenManager';

type MockAdapterFn = (config: InternalAxiosRequestConfig) => Promise<unknown>;

let registeredMockAdapter: MockAdapterFn | null = null;
let onSessionExpiredHandler: (() => void) | null = null;

export function registerMockAdapter(adapter: MockAdapterFn): void {
  registeredMockAdapter = adapter;
}

export function registerSessionExpiredHandler(handler: () => void): void {
  onSessionExpiredHandler = handler;
}

function normalizeAxiosError(error: unknown): ApiError {
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<{
      code?: string;
      message?: string;
      detail?: string;
      fieldErrors?: Record<string, string>;
    }>;
    const status = axiosErr.response?.status ?? 500;
    const payload = axiosErr.response?.data;
    return {
      code: payload?.code ?? `HTTP_${status}`,
      message: payload?.message ?? payload?.detail ?? axiosErr.message ?? 'Request failed',
      status,
      fieldErrors: payload?.fieldErrors,
    };
  }

  if (error instanceof Error) {
    return {
      code: 'CLIENT_ERROR',
      message: error.message,
      status: 500,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred.',
    status: 500,
  };
}

let isRefreshing = false;
let pendingQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

function flushQueue(error: unknown): void {
  pendingQueue.forEach((p) => {
    if (error) {
      p.reject(error);
    } else {
      p.resolve();
    }
  });
  pendingQueue = [];
}

function createHttpClient(): AxiosInstance {
  const client = axios.create({
    baseURL: env.apiBaseUrl,
    timeout: 15000,
    withCredentials: true,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  // Route through mock adapter when VITE_API_MODE=mock
  if (env.apiMode === 'mock') {
    client.defaults.adapter = async (config) => {
      if (!registeredMockAdapter) {
        throw new Error('Mock API adapter is not registered.');
      }
      const data = await registeredMockAdapter(config);
      return {
        data,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };
  }

  client.interceptors.request.use((config) => {
    if (config.data instanceof FormData && config.headers) {
      delete config.headers['Content-Type'];
    }

    const token = tokenManager.getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    const activeTenantId = tokenManager.getActiveTenantId();
    if (activeTenantId) {
      config.headers['X-Tenant-ID'] = activeTenantId;
    }

    const method = (config.method ?? 'get').toLowerCase();
    if (['post', 'put', 'patch', 'delete'].includes(method)) {
      const csrfToken = tokenManager.getCsrfTokenFromCookie();
      if (csrfToken) {
        config.headers['X-CSRFToken'] = csrfToken;
      }
    }

    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalRequest = error.config as
        | (InternalAxiosRequestConfig & { _retry?: boolean })
        | undefined;

      const status = error.response?.status;
      const isAuthEndpoint = [
        API_ENDPOINTS.auth.login,
        API_ENDPOINTS.auth.refresh,
        API_ENDPOINTS.auth.register,
        API_ENDPOINTS.auth.logout,
        API_ENDPOINTS.auth.forgotPassword,
        API_ENDPOINTS.auth.resetPassword,
        API_ENDPOINTS.auth.verifyEmail,
        API_ENDPOINTS.auth.resendVerification,
      ].some((endpoint) => originalRequest?.url?.includes(endpoint));

      if (status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
        if (isRefreshing) {
          return new Promise((resolve, reject) => {
            pendingQueue.push({ resolve, reject });
          }).then(() => client(originalRequest));
        }

        originalRequest._retry = true;
        isRefreshing = true;

        try {
          const refreshRes = await client.post<{ accessToken?: string }>(
            API_ENDPOINTS.auth.refresh,
          );
          if (refreshRes.data?.accessToken) {
            tokenManager.setAccessToken(refreshRes.data.accessToken);
          }
          flushQueue(null);
          return client(originalRequest);
        } catch (refreshError) {
          flushQueue(refreshError);
          tokenManager.clearAccessToken();
          onSessionExpiredHandler?.();
          return Promise.reject(normalizeAxiosError(refreshError));
        } finally {
          isRefreshing = false;
        }
      }

      return Promise.reject(normalizeAxiosError(error));
    },
  );

  return client;
}

export const httpClient = createHttpClient();

export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await httpClient.get<T>(url, config);
  return response.data;
}

export async function apiPost<T, B = unknown>(
  url: string,
  body?: B,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await httpClient.post<T>(url, body, config);
  return response.data;
}

export async function apiPatch<T, B = unknown>(
  url: string,
  body?: B,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await httpClient.patch<T>(url, body, config);
  return response.data;
}

export async function apiDelete<T = { success: boolean }>(
  url: string,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await httpClient.delete<T>(url, config);
  return response.data;
}

export async function apiUpload<T>(
  url: string,
  formData: FormData,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await httpClient.post<T>(url, formData, config);
  return response.data;
}
