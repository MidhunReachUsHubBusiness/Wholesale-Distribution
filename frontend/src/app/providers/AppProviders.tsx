import * as React from 'react';
import { Provider } from 'react-redux';
import { Toaster } from 'sonner';
import { store } from '@/app/store';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { hydrateSession, markSessionExpired } from '@/features/auth/slice/authSlice';
import { bootstrapApiClient } from '@/services/api/bootstrap';
import { registerSessionExpiredHandler } from '@/services/api/httpClient';
import { ThemeProvider, useTheme } from './ThemeProvider';

bootstrapApiClient();

registerSessionExpiredHandler(() => {
  store.dispatch(markSessionExpired());
});

const ThemedToaster: React.FC = () => {
  const { resolvedTheme } = useTheme();
  return <Toaster richColors position="top-right" theme={resolvedTheme} />;
};

const SessionHydrator: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  React.useEffect(() => {
    void store.dispatch(hydrateSession());
  }, []);

  return <>{children}</>;
};

export const AppProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <ErrorBoundary>
      <Provider store={store}>
        <ThemeProvider>
          <SessionHydrator>{children}</SessionHydrator>
          <ThemedToaster />
        </ThemeProvider>
      </Provider>
    </ErrorBoundary>
  );
};
