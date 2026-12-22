import { useAppSelector } from '@/app/store/hooks';

export function useTenant() {
  const tenantState = useAppSelector((state) => state.tenant);
  const activeMembership =
    tenantState.memberships.find((m) => m.tenantId === tenantState.activeTenantId) ?? null;

  return {
    ...tenantState,
    activeMembership,
  };
}
