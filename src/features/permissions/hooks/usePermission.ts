import { useMemo } from 'react';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import {
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  type PermissionCode,
} from '@/lib/permissions';

export function usePermission() {
  const { activeMembership } = useTenant();
  const permissions = activeMembership?.permissions ?? [];

  return useMemo(
    () => ({
      permissions,
      isOwner: activeMembership?.isOwner ?? false,
      roleName: activeMembership?.roleName ?? null,
      can: (code: PermissionCode) => hasPermission(permissions, code),
      canAny: (codes: readonly PermissionCode[]) => hasAnyPermission(permissions, codes),
      canAll: (codes: readonly PermissionCode[]) => hasAllPermissions(permissions, codes),
    }),
    [activeMembership, permissions],
  );
}
