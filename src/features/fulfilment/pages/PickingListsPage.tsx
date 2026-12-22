import * as React from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Plus, UserCheck } from 'lucide-react';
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
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchEmployees } from '@/features/employees/slice/employeeSlice';
import { fulfilmentService } from '@/features/fulfilment/services/fulfilmentService';
import { fetchPickingLists } from '@/features/fulfilment/slice/fulfilmentSlice';
import type { PickingItem, PickingList, PickingStatus } from '@/features/fulfilment/types/fulfilment';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchSalesOrders } from '@/features/sales/slice/salesSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

const PICK_BADGE: Record<PickingStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  pending: 'neutral',
  assigned: 'info',
  in_progress: 'warning',
  partially_picked: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export const PickingListsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { pickingLists, loading, error } = useAppSelector((s) => s.fulfilment);
  const orders = useAppSelector((s) => s.sales.orders);
  const employees = useAppSelector((s) => s.employees.items);

  const [statusFilter, setStatusFilter] = React.useState('all');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedOrderId, setSelectedOrderId] = React.useState('');
  const [assigneeId, setAssigneeId] = React.useState('');
  const [activePick, setActivePick] = React.useState<PickingList | null>(null);
  const [qtyEdits, setQtyEdits] = React.useState<Record<string, number>>({});
  const [unavailReason, setUnavailReason] = React.useState<Record<string, string>>({});
  const [acting, setActing] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchPickingLists({ tenantId: activeTenantId, status: statusFilter }));
    void dispatch(fetchSalesOrders({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(fetchEmployees({ tenantId: activeTenantId, params: { pageSize: 50, status: 'active' } }));
  }, [activeTenantId, statusFilter, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const eligibleOrders = React.useMemo(
    () =>
      orders.filter(
        (o) =>
          o.stockReserved &&
          ['confirmed', 'picking'].includes(o.status) &&
          !pickingLists.some((p) => p.salesOrderId === o.id && p.status !== 'cancelled'),
      ),
    [orders, pickingLists],
  );

  React.useEffect(() => {
    if (!selectedOrderId && eligibleOrders.length > 0) {
      setSelectedOrderId(eligibleOrders[0]!.id);
    }
  }, [eligibleOrders, selectedOrderId]);

  const openPickingModal = (pck: PickingList) => {
    setActivePick(pck);
    const map: Record<string, number> = {};
    for (const item of pck.items) {
      map[item.id] = item.pickedQuantity || item.requiredQuantity;
    }
    setQtyEdits(map);
  };

  const handleCreatePicking = async () => {
    if (!activeTenantId || !selectedOrderId) return;
    setActing(true);
    try {
      const created = await fulfilmentService.createPickingList(activeTenantId, {
        salesOrderId: selectedOrderId,
        assignedEmployeeId: assigneeId || undefined,
      });
      toast.success(`Picking List ${created.pickingNumber} generated.`);
      setCreateOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create picking list');
    } finally {
      setActing(false);
    }
  };

  const handleAssignPicker = async (employeeId: string) => {
    if (!activeTenantId || !activePick || !employeeId) return;
    setActing(true);
    try {
      const updated = await fulfilmentService.pickingAction(activeTenantId, activePick.id, 'assign', {
        employeeId,
      });
      setActivePick(updated);
      toast.success(`Assigned to ${updated.assignedEmployeeName}.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not assign picker');
    } finally {
      setActing(false);
    }
  };

  const handleUpdateLine = async (item: PickingItem, markUnavailable = false) => {
    if (!activeTenantId || !activePick) return;
    setActing(true);
    try {
      const updated = await fulfilmentService.pickingAction(
        activeTenantId,
        activePick.id,
        'update-item',
        {
          itemId: item.id,
          pickedQuantity: markUnavailable ? 0 : Number(qtyEdits[item.id] ?? item.requiredQuantity),
          markUnavailable,
          unavailabilityReason: unavailReason[item.id] || undefined,
        },
      );
      setActivePick(updated);
      toast.success(`Updated pick line for ${item.sku}.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update picked quantity');
    } finally {
      setActing(false);
    }
  };

  const handleCompletePicking = async () => {
    if (!activeTenantId || !activePick) return;
    setActing(true);
    try {
      const updated = await fulfilmentService.pickingAction(
        activeTenantId,
        activePick.id,
        'complete',
      );
      setActivePick(updated);
      toast.success(`Picking ${updated.pickingNumber} completed! Ready for packing.`);
      setActivePick(null);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not complete picking');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<PickingList>[] = [
    {
      key: 'pick',
      header: 'Picking List #',
      cell: (p) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {p.pickingNumber}
          </p>
          <p className="text-[11px] text-slate-500">Order {p.orderNumber}</p>
        </div>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (p) => p.customerName },
    { key: 'warehouse', header: 'Warehouse', cell: (p) => p.warehouseName },
    {
      key: 'picker',
      header: 'Assigned Picker',
      cell: (p) => p.assignedEmployeeName || 'Unassigned',
    },
    {
      key: 'progress',
      header: 'Picked / Required',
      cell: (p) => {
        const req = p.items.reduce((s, i) => s + i.requiredQuantity, 0);
        const picked = p.items.reduce((s, i) => s + i.pickedQuantity, 0);
        return (
          <span className="font-mono text-xs font-medium">
            {picked} / {req}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      cell: (p) => (
        <Badge variant={PICK_BADGE[p.status]}>
          <span className="capitalize">{p.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (p) => (
        <Button size="xs" variant="outline" onClick={() => openPickingModal(p)}>
          {p.status === 'completed' ? 'View Pick' : 'Pick Items'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Warehouse Picking Lists"
        description="Generate bin-level picking sheets from confirmed sales orders, assign warehouse staff, and confirm picked counts."
        actions={
          can('fulfilment.assign_picking') && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={eligibleOrders.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              Generate Picking List
            </Button>
          )
        }
      />

      {error && <AlertBanner variant="danger" title="Error loading picking lists" message={error} />}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="w-full sm:w-52">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'all', label: 'All Picking Lists' },
                { value: 'pending', label: 'Pending' },
                { value: 'assigned', label: 'Assigned' },
                { value: 'in_progress', label: 'In Progress' },
                { value: 'partially_picked', label: 'Partially Picked' },
                { value: 'completed', label: 'Completed' },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<PickingList>
              columns={columns}
              data={pickingLists}
              keyExtractor={(p) => p.id}
              emptyState={
                <EmptyState
                  title="No picking lists found"
                  description="Confirm a sales order to reserve stock and generate a warehouse picking list."
                />
              }
            />
          </CardContent>
        </Card>
      )}

      {/* Generate Picking List Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Generate Picking List"
        description="Select a confirmed sales order with reserved inventory."
        size="sm"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={acting}
              leftIcon={<ClipboardList className="h-3.5 w-3.5" />}
              onClick={() => void handleCreatePicking()}
            >
              Generate List
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Confirmed Sales Order" required>
            <Select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              options={eligibleOrders.map((o) => ({
                value: o.id,
                label: `${o.orderNumber} — ${o.customerName} (${o.reservedQuantity} rsvd)`,
              }))}
            />
          </FormField>
          <FormField label="Assign Picker Employee">
            <Select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              options={[
                { value: '', label: 'Leave unassigned' },
                ...employees.map((e) => ({ value: e.id, label: `${e.fullName} (${e.roleName})` })),
              ]}
            />
          </FormField>
        </div>
      </Modal>

      {/* Active Picking Workbench Modal */}
      <Modal
        open={Boolean(activePick)}
        onClose={() => setActivePick(null)}
        title={activePick ? `${activePick.pickingNumber} — ${activePick.orderNumber}` : 'Picking'}
        description={activePick ? `${activePick.warehouseName} • Customer: ${activePick.customerName}` : ''}
        size="xl"
        footer={
          activePick && (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              {can('fulfilment.perform_picking') &&
              !['completed', 'cancelled'].includes(activePick.status) ? (
                <Button
                  size="sm"
                  loading={acting}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => void handleCompletePicking()}
                >
                  Complete Picking
                </Button>
              ) : (
                <span />
              )}
              <Button variant="outline" size="sm" onClick={() => setActivePick(null)}>
                Close
              </Button>
            </div>
          )
        }
      >
        {activePick && (
          <div className="space-y-4 text-xs">
            {can('fulfilment.assign_picking') && activePick.status !== 'completed' && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <UserCheck className="h-4 w-4 text-indigo-600" />
                <span className="font-medium">Assigned Picker:</span>
                <div className="w-60">
                  <Select
                    value={activePick.assignedEmployeeId ?? ''}
                    onChange={(e) => void handleAssignPicker(e.target.value)}
                    options={[
                      { value: '', label: 'Select warehouse employee...' },
                      ...employees.map((e) => ({ value: e.id, label: e.fullName })),
                    ]}
                  />
                </div>
              </div>
            )}

            <div className="space-y-3">
              {activePick.items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-200 p-3 space-y-2 dark:border-zinc-800"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-zinc-100">
                        {item.productName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {item.sku} • Bin: {item.storageLocationPath || 'General Floor'}
                      </p>
                    </div>
                    <Badge
                      variant={
                        item.status === 'picked'
                          ? 'success'
                          : item.status === 'unavailable'
                            ? 'danger'
                            : 'info'
                      }
                    >
                      Picked: {item.pickedQuantity} / {item.requiredQuantity} {item.unitName}
                    </Badge>
                  </div>

                  {activePick.status !== 'completed' && can('fulfilment.perform_picking') && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end pt-1">
                      <div className="sm:col-span-3">
                        <FormField label="Picked Qty">
                          <Input
                            type="number"
                            min={0}
                            max={item.requiredQuantity}
                            value={qtyEdits[item.id] ?? item.pickedQuantity}
                            onChange={(e) =>
                              setQtyEdits((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))
                            }
                          />
                        </FormField>
                      </div>
                      <div className="sm:col-span-4">
                        <FormField label="Shortage / Unavailability Note">
                          <Input
                            placeholder="Optional bin shortage note..."
                            value={unavailReason[item.id] ?? item.unavailabilityReason ?? ''}
                            onChange={(e) =>
                              setUnavailReason((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                          />
                        </FormField>
                      </div>
                      <div className="sm:col-span-5 flex flex-wrap gap-2 justify-end">
                        <Button
                          size="xs"
                          loading={acting}
                          onClick={() => void handleUpdateLine(item, false)}
                        >
                          Save Pick Qty
                        </Button>
                        <Button
                          size="xs"
                          variant="danger"
                          loading={acting}
                          leftIcon={<AlertTriangle className="h-3 w-3" />}
                          onClick={() => void handleUpdateLine(item, true)}
                        >
                          Mark Unavailable
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
