import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
  Eye,
  Plus,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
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
import { Textarea } from '@/components/ui/Textarea';
import { env } from '@/config/env';
import { fileService } from '@/services/api/fileService';
import { fetchEmployees } from '@/features/employees/slice/employeeSlice';
import { fetchDispatches } from '@/features/fulfilment/slice/fulfilmentSlice';
import { logisticsService } from '@/features/logistics/services/logisticsService';
import { fetchDeliveries, fetchRoutes } from '@/features/logistics/slice/logisticsSlice';
import type {
  DeliveryStatus,
  DeliveryTask,
  ProofVerificationMethod,
} from '@/features/logistics/types/logistics';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/utils/format';

export const DELIVERY_STATUS_BADGE: Record<
  DeliveryStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  pending_assignment: 'neutral',
  assigned: 'info',
  out_for_delivery: 'info',
  partially_delivered: 'warning',
  rescheduled: 'warning',
  failed: 'danger',
  delivered: 'success',
  cancelled: 'danger',
};

export const DeliveriesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { deliveries, routes, loading, error } = useAppSelector((s) => s.logistics);
  const dispatches = useAppSelector((s) => s.fulfilment.dispatches);
  const employees = useAppSelector((s) => s.employees.items);

  const [statusFilter, setStatusFilter] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const [acting, setActing] = React.useState(false);

  // Create from Dispatch Modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [dispatchId, setDispatchId] = React.useState('');
  const [driverId, setDriverId] = React.useState('');
  const [routeId, setRouteId] = React.useState('');
  const [scheduledDate, setScheduledDate] = React.useState('2026-12-22');
  const [timeWindow, setTimeWindow] = React.useState('10:00 - 14:00');
  const [createNotes, setCreateNotes] = React.useState('');
  const [createKey, setCreateKey] = React.useState('');

  // Assign Driver Modal
  const [assignTarget, setAssignTarget] = React.useState<DeliveryTask | null>(null);
  const [assignEmpId, setAssignEmpId] = React.useState('');
  const [assignVehicle, setAssignVehicle] = React.useState('');

  // Fail / Reschedule Modal
  const [transitionTarget, setTransitionTarget] = React.useState<{
    task: DeliveryTask;
    action: 'failed' | 'reschedule' | 'cancel';
  } | null>(null);
  const [transitionReason, setTransitionReason] = React.useState('');
  const [rescheduleDate, setRescheduleDate] = React.useState('2026-12-23');
  const [rescheduleWindow, setRescheduleWindow] = React.useState('10:00 - 13:00');

  // POD Completion Modal
  const [podTarget, setPodTarget] = React.useState<DeliveryTask | null>(null);
  const [podMode, setPodMode] = React.useState<'full' | 'partial'>('full');
  const [recipientName, setRecipientName] = React.useState('');
  const [recipientPhone, setRecipientPhone] = React.useState('');
  const [proofType, setProofType] = React.useState<ProofVerificationMethod>('signed_challan');
  const [podFileName, setPodFileName] = React.useState('');
  const [podFileObj, setPodFileObj] = React.useState<File | null>(null);
  const [podNotes, setPodNotes] = React.useState('');
  const [partialQtys, setPartialQtys] = React.useState<Record<string, number>>({});
  const [podKey, setPodKey] = React.useState('');

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchDeliveries({
        tenantId: activeTenantId,
        params: { status: statusFilter, search },
      }),
    );
    void dispatch(fetchDispatches({ tenantId: activeTenantId, status: 'all' }));
    void dispatch(fetchRoutes(activeTenantId));
    void dispatch(
      fetchEmployees({ tenantId: activeTenantId, params: { status: 'active', pageSize: 50 } }),
    );
  }, [activeTenantId, statusFilter, search, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const eligibleDispatches = React.useMemo(() => {
    const activeDispatchIds = new Set(
      deliveries.filter((d) => d.status !== 'cancelled').map((d) => d.dispatchId),
    );
    return dispatches.filter(
      (d) =>
        ['ready_for_dispatch', 'dispatched', 'in_transit'].includes(d.status) &&
        !activeDispatchIds.has(d.id),
    );
  }, [dispatches, deliveries]);

  const activeDrivers = React.useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees],
  );

  const openCreateModal = () => {
    setDispatchId(eligibleDispatches[0]?.id ?? '');
    setDriverId(
      activeDrivers.find((e) => e.roleName === 'Delivery Staff')?.id ??
        activeDrivers[0]?.id ??
        '',
    );
    setRouteId('');
    setScheduledDate('2026-12-22');
    setTimeWindow('10:00 - 14:00');
    setCreateNotes('');
    setCreateKey(`dlv-ui-${Date.now()}`);
    setCreateOpen(true);
  };

  const handleCreateTask = async () => {
    if (!activeTenantId || !dispatchId) return;
    setActing(true);
    try {
      const created = await logisticsService.createDeliveryTask(activeTenantId, {
        dispatchId,
        assignedEmployeeId: driverId || undefined,
        routeId: routeId || undefined,
        scheduledDate,
        timeWindow,
        notes: createNotes,
        idempotencyKey: createKey,
      });
      toast.success(`Delivery task ${created.deliveryNumber} created.`);
      setCreateOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create delivery task');
    } finally {
      setActing(false);
    }
  };

  const handleAssignSubmit = async () => {
    if (!activeTenantId || !assignTarget || !assignEmpId) return;
    setActing(true);
    try {
      const updated = await logisticsService.assignDriver(activeTenantId, assignTarget.id, {
        employeeId: assignEmpId,
        vehicleNumber: assignVehicle,
      });
      toast.success(`Assigned ${updated.assignedEmployeeName} to ${updated.deliveryNumber}.`);
      setAssignTarget(null);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Assignment failed');
    } finally {
      setActing(false);
    }
  };

  const handleOutForDelivery = async (task: DeliveryTask) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      await logisticsService.updateDeliveryStatus(activeTenantId, task.id, {
        action: 'out_for_delivery',
        checkpointLocation: task.warehouseName,
      });
      toast.success(`${task.deliveryNumber} is now Out for Delivery.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Status update failed');
    } finally {
      setActing(false);
    }
  };

  const handleTransitionSubmit = async () => {
    if (!activeTenantId || !transitionTarget) return;
    setActing(true);
    try {
      await logisticsService.updateDeliveryStatus(activeTenantId, transitionTarget.task.id, {
        action: transitionTarget.action,
        reason: transitionReason,
        scheduledDate: transitionTarget.action === 'reschedule' ? rescheduleDate : undefined,
        timeWindow: transitionTarget.action === 'reschedule' ? rescheduleWindow : undefined,
      });
      toast.success(`${transitionTarget.task.deliveryNumber} updated.`);
      setTransitionTarget(null);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update delivery');
    } finally {
      setActing(false);
    }
  };

  const openPodModal = (task: DeliveryTask) => {
    const qtyMap: Record<string, number> = {};
    task.items.forEach((i) => {
      qtyMap[i.salesOrderItemId] = i.remainingQuantity;
    });
    setPartialQtys(qtyMap);
    setPodTarget(task);
    setPodMode('full');
    setRecipientName(task.customerName);
    setRecipientPhone('');
    setProofType('signed_challan');
    setPodFileName(env.apiMode === 'mock' ? `${task.challanNumber}-pod.pdf` : '');
    setPodFileObj(null);
    setPodNotes('');
    setPodKey(`pod-ui-${Date.now()}`);
  };

  const handlePodSubmit = async () => {
    if (!activeTenantId || !podTarget) return;
    setActing(true);
    try {
      let uploadedFileId: string | undefined;
      if (env.apiMode === 'api' && podFileObj) {
        const uploaded = await fileService.uploadTenantFile(activeTenantId, podFileObj, {
          category: 'deliveries',
          associatedModel: 'logistics.DeliveryTask',
          associatedObjectId: podTarget.id,
        });
        uploadedFileId = uploaded.id;
      }
      const updated = await logisticsService.completeDeliveryWithProof(
        activeTenantId,
        podTarget.id,
        {
          mode: podMode,
          recipientName,
          recipientPhoneMasked: recipientPhone || undefined,
          confirmationTime: new Date().toISOString(),
          proofType,
          notes: podNotes,
          attachmentFileId: uploadedFileId,
          attachment:
            env.apiMode === 'mock' && podFileName.trim()
              ? {
                  fileName: podFileName.trim(),
                  mimeType: 'application/pdf',
                  sizeLabel: '250 KB (Mock)',
                  mockStorageRef: `mock://pods/${activeTenantId}/${podFileName.trim()}`,
                  isMockUpload: true,
                  note: 'Mock attachment reference only; no file uploaded.',
                }
              : undefined,
          itemDeliveries:
            podMode === 'partial'
              ? podTarget.items.map((i) => ({
                  salesOrderItemId: i.salesOrderItemId,
                  deliveredQuantity: Number(partialQtys[i.salesOrderItemId] ?? 0),
                }))
              : undefined,
          idempotencyKey: podKey,
        },
      );
      toast.success(
        updated.status === 'delivered'
          ? `POD captured and ${updated.deliveryNumber} marked Delivered.`
          : `Partial delivery recorded for ${updated.deliveryNumber}.`,
      );
      setPodTarget(null);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'POD confirmation failed');
    } finally {
      setActing(false);
    }
  };

  const stats = React.useMemo(
    () => ({
      total: deliveries.length,
      activeTransit: deliveries.filter((d) =>
        ['assigned', 'out_for_delivery', 'partially_delivered'].includes(d.status),
      ).length,
      delivered: deliveries.filter((d) => d.status === 'delivered').length,
      exceptions: deliveries.filter((d) => ['failed', 'rescheduled'].includes(d.status)).length,
    }),
    [deliveries],
  );

  const columns: TableColumn<DeliveryTask>[] = [
    {
      key: 'dlv',
      header: 'Delivery & Shipment',
      cell: (t) => (
        <div>
          <Link
            to={`/app/logistics/deliveries/${t.id}`}
            className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {t.deliveryNumber}
          </Link>
          <p className="text-[11px] text-slate-500">
            {t.shipmentNumber} •{' '}
            <Link to={`/app/sales/orders/${t.salesOrderId}`} className="hover:underline">
              {t.orderNumber}
            </Link>
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Destination',
      cell: (t) => (
        <div>
          <p className="font-medium text-xs">{t.customerName}</p>
          <p className="text-[11px] text-slate-500">
            {t.deliveryAddress.city}, {t.deliveryAddress.state}
          </p>
        </div>
      ),
    },
    {
      key: 'driver',
      header: 'Assigned Driver & Route',
      cell: (t) => (
        <div className="text-xs">
          <p className="font-medium">{t.assignedEmployeeName || 'Unassigned'}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {t.routeNumber ? `${t.routeNumber} #${t.stopSequence ?? 1}` : t.vehicleNumber || '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Schedule',
      cell: (t) => (
        <div className="text-xs">
          <p>{formatDate(t.scheduledDate)}</p>
          <p className="text-[11px] text-slate-500">{t.timeWindow || 'Standard window'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (t) => (
        <div>
          <Badge variant={DELIVERY_STATUS_BADGE[t.status]} dot>
            <span className="capitalize">{t.status.replace(/_/g, ' ')}</span>
          </Badge>
          {t.proof && (
            <p className="mt-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
              POD: {t.proof.recipientName}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (t) => (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <Link to={`/app/logistics/deliveries/${t.id}`}>
            <Button size="xs" variant="ghost" leftIcon={<Eye className="h-3.5 w-3.5" />}>
              View
            </Button>
          </Link>
          {can('logistics.assign_driver') && !['delivered', 'cancelled'].includes(t.status) && (
            <Button
              size="xs"
              variant="outline"
              leftIcon={<UserCheck className="h-3.5 w-3.5" />}
              onClick={() => {
                setAssignTarget(t);
                setAssignEmpId(t.assignedEmployeeId ?? activeDrivers[0]?.id ?? '');
                setAssignVehicle(t.vehicleNumber ?? '');
              }}
            >
              Driver
            </Button>
          )}
          {can('logistics.update_delivery') &&
            ['assigned', 'rescheduled', 'partially_delivered'].includes(t.status) && (
              <Button
                size="xs"
                variant="outline"
                loading={acting}
                leftIcon={<Truck className="h-3.5 w-3.5" />}
                onClick={() => void handleOutForDelivery(t)}
              >
                Dispatch Run
              </Button>
            )}
          {can('logistics.update_delivery') &&
            ['assigned', 'out_for_delivery', 'partially_delivered', 'rescheduled'].includes(
              t.status,
            ) && (
              <>
                <Button
                  size="xs"
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => openPodModal(t)}
                >
                  POD
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setTransitionTarget({ task: t, action: 'failed' });
                    setTransitionReason('');
                  }}
                >
                  Fail
                </Button>
              </>
            )}
          {can('logistics.update_delivery') && ['failed', 'partially_delivered'].includes(t.status) && (
            <Button
              size="xs"
              variant="outline"
              leftIcon={<CalendarClock className="h-3.5 w-3.5" />}
              onClick={() => {
                setTransitionTarget({ task: t, action: 'reschedule' });
                setTransitionReason('Customer requested next-day slot');
              }}
            >
              Reschedule
            </Button>
          )}
          {can('logistics.update_delivery') && !['delivered', 'cancelled'].includes(t.status) && (
            <Button
              size="xs"
              variant="ghost"
              leftIcon={<XCircle className="h-3.5 w-3.5 text-rose-500" />}
              onClick={() => {
                setTransitionTarget({ task: t, action: 'cancel' });
                setTransitionReason('Delivery task cancelled by dispatcher');
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery Management"
        description="Assign drivers to existing fulfilment shipments, track transit attempts, and capture proof of delivery without duplicating stock or GL postings."
        actions={
          can('logistics.assign_driver') ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreateModal}>
              Create Delivery Task
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Logistics Error" message={error} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Delivery Tasks" value={stats.total} />
        <StatCard label="Active / In Transit" value={stats.activeTransit} />
        <StatCard label="Delivered (POD Confirmed)" value={stats.delivered} />
        <StatCard label="Exceptions / Rescheduled" value={stats.exceptions} />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search delivery #, shipment #, order #, customer, driver..."
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="sm:w-56"
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'pending_assignment', label: 'Pending Assignment' },
              { value: 'assigned', label: 'Assigned' },
              { value: 'out_for_delivery', label: 'Out for Delivery' },
              { value: 'partially_delivered', label: 'Partially Delivered' },
              { value: 'rescheduled', label: 'Rescheduled' },
              { value: 'failed', label: 'Failed Attempt' },
              { value: 'delivered', label: 'Delivered' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        </CardContent>
      </Card>

      {loading && deliveries.length === 0 ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<DeliveryTask>
              data={deliveries}
              columns={columns}
              keyExtractor={(t) => t.id}
              emptyState={
                <EmptyState
                  title="No delivery tasks"
                  description="Dispatch an order in Fulfilment or click Create Delivery Task to assign a shipment."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      {/* Create Delivery Task from Dispatch */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Delivery Task from Shipment"
        description="Links directly to an existing Fulfilment Dispatch Record without duplicating inventory or revenue postings."
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button loading={acting} disabled={!dispatchId} onClick={() => void handleCreateTask()}>
              Create Delivery
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {eligibleDispatches.length === 0 ? (
            <AlertBanner
              variant="info"
              title="No unassigned dispatches"
              message="All eligible dispatches already have delivery tasks or require preparation in Fulfilment."
            />
          ) : (
            <FormField label="Select Shipment / Dispatch" required>
              <Select
                value={dispatchId}
                onChange={(e) => setDispatchId(e.target.value)}
                options={eligibleDispatches.map((d) => ({
                  value: d.id,
                  label: `${d.shipmentNumber} (${d.orderNumber}) — ${d.customerName} [${d.status}]`,
                }))}
              />
            </FormField>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Assign Driver">
              <Select
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
                options={[
                  { value: '', label: 'Assign Later' },
                  ...activeDrivers.map((e) => ({
                    value: e.id,
                    label: `${e.fullName} (${e.roleName})`,
                  })),
                ]}
              />
            </FormField>
            <FormField label="Attach to Route (Optional)">
              <Select
                value={routeId}
                onChange={(e) => setRouteId(e.target.value)}
                options={[
                  { value: '', label: 'Standalone Task' },
                  ...routes
                    .filter((r) => ['planned', 'in_progress'].includes(r.status))
                    .map((r) => ({ value: r.id, label: `${r.routeNumber} — ${r.routeName}` })),
                ]}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Scheduled Date" required>
              <Input type="date" value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} />
            </FormField>
            <FormField label="Delivery Window">
              <Input value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Dispatcher Notes">
            <Textarea rows={2} value={createNotes} onChange={(e) => setCreateNotes(e.target.value)} />
          </FormField>
        </div>
      </Modal>

      {/* Assign / Reassign Driver */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Assign Driver — ${assignTarget?.deliveryNumber ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setAssignTarget(null)}>
              Cancel
            </Button>
            <Button loading={acting} disabled={!assignEmpId} onClick={() => void handleAssignSubmit()}>
              Save Assignment
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Active Employee / Driver" required>
            <Select
              value={assignEmpId}
              onChange={(e) => setAssignEmpId(e.target.value)}
              options={activeDrivers.map((e) => ({
                value: e.id,
                label: `${e.fullName} — ${e.roleName} (${e.branchName ?? 'HQ'})`,
              }))}
            />
          </FormField>
          <FormField label="Vehicle Number">
            <Input
              placeholder="MH-01-DL-4410"
              className="font-mono uppercase"
              value={assignVehicle}
              onChange={(e) => setAssignVehicle(e.target.value)}
            />
          </FormField>
        </div>
      </Modal>

      {/* Fail / Reschedule / Cancel */}
      <Modal
        open={Boolean(transitionTarget)}
        onClose={() => setTransitionTarget(null)}
        title={
          transitionTarget?.action === 'failed'
            ? `Record Failed Attempt — ${transitionTarget.task.deliveryNumber}`
            : transitionTarget?.action === 'reschedule'
              ? `Reschedule Delivery — ${transitionTarget.task.deliveryNumber}`
              : `Cancel Delivery — ${transitionTarget?.task.deliveryNumber ?? ''}`
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setTransitionTarget(null)}>
              Back
            </Button>
            <Button
              loading={acting}
              variant={transitionTarget?.action === 'cancel' ? 'danger' : 'primary'}
              onClick={() => void handleTransitionSubmit()}
            >
              Confirm Update
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {transitionTarget?.action === 'reschedule' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="New Delivery Date" required>
                <Input type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} />
              </FormField>
              <FormField label="Time Window">
                <Input value={rescheduleWindow} onChange={(e) => setRescheduleWindow(e.target.value)} />
              </FormField>
            </div>
          )}
          <FormField label="Reason / Notes" required>
            <Textarea
              rows={3}
              value={transitionReason}
              onChange={(e) => setTransitionReason(e.target.value)}
              placeholder="Specify operational reason (dock closed, customer requested tomorrow, etc.)"
            />
          </FormField>
        </div>
      </Modal>

      {/* Proof of Delivery Modal */}
      <Modal
        open={Boolean(podTarget)}
        onClose={() => setPodTarget(null)}
        size="lg"
        title={`Capture Proof of Delivery — ${podTarget?.deliveryNumber ?? ''}`}
        description="Completing delivery updates fulfilment and order status without modifying stock or accounting a second time."
        footer={
          <>
            <Button variant="outline" onClick={() => setPodTarget(null)}>
              Cancel
            </Button>
            <Button loading={acting} onClick={() => void handlePodSubmit()}>
              Confirm Delivery &amp; Save POD
            </Button>
          </>
        }
      >
        {podTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Completion Mode" required>
                <Select
                  value={podMode}
                  onChange={(e) => setPodMode(e.target.value as 'full' | 'partial')}
                  options={[
                    { value: 'full', label: 'Full Delivery (All Remaining Qty)' },
                    { value: 'partial', label: 'Partial Delivery' },
                  ]}
                />
              </FormField>
              <FormField label="Verification Method" required>
                <Select
                  value={proofType}
                  onChange={(e) => setProofType(e.target.value as ProofVerificationMethod)}
                  options={[
                    { value: 'signed_challan', label: 'Signed Delivery Challan' },
                    { value: 'photo_mock', label: 'Dock Photo Reference (Mock)' },
                    { value: 'otp_mock', label: 'Customer OTP Handshake (Mock)' },
                    { value: 'signature_mock', label: 'Digital Signature (Mock)' },
                  ]}
                />
              </FormField>
            </div>

            {podMode === 'partial' && (
              <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <p className="text-xs font-semibold">Specify Quantities Delivered Now</p>
                {podTarget.items.map((item) => (
                  <div key={item.salesOrderItemId} className="flex items-center justify-between gap-3 text-xs">
                    <span>
                      {item.productName} <span className="text-slate-400">(Rem: {item.remainingQuantity} {item.unitName})</span>
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={item.remainingQuantity}
                      className="w-24 font-mono"
                      value={partialQtys[item.salesOrderItemId] ?? 0}
                      onChange={(e) =>
                        setPartialQtys((prev) => ({
                          ...prev,
                          [item.salesOrderItemId]: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Received By (Recipient Name)" required>
                <Input value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
              </FormField>
              <FormField label="Recipient Phone (Masked)">
                <Input
                  placeholder="+91 ******4120"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                />
              </FormField>
            </div>

            {env.apiMode === 'api' ? (
              <FormField
                label="Signed POD / Proof Attachment (Cloud Upload)"
                hint="Optional PDF, JPEG, PNG, or WebP proof uploaded securely to Supabase Storage."
              >
                <div className="flex items-center gap-3">
                  <Input
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      setPodFileObj(f);
                      setPodFileName(f?.name ?? '');
                    }}
                  />
                </div>
              </FormField>
            ) : (
              <FormField
                label="POD Attachment Reference (Mock Upload Contract)"
                hint="Mock filename reference only — actual media upload requires signed cloud URLs in Django."
              >
                <Input
                  value={podFileName}
                  onChange={(e) => setPodFileName(e.target.value)}
                  className="font-mono"
                />
              </FormField>
            )}

            <FormField label="Handover Notes">
              <Textarea rows={2} value={podNotes} onChange={(e) => setPodNotes(e.target.value)} />
            </FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
