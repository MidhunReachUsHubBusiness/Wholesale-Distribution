import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { employeeService } from '@/features/employees/services/employeeService';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import {
  warehouseFormSchema,
  type WarehouseFormValues,
} from '@/features/warehouses/schemas/warehouseSchema';
import { warehouseService } from '@/features/warehouses/services/warehouseService';
import type { ApiError } from '@/types/api';
import type { Employee } from '@/types/employee';

export const WarehouseFormPage: React.FC = () => {
  const { warehouseId } = useParams<{ warehouseId?: string }>();
  const isEdit = Boolean(warehouseId);
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const [loadingInit, setLoadingInit] = React.useState(isEdit);
  const [submitting, setSubmitting] = React.useState(false);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [assignedEmployeeIds, setAssignedEmployeeIds] = React.useState<string[]>([]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<WarehouseFormValues>({
    resolver: zodResolver(warehouseFormSchema),
    defaultValues: {
      name: '',
      code: '',
      type: 'Regional',
      description: '',
      status: 'active',
      contactPerson: '',
      phone: '',
      email: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      district: '',
      state: '',
      postalCode: '',
      country: 'India',
      managerEmployeeId: '',
      isDefault: false,
      storageCapacity: '',
      notes: '',
    },
  });

  React.useEffect(() => {
    if (!activeTenantId || !can('employees.view')) return;
    void employeeService
      .list(activeTenantId, { pageSize: 100 })
      .then((res) => setEmployees(res.items.filter((e) => e.status === 'active')))
      .catch(() => {});
  }, [activeTenantId, can]);

  React.useEffect(() => {
    if (!isEdit || !activeTenantId || !warehouseId) return;
    setLoadingInit(true);
    void warehouseService
      .getWarehouseById(activeTenantId, warehouseId)
      .then((w) => {
        reset({
          name: w.name,
          code: w.code,
          type: w.type,
          description: w.description ?? '',
          status: w.status,
          contactPerson: w.contactPerson,
          phone: w.phone,
          email: w.email,
          addressLine1: w.address.addressLine1,
          addressLine2: w.address.addressLine2 ?? '',
          city: w.address.city,
          district: w.address.district ?? '',
          state: w.address.state,
          postalCode: w.address.postalCode,
          country: w.address.country,
          managerEmployeeId: w.managerEmployeeId ?? '',
          isDefault: w.isDefault,
          storageCapacity: w.storageCapacity ?? '',
          notes: w.notes ?? '',
        });
        setAssignedEmployeeIds(w.assignedEmployeeIds ?? []);
      })
      .catch((err: ApiError) => {
        toast.error(err.message || 'Warehouse not found');
        navigate('/app/warehouses');
      })
      .finally(() => setLoadingInit(false));
  }, [isEdit, activeTenantId, warehouseId, reset, navigate]);

  const isDefault = watch('isDefault');

  const toggleStaff = (empId: string) => {
    setAssignedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId],
    );
  };

  const onSubmit = async (values: WarehouseFormValues) => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const payload = {
        ...values,
        managerEmployeeId: values.managerEmployeeId || null,
        assignedEmployeeIds,
      };
      if (isEdit && warehouseId) {
        await warehouseService.updateWarehouse(activeTenantId, warehouseId, payload);
        toast.success('Warehouse updated');
        navigate(`/app/warehouses/${warehouseId}`);
      } else {
        const created = await warehouseService.createWarehouse(activeTenantId, payload);
        toast.success(`Warehouse "${created.name}" created`);
        navigate(`/app/warehouses/${created.id}`);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.fieldErrors?.code) setError('code', { message: apiErr.fieldErrors.code });
      toast.error(apiErr.message || 'Unable to save warehouse');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) return <PageSkeleton />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={isEdit ? 'Edit Warehouse' : 'Create Warehouse'}
        description="Configure facility metadata, address, manager assignment, and staff access."
        actions={
          <Link to="/app/warehouses">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Warehouses
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>1. General &amp; Contact Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Warehouse Name" error={errors.name?.message} required>
                <Input error={Boolean(errors.name)} {...register('name')} />
              </FormField>
              <FormField label="Warehouse Code (Unique)" error={errors.code?.message} required>
                <Input
                  placeholder="WH-SUR-03"
                  className="uppercase font-mono"
                  error={Boolean(errors.code)}
                  {...register('code')}
                />
              </FormField>
              <FormField label="Warehouse Type">
                <Select
                  options={[
                    { value: 'Main', label: 'Main' },
                    { value: 'Regional', label: 'Regional' },
                    { value: 'Distribution Centre', label: 'Distribution Centre' },
                    { value: 'Retail Store', label: 'Retail Store' },
                    { value: 'Other', label: 'Other' },
                  ]}
                  {...register('type')}
                />
              </FormField>
              <FormField label="Contact Person" error={errors.contactPerson?.message} required>
                <Input error={Boolean(errors.contactPerson)} {...register('contactPerson')} />
              </FormField>
              <FormField label="Phone" error={errors.phone?.message} required>
                <Input error={Boolean(errors.phone)} {...register('phone')} />
              </FormField>
              <FormField label="Email" error={errors.email?.message} required>
                <Input type="email" error={Boolean(errors.email)} {...register('email')} />
              </FormField>
            </div>

            <FormField label="Description">
              <Textarea rows={2} {...register('description')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Facility Address</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Address Line 1" error={errors.addressLine1?.message} required>
                <Input error={Boolean(errors.addressLine1)} {...register('addressLine1')} />
              </FormField>
              <FormField label="Address Line 2 (optional)">
                <Input {...register('addressLine2')} />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="City" error={errors.city?.message} required>
                <Input error={Boolean(errors.city)} {...register('city')} />
              </FormField>
              <FormField label="District">
                <Input {...register('district')} />
              </FormField>
              <FormField label="State" error={errors.state?.message} required>
                <Input error={Boolean(errors.state)} {...register('state')} />
              </FormField>
              <FormField label="Postal Code" error={errors.postalCode?.message} required>
                <Input error={Boolean(errors.postalCode)} {...register('postalCode')} />
              </FormField>
              <FormField label="Country" error={errors.country?.message} required>
                <Input error={Boolean(errors.country)} {...register('country')} />
              </FormField>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. Warehouse Configuration &amp; Staff Assignment</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Warehouse Manager">
                <Select
                  options={[
                    { value: '', label: 'Select Manager...' },
                    ...employees.map((e) => ({
                      value: e.id,
                      label: `${e.fullName} (${e.roleName})`,
                    })),
                  ]}
                  {...register('managerEmployeeId')}
                />
              </FormField>
              <FormField label="Storage Capacity (optional)">
                <Input placeholder="e.g. 20,000 sq ft / 900 slots" {...register('storageCapacity')} />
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

            <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
              <Switch
                label="Default Business Warehouse"
                description="A business maintains one default warehouse for primary procurement and dispatch."
                checked={isDefault}
                onChange={(val) => setValue('isDefault', val)}
              />
            </div>

            {employees.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Assigned Warehouse Employees
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {employees.map((emp) => (
                    <div
                      key={emp.id}
                      className="rounded-lg border border-slate-200 px-3 py-2 dark:border-zinc-800"
                    >
                      <Checkbox
                        label={emp.fullName}
                        description={emp.roleName}
                        checked={assignedEmployeeIds.includes(emp.id)}
                        onChange={() => toggleStaff(emp.id)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <FormField label="Notes">
              <Textarea rows={2} {...register('notes')} />
            </FormField>
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Link to="/app/warehouses">
            <Button variant="outline" disabled={submitting}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" loading={submitting}>
            {isEdit ? 'Save Warehouse Changes' : 'Create Warehouse'}
          </Button>
        </div>
      </form>
    </div>
  );
};
