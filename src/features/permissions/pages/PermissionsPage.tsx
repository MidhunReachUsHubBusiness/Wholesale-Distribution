import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, CheckSquare, RotateCcw, Square } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { PermissionMatrix } from '@/features/permissions/components/PermissionMatrix';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchRoles, updateRolePermissionsThunk } from '@/features/roles/slice/roleSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import {
  ALL_PERMISSION_CODES,
  OWNER_PROTECTED_PERMISSIONS,
  type PermissionCode,
} from '@/lib/permissions';

export const PermissionsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { items: roles, loading } = useAppSelector((s) => s.roles);
  const canAssign = can('roles.assign_permissions');

  const requestedRoleId = searchParams.get('roleId');
  const selectedRole = React.useMemo(
    () => roles.find((r) => r.id === requestedRoleId) ?? roles[0] ?? null,
    [roles, requestedRoleId],
  );

  const [draftPermissions, setDraftPermissions] = React.useState<PermissionCode[]>([]);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (activeTenantId && roles.length === 0) {
      void dispatch(fetchRoles(activeTenantId));
    }
  }, [activeTenantId, roles.length, dispatch]);

  React.useEffect(() => {
    if (selectedRole) {
      setDraftPermissions([...selectedRole.permissions]);
    }
  }, [selectedRole]);

  const hasChanges = React.useMemo(() => {
    if (!selectedRole) return false;
    const saved = new Set(selectedRole.permissions);
    if (saved.size !== draftPermissions.length) return true;
    return draftPermissions.some((code) => !saved.has(code));
  }, [selectedRole, draftPermissions]);

  const handleSelectAll = () => {
    setDraftPermissions([...ALL_PERMISSION_CODES]);
  };

  const handleClearAll = () => {
    if (selectedRole?.isOwnerRole) {
      setDraftPermissions([...OWNER_PROTECTED_PERMISSIONS]);
    } else {
      setDraftPermissions([]);
    }
  };

  const handleCancelChanges = () => {
    if (!selectedRole) return;
    setDraftPermissions([...selectedRole.permissions]);
    toast.info('Reverted unsaved permission changes');
  };

  const handleSave = async () => {
    if (!activeTenantId || !selectedRole) return;
    setSaving(true);
    const res = await dispatch(
      updateRolePermissionsThunk({
        tenantId: activeTenantId,
        payload: {
          roleId: selectedRole.id,
          permissions: draftPermissions,
        },
      }),
    );
    setSaving(false);

    if (updateRolePermissionsThunk.fulfilled.match(res)) {
      toast.success(`Saved permissions for "${selectedRole.name}"`);
    } else {
      toast.error(res.payload?.message ?? 'Failed to save permissions');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roles & Permissions"
        description="Configure fine-grained module permissions per role across this business."
      />

      <Tabs
        activeTab="matrix"
        onChange={(tab) => {
          if (tab === 'roles') navigate('/app/team/roles');
        }}
        items={[
          { id: 'roles', label: 'Roles Directory', badge: roles.length },
          { id: 'matrix', label: 'Permission Matrix' },
        ]}
      />

      {!canAssign && (
        <AlertBanner
          variant="warning"
          message="You have read-only access to the permission matrix. Assigning permissions requires the Assign Permissions capability."
        />
      )}

      {selectedRole?.isOwnerRole && (
        <AlertBanner
          variant="info"
          message="Core administrative privileges on the Business Owner role are locked to prevent accidental lockout."
        />
      )}

      {/* Role Selector & Matrix Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <div className="w-full sm:w-64">
            <Select
              aria-label="Select role to configure"
              value={selectedRole?.id ?? ''}
              onChange={(e) => setSearchParams({ roleId: e.target.value })}
              options={roles.map((r) => ({ value: r.id, label: r.name }))}
            />
          </div>
          {selectedRole && (
            <div className="flex items-center gap-2">
              <Badge variant={selectedRole.isOwnerRole ? 'accent' : 'neutral'}>
                {draftPermissions.length} / {ALL_PERMISSION_CODES.length} enabled
              </Badge>
              {hasChanges && <Badge variant="warning">Unsaved changes</Badge>}
            </div>
          )}
        </div>

        {canAssign && selectedRole && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSelectAll}
              leftIcon={<CheckSquare className="h-3.5 w-3.5" />}
            >
              Select All
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleClearAll}
              leftIcon={<Square className="h-3.5 w-3.5" />}
            >
              Clear All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!hasChanges || saving}
              onClick={handleCancelChanges}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              Cancel Changes
            </Button>
            <Button
              size="sm"
              disabled={!hasChanges}
              loading={saving}
              onClick={() => void handleSave()}
              leftIcon={<Check className="h-3.5 w-3.5" />}
            >
              Save Permissions
            </Button>
          </div>
        )}
      </div>

      {loading && roles.length === 0 ? (
        <TableSkeleton rows={6} cols={6} />
      ) : selectedRole ? (
        <PermissionMatrix
          selectedPermissions={draftPermissions}
          onChange={setDraftPermissions}
          isOwnerRole={selectedRole.isOwnerRole}
          readOnly={!canAssign}
        />
      ) : null}
    </div>
  );
};
