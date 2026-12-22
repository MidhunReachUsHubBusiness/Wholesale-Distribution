import * as React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAppDispatch } from '@/app/store/hooks';
import { AuthLoadingPage } from '@/features/auth/pages/AuthLoadingPage';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchTenantContext } from '@/features/tenants/slice/tenantSlice';

export const TenantGuard: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant, activeMembership, loadingContext } = useTenant();

  React.useEffect(() => {
    if (activeTenantId && activeMembership && (!activeTenant || activeTenant.id !== activeTenantId)) {
      void dispatch(fetchTenantContext(activeTenantId));
    }
  }, [activeTenantId, activeMembership, activeTenant, dispatch]);

  if (!activeTenantId || !activeMembership) {
    return <Navigate to="/businesses" replace />;
  }

  if (loadingContext && !activeTenant) {
    return <AuthLoadingPage message="Loading active business workspace..." />;
  }

  return <>{children ?? <Outlet />}</>;
};
