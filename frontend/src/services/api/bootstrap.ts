import { env } from '@/config/env';
import { registerMockAdapter } from './httpClient';

let initialized: Promise<void> | null = null;

export function bootstrapApiClient(): Promise<void> {
  if (initialized) return initialized;
  if (env.apiMode === 'mock') {
    initialized = import('@/services/mock/mockAdapter').then(({ mockApiAdapter }) => {
      registerMockAdapter(mockApiAdapter);
    });
  } else {
    initialized = Promise.resolve();
  }
  return initialized;
}
