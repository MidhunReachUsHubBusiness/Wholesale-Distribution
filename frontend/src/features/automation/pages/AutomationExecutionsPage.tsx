import * as React from 'react';
import { RefreshCw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { automationService } from '@/features/automation/services/automationService';
import {
  fetchAutomationExecutions,
  fetchDomainEvents,
} from '@/features/automation/slice/automationSlice';
import type {
  AutomationExecution,
  AutomationExecutionStatus,
  DomainEventRecord,
} from '@/features/automation/types/automation';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDateTime } from '@/utils/format';

const EXEC_STATUS_BADGE: Record<
  AutomationExecutionStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  queued: 'neutral',
  running: 'info',
  retrying: 'warning',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

export const AutomationExecutionsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const canRetry = can('automation.retry_execution');

  const { executions, events, loading, error } = useAppSelector((s) => s.automation);
  const [tab, setTab] = React.useState<'executions' | 'events'>('executions');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [modeFilter, setModeFilter] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const [acting, setActing] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchAutomationExecutions({
        tenantId: activeTenantId,
        params: { status: statusFilter, triggerMode: modeFilter, search },
      }),
    );
    void dispatch(fetchDomainEvents(activeTenantId));
  }, [activeTenantId, statusFilter, modeFilter, search, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAction = async (exec: AutomationExecution, action: 'retry' | 'cancel') => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const updated = await automationService.executionAction(activeTenantId, exec.id, action);
      toast.success(
        `Execution ${updated.executionNumber} is now ${updated.status} (attempt ${updated.attemptCount}).`,
      );
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || `Could not ${action} execution`);
    } finally {
      setActing(false);
    }
  };

  const execCols: TableColumn<AutomationExecution>[] = [
    {
      key: 'num',
      header: 'Execution #',
      cell: (e) => (
        <div>
          <p className="font-mono font-semibold text-xs">{e.executionNumber}</p>
          <p className="text-[11px] text-slate-500">{formatDateTime(e.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'rule',
      header: 'Workflow & Trigger',
      cell: (e) => (
        <div>
          <p className="font-medium text-xs">{e.ruleName}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {e.triggerType} • {e.sourceReference || e.sourceEntityId}
          </p>
        </div>
      ),
    },
    {
      key: 'attempts',
      header: 'Attempts',
      cell: (e) => (
        <div className="text-xs font-mono">
          <p>
            {e.attemptCount} / {e.maxRetries}
          </p>
          {e.nextRetryAt && (
            <p className="text-[10px] text-amber-600">Next: {formatDateTime(e.nextRetryAt)}</p>
          )}
        </div>
      ),
    },
    {
      key: 'outcome',
      header: 'Outcome / Failure Reason',
      cell: (e) => (
        <div className="max-w-sm text-xs">
          {e.failureReason ? (
            <p className="text-rose-600 dark:text-rose-400">{e.failureReason}</p>
          ) : (
            <p className="text-slate-600 dark:text-zinc-400">{e.outcomeSummary || '—'}</p>
          )}
          {e.generatedActionRefs.length > 0 && (
            <p className="mt-0.5 font-mono text-[10px] text-indigo-500">
              Refs: {e.generatedActionRefs.join(', ')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => (
        <Badge variant={EXEC_STATUS_BADGE[e.status]} dot>
          <span className="capitalize">{e.status}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (e) =>
        canRetry && !['succeeded', 'cancelled'].includes(e.status) ? (
          <div className="inline-flex gap-1">
            <Button
              size="xs"
              variant="outline"
              loading={acting}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void handleAction(e, 'retry')}
            >
              Retry
            </Button>
            <Button
              size="xs"
              variant="ghost"
              loading={acting}
              leftIcon={<XCircle className="h-3.5 w-3.5 text-rose-500" />}
              onClick={() => void handleAction(e, 'cancel')}
            >
              Cancel
            </Button>
          </div>
        ) : null,
    },
  ];

  const eventCols: TableColumn<DomainEventRecord>[] = [
    {
      key: 'time',
      header: 'Occurred At',
      cell: (ev) => <span className="text-xs">{formatDateTime(ev.occurredAt)}</span>,
    },
    {
      key: 'type',
      header: 'Event Type',
      cell: (ev) => (
        <div>
          <p className="font-mono font-semibold text-xs">{ev.eventType}</p>
          <p className="font-mono text-[10px] text-slate-400">{ev.correlationId}</p>
        </div>
      ),
    },
    {
      key: 'entity',
      header: 'Entity Reference',
      cell: (ev) => (
        <span className="font-mono text-xs">
          {ev.entityType} • {ev.entityNumber || ev.entityId}
        </span>
      ),
    },
    { key: 'actor', header: 'Actor', cell: (ev) => ev.actorName },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automation Executions &amp; Event Log"
        description="Monitor workflow runs, retry backoff attempts, idempotency keys, and immutable Phase 6-ready domain events."
      />

      {error && <AlertBanner variant="danger" title="Execution Monitor Error" message={error} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard label="Total Executions" value={executions.length} />
        <StatCard
          label="Succeeded"
          value={executions.filter((e) => e.status === 'succeeded').length}
        />
        <StatCard
          label="Retrying / Failed"
          value={executions.filter((e) => ['retrying', 'failed'].includes(e.status)).length}
        />
        <StatCard label="Domain Events Emitted" value={events.length} />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            activeTab={tab}
            onChange={(id) => setTab(id as 'executions' | 'events')}
            className="border-b-0"
            items={[
              { id: 'executions', label: 'Execution Queue & Retries' },
              { id: 'events', label: 'Domain Event Stream' },
            ]}
          />
          {tab === 'executions' && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Search exe #, rule, doc..." />
              <Select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                className="w-36"
                options={[
                  { value: 'all', label: 'All Modes' },
                  { value: 'event', label: 'Event' },
                  { value: 'scheduled', label: 'Scheduled' },
                ]}
              />
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-40"
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'succeeded', label: 'Succeeded' },
                  { value: 'retrying', label: 'Retrying' },
                  { value: 'failed', label: 'Failed' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {tab === 'executions' ? (
        loading && executions.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable<AutomationExecution>
                data={executions}
                columns={execCols}
                keyExtractor={(e) => e.id}
                emptyState={
                  <EmptyState
                    title="No automation executions"
                    description="Trigger an operational workflow or run scheduled automation checks."
                  />
                }
              />
            </CardContent>
          </Card>
        )
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<DomainEventRecord>
              data={events}
              columns={eventCols}
              keyExtractor={(ev) => ev.id}
              emptyState={
                <EmptyState
                  title="No domain events recorded"
                  description="Confirm an order, post a GRN, or complete a delivery to emit domain events."
                />
              }
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
};
