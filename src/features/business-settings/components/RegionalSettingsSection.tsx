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
import { Select } from '@/components/ui/Select';
import { updateRegionalSettingsThunk } from '@/features/business-settings/slice/settingsSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { BusinessSettings } from '@/types/settings';

const regionalSchema = z.object({
  currency: z.string().min(1),
  timezone: z.string().min(1),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY']),
  timeFormat: z.enum(['12h', '24h']),
  financialYearStart: z.string().min(1),
});

type RegionalFormValues = z.infer<typeof regionalSchema>;

export const RegionalSettingsSection: React.FC<{ settings: BusinessSettings }> = ({ settings }) => {
  const dispatch = useAppDispatch();
  const { can } = usePermission();
  const canEdit = can('settings.update');
  const [saving, setSaving] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<RegionalFormValues>({
    resolver: zodResolver(regionalSchema),
    defaultValues: settings.regional,
  });

  React.useEffect(() => {
    reset(settings.regional);
  }, [settings.regional, reset]);

  const onSubmit = async (values: RegionalFormValues) => {
    setSaving(true);
    const res = await dispatch(
      updateRegionalSettingsThunk({ tenantId: settings.tenantId, payload: values }),
    );
    setSaving(false);

    if (updateRegionalSettingsThunk.fulfilled.match(res)) {
      toast.success('Regional preferences saved');
    } else {
      toast.error(res.payload?.message ?? 'Failed to save regional settings');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Regional &amp; Locale Settings</CardTitle>
          <CardDescription>
            Control currency, timezone, financial year calendar, and date/time formats.
          </CardDescription>
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Default Currency" error={errors.currency?.message}>
            <Select
              disabled={!canEdit}
              options={[
                { value: 'INR', label: 'INR — Indian Rupee (₹)' },
                { value: 'USD', label: 'USD — US Dollar ($)' },
                { value: 'EUR', label: 'EUR — Euro (€)' },
                { value: 'GBP', label: 'GBP — British Pound (£)' },
                { value: 'AED', label: 'AED — UAE Dirham' },
              ]}
              {...register('currency')}
            />
          </FormField>

          <FormField label="Timezone" error={errors.timezone?.message}>
            <Select
              disabled={!canEdit}
              options={[
                { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST +05:30)' },
                { value: 'UTC', label: 'UTC (+00:00)' },
                { value: 'America/New_York', label: 'America/New_York (EST)' },
                { value: 'Europe/London', label: 'Europe/London (GMT)' },
                { value: 'Asia/Dubai', label: 'Asia/Dubai (GST +04:00)' },
              ]}
              {...register('timezone')}
            />
          </FormField>

          <FormField label="Date Format" error={errors.dateFormat?.message}>
            <Select
              disabled={!canEdit}
              options={[
                { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY' },
                { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
                { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD' },
                { value: 'DD MMM YYYY', label: 'DD MMM YYYY' },
              ]}
              {...register('dateFormat')}
            />
          </FormField>

          <FormField label="Time Format" error={errors.timeFormat?.message}>
            <Select
              disabled={!canEdit}
              options={[
                { value: '12h', label: '12-hour (02:30 PM)' },
                { value: '24h', label: '24-hour (14:30)' },
              ]}
              {...register('timeFormat')}
            />
          </FormField>

          <FormField
            label="Financial Year Start"
            error={errors.financialYearStart?.message}
            className="sm:col-span-2"
          >
            <Select
              disabled={!canEdit}
              options={[
                { value: 'April', label: 'April (Apr 1 – Mar 31)' },
                { value: 'January', label: 'January (Jan 1 – Dec 31)' },
                { value: 'July', label: 'July (Jul 1 – Jun 30)' },
                { value: 'October', label: 'October (Oct 1 – Sep 30)' },
              ]}
              {...register('financialYearStart')}
            />
          </FormField>
        </CardContent>

        {canEdit && (
          <CardFooter>
            <Button
              variant="outline"
              disabled={!isDirty || saving}
              onClick={() => reset(settings.regional)}
            >
              Reset
            </Button>
            <Button type="submit" loading={saving} disabled={!isDirty}>
              Save Regional Settings
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  );
};
