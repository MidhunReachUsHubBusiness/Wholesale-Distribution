import * as React from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { StorageLocationModal } from '@/features/warehouses/components/StorageLocationModal';
import { StorageLocationTree } from '@/features/warehouses/components/StorageLocationTree';
import { warehouseService } from '@/features/warehouses/services/warehouseService';
import {
  fetchStorageLocations,
  fetchWarehouses,
} from '@/features/warehouses/slice/warehouseSlice';
import type {
  StorageLocation,
  StorageLocationPayload,
} from '@/features/warehouses/types/warehouse';
import type { ApiError } from '@/types/api';

export const StorageLocationsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { items: warehouses, locations } = useAppSelector((s) => s.warehouses);
  const [warehouseFilter, setWarehouseFilter] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingLoc, setEditingLoc] = React.useState<StorageLocation | null>(null);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchWarehouses({ tenantId: activeTenantId, params: { pageSize: 50 } }));
    void dispatch(
      fetchStorageLocations({
        tenantId: activeTenantId,
        warehouseId: warehouseFilter,
        search,
      }),
    );
  }, [activeTenantId, warehouseFilter, search, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSave = async (payload: StorageLocationPayload, editingId?: string) => {
    if (!activeTenantId) return;
    try {
      if (editingId) {
        await warehouseService.updateStorageLocation(activeTenantId, editingId, payload);
        toast.success('Storage location updated');
      } else {
        await warehouseService.createStorageLocation(activeTenantId, payload);
        toast.success('Storage location created');
      }
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to save storage location');
      throw err;
    }
  };

  const handleToggleStatus = async (loc: StorageLocation, nextStatus: 'active' | 'inactive') => {
    if (!activeTenantId) return;
    try {
      await warehouseService.updateStorageLocation(activeTenantId, loc.id, { status: nextStatus });
      toast.success(`${loc.name} marked ${nextStatus}`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to update status');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Storage Locations"
        description="Manage hierarchical Zone → Rack → Shelf → Bin layouts inside each warehouse."
        actions={
          can('warehouses.manage_locations') && warehouses.length > 0 ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditingLoc(null);
                setModalOpen(true);
              }}
            >
              Add Storage Location
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search zone, rack, shelf, bin, or code..."
          className="sm:w-80"
        />

        <div className="w-full sm:w-64">
          <Select
            aria-label="Filter by warehouse"
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            options={[
              { value: 'all', label: 'All Warehouses' },
              ...warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` })),
            ]}
          />
        </div>
      </div>

      <StorageLocationTree
        locations={locations}
        canManage={can('warehouses.manage_locations')}
        onEdit={(loc) => {
          setEditingLoc(loc);
          setModalOpen(true);
        }}
        onToggleStatus={(loc, status) => void handleToggleStatus(loc, status)}
      />

      <StorageLocationModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        warehouses={warehouses}
        locations={locations}
        defaultWarehouseId={warehouseFilter !== 'all' ? warehouseFilter : warehouses[0]?.id}
        editingLocation={editingLoc}
        onSave={handleSave}
      />
    </div>
  );
};
