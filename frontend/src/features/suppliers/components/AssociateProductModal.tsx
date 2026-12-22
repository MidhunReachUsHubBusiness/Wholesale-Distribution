import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import type { Product } from '@/features/products/types/product';
import {
  associateProductSchema,
  type AssociateProductFormValues,
} from '@/features/suppliers/schemas/supplierSchema';
import type { AssociateSupplierProductPayload } from '@/features/suppliers/types/supplier';

export interface AssociateProductModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  onSave: (payload: AssociateSupplierProductPayload) => Promise<void>;
}

export const AssociateProductModal: React.FC<AssociateProductModalProps> = ({
  open,
  onClose,
  products,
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
  } = useForm<AssociateProductFormValues>({
    resolver: zodResolver(associateProductSchema),
    defaultValues: {
      productId: '',
      supplierProductCode: '',
      purchasePrice: 0,
      minOrderQuantity: 10,
      leadTimeDays: 3,
      isPreferred: false,
    },
  });

  React.useEffect(() => {
    if (open) {
      const firstProd = products[0];
      reset({
        productId: firstProd?.id ?? '',
        supplierProductCode: firstProd ? `SUP-${firstProd.sku}` : '',
        purchasePrice: firstProd?.purchasePrice ?? 0,
        minOrderQuantity: 10,
        leadTimeDays: 3,
        isPreferred: false,
      });
    }
  }, [open, products, reset]);

  const isPreferred = watch('isPreferred');

  const submitForm = async (values: AssociateProductFormValues) => {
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
      title="Link Product to Supplier"
      description="Configure supplier SKU, negotiated purchase cost, MOQ, and delivery lead time."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="associate-product-form" loading={submitting}>
            Save Association
          </Button>
        </>
      }
    >
      <form
        id="associate-product-form"
        onSubmit={handleSubmit(submitForm)}
        className="space-y-4"
        noValidate
      >
        <FormField label="Catalog Product" error={errors.productId?.message} required>
          <Select
            options={products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))}
            error={Boolean(errors.productId)}
            {...register('productId')}
            onChange={(e) => {
              const p = products.find((x) => x.id === e.target.value);
              setValue('productId', e.target.value);
              if (p) {
                setValue('purchasePrice', p.purchasePrice);
                setValue('supplierProductCode', `SUP-${p.sku}`);
              }
            }}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="Supplier Product Code"
            error={errors.supplierProductCode?.message}
            required
          >
            <Input
              className="uppercase font-mono"
              error={Boolean(errors.supplierProductCode)}
              {...register('supplierProductCode')}
            />
          </FormField>

          <FormField label="Purchase Price" error={errors.purchasePrice?.message} required>
            <Input
              type="number"
              step="0.01"
              min="0"
              error={Boolean(errors.purchasePrice)}
              {...register('purchasePrice')}
            />
          </FormField>

          <FormField
            label="Minimum Order Qty (MOQ)"
            error={errors.minOrderQuantity?.message}
            required
          >
            <Input
              type="number"
              min="1"
              error={Boolean(errors.minOrderQuantity)}
              {...register('minOrderQuantity')}
            />
          </FormField>

          <FormField label="Lead Time (Days)" error={errors.leadTimeDays?.message} required>
            <Input
              type="number"
              min="0"
              error={Boolean(errors.leadTimeDays)}
              {...register('leadTimeDays')}
            />
          </FormField>
        </div>

        <Checkbox
          label="Set as Preferred Supplier for this product"
          description="Used as the default vendor suggestion on low-stock alerts and purchase requisitions."
          checked={isPreferred}
          onChange={(e) => setValue('isPreferred', e.target.checked)}
        />
      </form>
    </Modal>
  );
};
