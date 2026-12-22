import * as React from 'react';
import { Pencil, Plus, Ruler } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { UnitFormModal } from '@/features/products/components/UnitFormModal';
import { productService } from '@/features/products/services/productService';
import { fetchProductTaxonomies } from '@/features/products/slice/productSlice';
import type { UnitOfMeasurement, UnitPayload } from '@/features/products/types/product';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

export const UnitsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const units = useAppSelector((s) => s.products.units);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UnitOfMeasurement | null>(null);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchProductTaxonomies(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const handleSave = async (payload: UnitPayload) => {
    if (!activeTenantId) return;
    try {
      if (editing) {
        await productService.updateUnit(activeTenantId, editing.id, payload);
        toast.success('Unit updated');
      } else {
        await productService.createUnit(activeTenantId, payload);
        toast.success('Custom unit created');
      }
      await dispatch(fetchProductTaxonomies(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to save unit');
      throw err;
    }
  };

  const handleToggleActive = async (unit: UnitOfMeasurement, nextActive: boolean) => {
    if (!activeTenantId) return;
    try {
      await productService.updateUnit(activeTenantId, unit.id, {
        name: unit.name,
        shortName: unit.shortName,
        baseUnitId: unit.baseUnitId ?? null,
        conversionFactor: unit.conversionFactor,
        isActive: nextActive,
      });
      toast.success(`${unit.name} ${nextActive ? 'activated' : 'deactivated'}`);
      await dispatch(fetchProductTaxonomies(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to update unit');
    }
  };

  const columns: TableColumn<UnitOfMeasurement>[] = [
    {
      key: 'name',
      header: 'Unit Name',
      cell: (row) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-900 dark:text-zinc-100">{row.name}</span>
          {row.isSystem && <Badge variant="neutral">Standard</Badge>}
        </div>
      ),
    },
    {
      key: 'shortName',
      header: 'Code',
      cell: (row) => (
        <span className="font-mono text-xs text-slate-700 dark:text-zinc-300">{row.shortName}</span>
      ),
    },
    {
      key: 'conversion',
      header: 'Default Conversion',
      cell: (row) => (
        <span className="text-xs text-slate-600 dark:text-zinc-300">
          {row.baseUnitName
            ? `1 ${row.name} = ${row.conversionFactor} ${row.baseUnitName}`
            : 'Base Unit (1:1)'}
        </span>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      cell: (row) => (
        <div className="flex items-center gap-2.5">
          <Switch
            checked={row.isActive}
            disabled={!can('products.update')}
            onChange={(val) => void handleToggleActive(row, val)}
          />
          <span className="text-xs text-slate-500 dark:text-zinc-400">
            {row.isActive ? 'Active' : 'Inactive'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-16',
      className: 'text-right',
      cell: (row) =>
        can('products.update') ? (
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => {
              setEditing(row);
              setModalOpen(true);
            }}
          >
            Edit
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Units of Measurement"
        description="Configure standard packaging units, custom units, and validated conversion factors."
        actions={
          can('products.create') ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Create Custom Unit
            </Button>
          ) : undefined
        }
      />

      <DataTable
        data={units}
        columns={columns}
        keyExtractor={(u) => u.id}
        emptyState={
          <EmptyState
            icon={<Ruler className="h-5 w-5" />}
            title="No units found"
            description="Create units to define product packaging and wholesale conversions."
          />
        }
      />

      <UnitFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        unit={editing}
        units={units}
        onSave={handleSave}
      />
    </div>
  );
};
