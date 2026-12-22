import { env } from '@/config/env';
import { mockApiAdapter } from '@/services/mock/mockAdapter';
import { registerMockAdapter } from './httpClient';

let initialized = false;

export function bootstrapApiClient(): void {
  if (initialized) return;
  if (env.apiMode === 'mock') {
    registerMockAdapter(mockApiAdapter);
  }
  initialized = true;
}
