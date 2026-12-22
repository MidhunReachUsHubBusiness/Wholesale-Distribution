import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import {
  customerFormSchema,
  type CustomerFormValues,
} from '@/features/customers/schemas/customerSchema';
import { customerService } from '@/features/customers/services/customerService';
import { fetchCustomerGroups } from '@/features/customers/slice/customerSlice';
import type { CustomerProductDiscount } from '@/features/customers/types/customer';
import { productService } from '@/features/products/services/productService';
import type { Product } from '@/features/products/types/product';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

const EMPTY_ADDR = {
  addressLine1: '',
  addressLine2: '',
  city: '',
  district: '',
  state: '',
  postalCode: '',
  country: 'India',
};

export const CustomerFormPage: React.FC = () => {
  const { customerId } = useParams<{ customerId?: string }>();
  const isEdit = Boolean(customerId);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const groups = useAppSelector((s) => s.customers.groups);

  const [loadingInit, setLoadingInit] = React.useState(isEdit);
  const [submitting, setSubmitting] = React.useState(false);
  const [catalogProducts, setCatalogProducts] = React.useState<Product[]>([]);
  const [productDiscounts, setProductDiscounts] = React.useState<CustomerProductDiscount[]>([]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: {
      name: '',
      code: '',
      customerType: 'Retailer',
      groupId: '',
      contactPerson: '',
      phone: '',
      alternatePhone: '',
      email: '',
      billingAddress: EMPTY_ADDR,
      shippingSameAsBilling: true,
      shippingAddress: EMPTY_ADDR,
      gstin: '',
      pan: '',
      taxRegistrationType: 'Regular GST',
      creditLimit: 250000,
      paymentTerms: '15 days',
      openingBalance: 0,
      preferredPaymentMethod: 'Bank Transfer',
      defaultPriceLevel: 'Wholesale',
      discountPercent: 0,
      priceRuleNotes: '',
      status: 'active',
    },
  });

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchCustomerGroups(activeTenantId));
    void productService
      .getProducts(activeTenantId, { pageSize: 100 })
      .then((res) => setCatalogProducts(res.items))
      .catch(() => {});
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!isEdit || !activeTenantId || !customerId) return;
    setLoadingInit(true);
    void customerService
      .getCustomerById(activeTenantId, customerId)
      .then((c) => {
        reset({
          name: c.name,
          code: c.code,
          customerType: c.customerType,
          groupId: c.groupId ?? '',
          contactPerson: c.contactPerson,
          phone: c.phone,
          alternatePhone: c.alternatePhone ?? '',
          email: c.email,
          billingAddress: c.billingAddress,
          shippingSameAsBilling: c.shippingSameAsBilling,
          shippingAddress: c.shippingAddress,
          gstin: c.tax.gstin ?? '',
          pan: c.tax.pan ?? '',
          taxRegistrationType: c.tax.taxRegistrationType,
          creditLimit: c.financial.creditLimit,
          paymentTerms: c.financial.paymentTerms,
          customPaymentDays: c.financial.customPaymentDays,
          openingBalance: c.financial.openingBalance,
          preferredPaymentMethod: c.financial.preferredPaymentMethod,
          defaultPriceLevel: c.pricing.defaultPriceLevel,
          discountPercent: c.pricing.discountPercent,
          priceRuleNotes: c.pricing.priceRuleNotes ?? '',
          status: c.status,
        });
        setProductDiscounts(c.pricing.productDiscounts ?? []);
      })
      .catch((err: ApiError) => {
        toast.error(err.message || 'Customer not found');
        navigate('/app/customers');
      })
      .finally(() => setLoadingInit(false));
  }, [isEdit, activeTenantId, customerId, reset, navigate]);

  const shippingSameAsBilling = watch('shippingSameAsBilling');

  const handleGroupChange = (groupId: string) => {
    setValue('groupId', groupId);
    const grp = groups.find((g) => g.id === groupId);
    if (grp) {
      setValue('defaultPriceLevel', grp.defaultPriceLevel);
      setValue('discountPercent', grp.defaultDiscountPercent);
    }
  };

  const handleAddProductDiscount = () => {
    if (catalogProducts.length === 0) return;
    const first = catalogProducts[0]!;
    setProductDiscounts((prev) => [
      ...prev,
      {
        id: `cpd-${Date.now()}`,
        productId: first.id,
        productName: first.name,
        productSku: first.sku,
        discountPercent: 5,
        customPrice: Math.round(first.wholesalePrice * 0.95),
      },
    ]);
  };

  const onSubmit = async (values: CustomerFormValues) => {
    if (!activeTenantId) return;
    setSubmitting(true);
    try {
      const payload = {
        ...values,
        groupId: values.groupId || null,
        shippingAddress: values.shippingSameAsBilling
          ? values.billingAddress
          : (values.shippingAddress ?? values.billingAddress),
        productDiscounts,
      };
      if (isEdit && customerId) {
        await customerService.updateCustomer(activeTenantId, customerId, payload);
        toast.success('Customer updated');
        navigate(`/app/customers/${customerId}`);
      } else {
        const created = await customerService.createCustomer(activeTenantId, payload);
        toast.success(`Customer "${created.name}" created`);
        navigate(`/app/customers/${created.id}`);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.fieldErrors?.code) setError('code', { message: apiErr.fieldErrors.code });
      toast.error(apiErr.message || 'Unable to save customer');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) return <PageSkeleton />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={isEdit ? 'Edit Customer' : 'Create Customer'}
        description="Configure B2B buyer details, billing/shipping locations, credit limits, and custom product pricing."
        actions={
          <Link to="/app/customers">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Customers
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>1. Basic &amp; Group Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Customer / Business Name" error={errors.name?.message} required>
              <Input error={Boolean(errors.name)} {...register('name')} />
            </FormField>
            <FormField label="Customer Code (Unique)" error={errors.code?.message} required>
              <Input
                placeholder="CUST-004"
                className="uppercase font-mono"
                error={Boolean(errors.code)}
                {...register('code')}
              />
            </FormField>
            <FormField label="Customer Type">
              <Select
                options={[
                  { value: 'Retailer', label: 'Retailer' },
                  { value: 'Wholesaler', label: 'Wholesaler' },
                  { value: 'Distributor', label: 'Distributor' },
                  { value: 'Dealer', label: 'Dealer' },
                  { value: 'Individual', label: 'Individual' },
                  { value: 'Other', label: 'Other' },
                ]}
                {...register('customerType')}
              />
            </FormField>
            <FormField label="Customer Group">
              <Select
                options={[
                  { value: '', label: 'Ungrouped' },
                  ...groups.map((g) => ({ value: g.id, label: `${g.name} (${g.defaultPriceLevel})` })),
                ]}
                {...register('groupId')}
                onChange={(e) => handleGroupChange(e.target.value)}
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
            <FormField label="Status">
              <Select
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
                {...register('status')}
              />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Billing &amp; Shipping Addresses</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Billing Address Line 1"
                error={errors.billingAddress?.addressLine1?.message}
                required
              >
                <Input {...register('billingAddress.addressLine1')} />
              </FormField>
              <FormField label="Billing Address Line 2">
                <Input {...register('billingAddress.addressLine2')} />
              </FormField>
              <FormField label="City" error={errors.billingAddress?.city?.message} required>
                <Input {...register('billingAddress.city')} />
              </FormField>
              <FormField label="State" error={errors.billingAddress?.state?.message} required>
                <Input {...register('billingAddress.state')} />
              </FormField>
              <FormField
                label="Postal Code"
                error={errors.billingAddress?.postalCode?.message}
                required
              >
                <Input {...register('billingAddress.postalCode')} />
              </FormField>
              <FormField label="Country" error={errors.billingAddress?.country?.message} required>
                <Input {...register('billingAddress.country')} />
              </FormField>
            </div>

            <Checkbox
              label="Shipping address same as billing address"
              checked={shippingSameAsBilling}
              onChange={(e) => setValue('shippingSameAsBilling', e.target.checked)}
            />

            {!shippingSameAsBilling && (
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 dark:border-zinc-800">
                <FormField
                  label="Shipping Address Line 1"
                  error={errors.shippingAddress?.addressLine1?.message}
                  required
                >
                  <Input {...register('shippingAddress.addressLine1')} />
                </FormField>
                <FormField label="Shipping City" error={errors.shippingAddress?.city?.message} required>
                  <Input {...register('shippingAddress.city')} />
                </FormField>
                <FormField label="Shipping State" error={errors.shippingAddress?.state?.message} required>
                  <Input {...register('shippingAddress.state')} />
                </FormField>
                <FormField
                  label="Shipping Postal Code"
                  error={errors.shippingAddress?.postalCode?.message}
                  required
                >
                  <Input {...register('shippingAddress.postalCode')} />
                </FormField>
                <FormField
                  label="Shipping Country"
                  error={errors.shippingAddress?.country?.message}
                  required
                >
                  <Input {...register('shippingAddress.country')} />
                </FormField>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. Tax &amp; Financial Terms</CardTitle>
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
            <FormField label="Credit Limit" error={errors.creditLimit?.message}>
              <Input type="number" min="0" {...register('creditLimit')} />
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
                  { value: 'Custom', label: 'Custom' },
                ]}
                {...register('paymentTerms')}
              />
            </FormField>
            <FormField label="Preferred Payment Method">
              <Select
                options={[
                  { value: 'Bank Transfer', label: 'Bank Transfer' },
                  { value: 'UPI', label: 'UPI' },
                  { value: 'Cheque', label: 'Cheque' },
                  { value: 'Credit Terms', label: 'Credit Terms' },
                  { value: 'Cash', label: 'Cash' },
                ]}
                {...register('preferredPaymentMethod')}
              />
            </FormField>
            <FormField label="Opening Balance">
              <Input type="number" min="0" {...register('openingBalance')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>4. Pricing Configuration &amp; Product Discounts</CardTitle>
                <CardDescription>
                  Assign default pricing level and customer-specific SKU discount overrides.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="xs"
                onClick={handleAddProductDiscount}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
              >
                Add Product Rule
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Default Price Level">
                <Select
                  options={[
                    { value: 'Wholesale', label: 'Wholesale' },
                    { value: 'Retail', label: 'Retail' },
                    { value: 'Distributor', label: 'Distributor' },
                    { value: 'Custom', label: 'Custom' },
                  ]}
                  {...register('defaultPriceLevel')}
                />
              </FormField>
              <FormField label="General Discount (%)" error={errors.discountPercent?.message}>
                <Input type="number" min="0" max="90" step="0.5" {...register('discountPercent')} />
              </FormField>
            </div>

            <FormField label="Price Rule Notes">
              <Textarea rows={2} placeholder="Special contract terms..." {...register('priceRuleNotes')} />
            </FormField>

            {productDiscounts.length > 0 && (
              <div className="space-y-2.5">
                {productDiscounts.map((pd, idx) => (
                  <div
                    key={pd.id}
                    className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-5 dark:border-zinc-800"
                  >
                    <div className="sm:col-span-2">
                      <Select
                        value={pd.productId}
                        onChange={(e) => {
                          const prod = catalogProducts.find((x) => x.id === e.target.value);
                          setProductDiscounts((prev) =>
                            prev.map((row, i) =>
                              i === idx && prod
                                ? {
                                    ...row,
                                    productId: prod.id,
                                    productName: prod.name,
                                    productSku: prod.sku,
                                  }
                                : row,
                            ),
                          );
                        }}
                        options={catalogProducts.map((p) => ({
                          value: p.id,
                          label: `${p.name} (${p.sku})`,
                        }))}
                      />
                    </div>
                    <Input
                      type="number"
                      min="0"
                      max="90"
                      placeholder="Discount %"
                      value={pd.discountPercent}
                      onChange={(e) =>
                        setProductDiscounts((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, discountPercent: Number(e.target.value) } : row,
                          ),
                        )
                      }
                    />
                    <Input
                      type="number"
                      min="0"
                      placeholder="Custom Price"
                      value={pd.customPrice ?? ''}
                      onChange={(e) =>
                        setProductDiscounts((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, customPrice: Number(e.target.value) } : row,
                          ),
                        )
                      }
                    />
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          setProductDiscounts((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Link to="/app/customers">
            <Button variant="outline" disabled={submitting}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" loading={submitting}>
            {isEdit ? 'Save Customer Changes' : 'Create Customer'}
          </Button>
        </div>
      </form>
    </div>
  );
};
