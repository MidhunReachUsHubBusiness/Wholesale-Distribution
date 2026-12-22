import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, MoreHorizontal, Pencil, Plus, Warehouse as WarehouseIcon, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { warehouseService } from '@/features/warehouses/services/warehouseService';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { Warehouse, WarehouseListParams } from '@/features/warehouses/types/warehouse';
import type { ApiError } from '@/types/api';

export const WarehousesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { items, total, page, pageSize, totalPages, loading, error } = useAppSelector(
    (s) => s.warehouses,
  );

  const [filters, setFilters] = React.useState<WarehouseListParams>({
    search: '',
    type: 'all',
    status: 'all',
    sortBy: 'recent',
    page: 1,
    pageSize: 8,
  });
  const [statusTarget, setStatusTarget] = React.useState<Warehouse | null>(null);
  const [busy, setBusy] = React.useState(false);

  const loadWarehouses = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: filters }));
  }, [activeTenantId, filters, dispatch]);

  React.useEffect(() => {
    loadWarehouses();
  }, [loadWarehouses]);

  const handleToggleStatus = async () => {
    if (!activeTenantId || !statusTarget) return;
    const nextStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    setBusy(true);
    try {
      await warehouseService.updateWarehouse(activeTenantId, statusTarget.id, { status: nextStatus });
      toast.success(`${statusTarget.name} marked ${nextStatus}`);
      setStatusTarget(null);
      loadWarehouses();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update warehouse status');
    } finally {
      setBusy(false);
    }
  };

  const buildActions = (w: Warehouse): DropdownItem[] => {
    const actions: DropdownItem[] = [
      {
        id: 'view',
        label: 'View Warehouse Details',
        icon: <Eye className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/warehouses/${w.id}`),
      },
    ];
    if (can('warehouses.update')) {
      actions.push({
        id: 'edit',
        label: 'Edit Warehouse',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/warehouses/${w.id}/edit`),
      });
      actions.push({
        id: 'toggle',
        label: w.status === 'active' ? 'Deactivate Warehouse' : 'Activate Warehouse',
        icon:
          w.status === 'active' ? (
            <XCircle className="h-3.5 w-3.5" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ),
        danger: w.status === 'active',
        dividerBefore: true,
        onClick: () => setStatusTarget(w),
      });
    }
    return actions;
  };

  const columns: TableColumn<Warehouse>[] = [
    {
      key: 'warehouse',
      header: 'Warehouse',
      cell: (row) => (
        <div>
          <div className="flex items-center gap-2">
            <Link
              to={`/app/warehouses/${row.id}`}
              className="font-medium text-slate-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400"
            >
              {row.name}
            </Link>
            {row.isDefault && <Badge variant="accent">Default</Badge>}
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
            {row.address.city}, {row.address.state}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">{row.address.country}</p>
        </div>
      ),
    },
    {
      key: 'manager',
      header: 'Assigned Manager',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">
            {row.managerName ?? row.contactPerson}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">{row.phone}</p>
        </div>
      ),
    },
    {
      key: 'counts',
      header: 'Locations / Products',
      cell: (row) => (
        <div className="text-xs text-slate-700 dark:text-zinc-300">
          <p>{row.locationCount} storage nodes</p>
          <p className="text-slate-500">{row.trackedProductCount} tracked SKUs</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => (
        <DropdownMenu
          items={buildActions(row)}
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
        title="Warehouses"
        description="Operate multiple storage facilities, assign managers, and organize Zone/Rack/Shelf/Bin hierarchies."
        actions={
          can('warehouses.create') ? (
            <Link to="/app/warehouses/new">
              <Button leftIcon={<Plus className="h-4 w-4" />}>Create Warehouse</Button>
            </Link>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" message={error} />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchInput
          value={filters.search ?? ''}
          onChange={(val) => setFilters((prev) => ({ ...prev, search: val, page: 1 }))}
          placeholder="Search name, code, city, manager..."
        />

        <Select
          aria-label="Filter by warehouse type"
          value={filters.type ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              type: e.target.value as WarehouseListParams['type'],
              page: 1,
            }))
          }
          options={[
            { value: 'all', label: 'All Types' },
            { value: 'Main', label: 'Main' },
            { value: 'Regional', label: 'Regional' },
            { value: 'Distribution Centre', label: 'Distribution Centre' },
            { value: 'Retail Store', label: 'Retail Store' },
            { value: 'Other', label: 'Other' },
          ]}
        />

        <Select
          aria-label="Filter by status"
          value={filters.status ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              status: e.target.value as WarehouseListParams['status'],
              page: 1,
            }))
          }
          options={[
            { value: 'all', label: 'All Statuses' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
        />

        <Select
          aria-label="Sort warehouses"
          value={filters.sortBy ?? 'recent'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              sortBy: e.target.value as WarehouseListParams['sortBy'],
            }))
          }
          options={[
            { value: 'recent', label: 'Recently Added' },
            { value: 'name', label: 'Name (A–Z)' },
            { value: 'locations', label: 'Storage Locations' },
          ]}
        />
      </div>

      {loading && items.length === 0 ? (
        <TableSkeleton rows={3} cols={6} />
      ) : (
        <>
          <DataTable
            data={items}
            columns={columns}
            keyExtractor={(w) => w.id}
            emptyState={
              <EmptyState
                icon={<WarehouseIcon className="h-5 w-5" />}
                title="No warehouses configured"
                description="Add your first main or regional warehouse to start tracking location-level inventory."
              />
            }
            mobileCardRenderer={(row) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link
                      to={`/app/warehouses/${row.id}`}
                      className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
                    >
                      {row.name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {row.code} &middot; {row.address.city}
                    </p>
                  </div>
                  <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
                    {row.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>{row.trackedProductCount} tracked SKUs</span>
                  <DropdownMenu
                    items={buildActions(row)}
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

          <Pagination
            page={page}
            totalPages={totalPages}
            totalItems={total}
            pageSize={pageSize}
            onPageChange={(next) => setFilters((prev) => ({ ...prev, page: next }))}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleToggleStatus}
        loading={busy}
        variant={statusTarget?.status === 'active' ? 'danger' : 'primary'}
        title={
          statusTarget?.status === 'active' ? 'Deactivate warehouse?' : 'Activate warehouse?'
        }
        description={`Change operational status of "${statusTarget?.name}" to ${statusTarget?.status === 'active' ? 'inactive' : 'active'}?`}
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
};
