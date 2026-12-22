import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import type { CreateInvitationPayload } from '@/types/invitation';
import type { Role } from '@/types/rbac';
import { phoneSchema } from '@/utils/validators';

const inviteSchema = z.object({
  inviteeName: z.string().trim().min(2, 'Employee name is required'),
  inviteeEmail: z.string().trim().email('Enter a valid email address'),
  inviteePhone: phoneSchema,
  department: z.string().trim().min(2, 'Select a department'),
  roleId: z.string().min(1, 'Select an assigned role'),
  message: z.string().trim().max(300, 'Maximum 300 characters').optional(),
});

export interface InviteEmployeeModalProps {
  open: boolean;
  onClose: () => void;
  roles: Role[];
  onInvite: (payload: CreateInvitationPayload) => Promise<void>;
}

const DEPARTMENTS = [
  'Operations',
  'Sales',
  'Procurement',
  'Warehouse',
  'Finance',
  'Logistics',
  'Administration',
];

export const InviteEmployeeModal: React.FC<InviteEmployeeModalProps> = ({
  open,
  onClose,
  roles,
  onInvite,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const defaultRoleId = roles.find((r) => !r.isOwnerRole)?.id ?? roles[0]?.id ?? '';

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateInvitationPayload>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      inviteeName: '',
      inviteeEmail: '',
      inviteePhone: '',
      department: 'Sales',
      roleId: defaultRoleId,
      message: '',
    },
  });

  React.useEffect(() => {
    if (open) {
      reset({
        inviteeName: '',
        inviteeEmail: '',
        inviteePhone: '',
        department: 'Sales',
        roleId: defaultRoleId,
        message: '',
      });
    }
  }, [open, defaultRoleId, reset]);

  const submitForm = async (values: CreateInvitationPayload) => {
    setSubmitting(true);
    try {
      await onInvite(values);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite Team Member"
      description="Send an email invitation with a secure join link for an employee to join this business."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="invite-employee-form" loading={submitting}>
            Send Invitation
          </Button>
        </>
      }
    >
      <form
        id="invite-employee-form"
        onSubmit={handleSubmit(submitForm)}
        className="space-y-4"
        noValidate
      >
        <FormField label="Employee Name" error={errors.inviteeName?.message} required>
          <Input
            placeholder="e.g. Siddharth Rao"
            error={Boolean(errors.inviteeName)}
            {...register('inviteeName')}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Work Email" error={errors.inviteeEmail?.message} required>
            <Input
              type="email"
              placeholder="siddharth@company.com"
              error={Boolean(errors.inviteeEmail)}
              {...register('inviteeEmail')}
            />
          </FormField>

          <FormField label="Phone Number" error={errors.inviteePhone?.message} required>
            <Input
              placeholder="+91 98212 30912"
              error={Boolean(errors.inviteePhone)}
              {...register('inviteePhone')}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Department" error={errors.department?.message} required>
            <Select
              options={DEPARTMENTS.map((d) => ({ value: d, label: d }))}
              {...register('department')}
            />
          </FormField>

          <FormField label="Assigned Role" error={errors.roleId?.message} required>
            <Select
              options={roles.map((r) => ({ value: r.id, label: r.name }))}
              {...register('roleId')}
            />
          </FormField>
        </div>

        <FormField label="Optional Welcome Message" error={errors.message?.message}>
          <Textarea
            rows={2}
            placeholder="Add onboarding context for the invitee..."
            {...register('message')}
          />
        </FormField>
      </form>
    </Modal>
  );
};
