import * as React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth/hooks/useAuth';

export const SuperAdminGuard: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();

  if (!user?.isPlatformAdmin) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <>{children ?? <Outlet />}</>;
};
