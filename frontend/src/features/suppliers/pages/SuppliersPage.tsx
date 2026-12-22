import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  Eye,
  MoreHorizontal,
  Pencil,
  Plus,
  Truck,
  XCircle,
} from 'lucide-react';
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
import { supplierService } from '@/features/suppliers/services/supplierService';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import type { Supplier, SupplierListParams } from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { exportToCsv } from '@/utils/csv';
import { formatCurrency } from '@/utils/format';

export const SuppliersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { items, total, page, pageSize, totalPages, loading, error } = useAppSelector(
    (s) => s.suppliers,
  );

  const [filters, setFilters] = React.useState<SupplierListParams>({
    search: '',
    category: 'all',
    status: 'all',
    sortBy: 'recent',
    page: 1,
    pageSize: 8,
  });

  const [statusTarget, setStatusTarget] = React.useState<Supplier | null>(null);
  const [busy, setBusy] = React.useState(false);

  const loadSuppliers = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: filters }));
  }, [activeTenantId, filters, dispatch]);

  React.useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const handleConfirmToggle = async () => {
    if (!activeTenantId || !statusTarget) return;
    const nextStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    setBusy(true);
    try {
      await supplierService.updateSupplier(activeTenantId, statusTarget.id, { status: nextStatus });
      toast.success(`${statusTarget.name} marked as ${nextStatus}`);
      setStatusTarget(null);
      loadSuppliers();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update supplier status');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `suppliers-${activeTenant?.slug ?? 'export'}.csv`,
      ['Name', 'Code', 'Contact', 'Phone', 'Email', 'GSTIN', 'City', 'Outstanding', 'Status'],
      items.map((s) => [
        s.name,
        s.code,
        s.contactPerson,
        s.phone,
        s.email,
        s.tax.gstin ?? '',
        s.address.city,
        s.financial.outstandingBalance,
        s.status,
      ]),
    );
    toast.success(`Exported ${items.length} supplier(s)`);
  };

  const buildRowActions = (s: Supplier): DropdownItem[] => {
    const actions: DropdownItem[] = [
      {
        id: 'view',
        label: 'View Supplier Details',
        icon: <Eye className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/suppliers/${s.id}`),
      },
    ];
    if (can('suppliers.update')) {
      actions.push({
        id: 'edit',
        label: 'Edit Supplier',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/suppliers/${s.id}/edit`),
      });
      actions.push({
        id: 'toggle',
        label: s.status === 'active' ? 'Deactivate Supplier' : 'Activate Supplier',
        icon:
          s.status === 'active' ? (
            <XCircle className="h-3.5 w-3.5" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ),
        danger: s.status === 'active',
        dividerBefore: true,
        onClick: () => setStatusTarget(s),
      });
    }
    return actions;
  };

  const columns: TableColumn<Supplier>[] = [
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (row) => (
        <div>
          <Link
            to={`/app/suppliers/${row.id}`}
            className="font-medium text-slate-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400"
          >
            {row.name}
          </Link>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            {row.code} &middot; {row.category}
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{row.contactPerson}</p>
          <p className="text-slate-500 dark:text-zinc-400">
            {row.phone} &middot; {row.email}
          </p>
        </div>
      ),
    },
    {
      key: 'tax',
      header: 'GSTIN & Location',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-mono text-slate-800 dark:text-zinc-200">
            {row.tax.gstin || 'Unregistered'}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">
            {row.address.city}, {row.address.state}
          </p>
        </div>
      ),
    },
    {
      key: 'balance',
      header: 'Outstanding (Mock)',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-slate-900 dark:text-zinc-100">
            {formatCurrency(row.financial.outstandingBalance, currency)}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">{row.financial.paymentTerms}</p>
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
        title="Suppliers"
        description="Manage wholesale vendors, GST/payment terms, and supplied product mappings."
        actions={
          <>
            {can('suppliers.export') && (
              <Button
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportCsv}
                disabled={items.length === 0}
              >
                Export CSV
              </Button>
            )}
            {can('suppliers.create') && (
              <Link to="/app/suppliers/new">
                <Button leftIcon={<Plus className="h-4 w-4" />}>Add Supplier</Button>
              </Link>
            )}
          </>
        }
      />

      {error && <AlertBanner variant="danger" message={error} />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchInput
          value={filters.search ?? ''}
          onChange={(val) => setFilters((prev) => ({ ...prev, search: val, page: 1 }))}
          placeholder="Search name, code, GSTIN..."
          className="lg:col-span-2"
        />

        <Select
          aria-label="Filter suppliers by status"
          value={filters.status ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              status: e.target.value as SupplierListParams['status'],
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
          aria-label="Sort suppliers"
          value={filters.sortBy ?? 'recent'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              sortBy: e.target.value as SupplierListParams['sortBy'],
            }))
          }
          options={[
            { value: 'recent', label: 'Recently Added' },
            { value: 'name', label: 'Name (A–Z)' },
            { value: 'balance_desc', label: 'Outstanding: High to Low' },
          ]}
        />
      </div>

      {loading && items.length === 0 ? (
        <TableSkeleton rows={4} cols={6} />
      ) : (
        <>
          <DataTable
            data={items}
            columns={columns}
            keyExtractor={(s) => s.id}
            emptyState={
              <EmptyState
                icon={<Truck className="h-5 w-5" />}
                title="No suppliers found"
                description="Onboard your wholesale vendors and link them to catalogue products."
              />
            }
            mobileCardRenderer={(row) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link
                      to={`/app/suppliers/${row.id}`}
                      className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
                    >
                      {row.name}
                    </Link>
                    <p className="font-mono text-[11px] text-slate-500">
                      {row.code} &middot; {row.address.city}
                    </p>
                  </div>
                  <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
                    {row.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>{formatCurrency(row.financial.outstandingBalance, currency)}</span>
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
        onConfirm={handleConfirmToggle}
        loading={busy}
        variant={statusTarget?.status === 'active' ? 'danger' : 'primary'}
        title={
          statusTarget?.status === 'active' ? 'Deactivate supplier?' : 'Activate supplier?'
        }
        description={`${statusTarget?.name} will be marked ${statusTarget?.status === 'active' ? 'inactive' : 'active'} across procurement selectors.`}
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
};
