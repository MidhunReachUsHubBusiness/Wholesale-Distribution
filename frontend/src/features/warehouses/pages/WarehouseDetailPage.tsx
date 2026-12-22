import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { employeeService } from '@/features/employees/services/employeeService';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import type { InventoryStockView } from '@/features/inventory/types/inventory';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { StorageLocationModal } from '@/features/warehouses/components/StorageLocationModal';
import { StorageLocationTree } from '@/features/warehouses/components/StorageLocationTree';
import { warehouseService } from '@/features/warehouses/services/warehouseService';
import type {
  StorageLocation,
  StorageLocationPayload,
  Warehouse,
} from '@/features/warehouses/types/warehouse';
import type { ApiError } from '@/types/api';
import type { Employee } from '@/types/employee';
import { formatDateTime } from '@/utils/format';

export const WarehouseDetailPage: React.FC = () => {
  const { warehouseId } = useParams<{ warehouseId: string }>();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const [tab, setTab] = React.useState('overview');
  const [warehouse, setWarehouse] = React.useState<Warehouse | null>(null);
  const [locations, setLocations] = React.useState<StorageLocation[]>([]);
  const [stocks, setStocks] = React.useState<InventoryStockView[]>([]);
  const [staff, setStaff] = React.useState<Employee[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [locModalOpen, setLocModalOpen] = React.useState(false);
  const [editingLoc, setEditingLoc] = React.useState<StorageLocation | null>(null);

  const loadData = React.useCallback(async () => {
    if (!activeTenantId || !warehouseId) return;
    setLoading(true);
    try {
      const [wh, locs, stks, empRes] = await Promise.all([
        warehouseService.getWarehouseById(activeTenantId, warehouseId),
        warehouseService.getStorageLocations(activeTenantId, { warehouseId }),
        inventoryService.getStockByWarehouse(activeTenantId, warehouseId).catch(() => []),
        can('employees.view')
          ? employeeService.list(activeTenantId, { pageSize: 100 }).then((r) => r.items).catch(() => [])
          : Promise.resolve([]),
      ]);
      setWarehouse(wh);
      setLocations(locs);
      setStocks(stks);
      setStaff(empRes.filter((e) => wh.assignedEmployeeIds.includes(e.id)));
    } catch (err) {
      toast.error((err as ApiError).message || 'Warehouse not found');
      navigate('/app/warehouses');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, warehouseId, can, navigate]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveLocation = async (payload: StorageLocationPayload, editingId?: string) => {
    if (!activeTenantId) return;
    try {
      if (editingId) {
        await warehouseService.updateStorageLocation(activeTenantId, editingId, payload);
        toast.success('Location updated');
      } else {
        await warehouseService.createStorageLocation(activeTenantId, payload);
        toast.success('Location added');
      }
      await loadData();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to save location');
      throw err;
    }
  };

  const handleToggleLocation = async (loc: StorageLocation, status: 'active' | 'inactive') => {
    if (!activeTenantId) return;
    await warehouseService.updateStorageLocation(activeTenantId, loc.id, { status });
    toast.success(`${loc.name} marked ${status}`);
    await loadData();
  };

  if (loading || !warehouse) return <PageSkeleton />;

  const stockColumns: TableColumn<InventoryStockView>[] = [
    {
      key: 'product',
      header: 'Product & SKU',
      cell: (r) => (
        <div>
          <Link
            to={`/app/products/${r.productId}`}
            className="font-medium text-slate-900 hover:underline dark:text-zinc-100"
          >
            {r.productName}
          </Link>
          <p className="font-mono text-[11px] text-slate-500">{r.sku}</p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Storage Location',
      cell: (r) => <span className="text-xs">{r.locationPath ?? 'Unassigned'}</span>,
    },
    {
      key: 'available',
      header: 'Available',
      cell: (r) => (
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
          {r.availableQuantity} {r.unitShortName}
        </span>
      ),
    },
    { key: 'reserved', header: 'Reserved', cell: (r) => r.reservedQuantity },
    { key: 'damaged', header: 'Damaged', cell: (r) => r.damagedQuantity },
    { key: 'total', header: 'Physical Total', cell: (r) => r.totalQuantity },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={warehouse.name}
        description={`${warehouse.code} · ${warehouse.type} · ${warehouse.address.city}, ${warehouse.address.state}`}
        badge={
          <div className="flex items-center gap-2">
            {warehouse.isDefault && <Badge variant="accent">Default</Badge>}
            <Badge variant={warehouse.status === 'active' ? 'success' : 'neutral'} dot>
              {warehouse.status}
            </Badge>
          </div>
        }
        actions={
          <>
            <Link to="/app/warehouses">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All Warehouses
              </Button>
            </Link>
            {can('warehouses.update') && (
              <Link to={`/app/warehouses/${warehouse.id}/edit`}>
                <Button size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                  Edit Warehouse
                </Button>
              </Link>
            )}
          </>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'locations', label: 'Storage Locations', badge: locations.length },
          { id: 'staff', label: 'Assigned Staff', badge: staff.length },
          { id: 'inventory', label: 'Inventory Summary', badge: stocks.length },
          { id: 'activity', label: 'Activity History' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Facility &amp; Contact</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row label="Manager" value={warehouse.managerName ?? warehouse.contactPerson} />
              <Row label="Phone" value={warehouse.phone} />
              <Row label="Email" value={warehouse.email} />
              <Row label="Capacity" value={warehouse.storageCapacity || 'Not specified'} />
              <Row
                label="Address"
                value={`${warehouse.address.addressLine1}, ${warehouse.address.city}, ${warehouse.address.state} ${warehouse.address.postalCode}`}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Operational Metrics</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row label="Storage Nodes" value={String(locations.length)} />
              <Row label="Tracked Products" value={String(warehouse.trackedProductCount)} />
              <Row label="Assigned Staff" value={String(warehouse.assignedEmployeeIds.length)} />
              {warehouse.description && (
                <p className="pt-2 text-slate-600 dark:text-zinc-300">{warehouse.description}</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'locations' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Zone &rarr; Rack &rarr; Shelf &rarr; Bin storage layout inside {warehouse.name}.
            </p>
            {can('warehouses.manage_locations') && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditingLoc(null);
                  setLocModalOpen(true);
                }}
              >
                Add Location
              </Button>
            )}
          </div>

          <StorageLocationTree
            locations={locations}
            canManage={can('warehouses.manage_locations')}
            onEdit={(loc) => {
              setEditingLoc(loc);
              setLocModalOpen(true);
            }}
            onToggleStatus={(loc, st) => void handleToggleLocation(loc, st)}
          />
        </div>
      )}

      {tab === 'staff' && (
        <Card>
          <CardHeader>
            <CardTitle>Assigned Warehouse Staff</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 p-0 dark:divide-zinc-800">
            {staff.length === 0 ? (
              <p className="p-5 text-xs text-slate-500">No employees explicitly assigned yet.</p>
            ) : (
              staff.map((emp) => (
                <div key={emp.id} className="flex items-center justify-between px-5 py-3 text-xs">
                  <div className="flex items-center gap-3">
                    <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                    <div>
                      <p className="font-medium text-slate-900 dark:text-zinc-100">
                        {emp.fullName}
                      </p>
                      <p className="text-slate-500">{emp.email}</p>
                    </div>
                  </div>
                  <Badge variant="neutral">{emp.roleName}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'inventory' && (
        <DataTable
          data={stocks}
          columns={stockColumns}
          keyExtractor={(s) => s.id}
          emptyState={
            <EmptyState
              title="No stock stored in this warehouse"
              description="Inventory balances appear here once products are adjusted or transferred into this warehouse."
            />
          }
        />
      )}

      {tab === 'activity' && (
        <Card>
          <CardHeader>
            <CardTitle>Warehouse Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p className="text-slate-700 dark:text-zinc-300">
              Facility registered on {formatDateTime(warehouse.createdAt)}.
            </p>
            <p className="text-slate-500 dark:text-zinc-400">
              Last modified {formatDateTime(warehouse.updatedAt)}.
            </p>
          </CardContent>
        </Card>
      )}

      <StorageLocationModal
        open={locModalOpen}
        onClose={() => setLocModalOpen(false)}
        warehouses={[warehouse]}
        locations={locations}
        defaultWarehouseId={warehouse.id}
        editingLocation={editingLoc}
        onSave={handleSaveLocation}
      />
    </div>
  );
};

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-800">
    <span className="text-slate-500 dark:text-zinc-400">{label}</span>
    <span className="text-right font-medium text-slate-900 dark:text-zinc-100">{value}</span>
  </div>
);
