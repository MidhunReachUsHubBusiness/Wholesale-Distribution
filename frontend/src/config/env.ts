export type ApiMode = 'mock' | 'api';
export type AuthTokenStrategy = 'cookie' | 'memory';

const DEFAULT_API_MODE: ApiMode = import.meta.env.PROD ? 'api' : 'mock';
const DEFAULT_API_BASE_URL = import.meta.env.PROD
  ? '/api/v1'
  : 'http://localhost:8000/api/v1';

const configuredApiMode = (import.meta.env.VITE_API_MODE as string | undefined)?.trim();
const configuredApiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
const configuredTokenStrategy = (import.meta.env.VITE_AUTH_TOKEN_STRATEGY as string | undefined)?.trim();

export const env = {
  apiMode: (configuredApiMode ? configuredApiMode : DEFAULT_API_MODE) as ApiMode,
  apiBaseUrl:
    (configuredApiBaseUrl ? configuredApiBaseUrl : DEFAULT_API_BASE_URL).replace(/\/+$/, '') ||
    '/api/v1',
  authTokenStrategy: (configuredTokenStrategy ? configuredTokenStrategy : 'cookie') as AuthTokenStrategy,
} as const;
