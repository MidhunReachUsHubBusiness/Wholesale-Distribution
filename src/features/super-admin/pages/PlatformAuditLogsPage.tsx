import * as React from 'react';
import { RefreshCw } from 'lucide-react';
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
import { fetchPlatformAuditLogs } from '@/features/super-admin/slice/superAdminSlice';
import type { PlatformAuditLogEntry } from '@/types/superAdmin';
import { formatDateTime } from '@/utils/format';

export const PlatformAuditLogsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { auditLogs, loading } = useAppSelector((s) => s.superAdmin);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');

  const loadLogs = React.useCallback(() => {
    void dispatch(
      fetchPlatformAuditLogs({
        search: search || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
      }),
    );
  }, [dispatch, search, statusFilter]);

  React.useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  if (loading && auditLogs.length === 0) return <PageSkeleton />;

  const columns: TableColumn<PlatformAuditLogEntry>[] = [
    {
      key: 'occurredAt',
      header: 'Timestamp',
      cell: (r) => (
        <span className="whitespace-nowrap text-xs text-slate-600 dark:text-zinc-300">
          {formatDateTime(r.occurredAt)}
        </span>
      ),
    },
    {
      key: 'eventType',
      header: 'Event',
      cell: (r) => (
        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800 dark:bg-zinc-800 dark:text-zinc-200">
          {r.eventType}
        </code>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      cell: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900 dark:text-zinc-100">{r.actorName}</p>
          <p className="text-slate-500">{r.actorEmail}</p>
        </div>
      ),
    },
    {
      key: 'target',
      header: 'Scope / Tenant',
      cell: (r) => (
        <span className="text-xs text-slate-700 dark:text-zinc-300">
          {r.targetTenantName ?? 'Platform-wide'}
        </span>
      ),
    },
    {
      key: 'summary',
      header: 'Summary',
      cell: (r) => <span className="text-xs text-slate-700 dark:text-zinc-300">{r.summary}</span>,
    },
    {
      key: 'status',
      header: 'Outcome',
      cell: (r) => (
        <Badge variant={r.status === 'success' ? 'success' : 'warning'}>{r.status}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Audit Logs"
        description="Chronological platform admin mutations across subscriptions, plans, integrations, and tenant lifecycle."
        actions={
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={loadLogs}
          >
            Refresh Logs
          </Button>
        }
      />

      <AlertBanner
        variant="info"
        message="Audit entries are captured on mock /platform/* administrative actions in memory. Production deployments require append-only immutable server logs."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-sm">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search event, actor, tenant, or summary..."
          />
        </div>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Outcomes</option>
          <option value="success">Success</option>
          <option value="warning">Warning</option>
        </Select>
      </div>

      <DataTable
        columns={columns}
        data={auditLogs}
        keyExtractor={(r) => r.id}
        emptyState={
          <EmptyState
            title="No audit events match this query"
            description="Perform a platform mutation (plan edit, subscription update, tenant status change) or clear filters."
          />
        }
      />
    </div>
  );
};
