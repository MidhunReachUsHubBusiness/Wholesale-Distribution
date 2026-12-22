import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { categorySchema, type CategoryFormValues } from '@/features/products/schemas/productSchemas';
import type { CategoryPayload, ProductCategory } from '@/features/products/types/product';

export interface CategoryFormModalProps {
  open: boolean;
  onClose: () => void;
  category?: ProductCategory | null;
  categories: ProductCategory[];
  onSave: (payload: CategoryPayload) => Promise<void>;
}

export const CategoryFormModal: React.FC<CategoryFormModalProps> = ({
  open,
  onClose,
  category,
  categories,
  onSave,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: '',
      parentId: '',
      description: '',
      imageUrl: '',
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        name: category?.name ?? '',
        parentId: category?.parentId ?? '',
        description: category?.description ?? '',
        imageUrl: category?.imageUrl ?? '',
        status: category?.status ?? 'active',
      });
    }
  }, [open, category, reset]);

  const parentOptions = categories.filter((c) => !c.parentId && c.id !== category?.id);

  const submitForm = async (values: CategoryFormValues) => {
    setSubmitting(true);
    try {
      await onSave({
        name: values.name,
        parentId: values.parentId ? values.parentId : null,
        description: values.description,
        imageUrl: values.imageUrl || undefined,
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
      title={category ? 'Edit Category' : 'Create Category'}
      description="Organize wholesale products into parent categories and subcategories."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="category-form" loading={submitting}>
            {category ? 'Save Changes' : 'Create Category'}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={handleSubmit(submitForm)} className="space-y-4" noValidate>
        <FormField label="Category Name" error={errors.name?.message} required>
          <Input
            placeholder="e.g. Dry Staples & Grains"
            error={Boolean(errors.name)}
            {...register('name')}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Parent Category (optional)" error={errors.parentId?.message}>
            <Select
              options={[
                { value: '', label: 'None (Top-Level Category)' },
                ...parentOptions.map((p) => ({ value: p.id, label: p.name })),
              ]}
              {...register('parentId')}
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
            placeholder="Describe products grouped under this category..."
            error={Boolean(errors.description)}
            {...register('description')}
          />
        </FormField>
      </form>
    </Modal>
  );
};
