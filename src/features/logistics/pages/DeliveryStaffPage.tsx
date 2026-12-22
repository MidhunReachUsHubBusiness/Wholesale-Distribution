import * as React from 'react';
import { Link } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchDeliveryDrivers } from '@/features/logistics/slice/logisticsSlice';
import type { DeliveryStaffSummary } from '@/features/logistics/types/logistics';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export const DeliveryStaffPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { drivers, loading, error } = useAppSelector((s) => s.logistics);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchDeliveryDrivers(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const columns: TableColumn<DeliveryStaffSummary>[] = [
    {
      key: 'name',
      header: 'Staff Member',
      cell: (d) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{d.fullName}</p>
          <p className="text-[11px] text-slate-500">
            {d.roleName} {d.branchName ? `• ${d.branchName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      cell: (d) => (
        <div className="text-xs">
          <p>{d.phone}</p>
          <p className="text-slate-500">{d.email}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Employment',
      cell: (d) => (
        <Badge variant={d.status === 'active' ? 'success' : 'neutral'} dot>
          <span className="capitalize">{d.status}</span>
        </Badge>
      ),
    },
    {
      key: 'assigned',
      header: 'Assigned / Queued',
      className: 'text-right',
      cell: (d) => <span className="font-mono">{d.assignedCount}</span>,
    },
    {
      key: 'transit',
      header: 'Out for Delivery',
      className: 'text-right',
      cell: (d) => <span className="font-mono">{d.outForDeliveryCount}</span>,
    },
    {
      key: 'delivered',
      header: 'Delivered',
      className: 'text-right',
      cell: (d) => (
        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
          {d.deliveredCount}
        </span>
      ),
    },
    {
      key: 'failed',
      header: 'Failed',
      className: 'text-right',
      cell: (d) => <span className="font-mono text-rose-600">{d.failedCount}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery Staff & Fleet Assignments"
        description="Tenant-scoped delivery employees linked from Team Management and live dispatch assignments."
        actions={
          <Link to="/app/team/employees">
            <Button size="sm" variant="outline">
              Manage Employees
            </Button>
          </Link>
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading delivery staff" message={error} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Active Drivers"
          value={drivers.filter((d) => d.status === 'active').length}
        />
        <StatCard
          label="Active Drops Assigned"
          value={drivers.reduce((s, d) => s + d.assignedCount + d.outForDeliveryCount, 0)}
        />
        <StatCard
          label="Completed Deliveries"
          value={drivers.reduce((s, d) => s + d.deliveredCount, 0)}
        />
      </div>

      {loading && drivers.length === 0 ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<DeliveryStaffSummary>
              data={drivers}
              columns={columns}
              keyExtractor={(d) => d.employeeId}
              emptyState={
                <EmptyState
                  title="No delivery staff found"
                  description="Invite or assign employees to the Delivery Staff role in Team Management."
                />
              }
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
};
