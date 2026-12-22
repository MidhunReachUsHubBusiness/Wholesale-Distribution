import * as React from 'react';
import { MapPin, MoreHorizontal, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { BranchFormModal } from '@/features/tenants/components/BranchFormModal';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import {
  createBranchThunk,
  deleteBranchThunk,
  fetchBranches,
  updateBranchThunk,
} from '@/features/tenants/slice/tenantSlice';
import type { Branch, BranchPayload } from '@/types/tenant';

export const BranchesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, branches, loadingBranches } = useTenant();
  const { can } = usePermission();

  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingBranch, setEditingBranch] = React.useState<Branch | null>(null);
  const [deletingBranch, setDeletingBranch] = React.useState<Branch | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchBranches(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.managerName.toLowerCase().includes(q),
    );
  }, [branches, search]);

  const handleSave = async (payload: BranchPayload) => {
    if (!activeTenantId) return;
    if (editingBranch) {
      const res = await dispatch(
        updateBranchThunk({ tenantId: activeTenantId, branchId: editingBranch.id, payload }),
      );
      if (updateBranchThunk.fulfilled.match(res)) {
        toast.success('Branch updated');
      } else {
        toast.error(res.payload?.message ?? 'Unable to update branch');
        throw new Error('Update failed');
      }
    } else {
      const res = await dispatch(createBranchThunk({ tenantId: activeTenantId, payload }));
      if (createBranchThunk.fulfilled.match(res)) {
        toast.success('Branch created');
      } else {
        toast.error(res.payload?.message ?? 'Unable to create branch');
        throw new Error('Create failed');
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeTenantId || !deletingBranch) return;
    setDeleting(true);
    const res = await dispatch(
      deleteBranchThunk({ tenantId: activeTenantId, branchId: deletingBranch.id }),
    );
    setDeleting(false);
    if (deleteBranchThunk.fulfilled.match(res)) {
      toast.success('Branch removed');
      setDeletingBranch(null);
    } else {
      toast.error(res.payload?.message ?? 'Failed to remove branch');
    }
  };

  const buildRowActions = (branch: Branch): DropdownItem[] => {
    const items: DropdownItem[] = [];
    if (can('branches.update')) {
      items.push({
        id: 'edit',
        label: 'Edit Branch',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => {
          setEditingBranch(branch);
          setModalOpen(true);
        },
      });
    }
    if (can('branches.manage') && !branch.isPrimary) {
      items.push({
        id: 'set-primary',
        label: 'Set as Primary',
        icon: <Star className="h-3.5 w-3.5" />,
        onClick: async () => {
          if (!activeTenantId) return;
          const res = await dispatch(
            updateBranchThunk({
              tenantId: activeTenantId,
              branchId: branch.id,
              payload: { isPrimary: true },
            }),
          );
          if (updateBranchThunk.fulfilled.match(res)) {
            toast.success(`${branch.name} is now the primary branch`);
          }
        },
      });
    }
    if (can('branches.delete') && !branch.isPrimary) {
      items.push({
        id: 'delete',
        label: 'Delete Branch',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: items.length > 0,
        onClick: () => setDeletingBranch(branch),
      });
    }
    return items;
  };

  const columns: TableColumn<Branch>[] = [
    {
      key: 'name',
      header: 'Branch',
      cell: (row) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900 dark:text-zinc-100">{row.name}</span>
            {row.isPrimary && <Badge variant="accent">Primary</Badge>}
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            {row.code} &middot; {row.type}
          </p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      cell: (row) => (
        <div className="text-xs">
          <p className="text-slate-800 dark:text-zinc-200">
            {row.city}, {row.state}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">
            {row.country} {row.postalCode}
          </p>
        </div>
      ),
    },
    {
      key: 'manager',
      header: 'Manager & Contact',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{row.managerName}</p>
          <p className="text-slate-500 dark:text-zinc-400">{row.phone}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
          {row.status === 'active' ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => {
        const actions = buildRowActions(row);
        if (actions.length === 0) return null;
        return (
          <DropdownMenu
            items={actions}
            trigger={
              <Button variant="ghost" size="xs" aria-label={`Actions for ${row.name}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            }
          />
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Branches & Locations"
        description="Configure your wholesale headquarters, regional hubs, and sales offices."
        actions={
          can('branches.create') ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditingBranch(null);
                setModalOpen(true);
              }}
            >
              Add Branch
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search branches by name, code, or city..."
          className="sm:w-80"
        />
        <span className="text-xs text-slate-500 dark:text-zinc-400">
          {filtered.length} {filtered.length === 1 ? 'location' : 'locations'}
        </span>
      </div>

      {loadingBranches && branches.length === 0 ? (
        <TableSkeleton rows={3} cols={5} />
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          keyExtractor={(b) => b.id}
          emptyState={
            <EmptyState
              icon={<MapPin className="h-5 w-5" />}
              title="No branches found"
              description="Add your first branch location or refine your search query."
            />
          }
          mobileCardRenderer={(row) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {row.name}
                    </span>
                    {row.isPrimary && <Badge variant="accent">Primary</Badge>}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {row.code} &middot; {row.city}, {row.state}
                  </p>
                </div>
                <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
                  {row.status}
                </Badge>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span>Mgr: {row.managerName}</span>
                {buildRowActions(row).length > 0 && (
                  <DropdownMenu
                    items={buildRowActions(row)}
                    trigger={
                      <Button variant="outline" size="xs">
                        Actions
                      </Button>
                    }
                  />
                )}
              </div>
            </div>
          )}
        />
      )}

      <BranchFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        branch={editingBranch}
        onSave={handleSave}
      />

      <ConfirmDialog
        open={Boolean(deletingBranch)}
        onClose={() => setDeletingBranch(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Remove branch location?"
        description={`Are you sure you want to remove "${deletingBranch?.name}"? This action cannot be undone.`}
        confirmLabel="Remove Branch"
      />
    </div>
  );
};
