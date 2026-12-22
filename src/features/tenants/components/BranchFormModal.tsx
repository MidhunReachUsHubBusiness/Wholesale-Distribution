import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import type { Branch, BranchPayload } from '@/types/tenant';
import { phoneSchema } from '@/utils/validators';

const branchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required'),
  code: z.string().trim().min(2, 'Branch code is required').max(12, 'Max 12 characters'),
  type: z.enum(['Head Office', 'Regional Hub', 'Distribution Branch', 'Sales Office']),
  email: z.string().trim().email('Enter a valid email'),
  phone: phoneSchema,
  managerName: z.string().trim().min(2, 'Manager name is required'),
  addressLine1: z.string().trim().min(3, 'Street address is required'),
  city: z.string().trim().min(2, 'City is required'),
  state: z.string().trim().min(2, 'State is required'),
  country: z.string().trim().min(2, 'Country is required'),
  postalCode: z.string().trim().min(4, 'Postal code is required'),
  isPrimary: z.boolean(),
  status: z.enum(['active', 'inactive']),
});

export interface BranchFormModalProps {
  open: boolean;
  onClose: () => void;
  branch?: Branch | null;
  onSave: (payload: BranchPayload) => Promise<void>;
}

export const BranchFormModal: React.FC<BranchFormModalProps> = ({
  open,
  onClose,
  branch,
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
  } = useForm<BranchPayload>({
    resolver: zodResolver(branchSchema),
    defaultValues: {
      name: '',
      code: '',
      type: 'Distribution Branch',
      email: '',
      phone: '',
      managerName: '',
      addressLine1: '',
      city: '',
      state: '',
      country: 'India',
      postalCode: '',
      isPrimary: false,
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (open) {
      if (branch) {
        reset({
          name: branch.name,
          code: branch.code,
          type: branch.type,
          email: branch.email,
          phone: branch.phone,
          managerName: branch.managerName,
          addressLine1: branch.addressLine1,
          city: branch.city,
          state: branch.state,
          country: branch.country,
          postalCode: branch.postalCode,
          isPrimary: branch.isPrimary,
          status: branch.status,
        });
      } else {
        reset({
          name: '',
          code: '',
          type: 'Distribution Branch',
          email: '',
          phone: '',
          managerName: '',
          addressLine1: '',
          city: '',
          state: '',
          country: 'India',
          postalCode: '',
          isPrimary: false,
          status: 'active',
        });
      }
    }
  }, [open, branch, reset]);

  const isPrimary = watch('isPrimary');

  const submitForm = async (values: BranchPayload) => {
    setSubmitting(true);
    try {
      await onSave({ ...values, code: values.code.toUpperCase() });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={branch ? 'Edit Branch Location' : 'Add New Branch'}
      description="Maintain office, regional hub, and depot contact details."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="branch-form"
            loading={submitting}
          >
            {branch ? 'Save Changes' : 'Create Branch'}
          </Button>
        </>
      }
    >
      <form id="branch-form" onSubmit={handleSubmit(submitForm)} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField
            label="Branch Name"
            error={errors.name?.message}
            className="sm:col-span-2"
            required
          >
            <Input
              placeholder="e.g. Surat South Depot"
              error={Boolean(errors.name)}
              {...register('name')}
            />
          </FormField>

          <FormField label="Branch Code" error={errors.code?.message} required>
            <Input
              placeholder="SRT-03"
              className="uppercase font-mono"
              error={Boolean(errors.code)}
              {...register('code')}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Branch Type" error={errors.type?.message} required>
            <Select
              options={[
                { value: 'Head Office', label: 'Head Office' },
                { value: 'Regional Hub', label: 'Regional Hub' },
                { value: 'Distribution Branch', label: 'Distribution Branch' },
                { value: 'Sales Office', label: 'Sales Office' },
              ]}
              {...register('type')}
            />
          </FormField>

          <FormField label="Branch Manager" error={errors.managerName?.message} required>
            <Input
              placeholder="Manager full name"
              error={Boolean(errors.managerName)}
              {...register('managerName')}
            />
          </FormField>

          <FormField label="Email" error={errors.email?.message} required>
            <Input
              type="email"
              placeholder="branch@company.com"
              error={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField label="Phone" error={errors.phone?.message} required>
            <Input
              placeholder="+91 22 4890 1200"
              error={Boolean(errors.phone)}
              {...register('phone')}
            />
          </FormField>
        </div>

        <FormField label="Street Address" error={errors.addressLine1?.message} required>
          <Input
            placeholder="Industrial estate / street address"
            error={Boolean(errors.addressLine1)}
            {...register('addressLine1')}
          />
        </FormField>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <FormField label="City" error={errors.city?.message} required>
            <Input error={Boolean(errors.city)} {...register('city')} />
          </FormField>
          <FormField label="State" error={errors.state?.message} required>
            <Input error={Boolean(errors.state)} {...register('state')} />
          </FormField>
          <FormField label="Country" error={errors.country?.message} required>
            <Input error={Boolean(errors.country)} {...register('country')} />
          </FormField>
          <FormField label="Postal Code" error={errors.postalCode?.message} required>
            <Input error={Boolean(errors.postalCode)} {...register('postalCode')} />
          </FormField>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800">
          <Checkbox
            label="Set as Primary Branch"
            description="Used as the default headquarters address for this business."
            checked={isPrimary}
            onChange={(e) => setValue('isPrimary', e.target.checked)}
          />
          <div className="w-full sm:w-40">
            <Select
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
              {...register('status')}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
};
