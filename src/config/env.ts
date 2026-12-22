export type ApiMode = 'mock' | 'api';
export type AuthTokenStrategy = 'cookie' | 'memory';

export const env = {
  apiMode: (import.meta.env.VITE_API_MODE as ApiMode | undefined) ?? 'mock',
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8000/api/v1',
  authTokenStrategy: (import.meta.env.VITE_AUTH_TOKEN_STRATEGY as AuthTokenStrategy | undefined) ?? 'cookie',
} as const;
