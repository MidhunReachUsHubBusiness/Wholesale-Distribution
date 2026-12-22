import { env } from '@/config/env';

/**
 * In-memory token holder.
 *
 * SECURITY DESIGN:
 * - Access tokens are NEVER persisted to localStorage or sessionStorage to prevent XSS exfiltration.
 * - When `VITE_AUTH_TOKEN_STRATEGY=cookie` (recommended for Django), authentication relies on
 *   server-set `HttpOnly; Secure; SameSite=Lax` cookies plus CSRF headers (`X-CSRFToken`).
 * - When `VITE_AUTH_TOKEN_STRATEGY=memory`, the short-lived JWT access token lives strictly in
 *   this module closure and refreshes via an HttpOnly refresh cookie on 401 responses.
 */
let inMemoryAccessToken: string | null = null;
let activeTenantId: string | null = null;

export const tokenManager = {
  getStrategy() {
    return env.authTokenStrategy;
  },

  getAccessToken(): string | null {
    if (env.authTokenStrategy === 'cookie') {
      return null;
    }
    return inMemoryAccessToken;
  },

  setAccessToken(token: string | null): void {
    if (env.authTokenStrategy === 'cookie') {
      inMemoryAccessToken = null;
      return;
    }
    inMemoryAccessToken = token;
  },

  clearAccessToken(): void {
    inMemoryAccessToken = null;
  },

  getActiveTenantId(): string | null {
    return activeTenantId;
  },

  setActiveTenantId(tenantId: string | null): void {
    activeTenantId = tenantId;
  },

  getCsrfTokenFromCookie(): string | null {
    if (typeof document === 'undefined') return null;
    const match = document.cookie
      .split('; ')
      .find((row) => row.startsWith('csrftoken='));
    return match ? decodeURIComponent(match.split('=')[1] ?? '') : null;
  },
};
