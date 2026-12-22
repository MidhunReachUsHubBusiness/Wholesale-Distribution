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
import { Select } from '@/components/ui/Select';
import { updateTaxSettingsThunk } from '@/features/business-settings/slice/settingsSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { BusinessSettings } from '@/types/settings';
import { gstinRegex, panRegex } from '@/utils/validators';

const taxSchema = z.object({
  taxRegistrationType: z.enum([
    'Regular GST',
    'Composition Scheme',
    'Unregistered',
    'VAT / International',
  ]),
  gstin: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || gstinRegex.test(val.toUpperCase()),
      'Invalid 15-character GSTIN format',
    ),
  pan: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || panRegex.test(val.toUpperCase()),
      'Invalid 10-character PAN format',
    ),
  registrationNumber: z.string().trim().optional(),
});

type TaxFormValues = z.infer<typeof taxSchema>;

export const TaxRegistrationSection: React.FC<{ settings: BusinessSettings }> = ({ settings }) => {
  const dispatch = useAppDispatch();
  const { can } = usePermission();
  const canEdit = can('settings.update');
  const [saving, setSaving] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<TaxFormValues>({
    resolver: zodResolver(taxSchema),
    defaultValues: settings.registration,
  });

  React.useEffect(() => {
    reset(settings.registration);
  }, [settings.registration, reset]);

  const onSubmit = async (values: TaxFormValues) => {
    setSaving(true);
    const res = await dispatch(
      updateTaxSettingsThunk({
        tenantId: settings.tenantId,
        payload: {
          ...values,
          gstin: values.gstin?.toUpperCase() || undefined,
          pan: values.pan?.toUpperCase() || undefined,
        },
      }),
    );
    setSaving(false);

    if (updateTaxSettingsThunk.fulfilled.match(res)) {
      toast.success('Tax and registration settings updated');
    } else {
      toast.error(res.payload?.message ?? 'Failed to save tax settings');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Tax &amp; Registration Settings</CardTitle>
          <CardDescription>
            Statutory identifiers required for B2B wholesale invoicing and compliance.
          </CardDescription>
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="Tax Registration Type"
            error={errors.taxRegistrationType?.message}
            required
          >
            <Select
              disabled={!canEdit}
              options={[
                { value: 'Regular GST', label: 'Regular GST' },
                { value: 'Composition Scheme', label: 'Composition Scheme' },
                { value: 'Unregistered', label: 'Unregistered' },
                { value: 'VAT / International', label: 'VAT / International' },
              ]}
              {...register('taxRegistrationType')}
            />
          </FormField>

          <FormField label="GSTIN" error={errors.gstin?.message}>
            <Input
              disabled={!canEdit}
              placeholder="27AABCA1234F1Z5"
              className="uppercase font-mono"
              error={Boolean(errors.gstin)}
              {...register('gstin')}
            />
          </FormField>

          <FormField label="PAN" error={errors.pan?.message}>
            <Input
              disabled={!canEdit}
              placeholder="AABCA1234F"
              className="uppercase font-mono"
              error={Boolean(errors.pan)}
              {...register('pan')}
            />
          </FormField>

          <FormField
            label="Business Registration Number"
            error={errors.registrationNumber?.message}
          >
            <Input
              disabled={!canEdit}
              placeholder="CIN / Trade License ID"
              className="font-mono"
              {...register('registrationNumber')}
            />
          </FormField>
        </CardContent>

        {canEdit && (
          <CardFooter>
            <Button
              variant="outline"
              disabled={!isDirty || saving}
              onClick={() => reset(settings.registration)}
            >
              Reset
            </Button>
            <Button type="submit" loading={saving} disabled={!isDirty}>
              Save Tax Settings
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  );
};
