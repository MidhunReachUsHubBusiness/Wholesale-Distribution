import * as React from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Mail, MessageSquare, PhoneCall, Send, XCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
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
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Textarea } from '@/components/ui/Textarea';
import {
  sendCommunicationSchema,
  type SendCommunicationFormValues,
} from '@/features/communications/schemas/communicationsSchemas';
import { communicationsService } from '@/features/communications/services/communicationsService';
import {
  fetchCommunicationHistory,
  fetchFollowUpTasks,
} from '@/features/communications/slice/communicationsSlice';
import type {
  CommunicationDeliveryStatus,
  CommunicationLog,
  CustomerFollowUpTask,
} from '@/features/communications/types/communications';
import { fetchCustomers } from '@/features/customers/slice/customerSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSuppliers } from '@/features/suppliers/slice/supplierSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDateTime } from '@/utils/format';

const COMM_STATUS_BADGE: Record<
  CommunicationDeliveryStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  queued: 'info',
  mock_sent: 'success',
  skipped: 'warning',
  failed: 'danger',
};

export const CommunicationHistoryPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { history, followUpTasks, loading, error } = useAppSelector((s) => s.communications);
  const customers = useAppSelector((s) => s.customers.items);
  const suppliers = useAppSelector((s) => s.suppliers.items);

  const [tab, setTab] = React.useState<'history' | 'followups'>('history');
  const [channelFilter, setChannelFilter] = React.useState('all');
  const [recipientFilter, setRecipientFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const [sendOpen, setSendOpen] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [sendKey, setSendKey] = React.useState('');

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchCommunicationHistory({
        tenantId: activeTenantId,
        params: {
          channel: channelFilter,
          recipientType: recipientFilter,
          status: statusFilter,
          search,
        },
      }),
    );
    void dispatch(fetchFollowUpTasks(activeTenantId));
    void dispatch(fetchCustomers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchSuppliers({ tenantId: activeTenantId, params: { pageSize: 50 } }));
  }, [activeTenantId, channelFilter, recipientFilter, statusFilter, search, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<SendCommunicationFormValues>({
    resolver: zodResolver(sendCommunicationSchema),
    defaultValues: {
      recipientType: 'customer',
      recipientId: '',
      channel: 'whatsapp',
      templateCode: 'shipment_dispatched',
      subject: '',
      messageBody: '',
      sourceDocumentNumber: '',
    },
  });

  const recType = watch('recipientType');

  const openSendModal = () => {
    const firstParty = recType === 'supplier' ? suppliers[0] : customers[0];
    reset({
      recipientType: 'customer',
      recipientId: customers[0]?.id ?? firstParty?.id ?? '',
      channel: 'whatsapp',
      templateCode: 'shipment_dispatched',
      subject: 'Shipment Update',
      messageBody: 'Your wholesale shipment is scheduled for dispatch.',
      sourceDocumentNumber: '',
    });
    setSendKey(`comm-ui-${Date.now()}`);
    setSendOpen(true);
  };

  const onSend = async (values: SendCommunicationFormValues) => {
    if (!activeTenantId) return;
    setSending(true);
    try {
      const log = await communicationsService.sendMessage(activeTenantId, {
        ...values,
        idempotencyKey: sendKey,
      });
      if (log.deliveryStatus === 'mock_sent') {
        toast.success(`Logged mock ${log.channel.toUpperCase()} message (${log.messageNumber}).`);
      } else {
        toast.warning(
          `Message ${log.messageNumber} marked "${log.deliveryStatus}": ${log.failureReason ?? 'Blocked by consent/provider policy.'}`,
        );
      }
      setSendOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not dispatch notification');
    } finally {
      setSending(false);
    }
  };

  const handleFollowUpAction = async (
    task: CustomerFollowUpTask,
    action: 'complete' | 'dismiss',
  ) => {
    if (!activeTenantId) return;
    try {
      await communicationsService.followUpAction(activeTenantId, task.id, action);
      toast.success(`Follow-up task ${task.taskNumber} updated.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update follow-up task');
    }
  };

  const columns: TableColumn<CommunicationLog>[] = [
    {
      key: 'msg',
      header: 'Message #',
      cell: (l) => (
        <div>
          <p className="font-mono font-semibold text-xs">{l.messageNumber}</p>
          <p className="text-[11px] text-slate-500">{formatDateTime(l.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'recipient',
      header: 'Recipient',
      cell: (l) => (
        <div>
          <p className="font-medium text-xs">{l.recipientName}</p>
          <p className="text-[11px] text-slate-500 capitalize">
            {l.recipientType} • {l.recipientContact}
          </p>
        </div>
      ),
    },
    {
      key: 'channel',
      header: 'Channel (Mock)',
      cell: (l) => (
        <div className="inline-flex items-center gap-1.5 text-xs capitalize">
          {l.channel === 'email' ? (
            <Mail className="h-3.5 w-3.5 text-indigo-500" />
          ) : l.channel === 'sms' ? (
            <PhoneCall className="h-3.5 w-3.5 text-amber-500" />
          ) : (
            <MessageSquare className="h-3.5 w-3.5 text-emerald-500" />
          )}
          <span>{l.channel.replace('_', ' ')}</span>
        </div>
      ),
    },
    {
      key: 'content',
      header: 'Subject & Redacted Preview',
      cell: (l) => (
        <div className="max-w-md">
          <p className="font-medium text-xs">{l.subject}</p>
          <p className="line-clamp-2 text-[11px] text-slate-500">{l.bodyPreview}</p>
          {l.failureReason && (
            <p className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">
              {l.failureReason}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Trigger / Doc',
      cell: (l) => (
        <div className="font-mono text-[11px]">
          <p>{l.sourceDocumentNumber || '—'}</p>
          <p className="text-slate-500">{l.sourceEventType || 'manual'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Outcome',
      cell: (l) => (
        <Badge variant={COMM_STATUS_BADGE[l.deliveryStatus]} dot>
          <span className="capitalize">{l.deliveryStatus.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
  ];

  const followUpCols: TableColumn<CustomerFollowUpTask>[] = [
    {
      key: 'num',
      header: 'Task #',
      cell: (t) => <span className="font-mono font-semibold text-xs">{t.taskNumber}</span>,
    },
    { key: 'cust', header: 'Customer', cell: (t) => t.customerName },
    { key: 'assignee', header: 'Assigned To', cell: (t) => t.assignedEmployeeName || 'Sales' },
    { key: 'reason', header: 'Reason', cell: (t) => <span className="text-xs">{t.reason}</span> },
    {
      key: 'status',
      header: 'Status',
      cell: (t) => (
        <Badge
          variant={
            t.status === 'completed' ? 'success' : t.status === 'dismissed' ? 'neutral' : 'warning'
          }
          dot
        >
          <span className="capitalize">{t.status}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (t) =>
        can('communications.send') && t.status === 'open' ? (
          <div className="inline-flex gap-1">
            <Button
              size="xs"
              variant="outline"
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() => void handleFollowUpAction(t, 'complete')}
            >
              Complete
            </Button>
            <Button
              size="xs"
              variant="ghost"
              leftIcon={<XCircle className="h-3.5 w-3.5" />}
              onClick={() => void handleFollowUpAction(t, 'dismiss')}
            >
              Dismiss
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Communication History &amp; Follow-Ups"
        description="Unified customer, supplier, and internal staff message log. All WhatsApp, Email, and SMS deliveries in Phase 5 are simulated mock boundaries."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/app/communications/channels">
              <Button size="sm" variant="outline">
                Channels &amp; Consent
              </Button>
            </Link>
            {can('communications.send') && (
              <Button size="sm" leftIcon={<Send className="h-4 w-4" />} onClick={openSendModal}>
                Send Mock Message
              </Button>
            )}
          </div>
        }
      />

      <AlertBanner
        variant="info"
        title="Mock Communication Boundary"
        message="Messages below are recorded using frontend mock adapters and do not transmit real WhatsApp, Email, or SMS traffic until Django provider workers are connected."
      />

      {error && <AlertBanner variant="danger" title="Error loading logs" message={error} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Mock Messages Simulated"
          value={history.filter((h) => h.deliveryStatus === 'mock_sent').length}
        />
        <StatCard
          label="Skipped / Failed"
          value={history.filter((h) => ['skipped', 'failed'].includes(h.deliveryStatus)).length}
        />
        <StatCard
          label="Open Follow-Up Tasks"
          value={followUpTasks.filter((t) => t.status === 'open').length}
        />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            activeTab={tab}
            onChange={(id) => setTab(id as 'history' | 'followups')}
            className="border-b-0"
            items={[
              { id: 'history', label: 'Unified Message Log' },
              { id: 'followups', label: 'Customer Follow-Up Tasks' },
            ]}
          />
          {tab === 'history' && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Search ref, recipient, subject..." />
              <Select
                value={recipientFilter}
                onChange={(e) => setRecipientFilter(e.target.value)}
                className="w-40"
                options={[
                  { value: 'all', label: 'All Parties' },
                  { value: 'customer', label: 'Customers' },
                  { value: 'supplier', label: 'Suppliers' },
                  { value: 'employee', label: 'Employees' },
                ]}
              />
              <Select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="w-36"
                options={[
                  { value: 'all', label: 'All Channels' },
                  { value: 'whatsapp', label: 'WhatsApp' },
                  { value: 'email', label: 'Email' },
                  { value: 'sms', label: 'SMS' },
                  { value: 'in_app', label: 'In-App' },
                ]}
              />
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-36"
                options={[
                  { value: 'all', label: 'All Outcomes' },
                  { value: 'mock_sent', label: 'Mock Sent' },
                  { value: 'skipped', label: 'Skipped' },
                  { value: 'failed', label: 'Failed' },
                ]}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {tab === 'history' ? (
        loading && history.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable<CommunicationLog>
                data={history}
                columns={columns}
                keyExtractor={(l) => l.id}
                emptyState={
                  <EmptyState
                    title="No communication history"
                    description="Trigger an operational workflow or send a mock notification to populate this log."
                  />
                }
              />
            </CardContent>
          </Card>
        )
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<CustomerFollowUpTask>
              data={followUpTasks}
              columns={followUpCols}
              keyExtractor={(t) => t.id}
              emptyState={
                <EmptyState
                  title="No customer follow-up tasks"
                  description="Run the scheduled Inactive Customer automation rule to generate follow-up tasks from real order inactivity."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      <Modal
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        title="Send Operational Message (Mock Provider)"
        description="Respects tenant notification preferences and recipient channel opt-in settings. Sensitive tax IDs and tokens are sanitized."
        footer={
          <>
            <Button variant="outline" onClick={() => setSendOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="comm-send-form" loading={sending}>
              Simulate &amp; Log Send
            </Button>
          </>
        }
      >
        <form id="comm-send-form" onSubmit={handleSubmit(onSend)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Recipient Type" required>
              <Select
                options={[
                  { value: 'customer', label: 'Customer' },
                  { value: 'supplier', label: 'Supplier' },
                ]}
                {...register('recipientType', {
                  onChange: (e) => {
                    const nextType = e.target.value;
                    const first = nextType === 'supplier' ? suppliers[0]?.id : customers[0]?.id;
                    setValue('recipientId', first ?? '');
                  },
                })}
              />
            </FormField>
            <FormField label="Select Recipient" error={errors.recipientId?.message} required>
              <Select
                options={(recType === 'supplier' ? suppliers : customers).map((p) => ({
                  value: p.id,
                  label: p.name,
                }))}
                {...register('recipientId')}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Channel" required>
              <Select
                options={[
                  { value: 'whatsapp', label: 'WhatsApp Business (Mock)' },
                  { value: 'email', label: 'Email SMTP (Mock)' },
                  { value: 'sms', label: 'SMS Gateway (Mock)' },
                ]}
                {...register('channel')}
              />
            </FormField>
            <FormField label="Source Reference (Optional)">
              <Input placeholder="SO-2026-0098" className="font-mono" {...register('sourceDocumentNumber')} />
            </FormField>
          </div>
          <FormField label="Subject" error={errors.subject?.message} required>
            <Input {...register('subject')} />
          </FormField>
          <FormField label="Message Body" error={errors.messageBody?.message} required>
            <Textarea rows={3} {...register('messageBody')} />
          </FormField>
        </form>
      </Modal>
    </div>
  );
};
