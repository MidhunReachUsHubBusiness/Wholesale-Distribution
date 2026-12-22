import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Eye, MoreHorizontal, Pencil, Plus, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { customerService } from '@/features/customers/services/customerService';
import { fetchCustomerGroups, fetchCustomers } from '@/features/customers/slice/customerSlice';
import type { Customer, CustomerListParams } from '@/features/customers/types/customer';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { exportToCsv } from '@/utils/csv';
import { formatCurrency } from '@/utils/format';

export const CustomersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { items, total, page, pageSize, totalPages, groups, loading, error } = useAppSelector(
    (s) => s.customers,
  );

  const [filters, setFilters] = React.useState<CustomerListParams>({
    search: '',
    groupId: 'all',
    customerType: 'all',
    status: 'all',
    sortBy: 'recent',
    page: 1,
    pageSize: 8,
  });
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchCustomerGroups(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const loadCustomers = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchCustomers({ tenantId: activeTenantId, params: filters }));
  }, [activeTenantId, filters, dispatch]);

  React.useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const allSelected = items.length > 0 && items.every((c) => selectedIds.includes(c.id));

  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : items.map((c) => c.id));
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleBulkToggle = async (status: 'active' | 'inactive') => {
    if (!activeTenantId || selectedIds.length === 0) return;
    await Promise.all(
      selectedIds.map((id) => customerService.updateCustomer(activeTenantId, id, { status })),
    );
    toast.success(`Updated ${selectedIds.length} customer(s) to ${status}`);
    setSelectedIds([]);
    loadCustomers();
  };

  const handleExportCsv = () => {
    exportToCsv(
      `customers-${activeTenant?.slug ?? 'export'}.csv`,
      [
        'Name',
        'Code',
        'Group',
        'Contact',
        'Phone',
        'Email',
        'GSTIN',
        'City',
        'Credit Limit',
        'Outstanding',
        'Status',
      ],
      items.map((c) => [
        c.name,
        c.code,
        c.groupName ?? '',
        c.contactPerson,
        c.phone,
        c.email,
        c.tax.gstin ?? '',
        c.billingAddress.city,
        c.financial.creditLimit,
        c.financial.outstandingBalance,
        c.status,
      ]),
    );
    toast.success(`Exported ${items.length} customer(s)`);
  };

  const buildActions = (c: Customer): DropdownItem[] => {
    const actions: DropdownItem[] = [
      {
        id: 'view',
        label: 'View Customer Details',
        icon: <Eye className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/customers/${c.id}`),
      },
    ];
    if (can('customers.update')) {
      actions.push({
        id: 'edit',
        label: 'Edit Customer',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => navigate(`/app/customers/${c.id}/edit`),
      });
    }
    return actions;
  };

  const columns: TableColumn<Customer>[] = [
    {
      key: 'select',
      header: <Checkbox aria-label="Select all customers" checked={allSelected} onChange={toggleAll} />,
      headerClassName: 'w-10',
      cell: (row) => (
        <Checkbox
          aria-label={`Select ${row.name}`}
          checked={selectedIds.includes(row.id)}
          onChange={() => toggleOne(row.id)}
        />
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (row) => (
        <div>
          <Link
            to={`/app/customers/${row.id}`}
            className="font-medium text-slate-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400"
          >
            {row.name}
          </Link>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            {row.code} &middot; {row.customerType}
          </p>
        </div>
      ),
    },
    {
      key: 'group',
      header: 'Group & Price Tier',
      cell: (row) => (
        <div className="text-xs">
          <Badge variant="neutral">{row.groupName ?? 'Ungrouped'}</Badge>
          <p className="mt-1 text-slate-500 dark:text-zinc-400">
            {row.pricing.defaultPriceLevel} ({row.pricing.discountPercent}% off)
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact & City',
      cell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-zinc-200">{row.contactPerson}</p>
          <p className="text-slate-500 dark:text-zinc-400">
            {row.phone} &middot; {row.billingAddress.city}
          </p>
        </div>
      ),
    },
    {
      key: 'credit',
      header: 'Credit & Balance (Mock)',
      cell: (row) => (
        <div className="text-xs whitespace-nowrap">
          <p className="font-semibold text-slate-900 dark:text-zinc-100">
            Bal: {formatCurrency(row.financial.outstandingBalance, currency)}
          </p>
          <p className="text-slate-500 dark:text-zinc-400">
            Limit: {formatCurrency(row.financial.creditLimit, currency)}
          </p>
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
        title="Customers"
        description="Manage wholesale retailers, dealers, credit limits, groups, and custom pricing tiers."
        actions={
          <>
            {can('customers.export') && (
              <Button
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportCsv}
                disabled={items.length === 0}
              >
                Export CSV
              </Button>
            )}
            {can('customers.create') && (
              <Link to="/app/customers/new">
                <Button leftIcon={<Plus className="h-4 w-4" />}>Add Customer</Button>
              </Link>
            )}
          </>
        }
      />

      {error && <AlertBanner variant="danger" message={error} />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SearchInput
          value={filters.search ?? ''}
          onChange={(val) => setFilters((prev) => ({ ...prev, search: val, page: 1 }))}
          placeholder="Search name, code, city, GSTIN..."
          className="lg:col-span-2"
        />

        <Select
          aria-label="Filter by customer group"
          value={filters.groupId ?? 'all'}
          onChange={(e) => setFilters((prev) => ({ ...prev, groupId: e.target.value, page: 1 }))}
          options={[
            { value: 'all', label: 'All Groups' },
            ...groups.map((g) => ({ value: g.id, label: g.name })),
          ]}
        />

        <Select
          aria-label="Filter by customer type"
          value={filters.customerType ?? 'all'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              customerType: e.target.value as CustomerListParams['customerType'],
              page: 1,
            }))
          }
          options={[
            { value: 'all', label: 'All Types' },
            { value: 'Retailer', label: 'Retailer' },
            { value: 'Wholesaler', label: 'Wholesaler' },
            { value: 'Distributor', label: 'Distributor' },
            { value: 'Dealer', label: 'Dealer' },
            { value: 'Individual', label: 'Individual' },
          ]}
        />

        <Select
          aria-label="Sort customers"
          value={filters.sortBy ?? 'recent'}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              sortBy: e.target.value as CustomerListParams['sortBy'],
            }))
          }
          options={[
            { value: 'recent', label: 'Recently Added' },
            { value: 'name', label: 'Name (A–Z)' },
            { value: 'balance_desc', label: 'Balance: High to Low' },
            { value: 'credit_desc', label: 'Credit Limit: High to Low' },
          ]}
        />
      </div>

      {selectedIds.length > 0 && can('customers.update') && (
        <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs dark:border-indigo-900 dark:bg-indigo-950/30">
          <span className="font-medium text-indigo-900 dark:text-indigo-200">
            {selectedIds.length} selected
          </span>
          <Button size="xs" variant="outline" onClick={() => void handleBulkToggle('active')}>
            Activate
          </Button>
          <Button size="xs" variant="outline" onClick={() => void handleBulkToggle('inactive')}>
            Deactivate
          </Button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <TableSkeleton rows={4} cols={7} />
      ) : (
        <>
          <DataTable
            data={items}
            columns={columns}
            keyExtractor={(c) => c.id}
            emptyState={
              <EmptyState
                icon={<Store className="h-5 w-5" />}
                title="No customers found"
                description="Add B2B retailers, dealers, or wholesale distributors to manage pricing and credit."
              />
            }
            mobileCardRenderer={(row) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link
                      to={`/app/customers/${row.id}`}
                      className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
                    >
                      {row.name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {row.code} &middot; {row.groupName ?? 'Ungrouped'}
                    </p>
                  </div>
                  <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
                    {row.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>{formatCurrency(row.financial.outstandingBalance, currency)}</span>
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
    </div>
  );
};
