import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Play, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import {
  scheduledReportSchema,
  type ScheduledReportFormValues,
} from '@/features/analytics/schemas/analyticsSchemas';
import { analyticsService } from '@/features/analytics/services/analyticsService';
import { fetchReportResources } from '@/features/analytics/slice/analyticsSlice';
import type {
  CustomReportDatasetId,
  CustomReportRunResponse,
  ExportAuditRecord,
  ScheduledReportDefinition,
} from '@/features/analytics/types/analytics';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { exportToCsv } from '@/utils/csv';
import { formatDateTime } from '@/utils/format';

export const CustomReportsExportsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { catalog, exportHistory, scheduledReports } = useAppSelector((s) => s.analytics);
  const [tab, setTab] = React.useState<'builder' | 'schedules'>('builder');
  const [datasetId, setDatasetId] = React.useState<CustomReportDatasetId>('sales_orders');
  const [selectedCols, setSelectedCols] = React.useState<string[]>([]);
  const [dateFrom, setDateFrom] = React.useState('2026-12-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [searchFilter, setSearchFilter] = React.useState('');
  const [preview, setPreview] = React.useState<CustomReportRunResponse | null>(null);
  const [running, setRunning] = React.useState(false);

  const [schOpen, setSchOpen] = React.useState(false);

  const loadResources = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchReportResources(activeTenantId));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadResources();
  }, [loadResources]);

  const activeSpec = React.useMemo(
    () => catalog?.datasets.find((d) => d.id === datasetId) ?? catalog?.datasets[0],
    [catalog, datasetId],
  );

  React.useEffect(() => {
    if (activeSpec) {
      setDatasetId(activeSpec.id);
      setSelectedCols(activeSpec.defaultColumns);
      setStatusFilter('all');
    }
  }, [activeSpec?.id]);

  const handleRunPreview = async () => {
    if (!activeTenantId || !activeSpec) return;
    setRunning(true);
    try {
      const res = await analyticsService.runCustomReport(activeTenantId, {
        dataset: activeSpec.id,
        columns: selectedCols,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        status: statusFilter,
        search: searchFilter || undefined,
      });
      setPreview(res);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not generate custom report');
    } finally {
      setRunning(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!activeTenantId || !activeSpec) return;
    setRunning(true);
    try {
      const res = await analyticsService.exportCustomReport(activeTenantId, {
        dataset: activeSpec.id,
        columns: selectedCols,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        status: statusFilter,
        search: searchFilter || undefined,
        format,
      });
      if (format === 'csv') {
        exportToCsv(res.filename, res.headers, res.rows);
      } else {
        const blob = new Blob([res.contentText], { type: res.mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      toast.success(`Audited export ${res.audit.exportNumber} generated (${res.audit.rowCount} rows).`);
      loadResources();
    } catch (err) {
      toast.error((err as ApiError).message || 'Export failed');
    } finally {
      setRunning(false);
    }
  };

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ScheduledReportFormValues>({
    resolver: zodResolver(scheduledReportSchema),
    defaultValues: {
      name: '',
      dataset: 'sales_invoices',
      format: 'csv',
      frequency: 'weekly',
      recipientsText: activeTenant?.email ?? '',
    },
  });

  const onCreateSchedule = async (values: ScheduledReportFormValues) => {
    if (!activeTenantId) return;
    const spec = catalog?.datasets.find((d) => d.id === values.dataset);
    setRunning(true);
    try {
      await analyticsService.createScheduledReport(activeTenantId, {
        name: values.name,
        dataset: values.dataset,
        columns: spec?.defaultColumns ?? [],
        format: values.format,
        frequency: values.frequency,
        recipients: values.recipientsText
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean),
      });
      toast.success('Mock scheduled report saved.');
      setSchOpen(false);
      loadResources();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to save schedule');
    } finally {
      setRunning(false);
    }
  };

  const handleScheduleAction = async (
    sch: ScheduledReportDefinition,
    action: 'toggle' | 'run-now',
  ) => {
    if (!activeTenantId) return;
    setRunning(true);
    try {
      const res = await analyticsService.scheduledReportAction(activeTenantId, sch.id, action);
      toast.success(
        action === 'run-now'
          ? `Executed ${sch.scheduleNumber} (${res.audit?.rowCount ?? 0} rows logged to Export Audit).`
          : `Schedule ${sch.scheduleNumber} ${res.schedule.enabled ? 'enabled' : 'paused'}.`,
      );
      loadResources();
    } catch (err) {
      toast.error((err as ApiError).message || 'Action failed');
    } finally {
      setRunning(false);
    }
  };

  const auditCols: TableColumn<ExportAuditRecord>[] = [
    {
      key: 'num',
      header: 'Export #',
      cell: (a) => (
        <div>
          <p className="font-mono font-semibold text-xs">{a.exportNumber}</p>
          <p className="text-[11px] text-slate-500">{formatDateTime(a.createdAt)}</p>
        </div>
      ),
    },
    { key: 'ds', header: 'Dataset & Format', cell: (a) => `${a.dataset} (${a.format.toUpperCase()})` },
    { key: 'req', header: 'Requested By', cell: (a) => a.requestedByName },
    { key: 'filters', header: 'Filters & TZ', cell: (a) => <span className="text-xs">{a.filtersSummary} • {a.timezone}</span> },
    { key: 'rows', header: 'Rows', className: 'text-right', cell: (a) => a.rowCount },
    { key: 'status', header: 'Status', cell: (a) => <Badge variant="success">{a.status}</Badge> },
  ];

  const schCols: TableColumn<ScheduledReportDefinition>[] = [
    {
      key: 'name',
      header: 'Schedule',
      cell: (s) => (
        <div>
          <p className="font-medium text-xs">{s.name}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {s.scheduleNumber} • {s.dataset} ({s.format.toUpperCase()})
          </p>
        </div>
      ),
    },
    { key: 'freq', header: 'Frequency & TZ', cell: (s) => `${s.frequency} (${s.timezone})` },
    { key: 'rec', header: 'Recipients', cell: (s) => <span className="text-xs">{s.recipients.join(', ')}</span> },
    {
      key: 'last',
      header: 'Last Mock Run',
      cell: (s) => (s.lastRunAt ? formatDateTime(s.lastRunAt) : 'Not run yet'),
    },
    {
      key: 'enabled',
      header: 'Active',
      cell: (s) => (
        <Switch
          checked={s.enabled}
          disabled={!can('analytics.export_reports')}
          onChange={() => void handleScheduleAction(s, 'toggle')}
        />
      ),
    },
    {
      key: 'act',
      header: 'Actions',
      className: 'text-right',
      cell: (s) =>
        can('analytics.export_reports') ? (
          <Button
            size="xs"
            variant="outline"
            loading={running}
            leftIcon={<Play className="h-3.5 w-3.5" />}
            onClick={() => void handleScheduleAction(s, 'run-now')}
          >
            Run Now (Mock)
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Custom Report Builder &amp; Exports"
        description={`Select from allowlisted tenant datasets (row cap: ${catalog?.maxExportRows ?? 1000}). All exports record requester, filters, timezone, and row counts.`}
      />

      <Tabs
        activeTab={tab}
        onChange={(id) => setTab(id as 'builder' | 'schedules')}
        items={[
          { id: 'builder', label: 'Ad-Hoc Report Builder' },
          { id: 'schedules', label: 'Scheduled Reports & Export Audit' },
        ]}
      />

      {tab === 'builder' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Allowlisted Dataset &amp; Field Selection</CardTitle>
              <CardDescription>
                Arbitrary columns or cross-tenant joins are blocked server-side and in the mock adapter.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!activeSpec ? (
                <AlertBanner
                  variant="warning"
                  title="No Permitted Datasets"
                  message="Your role lacks source dataset view permissions required to run custom reports."
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                    <FormField label="Dataset">
                      <Select
                        value={activeSpec.id}
                        onChange={(e) => setDatasetId(e.target.value as CustomReportDatasetId)}
                        options={(catalog?.datasets ?? []).map((d) => ({
                          value: d.id,
                          label: d.label,
                        }))}
                      />
                    </FormField>
                    <FormField label="From Date">
                      <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                    </FormField>
                    <FormField label="To Date">
                      <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                    </FormField>
                    <FormField label="Status Filter">
                      <Select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        options={[
                          { value: 'all', label: 'All Statuses' },
                          ...activeSpec.statuses
                            .filter((s) => s !== 'all')
                            .map((s) => ({ value: s, label: s.replace(/_/g, ' ') })),
                        ]}
                      />
                    </FormField>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                      Allowlisted Columns
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {activeSpec.fields.map((f) => (
                        <Checkbox
                          key={f.key}
                          label={f.label}
                          checked={selectedCols.includes(f.key)}
                          onChange={(checked) =>
                            setSelectedCols((prev) =>
                              checked ? [...prev, f.key] : prev.filter((k) => k !== f.key),
                            )
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <Input
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="Optional text filter..."
                      className="sm:w-64"
                    />
                    {can('analytics.build_reports') && (
                      <Button loading={running} onClick={() => void handleRunPreview()}>
                        Run Preview
                      </Button>
                    )}
                    {can('analytics.export_reports') && (
                      <>
                        <Button
                          variant="outline"
                          loading={running}
                          leftIcon={<Download className="h-4 w-4" />}
                          onClick={() => void handleExport('csv')}
                        >
                          Export Audited CSV
                        </Button>
                        <Button
                          variant="outline"
                          loading={running}
                          onClick={() => void handleExport('json')}
                        >
                          Export JSON
                        </Button>
                      </>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {preview && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>{preview.datasetLabel} Preview</CardTitle>
                    <CardDescription>
                      Showing {preview.rows.length} of {preview.totalMatchedRows} matched rows • TZ: {preview.timezone}
                    </CardDescription>
                  </div>
                  {preview.truncatedToLimit && (
                    <Badge variant="warning">Capped at {catalog?.maxExportRows} rows</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs dark:divide-zinc-800">
                  <thead className="bg-slate-50 dark:bg-zinc-900/50">
                    <tr>
                      {preview.columns.map((c) => (
                        <th key={c.key} className="px-3 py-2 text-left font-semibold">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {preview.rows.map((r, i) => (
                      <tr key={i}>
                        {preview.columns.map((c) => (
                          <td key={c.key} className="px-3 py-2 font-mono">
                            {String(r[c.key] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <AlertBanner
            variant="info"
            title="Mock Report Scheduler"
            message="Schedules simulate report generation on demand and log output to the Export Audit History. Production automated email delivery requires Django Celery Beat."
          />

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Scheduled Report Definitions</CardTitle>
                {can('analytics.export_reports') && (
                  <Button
                    size="sm"
                    leftIcon={<Plus className="h-4 w-4" />}
                    onClick={() => {
                      reset({
                        name: '',
                        dataset: 'sales_invoices',
                        format: 'csv',
                        frequency: 'weekly',
                        recipientsText: activeTenant?.email ?? '',
                      });
                      setSchOpen(true);
                    }}
                  >
                    New Schedule
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={scheduledReports}
                columns={schCols}
                keyExtractor={(s) => s.id}
                emptyState={<EmptyState title="No scheduled reports" description="Create a mock report schedule above." />}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Export Audit Log</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={exportHistory}
                columns={auditCols}
                keyExtractor={(a) => a.id}
                emptyState={<EmptyState title="No exports logged yet" description="Run an export or scheduled report to log an audit record." />}
              />
            </CardContent>
          </Card>
        </div>
      )}

      <Modal
        open={schOpen}
        onClose={() => setSchOpen(false)}
        title="New Scheduled Report (Mock)"
        footer={
          <>
            <Button variant="outline" onClick={() => setSchOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="sch-report-form" loading={running}>
              Save Schedule
            </Button>
          </>
        }
      >
        <form id="sch-report-form" onSubmit={handleSubmit(onCreateSchedule)} className="space-y-4">
          <FormField label="Schedule Name" error={errors.name?.message} required>
            <Input placeholder="e.g. Monthly Ledger Journal Archive" {...register('name')} />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Dataset" required>
              <Select
                options={(catalog?.datasets ?? []).map((d) => ({ value: d.id, label: d.label }))}
                {...register('dataset')}
              />
            </FormField>
            <FormField label="Frequency" required>
              <Select
                options={[
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'monthly', label: 'Monthly' },
                ]}
                {...register('frequency')}
              />
            </FormField>
            <FormField label="Format" required>
              <Select
                options={[
                  { value: 'csv', label: 'CSV' },
                  { value: 'json', label: 'JSON' },
                ]}
                {...register('format')}
              />
            </FormField>
          </div>
          <FormField label="Recipient Emails (comma-separated)" error={errors.recipientsText?.message} required>
            <Input {...register('recipientsText')} />
          </FormField>
        </form>
      </Modal>
    </div>
  );
};
