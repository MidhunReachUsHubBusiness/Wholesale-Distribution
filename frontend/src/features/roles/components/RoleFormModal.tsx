import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Textarea';
import type { Role } from '@/types/rbac';

const roleSchema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(50, 'Max 50 chars'),
  description: z
    .string()
    .trim()
    .min(6, 'Provide a concise role description')
    .max(240, 'Max 240 chars'),
});

type RoleFormValues = z.infer<typeof roleSchema>;

export interface RoleFormModalProps {
  open: boolean;
  onClose: () => void;
  role?: Role | null;
  onSave: (values: RoleFormValues) => Promise<void>;
}

export const RoleFormModal: React.FC<RoleFormModalProps> = ({
  open,
  onClose,
  role,
  onSave,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RoleFormValues>({
    resolver: zodResolver(roleSchema),
    defaultValues: { name: '', description: '' },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        name: role?.name ?? '',
        description: role?.description ?? '',
      });
    }
  }, [open, role, reset]);

  const submitForm = async (values: RoleFormValues) => {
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
      title={role ? 'Edit Role' : 'Create Custom Role'}
      description={
        role?.isOwnerRole
          ? 'Business Owner role name is system-protected; you may refine the description.'
          : 'Define a role name and operational scope before configuring permissions.'
      }
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="role-form" loading={submitting}>
            {role ? 'Save Changes' : 'Create Role'}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={handleSubmit(submitForm)} className="space-y-4" noValidate>
        <FormField label="Role Name" error={errors.name?.message} required>
          <Input
            placeholder="e.g. Regional Territory Lead"
            disabled={Boolean(role?.isOwnerRole)}
            error={Boolean(errors.name)}
            {...register('name')}
          />
        </FormField>

        <FormField label="Role Description" error={errors.description?.message} required>
          <Textarea
            rows={3}
            placeholder="Summarize responsibilities and module access for this role..."
            error={Boolean(errors.description)}
            {...register('description')}
          />
        </FormField>
      </form>
    </Modal>
  );
};
