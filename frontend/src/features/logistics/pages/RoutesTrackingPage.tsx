import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, MapPin, Play, Plus, Search, XCircle } from 'lucide-react';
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
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { fetchEmployees } from '@/features/employees/slice/employeeSlice';
import {
  createRouteSchema,
  type CreateRouteFormValues,
} from '@/features/logistics/schemas/logisticsSchemas';
import { logisticsService } from '@/features/logistics/services/logisticsService';
import { fetchDeliveries, fetchRoutes } from '@/features/logistics/slice/logisticsSlice';
import type { DeliveryRoute, ShipmentTrackingEvent } from '@/features/logistics/types/logistics';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchWarehouses } from '@/features/warehouses/slice/warehouseSlice';
import type { ApiError } from '@/types/api';
import { formatDate, formatDateTime } from '@/utils/format';

export const RoutesTrackingPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { routes, deliveries, loading, error } = useAppSelector((s) => s.logistics);
  const warehouses = useAppSelector((s) => s.warehouses.items);
  const employees = useAppSelector((s) => s.employees.items);

  const [tab, setTab] = React.useState<'routes' | 'tracking'>('routes');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedDeliveryIds, setSelectedDeliveryIds] = React.useState<string[]>([]);
  const [acting, setActing] = React.useState(false);

  // Tracking lookup
  const [trackRef, setTrackRef] = React.useState('SHP-2026-0098');
  const [trackResult, setTrackResult] = React.useState<{
    shipmentNumber: string;
    orderNumber: string;
    customerName: string;
    status: string;
    assignedDriver?: string;
    vehicleNumber?: string;
    checkpoints: ShipmentTrackingEvent[];
  } | null>(null);
  const [trackError, setTrackError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchRoutes(activeTenantId));
    void dispatch(fetchDeliveries({ tenantId: activeTenantId }));
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(
      fetchEmployees({ tenantId: activeTenantId, params: { status: 'active', pageSize: 50 } }),
    );
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateRouteFormValues>({
    resolver: zodResolver(createRouteSchema),
    defaultValues: {
      routeName: '',
      routeDate: '2026-12-22',
      warehouseId: '',
      driverEmployeeId: '',
      vehicleNumber: '',
      notes: '',
    },
  });

  const openCreate = () => {
    reset({
      routeName: '',
      routeDate: '2026-12-22',
      warehouseId: warehouses[0]?.id ?? '',
      driverEmployeeId: employees.find((e) => e.roleName === 'Delivery Staff')?.id ?? '',
      vehicleNumber: 'MH-01-CV-8821',
      notes: '',
    });
    setSelectedDeliveryIds([]);
    setCreateOpen(true);
  };

  const onCreateRoute = async (values: CreateRouteFormValues) => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      const created = await logisticsService.createRoute(activeTenantId, {
        ...values,
        deliveryIds: selectedDeliveryIds,
      });
      toast.success(`Route ${created.routeNumber} created (${created.totalStops} stops).`);
      setCreateOpen(false);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not create route');
    } finally {
      setActing(false);
    }
  };

  const handleRouteAction = async (route: DeliveryRoute, action: 'start' | 'complete' | 'cancel') => {
    if (!activeTenantId) return;
    setActing(true);
    try {
      await logisticsService.routeAction(activeTenantId, route.id, action);
      toast.success(`Route ${route.routeNumber} updated.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Action failed');
    } finally {
      setActing(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !trackRef.trim()) return;
    setTrackError(null);
    try {
      const res = await logisticsService.trackShipment(activeTenantId, trackRef.trim());
      setTrackResult(res);
    } catch (err) {
      setTrackResult(null);
      setTrackError((err as ApiError).message || 'No shipment matched that reference.');
    }
  };

  const routeCols: TableColumn<DeliveryRoute>[] = [
    {
      key: 'num',
      header: 'Route Manifest',
      cell: (r) => (
        <div>
          <p className="font-mono font-semibold text-xs">{r.routeNumber}</p>
          <p className="text-xs font-medium">{r.routeName}</p>
        </div>
      ),
    },
    { key: 'date', header: 'Date', cell: (r) => formatDate(r.routeDate) },
    { key: 'origin', header: 'Origin Hub', cell: (r) => r.warehouseName },
    {
      key: 'driver',
      header: 'Driver & Vehicle',
      cell: (r) => (
        <div className="text-xs">
          <p>{r.driverEmployeeName || 'Unassigned'}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.vehicleNumber || '—'}</p>
        </div>
      ),
    },
    {
      key: 'stops',
      header: 'Stops',
      cell: (r) => (
        <span className="font-mono text-xs">
          {r.completedStops} / {r.totalStops} delivered
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <Badge
          variant={
            r.status === 'completed'
              ? 'success'
              : r.status === 'in_progress'
                ? 'info'
                : r.status === 'cancelled'
                  ? 'danger'
                  : 'neutral'
          }
          dot
        >
          <span className="capitalize">{r.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) =>
        can('logistics.manage_routes') ? (
          <div className="inline-flex gap-1">
            {r.status === 'planned' && (
              <Button
                size="xs"
                variant="outline"
                loading={acting}
                leftIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => void handleRouteAction(r, 'start')}
              >
                Start
              </Button>
            )}
            {['planned', 'in_progress'].includes(r.status) && (
              <>
                <Button
                  size="xs"
                  loading={acting}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => void handleRouteAction(r, 'complete')}
                >
                  Complete
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  leftIcon={<XCircle className="h-3.5 w-3.5 text-rose-500" />}
                  onClick={() => void handleRouteAction(r, 'cancel')}
                >
                  Cancel
                </Button>
              </>
            )}
          </div>
        ) : null,
    },
  ];

  const assignableDeliveries = deliveries.filter(
    (d) => !['delivered', 'cancelled'].includes(d.status),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Routes &amp; Shipment Tracking"
        description="Group delivery tasks into dispatch trip sheets and trace shipment milestones across hubs."
        actions={
          tab === 'routes' && can('logistics.manage_routes') ? (
            <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              New Route Manifest
            </Button>
          ) : undefined
        }
      />

      {error && <AlertBanner variant="danger" title="Logistics Error" message={error} />}

      <Tabs
        activeTab={tab}
        onChange={(id) => setTab(id as 'routes' | 'tracking')}
        items={[
          { id: 'routes', label: 'Delivery Routes & Trip Sheets' },
          { id: 'tracking', label: 'Shipment Tracking Lookup' },
        ]}
      />

      {tab === 'routes' ? (
        loading && routes.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable<DeliveryRoute>
                data={routes}
                columns={routeCols}
                keyExtractor={(r) => r.id}
                emptyState={
                  <EmptyState
                    title="No routes created"
                    description="Create a route manifest to organize stops for your fleet."
                  />
                }
              />
            </CardContent>
          </Card>
        )
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Shipment &amp; Delivery Checkpoint Lookup</CardTitle>
              <CardDescription>
                Enter any Shipment #, Delivery #, Order #, or Tracking Reference (e.g. SHP-2026-0098).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLookup} className="flex flex-col gap-3 sm:flex-row">
                <Input
                  value={trackRef}
                  onChange={(e) => setTrackRef(e.target.value)}
                  placeholder="SHP-2026-0098 / DLV-2026-0098 / SO-2026-0098"
                  className="font-mono sm:max-w-md"
                />
                <Button type="submit" leftIcon={<Search className="h-4 w-4" />}>
                  Track Shipment
                </Button>
              </form>
              {trackError && (
                <div className="mt-4">
                  <AlertBanner variant="warning" title="Tracking Not Found" message={trackError} />
                </div>
              )}
            </CardContent>
          </Card>

          {trackResult && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>
                      {trackResult.shipmentNumber} — {trackResult.customerName}
                    </CardTitle>
                    <CardDescription>
                      Order {trackResult.orderNumber} • Driver:{' '}
                      {trackResult.assignedDriver || 'Unassigned'} ({trackResult.vehicleNumber || '—'})
                    </CardDescription>
                  </div>
                  <Badge variant="info" dot>
                    <span className="capitalize">{trackResult.status.replace(/_/g, ' ')}</span>
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {trackResult.checkpoints.map((cp) => (
                  <div key={cp.id} className="flex items-start gap-3 text-sm">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
                    <div>
                      <p className="font-medium">
                        {cp.checkpointLocation}{' '}
                        <span className="font-mono text-xs text-slate-400">
                          ({formatDateTime(cp.timestamp)})
                        </span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {cp.notes} — {cp.actorName}
                      </p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Route Manifest"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-route-form" loading={acting}>
              Create Route
            </Button>
          </>
        }
      >
        <form id="create-route-form" onSubmit={handleSubmit(onCreateRoute)} className="space-y-4">
          <FormField label="Route Name" error={errors.routeName?.message} required>
            <Input placeholder="e.g. Western Suburbs Express" {...register('routeName')} />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Route Date" error={errors.routeDate?.message} required>
              <Input type="date" {...register('routeDate')} />
            </FormField>
            <FormField label="Origin Warehouse" error={errors.warehouseId?.message} required>
              <Select
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                {...register('warehouseId')}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Driver">
              <Select
                options={[
                  { value: '', label: 'Select Driver' },
                  ...employees.map((e) => ({ value: e.id, label: `${e.fullName} (${e.roleName})` })),
                ]}
                {...register('driverEmployeeId')}
              />
            </FormField>
            <FormField label="Vehicle Number">
              <Input className="font-mono uppercase" {...register('vehicleNumber')} />
            </FormField>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold">Assign Pending Delivery Stops</p>
            {assignableDeliveries.length === 0 ? (
              <p className="text-xs text-slate-400">No open undelivered stops right now (route starts with 0 stops).</p>
            ) : (
              assignableDeliveries.map((d) => (
                <Checkbox
                  key={d.id}
                  checked={selectedDeliveryIds.includes(d.id)}
                  onChange={(checked) =>
                    setSelectedDeliveryIds((prev) =>
                      checked ? [...prev, d.id] : prev.filter((id) => id !== d.id),
                    )
                  }
                  label={`${d.deliveryNumber} (${d.shipmentNumber}) — ${d.customerName}`}
                />
              ))
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
};
