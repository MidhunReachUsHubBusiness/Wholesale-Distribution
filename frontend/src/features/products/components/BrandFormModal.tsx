import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { brandSchema, type BrandFormValues } from '@/features/products/schemas/productSchemas';
import type { BrandPayload, ProductBrand } from '@/features/products/types/product';

export interface BrandFormModalProps {
  open: boolean;
  onClose: () => void;
  brand?: ProductBrand | null;
  onSave: (payload: BrandPayload) => Promise<void>;
}

export const BrandFormModal: React.FC<BrandFormModalProps> = ({
  open,
  onClose,
  brand,
  onSave,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<BrandFormValues>({
    resolver: zodResolver(brandSchema),
    defaultValues: {
      name: '',
      description: '',
      logoUrl: '',
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        name: brand?.name ?? '',
        description: brand?.description ?? '',
        logoUrl: brand?.logoUrl ?? '',
        status: brand?.status ?? 'active',
      });
    }
  }, [open, brand, reset]);

  const submitForm = async (values: BrandFormValues) => {
    setSubmitting(true);
    try {
      await onSave({
        name: values.name,
        description: values.description,
        logoUrl: values.logoUrl || undefined,
        status: values.status,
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
      title={brand ? 'Edit Brand' : 'Create Brand'}
      description="Manage manufacturer and private-label brands stocked by your business."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="brand-form" loading={submitting}>
            {brand ? 'Save Changes' : 'Create Brand'}
          </Button>
        </>
      }
    >
      <form id="brand-form" onSubmit={handleSubmit(submitForm)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Brand Name" error={errors.name?.message} required>
            <Input
              placeholder="e.g. Sunrise Foods"
              error={Boolean(errors.name)}
              {...register('name')}
            />
          </FormField>

          <FormField label="Status" error={errors.status?.message}>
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
          <Textarea
            rows={3}
            placeholder="Summarize brand range and product positioning..."
            error={Boolean(errors.description)}
            {...register('description')}
          />
        </FormField>
      </form>
    </Modal>
  );
};
