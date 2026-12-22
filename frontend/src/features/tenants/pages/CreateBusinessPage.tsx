import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, Check, Upload } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAppDispatch } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { tenantService } from '@/features/tenants/services/tenantService';
import { createBusinessThunk, fetchTenantContext } from '@/features/tenants/slice/tenantSlice';
import { env } from '@/config/env';
import { fileService } from '@/services/api/fileService';
import type { BusinessType } from '@/types/tenant';
import { cn } from '@/utils/cn';
import { gstinRegex, panRegex, phoneSchema } from '@/utils/validators';

const createBusinessSchema = z.object({
  // Step 1
  name: z.string().trim().min(2, 'Business name is required'),
  businessType: z.enum([
    'Wholesale Distributor',
    'Manufacturer & Distributor',
    'Regional Stockist',
    'Import / Export Trading',
    'B2B Cash & Carry',
  ]),
  category: z.string().trim().min(2, 'Select or enter a business category'),
  description: z.string().trim().min(10, 'Provide a brief description (min 10 characters)'),
  logoUrl: z.string().optional(),
  // Step 2
  email: z.string().trim().email('Enter a valid business email'),
  phone: phoneSchema,
  website: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^https?:\/\/.+/.test(v), 'Enter a valid URL starting with http:// or https://'),
  contactPerson: z.string().trim().min(2, 'Primary contact person is required'),
  // Step 3
  addressLine1: z.string().trim().min(3, 'Address line 1 is required'),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(2, 'City is required'),
  state: z.string().trim().min(2, 'State / Province is required'),
  country: z.string().trim().min(2, 'Country is required'),
  postalCode: z.string().trim().min(4, 'Postal code is required'),
  // Step 4
  gstin: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || gstinRegex.test(val.toUpperCase()),
      'Invalid 15-character GSTIN format (e.g. 27AABCA1234F1Z5)',
    ),
  pan: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || panRegex.test(val.toUpperCase()),
      'Invalid 10-character PAN format (e.g. AABCA1234F)',
    ),
  registrationNumber: z.string().trim().optional(),
  // Step 5
  currency: z.string().min(1, 'Select default currency'),
  timezone: z.string().min(1, 'Select timezone'),
  financialYearStart: z.string().min(1, 'Select financial year'),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY']),
});

type WizardFormValues = z.infer<typeof createBusinessSchema>;

const STEPS: {
  id: number;
  title: string;
  subtitle: string;
  fields: (keyof WizardFormValues)[];
}[] = [
  {
    id: 1,
    title: 'Basic Info',
    subtitle: 'Company identity and wholesale category',
    fields: ['name', 'businessType', 'category', 'description', 'logoUrl'],
  },
  {
    id: 2,
    title: 'Contact Info',
    subtitle: 'Official communication channels',
    fields: ['email', 'phone', 'website', 'contactPerson'],
  },
  {
    id: 3,
    title: 'Address',
    subtitle: 'Primary headquarters address',
    fields: ['addressLine1', 'addressLine2', 'city', 'state', 'country', 'postalCode'],
  },
  {
    id: 4,
    title: 'Registration',
    subtitle: 'Tax & compliance identifiers',
    fields: ['gstin', 'pan', 'registrationNumber'],
  },
  {
    id: 5,
    title: 'Preferences',
    subtitle: 'Currency, timezone, and fiscal defaults',
    fields: ['currency', 'timezone', 'financialYearStart', 'dateFormat'],
  },
  {
    id: 6,
    title: 'Review & Create',
    subtitle: 'Verify all details before onboarding',
    fields: [],
  },
];

const BUSINESS_TYPE_OPTIONS: { value: BusinessType; label: string }[] = [
  { value: 'Wholesale Distributor', label: 'Wholesale Distributor' },
  { value: 'Manufacturer & Distributor', label: 'Manufacturer & Distributor' },
  { value: 'Regional Stockist', label: 'Regional Stockist' },
  { value: 'Import / Export Trading', label: 'Import / Export Trading' },
  { value: 'B2B Cash & Carry', label: 'B2B Cash & Carry' },
];

const CATEGORY_OPTIONS = [
  { value: 'FMCG & Consumer Goods', label: 'FMCG & Consumer Goods' },
  { value: 'Pharmaceuticals & Healthcare', label: 'Pharmaceuticals & Healthcare' },
  { value: 'Hardware & Construction', label: 'Hardware & Construction' },
  { value: 'Electronics & Appliances', label: 'Electronics & Appliances' },
  { value: 'Food & Beverage Supply', label: 'Food & Beverage Supply' },
  { value: 'Apparel & Textiles', label: 'Apparel & Textiles' },
  { value: 'Industrial & Chemical', label: 'Industrial & Chemical' },
];

export const CreateBusinessPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [step, setStep] = React.useState(1);
  const [submitting, setSubmitting] = React.useState(false);
  const [selectedLogoFile, setSelectedLogoFile] = React.useState<File | null>(null);

  const {
    register,
    trigger,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<WizardFormValues>({
    resolver: zodResolver(createBusinessSchema),
    defaultValues: {
      name: '',
      businessType: 'Wholesale Distributor',
      category: 'FMCG & Consumer Goods',
      description: '',
      logoUrl: '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      website: '',
      contactPerson: user?.fullName ?? '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      country: 'India',
      postalCode: '',
      gstin: '',
      pan: '',
      registrationNumber: '',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStart: 'April',
      dateFormat: 'DD/MM/YYYY',
    },
  });

  const values = watch();

  const handleNext = async () => {
    const currentConfig = STEPS[step - 1]!;
    const valid = await trigger(currentConfig.fields);
    if (valid) {
      setStep((prev) => Math.min(6, prev + 1));
    }
  };

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error('Please upload an image under 1 MB');
      return;
    }
    if (env.apiMode === 'api') {
      setSelectedLogoFile(file);
      const previewUrl = URL.createObjectURL(file);
      setValue('logoUrl', previewUrl);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setValue('logoUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const onSubmit = async (formValues: WizardFormValues) => {
    setSubmitting(true);
    const sanitizedLogo =
      env.apiMode === 'api' && formValues.logoUrl?.startsWith('blob:')
        ? undefined
        : formValues.logoUrl;
    const result = await dispatch(
      createBusinessThunk({
        ...formValues,
        logoUrl: sanitizedLogo,
        gstin: formValues.gstin?.toUpperCase(),
        pan: formValues.pan?.toUpperCase(),
      }),
    );

    if (createBusinessThunk.fulfilled.match(result)) {
      const createdTenantId = result.payload.tenant.id;
      if (env.apiMode === 'api' && selectedLogoFile) {
        try {
          const uploaded = await fileService.uploadTenantFile(createdTenantId, selectedLogoFile, {
            category: 'business_docs',
            visibility: 'public',
            associatedModel: 'tenancy.Tenant',
            associatedObjectId: createdTenantId,
          });
          if (uploaded.url) {
            await tenantService.updateBusiness(createdTenantId, { logoUrl: uploaded.url });
            await dispatch(fetchTenantContext(createdTenantId));
          }
        } catch {
          toast.warning('Workspace created, but logo upload failed. You can retry in Business Settings.');
        }
      }
      setSubmitting(false);
      toast.success(`Business "${result.payload.tenant.name}" created! You are the Business Owner.`);
      navigate('/app/dashboard', {
        replace: true,
        state: { justOnboarded: true, businessName: result.payload.tenant.name },
      });
    } else {
      setSubmitting(false);
      toast.error(result.payload?.message ?? 'Failed to create business workspace.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Onboard a New Wholesale Business"
        description="Complete the 6-step setup wizard to initialize your tenant workspace, owner role, and headquarters."
        actions={
          <Link to="/businesses">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Businesses
            </Button>
          </Link>
        }
      />

      {/* Stepper */}
      <nav aria-label="Onboarding steps" className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        {STEPS.map((s) => {
          const isCompleted = step > s.id;
          const isActive = step === s.id;
          return (
            <button
              key={s.id}
              type="button"
              disabled={s.id > step}
              onClick={() => {
                if (s.id < step) setStep(s.id);
              }}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                isActive
                  ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/30'
                  : isCompleted
                    ? 'border-emerald-200 bg-white hover:bg-slate-50 cursor-pointer dark:border-emerald-900/60 dark:bg-zinc-900'
                    : 'border-slate-200 bg-white opacity-60 dark:border-zinc-800 dark:bg-zinc-900',
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                  isActive
                    ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                    : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
                )}
              >
                {isCompleted ? <Check className="h-3 w-3" /> : s.id}
              </span>
              <span className="truncate text-xs font-medium text-slate-800 dark:text-zinc-200">
                {s.title}
              </span>
            </button>
          );
        })}
      </nav>

      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>
              Step {step} of 6: {STEPS[step - 1]!.title}
            </CardTitle>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {STEPS[step - 1]!.subtitle}
            </p>
          </CardHeader>

          <CardContent className="space-y-5">
            {step === 1 && (
              <div className="space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <Avatar
                    src={values.logoUrl}
                    name={values.name || 'New Business'}
                    size="xl"
                    rounded="lg"
                  />
                  <div className="flex-1 space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300">
                      Business Logo (optional)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload Logo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleLogoFile}
                          className="sr-only"
                        />
                      </label>
                      {values.logoUrl && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setValue('logoUrl', '')}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    label="Business Name"
                    htmlFor="cb-name"
                    error={errors.name?.message}
                    required
                  >
                    <Input
                      id="cb-name"
                      placeholder="e.g. Summit Supply & Wholesale Pvt Ltd"
                      error={Boolean(errors.name)}
                      {...register('name')}
                    />
                  </FormField>

                  <FormField
                    label="Business Type"
                    htmlFor="cb-type"
                    error={errors.businessType?.message}
                    required
                  >
                    <Select
                      id="cb-type"
                      options={BUSINESS_TYPE_OPTIONS}
                      error={Boolean(errors.businessType)}
                      {...register('businessType')}
                    />
                  </FormField>
                </div>

                <FormField
                  label="Business Category"
                  htmlFor="cb-cat"
                  error={errors.category?.message}
                  required
                >
                  <Select
                    id="cb-cat"
                    options={CATEGORY_OPTIONS}
                    error={Boolean(errors.category)}
                    {...register('category')}
                  />
                </FormField>

                <FormField
                  label="Business Description"
                  htmlFor="cb-desc"
                  error={errors.description?.message}
                  required
                >
                  <Textarea
                    id="cb-desc"
                    rows={3}
                    placeholder="Describe products distributed, target territories, or supply model..."
                    error={Boolean(errors.description)}
                    {...register('description')}
                  />
                </FormField>
              </div>
            )}

            {step === 2 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  label="Business Email"
                  htmlFor="cb-email"
                  error={errors.email?.message}
                  required
                >
                  <Input
                    id="cb-email"
                    type="email"
                    placeholder="operations@company.com"
                    error={Boolean(errors.email)}
                    {...register('email')}
                  />
                </FormField>

                <FormField
                  label="Phone Number"
                  htmlFor="cb-phone"
                  error={errors.phone?.message}
                  required
                >
                  <Input
                    id="cb-phone"
                    placeholder="+91 22 4890 1200"
                    error={Boolean(errors.phone)}
                    {...register('phone')}
                  />
                </FormField>

                <FormField
                  label="Contact Person"
                  htmlFor="cb-contact"
                  error={errors.contactPerson?.message}
                  required
                >
                  <Input
                    id="cb-contact"
                    placeholder="Full name of primary contact"
                    error={Boolean(errors.contactPerson)}
                    {...register('contactPerson')}
                  />
                </FormField>

                <FormField
                  label="Website (optional)"
                  htmlFor="cb-web"
                  error={errors.website?.message}
                >
                  <Input
                    id="cb-web"
                    placeholder="https://company.com"
                    error={Boolean(errors.website)}
                    {...register('website')}
                  />
                </FormField>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <FormField
                  label="Address Line 1"
                  htmlFor="cb-addr1"
                  error={errors.addressLine1?.message}
                  required
                >
                  <Input
                    id="cb-addr1"
                    placeholder="Plot / Street / Industrial Area"
                    error={Boolean(errors.addressLine1)}
                    {...register('addressLine1')}
                  />
                </FormField>

                <FormField
                  label="Address Line 2 (optional)"
                  htmlFor="cb-addr2"
                  error={errors.addressLine2?.message}
                >
                  <Input
                    id="cb-addr2"
                    placeholder="Suite, Wing, or Landmark"
                    {...register('addressLine2')}
                  />
                </FormField>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField label="City" htmlFor="cb-city" error={errors.city?.message} required>
                    <Input
                      id="cb-city"
                      placeholder="Mumbai"
                      error={Boolean(errors.city)}
                      {...register('city')}
                    />
                  </FormField>
                  <FormField label="State" htmlFor="cb-state" error={errors.state?.message} required>
                    <Input
                      id="cb-state"
                      placeholder="Maharashtra"
                      error={Boolean(errors.state)}
                      {...register('state')}
                    />
                  </FormField>
                  <FormField
                    label="Country"
                    htmlFor="cb-country"
                    error={errors.country?.message}
                    required
                  >
                    <Input
                      id="cb-country"
                      placeholder="India"
                      error={Boolean(errors.country)}
                      {...register('country')}
                    />
                  </FormField>
                  <FormField
                    label="Postal Code"
                    htmlFor="cb-zip"
                    error={errors.postalCode?.message}
                    required
                  >
                    <Input
                      id="cb-zip"
                      placeholder="400093"
                      error={Boolean(errors.postalCode)}
                      {...register('postalCode')}
                    />
                  </FormField>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  label="GSTIN (optional)"
                  htmlFor="cb-gstin"
                  error={errors.gstin?.message}
                  hint="15-character Goods & Services Tax ID (e.g. 27AABCA1234F1Z5)"
                >
                  <Input
                    id="cb-gstin"
                    placeholder="27AABCA1234F1Z5"
                    className="uppercase font-mono"
                    error={Boolean(errors.gstin)}
                    {...register('gstin')}
                  />
                </FormField>

                <FormField
                  label="PAN (optional)"
                  htmlFor="cb-pan"
                  error={errors.pan?.message}
                  hint="10-character Permanent Account Number (e.g. AABCA1234F)"
                >
                  <Input
                    id="cb-pan"
                    placeholder="AABCA1234F"
                    className="uppercase font-mono"
                    error={Boolean(errors.pan)}
                    {...register('pan')}
                  />
                </FormField>

                <FormField
                  label="Business Registration Number (optional)"
                  htmlFor="cb-regno"
                  error={errors.registrationNumber?.message}
                  className="sm:col-span-2"
                >
                  <Input
                    id="cb-regno"
                    placeholder="CIN / Trade License / State Registration ID"
                    className="font-mono"
                    {...register('registrationNumber')}
                  />
                </FormField>
              </div>
            )}

            {step === 5 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  label="Default Currency"
                  htmlFor="cb-currency"
                  error={errors.currency?.message}
                  required
                >
                  <Select
                    id="cb-currency"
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

                <FormField
                  label="Timezone"
                  htmlFor="cb-tz"
                  error={errors.timezone?.message}
                  required
                >
                  <Select
                    id="cb-tz"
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

                <FormField
                  label="Financial Year Start"
                  htmlFor="cb-fy"
                  error={errors.financialYearStart?.message}
                  required
                >
                  <Select
                    id="cb-fy"
                    options={[
                      { value: 'April', label: 'April – March (India / UK)' },
                      { value: 'January', label: 'January – December (Calendar)' },
                      { value: 'July', label: 'July – June' },
                      { value: 'October', label: 'October – September' },
                    ]}
                    {...register('financialYearStart')}
                  />
                </FormField>

                <FormField
                  label="Date Format"
                  htmlFor="cb-df"
                  error={errors.dateFormat?.message}
                  required
                >
                  <Select
                    id="cb-df"
                    options={[
                      { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (22/12/2026)' },
                      { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY (12/22/2026)' },
                      { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (2026-12-22)' },
                      { value: 'DD MMM YYYY', label: 'DD MMM YYYY (22 Dec 2026)' },
                    ]}
                    {...register('dateFormat')}
                  />
                </FormField>
              </div>
            )}

            {step === 6 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <ReviewSection title="Basic Information" onEdit={() => setStep(1)}>
                    <ReviewItem label="Business Name" value={values.name} />
                    <ReviewItem label="Type" value={values.businessType} />
                    <ReviewItem label="Category" value={values.category} />
                    <ReviewItem label="Description" value={values.description} />
                  </ReviewSection>

                  <ReviewSection title="Contact Details" onEdit={() => setStep(2)}>
                    <ReviewItem label="Contact Person" value={values.contactPerson} />
                    <ReviewItem label="Email" value={values.email} />
                    <ReviewItem label="Phone" value={values.phone} />
                    <ReviewItem label="Website" value={values.website || '—'} />
                  </ReviewSection>

                  <ReviewSection title="Address" onEdit={() => setStep(3)}>
                    <ReviewItem
                      label="Street"
                      value={[values.addressLine1, values.addressLine2].filter(Boolean).join(', ')}
                    />
                    <ReviewItem
                      label="City / State"
                      value={`${values.city}, ${values.state}`}
                    />
                    <ReviewItem
                      label="Country / PIN"
                      value={`${values.country} — ${values.postalCode}`}
                    />
                  </ReviewSection>

                  <ReviewSection title="Registration & Preferences" onEdit={() => setStep(4)}>
                    <ReviewItem label="GSTIN" value={values.gstin?.toUpperCase() || 'Not provided'} />
                    <ReviewItem label="PAN" value={values.pan?.toUpperCase() || 'Not provided'} />
                    <ReviewItem label="Currency / FY" value={`${values.currency} · Starts ${values.financialYearStart}`} />
                    <ReviewItem label="Timezone / Date" value={`${values.timezone} · ${values.dateFormat}`} />
                  </ReviewSection>
                </div>

                <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                  Creating this business automatically assigns you as the <strong>Business Owner</strong>, provisions default wholesale RBAC roles, and creates your primary Head Office branch.
                </div>
              </div>
            )}
          </CardContent>

          <CardFooter className="justify-between">
            <Button
              variant="outline"
              disabled={step === 1 || submitting}
              onClick={() => setStep((prev) => Math.max(1, prev - 1))}
              leftIcon={<ArrowLeft className="h-4 w-4" />}
            >
              Previous
            </Button>

            {step < 6 ? (
              <Button
                onClick={() => void handleNext()}
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Continue
              </Button>
            ) : (
              <Button type="submit" loading={submitting} leftIcon={<Check className="h-4 w-4" />}>
                Create Business Workspace
              </Button>
            )}
          </CardFooter>
        </Card>
      </form>
    </div>
  );
};

const ReviewSection: React.FC<{
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}> = ({ title, onEdit, children }) => (
  <div className="rounded-lg border border-slate-200 p-4 dark:border-zinc-800">
    <div className="mb-2.5 flex items-center justify-between">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
        {title}
      </h4>
      <button
        type="button"
        onClick={onEdit}
        className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
      >
        Edit
      </button>
    </div>
    <dl className="space-y-1.5">{children}</dl>
  </div>
);

const ReviewItem: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex justify-between gap-3 text-xs">
    <dt className="text-slate-500 dark:text-zinc-400 shrink-0">{label}</dt>
    <dd className="text-right font-medium text-slate-900 dark:text-zinc-100 break-words">{value}</dd>
  </div>
);
