import * as React from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Eye, MoreHorizontal, ShieldBan, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import {
  fetchPlatformBusinesses,
  updatePlatformBusinessStatusThunk,
} from '@/features/super-admin/slice/superAdminSlice';
import type { PlatformTenantSummary } from '@/types/superAdmin';
import type { BusinessStatus } from '@/types/tenant';
import { formatDate } from '@/utils/format';

const statusVariant: Record<BusinessStatus, BadgeVariant> = {
  active: 'success',
  pending_setup: 'warning',
  suspended: 'danger',
};

export const PlatformBusinessesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { businesses, loading } = useAppSelector((s) => s.superAdmin);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | BusinessStatus>('all');
  const [targetTenant, setTargetTenant] = React.useState<PlatformTenantSummary | null>(null);
  const [updating, setUpdating] = React.useState(false);

  React.useEffect(() => {
    void dispatch(fetchPlatformBusinesses());
  }, [dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return businesses.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.ownerName.toLowerCase().includes(q) ||
        b.ownerEmail.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
      );
    });
  }, [businesses, search, statusFilter]);

  const handleConfirmToggleStatus = async () => {
    if (!targetTenant) return;
    const nextStatus: BusinessStatus =
      targetTenant.status === 'suspended' ? 'active' : 'suspended';
    setUpdating(true);
    const res = await dispatch(
      updatePlatformBusinessStatusThunk({ tenantId: targetTenant.id, status: nextStatus }),
    );
    setUpdating(false);

    if (updatePlatformBusinessStatusThunk.fulfilled.match(res)) {
      toast.success(
        `${targetTenant.name} ${nextStatus === 'suspended' ? 'suspended' : 'reactivated'}`,
      );
      setTargetTenant(null);
    } else {
      toast.error(res.payload?.message ?? 'Failed to update tenant status');
    }
  };

  const columns: TableColumn<PlatformTenantSummary>[] = [
    {
      key: 'business',
      header: 'Business',
      cell: (row) => (
        <div>
          <Link
            to={`/platform/businesses/${row.id}`}
            className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
          >
            {row.name}
          </Link>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {row.category} &middot; {row.country}
          </p>
        </div>
      ),
    },
    {
      key: 'owner',
      header: 'Business Owner',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{row.ownerName}</p>
          <p className="text-slate-500 dark:text-zinc-400">{row.ownerEmail}</p>
        </div>
      ),
    },
    {
      key: 'scale',
      header: 'Users / Branches',
      cell: (row) => (
        <span className="text-xs text-slate-700 dark:text-zinc-300">
          {row.employeeCount} staff &middot; {row.branchCount} branches
        </span>
      ),
    },
    {
      key: 'plan',
      header: 'Plan',
      cell: (row) => <Badge variant="neutral">{row.planName}</Badge>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <Badge variant={statusVariant[row.status]} dot>
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'created',
      header: 'Created',
      cell: (row) => (
        <span className="text-xs text-slate-500 dark:text-zinc-400">
          {formatDate(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => {
        const items: DropdownItem[] = [
          {
            id: 'inspect',
            label: 'View Business Details',
            icon: <Eye className="h-3.5 w-3.5" />,
            onClick: () => undefined,
          },
          {
            id: 'toggle',
            label: row.status === 'suspended' ? 'Activate Tenant' : 'Suspend Tenant',
            icon:
              row.status === 'suspended' ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <ShieldBan className="h-3.5 w-3.5" />
              ),
            danger: row.status !== 'suspended',
            onClick: () => setTargetTenant(row),
          },
        ];

        return (
          <div className="flex items-center justify-end gap-1">
            <Link to={`/platform/businesses/${row.id}`}>
              <Button variant="ghost" size="xs">
                Inspect
              </Button>
            </Link>
            <DropdownMenu
              items={items.slice(1)}
              trigger={
                <Button variant="ghost" size="xs" aria-label={`Tenant actions for ${row.name}`}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              }
            />
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform Businesses"
        description="Inspect tenant workspaces, ownership, plan assignments, and operational status."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search businesses by name, owner, or category..."
          className="sm:w-80"
        />
        <div className="w-full sm:w-48">
          <Select
            aria-label="Filter tenants by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | BusinessStatus)}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'active', label: 'Active' },
              { value: 'pending_setup', label: 'Pending Setup' },
              { value: 'suspended', label: 'Suspended' },
            ]}
          />
        </div>
      </div>

      {loading && businesses.length === 0 ? (
        <TableSkeleton rows={4} cols={6} />
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          keyExtractor={(b) => b.id}
          emptyState={
            <EmptyState
              icon={<Briefcase className="h-5 w-5" />}
              title="No matching tenants"
              description="No wholesale businesses matched your filter criteria."
            />
          }
          mobileCardRenderer={(row) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Link
                    to={`/platform/businesses/${row.id}`}
                    className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
                  >
                    {row.name}
                  </Link>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {row.ownerName} &middot; {row.planName}
                  </p>
                </div>
                <Badge variant={statusVariant[row.status]} dot>
                  {row.status}
                </Badge>
              </div>
              <div className="flex justify-end gap-2">
                <Link to={`/platform/businesses/${row.id}`}>
                  <Button variant="outline" size="xs">
                    Details
                  </Button>
                </Link>
              </div>
            </div>
          )}
        />
      )}

      <ConfirmDialog
        open={Boolean(targetTenant)}
        onClose={() => setTargetTenant(null)}
        onConfirm={handleConfirmToggleStatus}
        loading={updating}
        variant={targetTenant?.status === 'suspended' ? 'primary' : 'danger'}
        title={
          targetTenant?.status === 'suspended'
            ? 'Reactivate business tenant?'
            : 'Suspend business tenant?'
        }
        description={
          targetTenant?.status === 'suspended'
            ? `Members of "${targetTenant?.name}" will regain access to their workspace.`
            : `Suspending "${targetTenant?.name}" blocks workspace access for all employees until reactivated.`
        }
        confirmLabel={targetTenant?.status === 'suspended' ? 'Activate Tenant' : 'Suspend Tenant'}
      />
    </div>
  );
};
