import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  Eye,
  MoreHorizontal,
  Pencil,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { EditEmployeeModal } from '@/features/employees/components/EditEmployeeModal';
import { EmployeeDetailModal } from '@/features/employees/components/EmployeeDetailModal';
import {
  fetchEmployees,
  setEmployeeFilters,
  setEmployeePage,
  toggleEmployeeStatusThunk,
  updateEmployeeThunk,
} from '@/features/employees/slice/employeeSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchRoles } from '@/features/roles/slice/roleSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchBranches } from '@/features/tenants/slice/tenantSlice';
import type { Employee, UpdateEmployeePayload } from '@/types/employee';
import { formatDate } from '@/utils/format';

const DEPARTMENT_FILTERS = [
  'Executive',
  'Operations',
  'Sales',
  'Procurement',
  'Warehouse',
  'Finance',
  'Logistics',
  'Administration',
];

export const EmployeesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant, branches } = useTenant();
  const { can } = usePermission();

  const { items, total, page, pageSize, totalPages, filters, loading } = useAppSelector(
    (s) => s.employees,
  );
  const roles = useAppSelector((s) => s.roles.items);

  const [viewingEmp, setViewingEmp] = React.useState<Employee | null>(null);
  const [editingEmp, setEditingEmp] = React.useState<Employee | null>(null);
  const [statusTarget, setStatusTarget] = React.useState<Employee | null>(null);
  const [toggling, setToggling] = React.useState(false);

  React.useEffect(() => {
    if (!activeTenantId) return;
    if (can('roles.view')) {
      void dispatch(fetchRoles(activeTenantId));
    }
    if (can('branches.view')) {
      void dispatch(fetchBranches(activeTenantId));
    }
  }, [activeTenantId, can, dispatch]);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchEmployees({
        tenantId: activeTenantId,
        params: {
          ...filters,
          page,
          pageSize,
        },
      }),
    );
  }, [activeTenantId, filters, page, pageSize, dispatch]);

  const handleSaveEmployee = async (employeeId: string, payload: UpdateEmployeePayload) => {
    if (!activeTenantId) return;
    const res = await dispatch(
      updateEmployeeThunk({ tenantId: activeTenantId, employeeId, payload }),
    );
    if (updateEmployeeThunk.fulfilled.match(res)) {
      toast.success('Employee updated successfully');
    } else {
      toast.error(res.payload?.message ?? 'Failed to update employee');
      throw new Error('Failed');
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!activeTenantId || !statusTarget) return;
    const nextStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    setToggling(true);
    const res = await dispatch(
      toggleEmployeeStatusThunk({
        tenantId: activeTenantId,
        employeeId: statusTarget.id,
        status: nextStatus,
      }),
    );
    setToggling(false);

    if (toggleEmployeeStatusThunk.fulfilled.match(res)) {
      toast.success(
        `${statusTarget.fullName} marked as ${nextStatus === 'active' ? 'Active' : 'Inactive'}`,
      );
      setStatusTarget(null);
    } else {
      toast.error(res.payload?.message ?? 'Unable to update employee status');
    }
  };

  const buildRowActions = (emp: Employee): DropdownItem[] => {
    const actions: DropdownItem[] = [
      {
        id: 'view',
        label: 'View Details',
        icon: <Eye className="h-3.5 w-3.5" />,
        onClick: () => setViewingEmp(emp),
      },
    ];
    if (can('employees.update')) {
      actions.push({
        id: 'edit',
        label: 'Edit Employee',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => setEditingEmp(emp),
      });
    }
    if (can('employees.deactivate') && !emp.isOwner) {
      actions.push({
        id: 'toggle-status',
        label: emp.status === 'active' ? 'Deactivate Access' : 'Activate Access',
        icon:
          emp.status === 'active' ? (
            <UserX className="h-3.5 w-3.5" />
          ) : (
            <UserCheck className="h-3.5 w-3.5" />
          ),
        danger: emp.status === 'active',
        dividerBefore: true,
        onClick: () => setStatusTarget(emp),
      });
    }
    return actions;
  };

  const columns: TableColumn<Employee>[] = [
    {
      key: 'employee',
      header: 'Employee',
      cell: (row) => (
        <div className="flex items-center gap-3">
          <Avatar src={row.avatarUrl} name={row.fullName} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900 dark:text-zinc-100">
              {row.fullName}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-zinc-400">{row.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      cell: (row) => (
        <span className="text-xs text-slate-600 dark:text-zinc-300 whitespace-nowrap">
          {row.phone}
        </span>
      ),
    },
    {
      key: 'role',
      header: 'Role & Department',
      cell: (row) => (
        <div>
          <Badge variant={row.isOwner ? 'accent' : 'neutral'}>{row.roleName}</Badge>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">{row.department}</p>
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
      key: 'joined',
      header: 'Date Joined',
      cell: (row) => (
        <span className="text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
          {formatDate(row.dateJoined, activeTenant?.preferences.dateFormat)}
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
            <Button variant="ghost" size="xs" aria-label={`Actions for ${row.fullName}`}>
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
        title="Employees"
        description="Manage wholesale team members, departments, assigned roles, and account status."
        actions={
          can('invitations.create') ? (
            <Link to="/app/team/invitations">
              <Button leftIcon={<UserPlus className="h-4 w-4" />}>Invite Employee</Button>
            </Link>
          ) : undefined
        }
      />

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchInput
          value={filters.search}
          onChange={(val) => dispatch(setEmployeeFilters({ search: val }))}
          placeholder="Search name, email, or phone..."
        />

        <Select
          aria-label="Filter by role"
          value={filters.roleId}
          onChange={(e) => dispatch(setEmployeeFilters({ roleId: e.target.value }))}
          options={[
            { value: 'all', label: 'All Roles' },
            ...roles.map((r) => ({ value: r.id, label: r.name })),
          ]}
        />

        <Select
          aria-label="Filter by department"
          value={filters.department}
          onChange={(e) => dispatch(setEmployeeFilters({ department: e.target.value }))}
          options={[
            { value: 'all', label: 'All Departments' },
            ...DEPARTMENT_FILTERS.map((d) => ({ value: d, label: d })),
          ]}
        />

        <Select
          aria-label="Filter by status"
          value={filters.status}
          onChange={(e) =>
            dispatch(setEmployeeFilters({ status: e.target.value as 'all' | 'active' | 'inactive' }))
          }
          options={[
            { value: 'all', label: 'All Statuses' },
            { value: 'active', label: 'Active Only' },
            { value: 'inactive', label: 'Inactive Only' },
          ]}
        />
      </div>

      {loading && items.length === 0 ? (
        <TableSkeleton rows={5} cols={6} />
      ) : (
        <>
          <DataTable
            data={items}
            columns={columns}
            keyExtractor={(emp) => emp.id}
            emptyState={
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="No employees match your filters"
                description="Try clearing search or filter criteria, or invite a new team member."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      dispatch(
                        setEmployeeFilters({
                          search: '',
                          roleId: 'all',
                          department: 'all',
                          status: 'all',
                        }),
                      )
                    }
                  >
                    Reset Filters
                  </Button>
                }
              />
            }
            mobileCardRenderer={(row) => (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={row.avatarUrl} name={row.fullName} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                        {row.fullName}
                      </p>
                      <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
                        {row.email}
                      </p>
                    </div>
                  </div>
                  <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
                    {row.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <Badge variant={row.isOwner ? 'accent' : 'neutral'}>{row.roleName}</Badge>
                    <span className="text-slate-500 dark:text-zinc-400">{row.department}</span>
                  </div>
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
            onPageChange={(nextPage) => dispatch(setEmployeePage(nextPage))}
          />
        </>
      )}

      <EmployeeDetailModal
        employee={viewingEmp}
        onClose={() => setViewingEmp(null)}
        onEdit={can('employees.update') ? (emp) => setEditingEmp(emp) : undefined}
      />

      <EditEmployeeModal
        employee={editingEmp}
        roles={roles}
        branches={branches}
        onClose={() => setEditingEmp(null)}
        onSave={handleSaveEmployee}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatusToggle}
        loading={toggling}
        variant={statusTarget?.status === 'active' ? 'danger' : 'primary'}
        title={
          statusTarget?.status === 'active'
            ? 'Deactivate employee access?'
            : 'Reactivate employee access?'
        }
        description={
          statusTarget?.status === 'active'
            ? `${statusTarget?.fullName} will immediately lose access to this business workspace.`
            : `${statusTarget?.fullName} will regain access with their assigned role (${statusTarget?.roleName}).`
        }
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
};
