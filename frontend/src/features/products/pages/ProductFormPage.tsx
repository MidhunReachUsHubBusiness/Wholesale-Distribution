import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Plus, Trash2, Upload } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { env } from '@/config/env';
import { fileService } from '@/services/api/fileService';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Avatar } from '@/components/ui/Avatar';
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
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { BrandFormModal } from '@/features/products/components/BrandFormModal';
import { CategoryFormModal } from '@/features/products/components/CategoryFormModal';
import {
  productFormSchema,
  type ProductFormValues,
} from '@/features/products/schemas/productSchemas';
import { productService } from '@/features/products/services/productService';
import { fetchProductTaxonomies } from '@/features/products/slice/productSlice';
import type {
  BrandPayload,
  CategoryPayload,
  GstRate,
  ProductVariant,
  UnitConversionRule,
} from '@/features/products/types/product';
import { supplierService } from '@/features/suppliers/services/supplierService';
import type { Supplier } from '@/features/suppliers/types/supplier';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { warehouseService } from '@/features/warehouses/services/warehouseService';
import type { Warehouse } from '@/features/warehouses/types/warehouse';
import type { ApiError } from '@/types/api';

export const ProductFormPage: React.FC = () => {
  const { productId } = useParams<{ productId?: string }>();
  const isEdit = Boolean(productId);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId } = useTenant();
  const { categories, brands, units } = useAppSelector((s) => s.products);

  const [loadingInit, setLoadingInit] = React.useState(isEdit);
  const [submitting, setSubmitting] = React.useState(false);
  const [suppliers, setSuppliers] = React.useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = React.useState<Warehouse[]>([]);

  const [unitConversions, setUnitConversions] = React.useState<UnitConversionRule[]>([]);
  const [variants, setVariants] = React.useState<ProductVariant[]>([]);
  const [catModalOpen, setCatModalOpen] = React.useState(false);
  const [brandModalOpen, setBrandModalOpen] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      description: '',
      imageUrl: '',
      productType: 'standard',
      status: 'active',
      categoryId: '',
      subcategoryId: '',
      brandId: '',
      tagsInput: '',
      primaryUnitId: '',
      purchasePrice: 0,
      wholesalePrice: 0,
      retailPrice: 0,
      minSellingPrice: 0,
      mrp: 0,
      taxType: 'GST',
      gstRate: 18,
      hasVariants: false,
      trackInventory: true,
      trackBatchExpiry: false,
      minStockLevel: 10,
      reorderLevel: 25,
      preferredSupplierId: '',
      openingStock: 0,
      openingWarehouseId: '',
    },
  });

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchProductTaxonomies(activeTenantId));
    void supplierService
      .getSuppliers(activeTenantId, { pageSize: 50 })
      .then((res) => setSuppliers(res.items))
      .catch(() => {});
    void warehouseService
      .getWarehouses(activeTenantId, { pageSize: 50 })
      .then((res) => setWarehouses(res.items))
      .catch(() => {});
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    if (!isEdit && categories.length > 0 && units.length > 0) {
      const currentCat = watch('categoryId');
      const currentUnit = watch('primaryUnitId');
      if (!currentCat) setValue('categoryId', categories[0]!.id);
      if (!currentUnit) {
        const activeUnit = units.find((u) => u.isActive) ?? units[0]!;
        setValue('primaryUnitId', activeUnit.id);
      }
    }
  }, [isEdit, categories, units, setValue, watch]);

  React.useEffect(() => {
    if (!isEdit || !activeTenantId || !productId) return;
    setLoadingInit(true);
    void productService
      .getProductById(activeTenantId, productId)
      .then((p) => {
        reset({
          name: p.name,
          sku: p.sku,
          barcode: p.barcode ?? '',
          description: p.description,
          imageUrl: p.imageUrl ?? '',
          productType: p.productType,
          status: p.status,
          categoryId: p.categoryId,
          subcategoryId: p.subcategoryId ?? '',
          brandId: p.brandId ?? '',
          tagsInput: p.tags.join(', '),
          primaryUnitId: p.primaryUnitId,
          purchasePrice: p.purchasePrice,
          wholesalePrice: p.wholesalePrice,
          retailPrice: p.retailPrice,
          minSellingPrice: p.minSellingPrice,
          mrp: p.mrp,
          taxType: p.taxType,
          gstRate: p.gstRate,
          hasVariants: p.hasVariants,
          trackInventory: p.trackInventory,
          trackBatchExpiry: p.trackBatchExpiry,
          minStockLevel: p.minStockLevel,
          reorderLevel: p.reorderLevel,
          preferredSupplierId: p.preferredSupplierId ?? '',
        });
        setUnitConversions(p.unitConversions ?? []);
        setVariants(p.variants ?? []);
      })
      .catch((err: ApiError) => {
        toast.error(err.message || 'Product not found');
        navigate('/app/products');
      })
      .finally(() => setLoadingInit(false));
  }, [isEdit, activeTenantId, productId, reset, navigate]);

  const productType = watch('productType');
  const hasVariants = watch('hasVariants');
  const trackInventory = watch('trackInventory');
  const trackBatchExpiry = watch('trackBatchExpiry');
  const selectedCategoryId = watch('categoryId');
  const imageUrl = watch('imageUrl');
  const productName = watch('name');
  const baseSku = watch('sku');

  const subcategories = React.useMemo(
    () => categories.filter((c) => c.parentId === selectedCategoryId),
    [categories, selectedCategoryId],
  );

  const topCategories = React.useMemo(
    () => categories.filter((c) => !c.parentId),
    [categories],
  );

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error('Product image must be under 1 MB');
      return;
    }
    if (env.apiMode === 'api' && activeTenantId) {
      try {
        const stored = await fileService.uploadTenantFile(activeTenantId, file, {
          category: 'products',
          visibility: 'public',
          associatedModel: 'catalog.Product',
          associatedObjectId: productId,
        });
        if (stored.url) {
          setValue('imageUrl', stored.url);
          toast.success('Product image uploaded');
        }
      } catch (err) {
        toast.error((err as ApiError).message || 'Product image upload failed');
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setValue('imageUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddConversion = () => {
    const activeUnits = units.filter((u) => u.isActive);
    if (activeUnits.length < 2) {
      toast.info('At least two active units are needed to define a conversion.');
      return;
    }
    const fromU = activeUnits[0]!;
    const toU = activeUnits[1]!;
    setUnitConversions((prev) => [
      ...prev,
      {
        id: `uc-${Date.now()}`,
        fromUnitId: fromU.id,
        fromUnitName: fromU.name,
        toUnitId: toU.id,
        toUnitName: toU.name,
        factor: 10,
      },
    ]);
  };

  const handleAddVariant = () => {
    const idx = variants.length + 1;
    const skuPrefix = (baseSku || 'SKU').toUpperCase();
    setVariants((prev) => [
      ...prev,
      {
        id: `var-${Date.now()}-${idx}`,
        sku: `${skuPrefix}-V${idx}`,
        barcode: '',
        name: `Option ${idx}`,
        attributes: { Size: 'Standard', Packaging: 'Box' },
        purchasePrice: Number(watch('purchasePrice') || 0),
        sellingPrice: Number(watch('wholesalePrice') || 0),
        stockTrackingRef: `STK-${skuPrefix}-V${idx}`,
        status: 'active',
      },
    ]);
  };

  const handleQuickCategorySave = async (payload: CategoryPayload) => {
    if (!activeTenantId) return;
    const created = await productService.createCategory(activeTenantId, payload);
    await dispatch(fetchProductTaxonomies(activeTenantId));
    setValue('categoryId', created.id);
    toast.success(`Category "${created.name}" created & selected`);
  };

  const handleQuickBrandSave = async (payload: BrandPayload) => {
    if (!activeTenantId) return;
    const created = await productService.createBrand(activeTenantId, payload);
    await dispatch(fetchProductTaxonomies(activeTenantId));
    setValue('brandId', created.id);
    toast.success(`Brand "${created.name}" created & selected`);
  };

  const onSubmit = async (values: ProductFormValues) => {
    if (!activeTenantId) return;

    // Validate unit conversions
    for (const conv of unitConversions) {
      if (conv.fromUnitId === conv.toUnitId || conv.factor <= 0) {
        toast.error('Each unit conversion must map distinct units with a factor greater than 0.');
        return;
      }
    }

    // Validate variants when enabled
    const effectiveVariants = values.hasVariants || values.productType === 'variant' ? variants : [];
    if (effectiveVariants.length > 0) {
      const skus = new Set<string>();
      for (const v of effectiveVariants) {
        const s = v.sku.trim().toUpperCase();
        if (!s || skus.has(s)) {
          toast.error('Every product variant must have a unique SKU.');
          return;
        }
        skus.add(s);
      }
    }

    const tags = (values.tagsInput ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const basePayload = {
      name: values.name,
      sku: values.sku,
      barcode: values.barcode || undefined,
      description: values.description,
      imageUrl: values.imageUrl || undefined,
      productType: values.productType,
      status: values.status,
      categoryId: values.categoryId,
      subcategoryId: values.subcategoryId || null,
      brandId: values.brandId || null,
      tags,
      primaryUnitId: values.primaryUnitId,
      unitConversions,
      purchasePrice: values.purchasePrice,
      wholesalePrice: values.wholesalePrice,
      retailPrice: values.retailPrice,
      minSellingPrice: values.minSellingPrice,
      mrp: values.mrp,
      taxType: values.taxType,
      gstRate: values.gstRate as GstRate,
      hasVariants: effectiveVariants.length > 0,
      variants: effectiveVariants,
      trackInventory: values.trackInventory,
      trackBatchExpiry: values.trackBatchExpiry,
      minStockLevel: values.minStockLevel,
      reorderLevel: values.reorderLevel,
      preferredSupplierId: values.preferredSupplierId || null,
    };

    setSubmitting(true);
    try {
      if (isEdit && productId) {
        await productService.updateProduct(activeTenantId, productId, basePayload);
        toast.success('Product updated successfully');
        navigate(`/app/products/${productId}`);
      } else {
        const created = await productService.createProduct(activeTenantId, {
          ...basePayload,
          openingStock: values.openingStock,
          openingWarehouseId: values.openingWarehouseId || undefined,
        });
        toast.success(`Product "${created.name}" created`);
        navigate(`/app/products/${created.id}`);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.fieldErrors?.sku) setError('sku', { message: apiErr.fieldErrors.sku });
      if (apiErr.fieldErrors?.barcode) setError('barcode', { message: apiErr.fieldErrors.barcode });
      toast.error(apiErr.message || 'Could not save product');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) return <PageSkeleton />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={isEdit ? 'Edit Product' : 'Create Product'}
        description="Configure catalogue attributes, multi-unit packaging conversions, GST rates, and warehouse stock rules."
        actions={
          <Link to="/app/products">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Products
            </Button>
          </Link>
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        {/* Section 1: Basic Information */}
        <Card>
          <CardHeader>
            <CardTitle>1. Basic Information</CardTitle>
            <CardDescription>Identity, unique SKU/barcode, product type, and status.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <Avatar
                src={imageUrl}
                name={productName || 'Product'}
                size="xl"
                rounded="lg"
              />
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Product Image (optional)
                </p>
                <div className="flex items-center gap-2">
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Image</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="sr-only"
                    />
                  </label>
                  {imageUrl && (
                    <Button variant="ghost" size="xs" onClick={() => setValue('imageUrl', '')}>
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Product Name" error={errors.name?.message} required>
                <Input
                  placeholder="e.g. Sunrise Gold Basmati Rice 25kg"
                  error={Boolean(errors.name)}
                  {...register('name')}
                />
              </FormField>

              <FormField label="Product Type" error={errors.productType?.message} required>
                <Select
                  options={[
                    { value: 'standard', label: 'Standard Product' },
                    { value: 'variant', label: 'Variant Product' },
                    { value: 'service', label: 'Service (Non-Inventory)' },
                  ]}
                  {...register('productType')}
                  onChange={(e) => {
                    const nextType = e.target.value as 'standard' | 'variant' | 'service';
                    setValue('productType', nextType);
                    if (nextType === 'variant') setValue('hasVariants', true);
                    if (nextType === 'service') setValue('trackInventory', false);
                  }}
                />
              </FormField>

              <FormField label="SKU (Unique per business)" error={errors.sku?.message} required>
                <Input
                  placeholder="e.g. APX-RIC-25K"
                  className="uppercase font-mono"
                  error={Boolean(errors.sku)}
                  {...register('sku')}
                />
              </FormField>

              <FormField label="Barcode / EAN (optional)" error={errors.barcode?.message}>
                <Input
                  placeholder="8901234500012"
                  className="font-mono"
                  error={Boolean(errors.barcode)}
                  {...register('barcode')}
                />
              </FormField>

              <FormField label="Product Status" error={errors.status?.message} required>
                <Select
                  options={[
                    { value: 'active', label: 'Active' },
                    { value: 'inactive', label: 'Inactive' },
                    { value: 'archived', label: 'Archived' },
                  ]}
                  {...register('status')}
                />
              </FormField>
            </div>

            <FormField label="Description" error={errors.description?.message} required>
              <Textarea
                rows={3}
                placeholder="Wholesale specifications, carton packaging notes, and storage requirements..."
                error={Boolean(errors.description)}
                {...register('description')}
              />
            </FormField>
          </CardContent>
        </Card>

        {/* Section 2: Classification */}
        <Card>
          <CardHeader>
            <CardTitle>2. Product Classification</CardTitle>
            <CardDescription>
              Categorize SKUs and create new categories or brands inline when needed.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FormField label="Category" error={errors.categoryId?.message} required>
                <div className="flex gap-2">
                  <Select
                    options={[
                      { value: '', label: 'Select Category' },
                      ...topCategories.map((c) => ({ value: c.id, label: c.name })),
                    ]}
                    error={Boolean(errors.categoryId)}
                    {...register('categoryId')}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCatModalOpen(true)}
                    title="Quick create category"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </FormField>
            </div>

            <FormField label="Subcategory (optional)" error={errors.subcategoryId?.message}>
              <Select
                options={[
                  { value: '', label: 'None' },
                  ...subcategories.map((c) => ({ value: c.id, label: c.name })),
                ]}
                {...register('subcategoryId')}
              />
            </FormField>

            <div>
              <FormField label="Brand (optional)" error={errors.brandId?.message}>
                <div className="flex gap-2">
                  <Select
                    options={[
                      { value: '', label: 'Unbranded / Generic' },
                      ...brands.map((b) => ({ value: b.id, label: b.name })),
                    ]}
                    {...register('brandId')}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setBrandModalOpen(true)}
                    title="Quick create brand"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </FormField>
            </div>

            <FormField
              label="Tags (comma-separated)"
              hint="Example: Bulk, Fast Moving, Fragile"
            >
              <Input placeholder="Bulk, Fast Moving" {...register('tagsInput')} />
            </FormField>
          </CardContent>
        </Card>

        {/* Section 3: Units of Measurement */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>3. Units of Measurement &amp; Conversions</CardTitle>
                <CardDescription>
                  Select primary trading unit and define multi-tier packaging conversions (e.g. 1 Carton = 12 Boxes).
                </CardDescription>
              </div>
              <Button variant="outline" size="xs" onClick={handleAddConversion} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Add Conversion Rule
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="max-w-sm">
              <FormField label="Primary Unit" error={errors.primaryUnitId?.message} required>
                <Select
                  options={units
                    .filter((u) => u.isActive)
                    .map((u) => ({ value: u.id, label: `${u.name} (${u.shortName})` }))}
                  error={Boolean(errors.primaryUnitId)}
                  {...register('primaryUnitId')}
                />
              </FormField>
            </div>

            {unitConversions.length > 0 && (
              <div className="space-y-2.5">
                {unitConversions.map((conv, idx) => (
                  <div
                    key={conv.id}
                    className="grid grid-cols-1 items-center gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-7 dark:border-zinc-800"
                  >
                    <span className="text-xs font-medium text-slate-500">1</span>
                    <div className="sm:col-span-2">
                      <Select
                        value={conv.fromUnitId}
                        onChange={(e) => {
                          const u = units.find((x) => x.id === e.target.value);
                          setUnitConversions((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, fromUnitId: e.target.value, fromUnitName: u?.name ?? '' }
                                : row,
                            ),
                          );
                        }}
                        options={units.map((u) => ({ value: u.id, label: u.name }))}
                      />
                    </div>
                    <span className="text-center text-xs text-slate-500">=</span>
                    <Input
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={conv.factor}
                      onChange={(e) =>
                        setUnitConversions((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, factor: Number(e.target.value) } : row,
                          ),
                        )
                      }
                    />
                    <div className="sm:col-span-1">
                      <Select
                        value={conv.toUnitId}
                        onChange={(e) => {
                          const u = units.find((x) => x.id === e.target.value);
                          setUnitConversions((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, toUnitId: e.target.value, toUnitName: u?.name ?? '' }
                                : row,
                            ),
                          );
                        }}
                        options={units.map((u) => ({ value: u.id, label: u.name }))}
                      />
                    </div>
                    <div className="text-right">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          setUnitConversions((prev) => prev.filter((_, i) => i !== idx))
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

        {/* Section 4: Pricing & Tax */}
        <Card>
          <CardHeader>
            <CardTitle>4. Pricing &amp; Configurable GST</CardTitle>
            <CardDescription>
              Set tiered B2B pricing, floor margin protection, and SKU-specific GST rates.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Purchase Price" error={errors.purchasePrice?.message} required>
              <Input type="number" step="0.01" min="0" {...register('purchasePrice')} />
            </FormField>
            <FormField label="Wholesale Selling Price" error={errors.wholesalePrice?.message} required>
              <Input type="number" step="0.01" min="0" {...register('wholesalePrice')} />
            </FormField>
            <FormField label="Retail Selling Price" error={errors.retailPrice?.message} required>
              <Input type="number" step="0.01" min="0" {...register('retailPrice')} />
            </FormField>
            <FormField label="Minimum Selling Price" error={errors.minSellingPrice?.message} required>
              <Input
                type="number"
                step="0.01"
                min="0"
                error={Boolean(errors.minSellingPrice)}
                {...register('minSellingPrice')}
              />
            </FormField>
            <FormField label="MRP" error={errors.mrp?.message} required>
              <Input type="number" step="0.01" min="0" {...register('mrp')} />
            </FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Tax Type">
                <Select
                  options={[
                    { value: 'GST', label: 'GST' },
                    { value: 'Exempt', label: 'Exempt' },
                    { value: 'Nil Rated', label: 'Nil Rated' },
                  ]}
                  {...register('taxType')}
                />
              </FormField>
              <FormField label="GST Rate">
                <Select
                  options={[
                    { value: '0', label: '0%' },
                    { value: '5', label: '5%' },
                    { value: '12', label: '12%' },
                    { value: '18', label: '18%' },
                    { value: '28', label: '28%' },
                  ]}
                  {...register('gstRate')}
                />
              </FormField>
            </div>
          </CardContent>
        </Card>

        {/* Section 5: Optional Variants */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>5. Product Variants (Optional)</CardTitle>
                <CardDescription>
                  Enable for SKUs differentiated by size, colour, weight, or packaging.
                </CardDescription>
              </div>
              <Switch
                checked={hasVariants || productType === 'variant'}
                onChange={(val) => setValue('hasVariants', val)}
                label="Has Variants"
              />
            </div>
          </CardHeader>

          {(hasVariants || productType === 'variant') && (
            <CardContent className="space-y-4">
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleAddVariant}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Add Variant Row
                </Button>
              </div>

              {variants.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  No variants added yet. Click &ldquo;Add Variant Row&rdquo; to define variant SKUs.
                </p>
              ) : (
                <div className="space-y-3">
                  {variants.map((v, idx) => (
                    <div
                      key={v.id}
                      className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-6 dark:border-zinc-800"
                    >
                      <FormField label="Variant Label">
                        <Input
                          value={v.name}
                          placeholder="Medium / Red"
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, name: e.target.value } : row,
                              ),
                            )
                          }
                        />
                      </FormField>
                      <FormField label="Variant SKU">
                        <Input
                          value={v.sku}
                          className="uppercase font-mono"
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, sku: e.target.value } : row,
                              ),
                            )
                          }
                        />
                      </FormField>
                      <FormField label="Barcode">
                        <Input
                          value={v.barcode ?? ''}
                          className="font-mono"
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, barcode: e.target.value } : row,
                              ),
                            )
                          }
                        />
                      </FormField>
                      <FormField label="Purchase Price">
                        <Input
                          type="number"
                          min="0"
                          value={v.purchasePrice}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, purchasePrice: Number(e.target.value) } : row,
                              ),
                            )
                          }
                        />
                      </FormField>
                      <FormField label="Selling Price">
                        <Input
                          type="number"
                          min="0"
                          value={v.sellingPrice}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, sellingPrice: Number(e.target.value) } : row,
                              ),
                            )
                          }
                        />
                      </FormField>
                      <div className="flex items-end justify-between gap-2">
                        <Select
                          value={v.status}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, status: e.target.value as 'active' | 'inactive' }
                                  : row,
                              ),
                            )
                          }
                          options={[
                            { value: 'active', label: 'Active' },
                            { value: 'inactive', label: 'Inactive' },
                          ]}
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          )}
        </Card>

        {/* Section 6: Inventory Configuration */}
        <Card>
          <CardHeader>
            <CardTitle>6. Inventory Configuration</CardTitle>
            <CardDescription>
              Warehouse stock thresholds and preferred supplier. Stock totals are always calculated from warehouse records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <Switch
                  label="Track Inventory Across Warehouses"
                  description="Enable multi-warehouse stock tracking and movements."
                  checked={trackInventory}
                  onChange={(val) => setValue('trackInventory', val)}
                />
              </div>
              <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <Switch
                  label="Track Batch & Expiry Dates"
                  description="Require lot/expiry control for perishable or regulated stock."
                  checked={trackBatchExpiry}
                  onChange={(val) => setValue('trackBatchExpiry', val)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Minimum Stock Level" error={errors.minStockLevel?.message}>
                <Input type="number" min="0" {...register('minStockLevel')} />
              </FormField>
              <FormField label="Reorder Level" error={errors.reorderLevel?.message}>
                <Input type="number" min="0" {...register('reorderLevel')} />
              </FormField>
              <FormField label="Preferred Supplier (optional)">
                <Select
                  options={[
                    { value: '', label: 'None' },
                    ...suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
                  ]}
                  {...register('preferredSupplierId')}
                />
              </FormField>
            </div>

            {!isEdit && trackInventory && warehouses.length > 0 && (
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-950/40">
                <FormField
                  label="Initial Opening Stock (optional)"
                  hint="Creates an Opening Stock record in the selected warehouse."
                >
                  <Input type="number" min="0" {...register('openingStock')} />
                </FormField>
                <FormField label="Opening Stock Warehouse">
                  <Select
                    options={[
                      { value: '', label: 'Select Warehouse' },
                      ...warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` })),
                    ]}
                    {...register('openingWarehouseId')}
                  />
                </FormField>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Link to="/app/products">
            <Button variant="outline" disabled={submitting}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" loading={submitting}>
            {isEdit ? 'Save Product Changes' : 'Create Product'}
          </Button>
        </div>
      </form>

      <CategoryFormModal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        categories={categories}
        onSave={handleQuickCategorySave}
      />

      <BrandFormModal
        open={brandModalOpen}
        onClose={() => setBrandModalOpen(false)}
        onSave={handleQuickBrandSave}
      />
    </div>
  );
};
