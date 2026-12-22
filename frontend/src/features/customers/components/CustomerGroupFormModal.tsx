import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import {
  customerGroupSchema,
  type CustomerGroupFormValues,
} from '@/features/customers/schemas/customerSchema';
import type { CustomerGroup, CustomerGroupPayload } from '@/features/customers/types/customer';

export interface CustomerGroupFormModalProps {
  open: boolean;
  onClose: () => void;
  group?: CustomerGroup | null;
  onSave: (payload: CustomerGroupPayload) => Promise<void>;
}

export const CustomerGroupFormModal: React.FC<CustomerGroupFormModalProps> = ({
  open,
  onClose,
  group,
  onSave,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CustomerGroupFormValues>({
    resolver: zodResolver(customerGroupSchema),
    defaultValues: {
      name: '',
      description: '',
      defaultPriceLevel: 'Wholesale',
      defaultDiscountPercent: 0,
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        name: group?.name ?? '',
        description: group?.description ?? '',
        defaultPriceLevel: group?.defaultPriceLevel ?? 'Wholesale',
        defaultDiscountPercent: group?.defaultDiscountPercent ?? 0,
        status: group?.status ?? 'active',
      });
    }
  }, [open, group, reset]);

  const submitForm = async (values: CustomerGroupFormValues) => {
    setSubmitting(true);
    try {
      await onSave(values);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={group ? 'Edit Customer Group' : 'Create Customer Group'}
      description="Configure group-level default price tier and discount allowance."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="customer-group-form" loading={submitting}>
            {group ? 'Save Group' : 'Create Group'}
          </Button>
        </>
      }
    >
      <form
        id="customer-group-form"
        onSubmit={handleSubmit(submitForm)}
        className="space-y-4"
        noValidate
      >
        <FormField label="Group Name" error={errors.name?.message} required>
          <Input
            placeholder="e.g. Premium Retailers"
            error={Boolean(errors.name)}
            {...register('name')}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField label="Default Price Level">
            <Select
              options={[
                { value: 'Wholesale', label: 'Wholesale' },
                { value: 'Retail', label: 'Retail' },
                { value: 'Distributor', label: 'Distributor' },
                { value: 'Custom', label: 'Custom' },
              ]}
              {...register('defaultPriceLevel')}
            />
          </FormField>

          <FormField label="Default Discount (%)" error={errors.defaultDiscountPercent?.message}>
            <Input
              type="number"
              min="0"
              max="90"
              step="0.5"
              error={Boolean(errors.defaultDiscountPercent)}
              {...register('defaultDiscountPercent')}
            />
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

        <FormField label="Description" error={errors.description?.message} required>
          <Textarea rows={3} error={Boolean(errors.description)} {...register('description')} />
        </FormField>
      </form>
    </Modal>
  );
};
