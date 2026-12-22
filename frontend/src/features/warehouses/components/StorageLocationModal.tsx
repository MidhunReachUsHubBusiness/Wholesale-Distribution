import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import {
  storageLocationSchema,
  type StorageLocationFormValues,
} from '@/features/warehouses/schemas/warehouseSchema';
import type {
  StorageLocation,
  StorageLocationLevel,
  StorageLocationPayload,
  Warehouse,
} from '@/features/warehouses/types/warehouse';

const PARENT_LEVEL_MAP: Record<StorageLocationLevel, StorageLocationLevel | null> = {
  zone: null,
  rack: 'zone',
  shelf: 'rack',
  bin: 'shelf',
};

export interface StorageLocationModalProps {
  open: boolean;
  onClose: () => void;
  warehouses: Warehouse[];
  locations: StorageLocation[];
  defaultWarehouseId?: string;
  editingLocation?: StorageLocation | null;
  onSave: (payload: StorageLocationPayload, editingId?: string) => Promise<void>;
}

export const StorageLocationModal: React.FC<StorageLocationModalProps> = ({
  open,
  onClose,
  warehouses,
  locations,
  defaultWarehouseId,
  editingLocation,
  onSave,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<StorageLocationFormValues>({
    resolver: zodResolver(storageLocationSchema),
    defaultValues: {
      warehouseId: defaultWarehouseId ?? warehouses[0]?.id ?? '',
      level: 'zone',
      parentId: '',
      name: '',
      code: '',
      capacityNotes: '',
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (open) {
      if (editingLocation) {
        reset({
          warehouseId: editingLocation.warehouseId,
          level: editingLocation.level,
          parentId: editingLocation.parentId ?? '',
          name: editingLocation.name,
          code: editingLocation.code,
          capacityNotes: editingLocation.capacityNotes ?? '',
          status: editingLocation.status,
        });
      } else {
        reset({
          warehouseId: defaultWarehouseId ?? warehouses[0]?.id ?? '',
          level: 'zone',
          parentId: '',
          name: '',
          code: '',
          capacityNotes: '',
          status: 'active',
        });
      }
    }
  }, [open, editingLocation, defaultWarehouseId, warehouses, reset]);

  const warehouseId = watch('warehouseId');
  const level = watch('level');
  const requiredParentLevel = PARENT_LEVEL_MAP[level];

  const parentOptions = React.useMemo(() => {
    if (!requiredParentLevel) return [];
    return locations.filter(
      (l) => l.warehouseId === warehouseId && l.level === requiredParentLevel,
    );
  }, [locations, warehouseId, requiredParentLevel]);

  const submitForm = async (values: StorageLocationFormValues) => {
    setSubmitting(true);
    try {
      await onSave(
        {
          warehouseId: values.warehouseId,
          level: values.level,
          parentId: values.level === 'zone' ? null : (values.parentId || null),
          name: values.name,
          code: values.code.toUpperCase(),
          capacityNotes: values.capacityNotes,
          status: values.status,
        },
        editingLocation?.id,
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingLocation ? 'Edit Storage Location' : 'Create Storage Location'}
      description="Structure storage inside a warehouse as Zone → Rack → Shelf → Bin."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="storage-location-form" loading={submitting}>
            {editingLocation ? 'Save Changes' : 'Create Location'}
          </Button>
        </>
      }
    >
      <form
        id="storage-location-form"
        onSubmit={handleSubmit(submitForm)}
        className="space-y-4"
        noValidate
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Warehouse" error={errors.warehouseId?.message} required>
            <Select
              disabled={Boolean(editingLocation)}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` }))}
              {...register('warehouseId')}
              onChange={(e) => {
                setValue('warehouseId', e.target.value);
                setValue('parentId', '');
              }}
            />
          </FormField>

          <FormField label="Location Level" error={errors.level?.message} required>
            <Select
              disabled={Boolean(editingLocation)}
              options={[
                { value: 'zone', label: 'Zone (Top Level)' },
                { value: 'rack', label: 'Rack (Inside Zone)' },
                { value: 'shelf', label: 'Shelf (Inside Rack)' },
                { value: 'bin', label: 'Bin (Inside Shelf)' },
              ]}
              {...register('level')}
              onChange={(e) => {
                setValue('level', e.target.value as StorageLocationLevel);
                setValue('parentId', '');
              }}
            />
          </FormField>
        </div>

        {requiredParentLevel && (
          <FormField
            label={`Parent ${requiredParentLevel.charAt(0).toUpperCase() + requiredParentLevel.slice(1)}`}
            error={errors.parentId?.message}
            required
          >
            <Select
              disabled={Boolean(editingLocation)}
              options={[
                { value: '', label: `Select ${requiredParentLevel}...` },
                ...parentOptions.map((p) => ({ value: p.id, label: `${p.fullPath} (${p.code})` })),
              ]}
              error={Boolean(errors.parentId)}
              {...register('parentId')}
            />
          </FormField>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Location Name" error={errors.name?.message} required>
            <Input
              placeholder="e.g. Rack A02 / Bin 004"
              error={Boolean(errors.name)}
              {...register('name')}
            />
          </FormField>

          <FormField label="Location Code" error={errors.code?.message} required>
            <Input
              placeholder="RK-A02"
              disabled={Boolean(editingLocation)}
              className="uppercase font-mono"
              error={Boolean(errors.code)}
              {...register('code')}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Capacity / Handling Notes">
            <Input placeholder="e.g. Max 200 cartons" {...register('capacityNotes')} />
          </FormField>

          <FormField label="Status">
            <Select
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
              {...register('status')}
            />
          </FormField>
        </div>
      </form>
    </Modal>
  );
};
