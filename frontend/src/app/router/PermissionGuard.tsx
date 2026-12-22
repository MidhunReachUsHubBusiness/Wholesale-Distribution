import * as React from 'react';
import { Navigate } from 'react-router-dom';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { PermissionCode } from '@/lib/permissions';

export interface PermissionGuardProps {
  anyOf?: readonly PermissionCode[];
  allOf?: readonly PermissionCode[];
  children: React.ReactNode;
}

export const PermissionGuard: React.FC<PermissionGuardProps> = ({
  anyOf,
  allOf,
  children,
}) => {
  const { canAny, canAll } = usePermission();

  const allowed =
    (anyOf ? canAny(anyOf) : true) &&
    (allOf ? canAll(allOf) : true);

  if (!allowed) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <>{children}</>;
};
