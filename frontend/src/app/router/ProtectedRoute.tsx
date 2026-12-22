import * as React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { AuthLoadingPage } from '@/features/auth/pages/AuthLoadingPage';

export const ProtectedRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'idle' || status === 'loading') {
    return <AuthLoadingPage />;
  }

  if (status === 'session_expired') {
    return <Navigate to="/session-expired" state={{ from: location.pathname }} replace />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children ?? <Outlet />}</>;
};
