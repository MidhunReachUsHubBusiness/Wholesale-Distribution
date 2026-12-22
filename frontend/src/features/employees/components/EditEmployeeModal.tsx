import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import type { Employee, UpdateEmployeePayload } from '@/types/employee';
import type { Role } from '@/types/rbac';
import type { Branch } from '@/types/tenant';
import { phoneSchema } from '@/utils/validators';

const editEmployeeSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  phone: phoneSchema,
  department: z.string().trim().min(2, 'Department is required'),
  roleId: z.string().min(1, 'Select a role'),
  branchName: z.string().optional(),
});

export interface EditEmployeeModalProps {
  employee: Employee | null;
  roles: Role[];
  branches: Branch[];
  onClose: () => void;
  onSave: (employeeId: string, payload: UpdateEmployeePayload) => Promise<void>;
}

const DEPARTMENTS = [
  'Executive',
  'Operations',
  'Sales',
  'Procurement',
  'Warehouse',
  'Finance',
  'Logistics',
  'Administration',
];

export const EditEmployeeModal: React.FC<EditEmployeeModalProps> = ({
  employee,
  roles,
  branches,
  onClose,
  onSave,
}) => {
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UpdateEmployeePayload>({
    resolver: zodResolver(editEmployeeSchema),
  });

  React.useEffect(() => {
    if (employee) {
      reset({
        fullName: employee.fullName,
        phone: employee.phone,
        department: employee.department,
        roleId: employee.roleId,
        branchName: employee.branchName ?? branches[0]?.name ?? '',
      });
    }
  }, [employee, branches, reset]);

  if (!employee) return null;

  const submitForm = async (values: UpdateEmployeePayload) => {
    setSubmitting(true);
    try {
      await onSave(employee.id, values);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(employee)}
      onClose={onClose}
      title="Edit Employee"
      description={`Update profile, department, and assigned role for ${employee.email}.`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="edit-employee-form" loading={submitting}>
            Save Changes
          </Button>
        </>
      }
    >
      <form
        id="edit-employee-form"
        onSubmit={handleSubmit(submitForm)}
        className="space-y-4"
        noValidate
      >
        <FormField label="Full Name" error={errors.fullName?.message} required>
          <Input error={Boolean(errors.fullName)} {...register('fullName')} />
        </FormField>

        <FormField label="Phone Number" error={errors.phone?.message} required>
          <Input error={Boolean(errors.phone)} {...register('phone')} />
        </FormField>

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

        {branches.length > 0 && (
          <FormField label="Primary Branch" error={errors.branchName?.message}>
            <Select
              options={branches.map((b) => ({ value: b.name, label: `${b.name} (${b.code})` }))}
              {...register('branchName')}
            />
          </FormField>
        )}
      </form>
    </Modal>
  );
};
