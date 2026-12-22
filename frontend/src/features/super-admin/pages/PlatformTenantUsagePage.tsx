import * as React from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchPlatformUsage } from '@/features/super-admin/slice/superAdminSlice';
import type { PlatformTenantUsageRow } from '@/types/superAdmin';
import { formatDateTime } from '@/utils/format';

export const PlatformTenantUsagePage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { usageRows, loading } = useAppSelector((s) => s.superAdmin);

  const [search, setSearch] = React.useState('');
  const [planFilter, setPlanFilter] = React.useState('all');

  const reload = React.useCallback(() => {
    void dispatch(fetchPlatformUsage());
  }, [dispatch]);

  React.useEffect(() => {
    reload();
  }, [reload]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return usageRows.filter((row) => {
      if (planFilter !== 'all' && row.planName !== planFilter) return false;
      if (!q) return true;
      return (
        row.tenantName.toLowerCase().includes(q) ||
        row.tenantId.toLowerCase().includes(q) ||
        row.timezone.toLowerCase().includes(q)
      );
    });
  }, [planFilter, search, usageRows]);

  if (loading && usageRows.length === 0) return <PageSkeleton />;

  const columns: TableColumn<PlatformTenantUsageRow>[] = [
    {
      key: 'tenant',
      header: 'Tenant & Plan',
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{r.tenantName}</p>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
            <Badge variant="neutral">{r.planName}</Badge>
            <span>{r.currency}</span>
            <span>•</span>
            <span>{r.timezone}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'org',
      header: 'Org Footprint',
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div>
            {r.employeeCount} employees • {r.branchCount} branches
          </div>
          <div className="text-slate-500">
            {r.warehouseCount} warehouses • {r.skuCount} SKUs
          </div>
        </div>
      ),
    },
    {
      key: 'ops',
      header: 'Operations Volume',
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div>
            SO: {r.salesOrderCount} • PO: {r.purchaseOrderCount} • Inv: {r.invoiceCount}
          </div>
          <div className="text-slate-500">Deliveries: {r.deliveryTaskCount}</div>
        </div>
      ),
    },
    {
      key: 'automation',
      header: 'Automation & Comms',
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div>Executions: {r.automationExecutionCount}</div>
          <div className="text-slate-500">
            Logs: {r.communicationLogCount} • Events: {r.domainEventCount}
          </div>
        </div>
      ),
    },
    {
      key: 'activity',
      header: 'Last Activity',
      cell: (r) => <span className="text-xs text-slate-500">{formatDateTime(r.lastActivityAt)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tenant Usage & Quota Monitoring"
        description="Aggregate platform resource utilization across wholesale tenants."
        badge={
          <Badge variant="success" dot>
            Zero PII / Financial Isolation
          </Badge>
        }
        actions={
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={reload}
          >
            Refresh Usage
          </Button>
        }
      />

      <AlertBanner
        variant="info"
        title="Privacy Boundary Enforced"
        message="This Super Admin endpoint returns only aggregate operational counts and timestamps per tenant. Customer names, supplier contacts, invoices values, and General Ledger balances are strictly excluded."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-xs">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Filter by tenant or timezone..."
          />
        </div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <Select value={planFilter} onChange={(e) => setPlanFilter(e.target.value)}>
            <option value="all">All Plans</option>
            <option value="Starter">Starter</option>
            <option value="Growth">Growth</option>
            <option value="Enterprise">Enterprise</option>
          </Select>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filtered}
        keyExtractor={(r) => r.tenantId}
        emptyState={
          <EmptyState
            title="No tenant usage metrics matched"
            description="Adjust your search filter to inspect tenant footprint counts."
          />
        }
      />
    </div>
  );
};
