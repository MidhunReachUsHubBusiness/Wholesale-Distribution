import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAppDispatch } from '@/app/store/hooks';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { updateAddressSettingsThunk } from '@/features/business-settings/slice/settingsSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { BusinessSettings } from '@/types/settings';

const addressSchema = z.object({
  addressLine1: z.string().trim().min(3, 'Street address is required'),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required'),
  state: z.string().trim().min(2, 'State is required'),
  country: z.string().trim().min(2, 'Country is required'),
  postalCode: z.string().trim().min(4, 'Postal code is required'),
});

type AddressFormValues = z.infer<typeof addressSchema>;

export const AddressSettingsSection: React.FC<{ settings: BusinessSettings }> = ({ settings }) => {
  const dispatch = useAppDispatch();
  const { can } = usePermission();
  const canEdit = can('settings.update');
  const [saving, setSaving] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<AddressFormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: settings.address,
  });

  React.useEffect(() => {
    reset(settings.address);
  }, [settings.address, reset]);

  const onSubmit = async (values: AddressFormValues) => {
    setSaving(true);
    const res = await dispatch(
      updateAddressSettingsThunk({ tenantId: settings.tenantId, payload: values }),
    );
    setSaving(false);

    if (updateAddressSettingsThunk.fulfilled.match(res)) {
      toast.success('Address settings updated');
    } else {
      toast.error(res.payload?.message ?? 'Failed to save address settings');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Address Settings</CardTitle>
          <CardDescription>
            Registered corporate office and billing address for wholesale documents.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <FormField label="Address Line 1" error={errors.addressLine1?.message} required>
            <Input
              disabled={!canEdit}
              error={Boolean(errors.addressLine1)}
              {...register('addressLine1')}
            />
          </FormField>

          <FormField label="Address Line 2 (optional)" error={errors.addressLine2?.message}>
            <Input disabled={!canEdit} {...register('addressLine2')} />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="City" error={errors.city?.message} required>
              <Input disabled={!canEdit} error={Boolean(errors.city)} {...register('city')} />
            </FormField>

            <FormField label="State / Province" error={errors.state?.message} required>
              <Input disabled={!canEdit} error={Boolean(errors.state)} {...register('state')} />
            </FormField>

            <FormField label="Country" error={errors.country?.message} required>
              <Input disabled={!canEdit} error={Boolean(errors.country)} {...register('country')} />
            </FormField>

            <FormField label="Postal Code" error={errors.postalCode?.message} required>
              <Input
                disabled={!canEdit}
                error={Boolean(errors.postalCode)}
                {...register('postalCode')}
              />
            </FormField>
          </div>
        </CardContent>

        {canEdit && (
          <CardFooter>
            <Button
              variant="outline"
              disabled={!isDirty || saving}
              onClick={() => reset(settings.address)}
            >
              Reset
            </Button>
            <Button type="submit" loading={saving} disabled={!isDirty}>
              Save Address
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  );
};
