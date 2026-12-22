import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { unitSchema, type UnitFormValues } from '@/features/products/schemas/productSchemas';
import type { UnitOfMeasurement, UnitPayload } from '@/features/products/types/product';

export interface UnitFormModalProps {
  open: boolean;
  onClose: () => void;
  unit?: UnitOfMeasurement | null;
  units: UnitOfMeasurement[];
  onSave: (payload: UnitPayload) => Promise<void>;
}

export const UnitFormModal: React.FC<UnitFormModalProps> = ({
  open,
  onClose,
  unit,
  units,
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
  } = useForm<UnitFormValues>({
    resolver: zodResolver(unitSchema),
    defaultValues: {
      name: '',
      shortName: '',
      baseUnitId: '',
      conversionFactor: 1,
      isActive: true,
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        name: unit?.name ?? '',
        shortName: unit?.shortName ?? '',
        baseUnitId: unit?.baseUnitId ?? '',
        conversionFactor: unit?.conversionFactor ?? 1,
        isActive: unit?.isActive ?? true,
      });
    }
  }, [open, unit, reset]);

  const isActive = watch('isActive');
  const baseUnitId = watch('baseUnitId');
  const availableBaseUnits = units.filter((u) => u.id !== unit?.id && u.isActive);

  const submitForm = async (values: UnitFormValues) => {
    setSubmitting(true);
    try {
      await onSave({
        name: values.name,
        shortName: values.shortName,
        baseUnitId: values.baseUnitId ? values.baseUnitId : null,
        conversionFactor: values.baseUnitId ? values.conversionFactor : 1,
        isActive: values.isActive,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={unit ? 'Edit Unit of Measurement' : 'Create Custom Unit'}
      description="Configure packaging units and conversion multipliers (e.g. 1 Pallet = 24 Cartons)."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="unit-form" loading={submitting}>
            {unit ? 'Save Unit' : 'Create Unit'}
          </Button>
        </>
      }
    >
      <form id="unit-form" onSubmit={handleSubmit(submitForm)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Unit Name" error={errors.name?.message} required>
            <Input
              placeholder="e.g. Pallet"
              error={Boolean(errors.name)}
              {...register('name')}
            />
          </FormField>

          <FormField label="Short Code" error={errors.shortName?.message} required>
            <Input
              placeholder="e.g. Plt"
              error={Boolean(errors.shortName)}
              {...register('shortName')}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Base Unit (for conversion)" error={errors.baseUnitId?.message}>
            <Select
              options={[
                { value: '', label: 'Base Unit (No Parent)' },
                ...availableBaseUnits.map((u) => ({
                  value: u.id,
                  label: `${u.name} (${u.shortName})`,
                })),
              ]}
              {...register('baseUnitId')}
            />
          </FormField>

          <FormField
            label="Conversion Factor"
            error={errors.conversionFactor?.message}
            hint={baseUnitId ? 'How many base units equal 1 of this unit' : 'Base unit defaults to 1'}
          >
            <Input
              type="number"
              step="0.01"
              min="0.01"
              disabled={!baseUnitId}
              error={Boolean(errors.conversionFactor)}
              {...register('conversionFactor')}
            />
          </FormField>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
          <Switch
            label="Active Unit"
            description="Only active units appear in new product pricing and packaging selectors."
            checked={isActive}
            onChange={(checked) => setValue('isActive', checked)}
          />
        </div>
      </form>
    </Modal>
  );
};
