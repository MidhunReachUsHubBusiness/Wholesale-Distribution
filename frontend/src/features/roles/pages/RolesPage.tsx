import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, KeyRound, Lock, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { RoleFormModal } from '@/features/roles/components/RoleFormModal';
import {
  createRoleThunk,
  deleteRoleThunk,
  duplicateRoleThunk,
  fetchRoles,
  updateRoleThunk,
} from '@/features/roles/slice/roleSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { ALL_PERMISSION_CODES } from '@/lib/permissions';
import type { Role } from '@/types/rbac';
import { formatDate } from '@/utils/format';

export const RolesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { items: roles, loading } = useAppSelector((s) => s.roles);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingRole, setEditingRole] = React.useState<Role | null>(null);
  const [deletingRole, setDeletingRole] = React.useState<Role | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchRoles(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const handleSaveRole = async (values: { name: string; description: string }) => {
    if (!activeTenantId) return;
    if (editingRole) {
      const res = await dispatch(
        updateRoleThunk({ tenantId: activeTenantId, roleId: editingRole.id, payload: values }),
      );
      if (updateRoleThunk.fulfilled.match(res)) {
        toast.success('Role updated');
      } else {
        toast.error(res.payload?.message ?? 'Unable to update role');
        throw new Error('Failed');
      }
    } else {
      const res = await dispatch(createRoleThunk({ tenantId: activeTenantId, payload: values }));
      if (createRoleThunk.fulfilled.match(res)) {
        toast.success(`Role "${res.payload.name}" created`);
      } else {
        toast.error(res.payload?.message ?? 'Unable to create role');
        throw new Error('Failed');
      }
    }
  };

  const handleDuplicate = async (role: Role) => {
    if (!activeTenantId) return;
    const res = await dispatch(duplicateRoleThunk({ tenantId: activeTenantId, roleId: role.id }));
    if (duplicateRoleThunk.fulfilled.match(res)) {
      toast.success(`Duplicated as "${res.payload.name}"`);
    } else {
      toast.error(res.payload?.message ?? 'Failed to duplicate role');
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeTenantId || !deletingRole) return;
    setDeleting(true);
    const res = await dispatch(deleteRoleThunk({ tenantId: activeTenantId, roleId: deletingRole.id }));
    setDeleting(false);
    if (deleteRoleThunk.fulfilled.match(res)) {
      toast.success(`Role "${deletingRole.name}" deleted`);
      setDeletingRole(null);
    } else {
      toast.error(res.payload?.message ?? 'Failed to delete role');
    }
  };

  const buildRowActions = (role: Role): DropdownItem[] => {
    const actions: DropdownItem[] = [
      {
        id: 'permissions',
        label: 'Configure Permissions',
        icon: <KeyRound className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/team/permissions?roleId=${encodeURIComponent(role.id)}`),
      },
    ];

    if (can('roles.update')) {
      actions.push({
        id: 'edit',
        label: 'Edit Role',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => {
          setEditingRole(role);
          setModalOpen(true);
        },
      });
    }

    if (can('roles.create')) {
      actions.push({
        id: 'duplicate',
        label: 'Duplicate Role',
        icon: <Copy className="h-3.5 w-3.5" />,
        onClick: () => void handleDuplicate(role),
      });
    }

    if (can('roles.delete') && !role.isSystem) {
      actions.push({
        id: 'delete',
        label: 'Delete Role',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: () => setDeletingRole(role),
      });
    }

    return actions;
  };

  const columns: TableColumn<Role>[] = [
    {
      key: 'name',
      header: 'Role Name',
      cell: (row) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900 dark:text-zinc-100">{row.name}</span>
            {row.isSystem && (
              <Badge variant={row.isOwnerRole ? 'accent' : 'neutral'}>
                <Lock className="h-2.5 w-2.5" />
                {row.isOwnerRole ? 'Owner Protected' : 'System'}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 max-w-md text-xs text-slate-500 dark:text-zinc-400">
            {row.description}
          </p>
        </div>
      ),
    },
    {
      key: 'employees',
      header: 'Employees',
      cell: (row) => (
        <span className="text-xs font-medium text-slate-800 dark:text-zinc-200">
          {row.employeeCount}
        </span>
      ),
    },
    {
      key: 'permissions',
      header: 'Permissions Summary',
      cell: (row) => (
        <button
          type="button"
          onClick={() => navigate(`/app/team/permissions?roleId=${encodeURIComponent(row.id)}`)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300 dark:hover:border-indigo-700 cursor-pointer"
        >
          <KeyRound className="h-3 w-3 text-slate-400" />
          <span>
            {row.permissions.length} / {ALL_PERMISSION_CODES.length} permissions
          </span>
        </button>
      ),
    },
    {
      key: 'createdAt',
      header: 'Created Date',
      cell: (row) => (
        <span className="text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
          {formatDate(row.createdAt, activeTenant?.preferences.dateFormat)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => (
        <DropdownMenu
          items={buildRowActions(row)}
          trigger={
            <Button variant="ghost" size="xs" aria-label={`Actions for ${row.name}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          }
        />
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roles & Permissions"
        description="Define wholesale operational roles and enforce granular module permissions."
        actions={
          can('roles.create') ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditingRole(null);
                setModalOpen(true);
              }}
            >
              Create Custom Role
            </Button>
          ) : undefined
        }
      />

      <Tabs
        activeTab="roles"
        onChange={(tab) => {
          if (tab === 'matrix') navigate('/app/team/permissions');
        }}
        items={[
          { id: 'roles', label: 'Roles Directory', badge: roles.length },
          { id: 'matrix', label: 'Permission Matrix' },
        ]}
      />

      {loading && roles.length === 0 ? (
        <TableSkeleton rows={5} cols={5} />
      ) : (
        <DataTable
          data={roles}
          columns={columns}
          keyExtractor={(r) => r.id}
          emptyState={
            <EmptyState
              icon={<ShieldCheck className="h-5 w-5" />}
              title="No roles configured"
              description="Create your first custom role to assign team access."
            />
          }
          mobileCardRenderer={(row) => (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {row.name}
                    </span>
                    {row.isSystem && (
                      <Badge variant={row.isOwnerRole ? 'accent' : 'neutral'}>
                        {row.isOwnerRole ? 'Owner' : 'System'}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                    {row.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-zinc-400">
                  {row.employeeCount} employees &middot; {row.permissions.length} perms
                </span>
                <DropdownMenu
                  items={buildRowActions(row)}
                  trigger={
                    <Button variant="outline" size="xs">
                      Actions
                    </Button>
                  }
                />
              </div>
            </div>
          )}
        />
      )}

      <RoleFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        role={editingRole}
        onSave={handleSaveRole}
      />

      <ConfirmDialog
        open={Boolean(deletingRole)}
        onClose={() => setDeletingRole(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Delete custom role?"
        description={`Are you sure you want to delete "${deletingRole?.name}"? Roles with assigned employees cannot be deleted until members are reassigned.`}
        confirmLabel="Delete Role"
      />
    </div>
  );
};
