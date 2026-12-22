import * as React from 'react';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { PermissionCode } from '@/lib/permissions';

export interface RequirePermissionProps {
  permission?: PermissionCode;
  anyOf?: readonly PermissionCode[];
  allOf?: readonly PermissionCode[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export const RequirePermission: React.FC<RequirePermissionProps> = ({
  permission,
  anyOf,
  allOf,
  fallback = null,
  children,
}) => {
  const { can, canAny, canAll } = usePermission();

  const allowed =
    (permission ? can(permission) : true) &&
    (anyOf ? canAny(anyOf) : true) &&
    (allOf ? canAll(allOf) : true);

  return <>{allowed ? children : fallback}</>;
};
