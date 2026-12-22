import * as React from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { Clock, Play, Plus, Zap } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Textarea } from '@/components/ui/Textarea';
import {
  automationRuleSchema,
  type AutomationRuleFormValues,
} from '@/features/automation/schemas/automationSchemas';
import { automationService } from '@/features/automation/services/automationService';
import { fetchAutomationRules } from '@/features/automation/slice/automationSlice';
import type { AutomationRule } from '@/features/automation/types/automation';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDateTime } from '@/utils/format';

export const AutomationRulesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const canManage = can('automation.manage_rules');

  const { rules, loading, error } = useAppSelector((s) => s.automation);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [acting, setActing] = React.useState(false);
  const [asOfDate, setAsOfDate] = React.useState('2026-12-30');

  const loadRules = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchAutomationRules(activeTenantId));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadRules();
  }, [loadRules]);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<AutomationRuleFormValues>({
    resolver: zodResolver(automationRuleSchema),
    defaultValues: {
      name: '',
      description: '',
      triggerMode: 'event',
      triggerType: 'order.confirmed',
      enabled: true,
      daysThreshold: 30,
      minOrderValue: 0,
      actionType: 'notify_employee_role',
      targetRoleName: 'Warehouse Manager',
      channel: 'in_app',
      templateCode: 'internal_role_alert',
      maxRetries: 3,
      scheduleFrequency: 'daily',
    },
  });

  const triggerMode = watch('triggerMode');
  const actionType = watch('actionType');

  const openCreate = () => {
    reset({
      name: '',
      description: '',
      triggerMode: 'event',
      triggerType: 'order.confirmed',
      enabled: true,
      daysThreshold: 30,
      minOrderValue: 0,
      actionType: 'notify_employee_role',
      targetRoleName: 'Warehouse Manager',
      channel: 'in_app',
      templateCode: 'internal_role_alert',
      maxRetries: 3,
      scheduleFrequency: 'daily',
    });
    setCreateOpen(true);
  };

  const onSubmit = async (values: AutomationRuleFormValues) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const created = await automationService.createRule(activeTenantId, values);
      toast.success(`Created automation rule ${created.ruleCode}.`);
      setCreateOpen(false);
      loadRules();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not save rule');
    } finally {
      setActing(false);
    }
  };

  const handleToggle = async (rule: AutomationRule) => {
    if (!activeTenantId) return;
    try {
      const updated = await automationService.toggleRule(activeTenantId, rule.id);
      toast.success(`${updated.ruleCode} ${updated.enabled ? 'enabled' : 'paused'}.`);
      loadRules();
    } catch (err) {
      toast.error((err as ApiError).message || 'Toggle failed');
    }
  };

  const handleRunSchedules = async () => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const res = await automationService.runScheduledRules(activeTenantId, { asOfDate });
      toast.success(
        `Evaluated ${res.evaluationsRun} scheduled rules — generated ${res.executionsCreated} new execution(s).`,
      );
      loadRules();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not run scheduled checks');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<AutomationRule>[] = [
    {
      key: 'rule',
      header: 'Rule & Description',
      cell: (r) => (
        <div className="max-w-md">
          <p className="font-medium text-xs text-slate-900 dark:text-zinc-100">
            <span className="font-mono text-slate-400 mr-1.5">{r.ruleCode}</span>
            {r.name}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">{r.description}</p>
          {r.conditions.unsupportedConditionNote && (
            <p className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
              Note: {r.conditions.unsupportedConditionNote}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'trigger',
      header: 'Trigger',
      cell: (r) => (
        <div className="text-xs">
          <Badge variant={r.triggerMode === 'event' ? 'info' : 'warning'}>
            <span className="inline-flex items-center gap-1 capitalize">
              {r.triggerMode === 'event' ? <Zap className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
              {r.triggerMode}
            </span>
          </Badge>
          <p className="mt-1 font-mono text-[11px] text-slate-500">{r.triggerType}</p>
          {r.scheduleConfig && <p className="text-[10px] text-slate-400">{r.scheduleConfig.label}</p>}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action Target',
      cell: (r) => (
        <div className="text-xs">
          <p className="capitalize font-medium">{r.actionType.replace(/_/g, ' ')}</p>
          <p className="text-[11px] text-slate-500">
            {r.actionConfig.targetRoleName ||
              (r.actionConfig.channel ? `${r.actionConfig.channel.toUpperCase()} mock` : 'System Action')}
          </p>
        </div>
      ),
    },
    {
      key: 'runs',
      header: 'Runs',
      cell: (r) => (
        <div className="text-xs">
          <p className="font-mono font-semibold">{r.executionCount}</p>
          <p className="text-[10px] text-slate-400">
            {r.lastTriggeredAt ? formatDateTime(r.lastTriggeredAt) : 'Not yet triggered'}
          </p>
        </div>
      ),
    },
    {
      key: 'enabled',
      header: 'Active',
      className: 'text-right',
      cell: (r) => (
        <Switch
          checked={r.enabled}
          disabled={!canManage}
          onChange={() => void handleToggle(r)}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Automation Builder"
        description="Tenant-scoped event-driven and scheduled workflows decoupled from UI components. Durable workers execute in production via Django Celery."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/automation/executions">
              <Button size="sm" variant="outline">
                Execution History
              </Button>
            </Link>
            {canManage && (
              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                New Rule
              </Button>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Automation Error" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-600 dark:text-zinc-400">
            Simulate scheduled worker evaluation (Overdue Invoices, Inactive Customers, Delayed PO Deliveries, Low-Stock Scan) as of reference date:
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              aria-label="Schedule reference date"
            />
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                loading={acting}
                leftIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => void handleRunSchedules()}
              >
                Run Schedules
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {loading && rules.length === 0 ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<AutomationRule>
              data={rules}
              columns={columns}
              keyExtractor={(r) => r.id}
              emptyState={
                <EmptyState
                  title="No automation rules"
                  description="Create your first event-based or scheduled workflow rule."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        title="Create Workflow Automation Rule"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="rule-builder-form" loading={acting}>
              Save Rule
            </Button>
          </>
        }
      >
        <form id="rule-builder-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormField label="Rule Name" error={errors.name?.message} required>
            <Input placeholder="e.g. Notify Customer on Dispatch" {...register('name')} />
          </FormField>
          <FormField label="Description" error={errors.description?.message} required>
            <Textarea rows={2} {...register('description')} />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Trigger Mode" required>
              <Select
                options={[
                  { value: 'event', label: 'Event-Based' },
                  { value: 'scheduled', label: 'Scheduled Scan' },
                ]}
                {...register('triggerMode')}
              />
            </FormField>
            <FormField label="Trigger Event / Schedule" required>
              <Select
                options={
                  triggerMode === 'event'
                    ? [
                        { value: 'order.confirmed', label: 'New Sales Order Confirmed' },
                        { value: 'grn.completed', label: 'GRN Receipt Completed' },
                        { value: 'order.dispatched', label: 'Order Dispatched' },
                        { value: 'inventory.low_stock', label: 'Inventory Below Reorder Level' },
                        { value: 'delivery.completed', label: 'Delivery Completed (POD)' },
                        { value: 'delivery.failed', label: 'Delivery Attempt Failed' },
                      ]
                    : [
                        { value: 'schedule.invoice_overdue', label: 'Overdue Sales Invoices' },
                        { value: 'schedule.customer_inactive', label: 'Inactive Customers' },
                        { value: 'schedule.supplier_delivery_delayed', label: 'Delayed PO Deliveries' },
                        { value: 'schedule.low_inventory_scan', label: 'Low-Stock Periodic Scan' },
                      ]
                }
                {...register('triggerType')}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Workflow Action" required>
              <Select
                options={[
                  { value: 'notify_employee_role', label: 'Notify Internal Employee Role' },
                  { value: 'notify_customer', label: 'Send Customer Notification (Mock)' },
                  { value: 'notify_supplier', label: 'Send Supplier Notification (Mock)' },
                  { value: 'create_purchase_requisition', label: 'Draft Purchase Requisition' },
                  { value: 'create_customer_followup', label: 'Create Customer Follow-Up Task' },
                ]}
                {...register('actionType')}
              />
            </FormField>
            {actionType === 'notify_employee_role' ? (
              <FormField label="Target Role Name">
                <Select
                  options={[
                    { value: 'Warehouse Manager', label: 'Warehouse Manager' },
                    { value: 'Purchase Manager', label: 'Purchase Manager' },
                    { value: 'Sales Executive', label: 'Sales Executive' },
                    { value: 'Accountant', label: 'Accountant' },
                    { value: 'Delivery Staff', label: 'Delivery Staff' },
                    { value: 'Business Manager', label: 'Business Manager' },
                  ]}
                  {...register('targetRoleName')}
                />
              </FormField>
            ) : (
              <FormField label="Delivery Channel (Mock)">
                <Select
                  options={[
                    { value: 'whatsapp', label: 'WhatsApp Business (Mock)' },
                    { value: 'email', label: 'Email SMTP (Mock)' },
                    { value: 'sms', label: 'SMS Gateway (Mock)' },
                    { value: 'in_app', label: 'In-App Alert' },
                  ]}
                  {...register('channel')}
                />
              </FormField>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Days Threshold (Scheduled)">
              <Input type="number" min={0} {...register('daysThreshold')} />
            </FormField>
            <FormField label="Max Retries">
              <Input type="number" min={0} max={10} {...register('maxRetries')} />
            </FormField>
            <FormField label="Frequency (Scheduled)">
              <Select
                options={[
                  { value: 'hourly', label: 'Hourly' },
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly' },
                ]}
                {...register('scheduleFrequency')}
              />
            </FormField>
          </div>
        </form>
      </Modal>
    </div>
  );
};
