import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Paperclip, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import {
  supplierFormSchema,
  type SupplierFormValues,
} from '@/features/suppliers/schemas/supplierSchema';
import { env } from '@/config/env';
import { fileService } from '@/services/api/fileService';
import { supplierService } from '@/features/suppliers/services/supplierService';
import type { SupplierAttachment } from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

export const SupplierFormPage: React.FC = () => {
  const { supplierId } = useParams<{ supplierId?: string }>();
  const isEdit = Boolean(supplierId);
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();

  const [loadingInit, setLoadingInit] = React.useState(isEdit);
  const [submitting, setSubmitting] = React.useState(false);
  const [attachments, setAttachments] = React.useState<SupplierAttachment[]>([]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors },
  } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierFormSchema),
    defaultValues: {
      name: '',
      code: '',
      contactPerson: '',
      phone: '',
      alternatePhone: '',
      email: '',
      website: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      district: '',
      state: '',
      postalCode: '',
      country: 'India',
      gstin: '',
      pan: '',
      registrationNumber: '',
      taxRegistrationType: 'Regular GST',
      paymentTerms: '30 days',
      customPaymentDays: 30,
      creditLimit: 500000,
      openingBalance: 0,
      bankName: '',
      accountNumber: '',
      ifscCode: '',
      category: 'Food & Staples Manufacturer',
      notes: '',
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (!isEdit || !activeTenantId || !supplierId) return;
    setLoadingInit(true);
    void supplierService
      .getSupplierById(activeTenantId, supplierId)
      .then((s) => {
        reset({
          name: s.name,
          code: s.code,
          contactPerson: s.contactPerson,
          phone: s.phone,
          alternatePhone: s.alternatePhone ?? '',
          email: s.email,
          website: s.website ?? '',
          addressLine1: s.address.addressLine1,
          addressLine2: s.address.addressLine2 ?? '',
          city: s.address.city,
          district: s.address.district ?? '',
          state: s.address.state,
          postalCode: s.address.postalCode,
          country: s.address.country,
          gstin: s.tax.gstin ?? '',
          pan: s.tax.pan ?? '',
          registrationNumber: s.tax.registrationNumber ?? '',
          taxRegistrationType: s.tax.taxRegistrationType,
          paymentTerms: s.financial.paymentTerms,
          customPaymentDays: s.financial.customPaymentDays,
          creditLimit: s.financial.creditLimit,
          openingBalance: s.financial.openingBalance,
          bankName: s.financial.bankName ?? '',
          accountNumber: s.financial.accountNumber ?? '',
          ifscCode: s.financial.ifscCode ?? '',
          category: s.category,
          notes: s.notes ?? '',
          status: s.status,
        });
        setAttachments(s.attachments ?? []);
      })
      .catch((err: ApiError) => {
        toast.error(err.message || 'Supplier not found');
        navigate('/app/suppliers');
      })
      .finally(() => setLoadingInit(false));
  }, [isEdit, activeTenantId, supplierId, reset, navigate]);

  const paymentTerms = watch('paymentTerms');

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (env.apiMode === 'api' && activeTenantId) {
      try {
        const uploaded = await fileService.uploadTenantFile(activeTenantId, file, {
          category: 'suppliers',
          associatedModel: 'suppliers.Supplier',
          associatedObjectId: supplierId,
        });
        setAttachments((prev) => [
          ...prev,
          {
            id: uploaded.id,
            name: uploaded.originalFilename,
            sizeLabel: `${Math.max(1, Math.round(uploaded.fileSize / 1024))} KB`,
            url: uploaded.url ?? undefined,
            uploadedAt: uploaded.createdAt,
          },
        ]);
        toast.success(`Uploaded "${uploaded.originalFilename}"`);
      } catch (err) {
        toast.error((err as ApiError).message || 'Failed to upload attachment');
      } finally {
        e.target.value = '';
      }
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: `att-${Date.now()}`,
        name: file.name,
        sizeLabel: `${Math.max(1, Math.round(file.size / 1024))} KB`,
        uploadedAt: new Date().toISOString(),
      },
    ]);
    e.target.value = '';
  };

  const onSubmit = async (values: SupplierFormValues) => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const payload = { ...values, attachments };
      if (isEdit && supplierId) {
        await supplierService.updateSupplier(activeTenantId, supplierId, payload);
        toast.success('Supplier updated');
        navigate(`/app/suppliers/${supplierId}`);
      } else {
        const created = await supplierService.createSupplier(activeTenantId, payload);
        toast.success(`Supplier "${created.name}" onboarded`);
        navigate(`/app/suppliers/${created.id}`);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.fieldErrors?.code) setError('code', { message: apiErr.fieldErrors.code });
      toast.error(apiErr.message || 'Unable to save supplier');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) return <PageSkeleton />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={isEdit ? 'Edit Supplier' : 'Create Supplier'}
        description="Record vendor contact details, tax compliance IDs, payment terms, and banking foundation."
        actions={
          <Link to="/app/suppliers">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Suppliers
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>1. Basic Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Supplier / Business Name" error={errors.name?.message} required>
              <Input error={Boolean(errors.name)} {...register('name')} />
            </FormField>
            <FormField label="Supplier Code (Unique)" error={errors.code?.message} required>
              <Input
                placeholder="SUP-004"
                className="uppercase font-mono"
                error={Boolean(errors.code)}
                {...register('code')}
              />
            </FormField>
            <FormField label="Contact Person" error={errors.contactPerson?.message} required>
              <Input error={Boolean(errors.contactPerson)} {...register('contactPerson')} />
            </FormField>
            <FormField label="Email" error={errors.email?.message} required>
              <Input type="email" error={Boolean(errors.email)} {...register('email')} />
            </FormField>
            <FormField label="Phone" error={errors.phone?.message} required>
              <Input error={Boolean(errors.phone)} {...register('phone')} />
            </FormField>
            <FormField label="Alternate Phone (optional)" error={errors.alternatePhone?.message}>
              <Input {...register('alternatePhone')} />
            </FormField>
            <FormField label="Website (optional)" error={errors.website?.message}>
              <Input placeholder="https://vendor.com" error={Boolean(errors.website)} {...register('website')} />
            </FormField>
            <FormField label="Supplier Category" error={errors.category?.message} required>
              <Input placeholder="Manufacturer / Distributor" {...register('category')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Address Details</CardTitle>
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
              <FormField label="District (optional)">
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
            <CardTitle>3. Tax &amp; Financial Terms</CardTitle>
            <CardDescription>
              GSTIN/PAN format validation is client-side only; government registry verification occurs server-side later.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Tax Registration Type">
              <Select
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
              <Input className="uppercase font-mono" error={Boolean(errors.gstin)} {...register('gstin')} />
            </FormField>
            <FormField label="PAN" error={errors.pan?.message}>
              <Input className="uppercase font-mono" error={Boolean(errors.pan)} {...register('pan')} />
            </FormField>
            <FormField label="Registration Number">
              <Input className="font-mono" {...register('registrationNumber')} />
            </FormField>
            <FormField label="Payment Terms">
              <Select
                options={[
                  { value: 'Immediate', label: 'Immediate' },
                  { value: '7 days', label: '7 days' },
                  { value: '15 days', label: '15 days' },
                  { value: '30 days', label: '30 days' },
                  { value: '45 days', label: '45 days' },
                  { value: '60 days', label: '60 days' },
                  { value: 'Custom', label: 'Custom Days' },
                ]}
                {...register('paymentTerms')}
              />
            </FormField>
            {paymentTerms === 'Custom' && (
              <FormField label="Custom Net Days">
                <Input type="number" min="1" {...register('customPaymentDays')} />
              </FormField>
            )}
            <FormField label="Credit Limit" error={errors.creditLimit?.message}>
              <Input type="number" min="0" {...register('creditLimit')} />
            </FormField>
            <FormField label="Opening Balance" error={errors.openingBalance?.message}>
              <Input type="number" min="0" {...register('openingBalance')} />
            </FormField>
            <FormField label="Bank Name (optional)">
              <Input {...register('bankName')} />
            </FormField>
            <FormField label="Account Number (optional)">
              <Input className="font-mono" {...register('accountNumber')} />
            </FormField>
            <FormField label="IFSC / Routing Code (optional)">
              <Input className="uppercase font-mono" {...register('ifscCode')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>4. Additional Notes, Documents &amp; Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Supplier Status">
                <Select
                  options={[
                    { value: 'active', label: 'Active' },
                    { value: 'inactive', label: 'Inactive' },
                  ]}
                  {...register('status')}
                />
              </FormField>
            </div>
            <FormField label="Notes">
              <Textarea rows={2} {...register('notes')} />
            </FormField>

            <div className="space-y-2">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                <Paperclip className="h-3.5 w-3.5" />
                <span>{env.apiMode === 'api' ? 'Attach Compliance Document' : 'Attach Mock Compliance Document'}</span>
                <input type="file" onChange={handleAttachmentUpload} className="sr-only" />
              </label>
              {attachments.length > 0 && (
                <ul className="space-y-1.5">
                  {attachments.map((att) => (
                    <li
                      key={att.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-zinc-800"
                    >
                      <span>
                        {att.name}{' '}
                        <span className="text-slate-400">({att.sizeLabel})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                        }
                        className="text-rose-500 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Link to="/app/suppliers">
            <Button variant="outline" disabled={submitting}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" loading={submitting}>
            {isEdit ? 'Save Supplier Changes' : 'Create Supplier'}
          </Button>
        </div>
      </form>
    </div>
  );
};
