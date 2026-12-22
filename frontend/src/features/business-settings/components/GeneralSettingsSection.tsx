import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Upload } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAppDispatch } from '@/app/store/hooks';
import { env } from '@/config/env';
import { fileService } from '@/services/api/fileService';
import type { ApiError } from '@/types/api';
import { Avatar } from '@/components/ui/Avatar';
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
import { Textarea } from '@/components/ui/Textarea';
import { updateGeneralSettingsThunk } from '@/features/business-settings/slice/settingsSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { BusinessSettings } from '@/types/settings';
import { phoneSchema } from '@/utils/validators';

const generalSchema = z.object({
  name: z.string().trim().min(2, 'Business name is required'),
  logoUrl: z.string().optional(),
  description: z.string().trim().min(10, 'Description must be at least 10 characters'),
  category: z.string().trim().min(2, 'Select a business category'),
  email: z.string().trim().email('Enter a valid contact email'),
  phone: phoneSchema,
  website: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => !v || /^https?:\/\/.+/.test(v),
      'Website must start with http:// or https://',
    ),
});

type GeneralFormValues = z.infer<typeof generalSchema>;

const CATEGORY_OPTIONS = [
  { value: 'FMCG & Consumer Goods', label: 'FMCG & Consumer Goods' },
  { value: 'Pharmaceuticals & Healthcare', label: 'Pharmaceuticals & Healthcare' },
  { value: 'Hardware & Construction', label: 'Hardware & Construction' },
  { value: 'Electronics & Appliances', label: 'Electronics & Appliances' },
  { value: 'Food & Beverage Supply', label: 'Food & Beverage Supply' },
  { value: 'Apparel & Textiles', label: 'Apparel & Textiles' },
  { value: 'Industrial & Chemical', label: 'Industrial & Chemical' },
];

export const GeneralSettingsSection: React.FC<{ settings: BusinessSettings }> = ({ settings }) => {
  const dispatch = useAppDispatch();
  const { can } = usePermission();
  const canEdit = can('settings.update');
  const [saving, setSaving] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<GeneralFormValues>({
    resolver: zodResolver(generalSchema),
    defaultValues: settings.general,
  });

  React.useEffect(() => {
    reset(settings.general);
  }, [settings.general, reset]);

  const logoUrl = watch('logoUrl');
  const businessName = watch('name');

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error('Logo must be smaller than 1 MB');
      return;
    }
    if (env.apiMode === 'api') {
      try {
        const stored = await fileService.uploadTenantFile(settings.tenantId, file, {
          category: 'business_docs',
          visibility: 'public',
          associatedModel: 'tenancy.Tenant',
          associatedObjectId: settings.tenantId,
        });
        if (stored.url) {
          setValue('logoUrl', stored.url, { shouldDirty: true });
          toast.success('Business logo uploaded. Save changes to apply.');
        }
      } catch (err) {
        toast.error((err as ApiError).message || 'Failed to upload business logo');
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setValue('logoUrl', reader.result, { shouldDirty: true });
      }
    };
    reader.readAsDataURL(file);
  };

  const onSubmit = async (values: GeneralFormValues) => {
    setSaving(true);
    const res = await dispatch(
      updateGeneralSettingsThunk({ tenantId: settings.tenantId, payload: values }),
    );
    setSaving(false);

    if (updateGeneralSettingsThunk.fulfilled.match(res)) {
      toast.success('General business settings updated');
    } else {
      toast.error(res.payload?.message ?? 'Failed to save general settings');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>General Business Settings</CardTitle>
          <CardDescription>
            Core wholesale company branding, contact details, and public profile.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar src={logoUrl} name={businessName || 'Business'} size="xl" rounded="lg" />
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">Business Logo</p>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload New Logo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </label>
                  {logoUrl && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setValue('logoUrl', '', { shouldDirty: true })}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Business Name" error={errors.name?.message} required>
              <Input
                disabled={!canEdit}
                error={Boolean(errors.name)}
                {...register('name')}
              />
            </FormField>

            <FormField label="Business Category" error={errors.category?.message} required>
              <Select
                disabled={!canEdit}
                options={CATEGORY_OPTIONS}
                error={Boolean(errors.category)}
                {...register('category')}
              />
            </FormField>

            <FormField label="Contact Email" error={errors.email?.message} required>
              <Input
                type="email"
                disabled={!canEdit}
                error={Boolean(errors.email)}
                {...register('email')}
              />
            </FormField>

            <FormField label="Phone Number" error={errors.phone?.message} required>
              <Input
                disabled={!canEdit}
                error={Boolean(errors.phone)}
                {...register('phone')}
              />
            </FormField>
          </div>

          <FormField label="Website" error={errors.website?.message}>
            <Input
              disabled={!canEdit}
              placeholder="https://company.com"
              error={Boolean(errors.website)}
              {...register('website')}
            />
          </FormField>

          <FormField label="Business Description" error={errors.description?.message} required>
            <Textarea
              rows={3}
              disabled={!canEdit}
              error={Boolean(errors.description)}
              {...register('description')}
            />
          </FormField>
        </CardContent>

        {canEdit && (
          <CardFooter>
            <Button
              variant="outline"
              disabled={!isDirty || saving}
              onClick={() => reset(settings.general)}
            >
              Reset
            </Button>
            <Button type="submit" loading={saving} disabled={!isDirty}>
              Save General Settings
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  );
};
