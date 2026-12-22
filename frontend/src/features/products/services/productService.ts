import type {
  BrandPayload,
  CategoryPayload,
  CreateProductPayload,
  Product,
  ProductActivity,
  ProductBrand,
  ProductCategory,
  ProductListParams,
  UnitOfMeasurement,
  UnitPayload,
  UpdateProductPayload,
} from '@/features/products/types/product';
import type { SupplierProductLink } from '@/features/suppliers/types/supplier';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const productService = {
  async getProducts(
    tenantId: string,
    params: ProductListParams = {},
  ): Promise<PaginatedResponse<Product>> {
    return apiGet<PaginatedResponse<Product>>(API_ENDPOINTS.products.list(tenantId), { params });
  },

  async getProductById(tenantId: string, productId: string): Promise<Product> {
    return apiGet<Product>(API_ENDPOINTS.products.detail(tenantId, productId));
  },

  async createProduct(tenantId: string, payload: CreateProductPayload): Promise<Product> {
    return apiPost<Product, CreateProductPayload>(API_ENDPOINTS.products.create(tenantId), payload);
  },

  async updateProduct(
    tenantId: string,
    productId: string,
    payload: UpdateProductPayload,
  ): Promise<Product> {
    return apiPatch<Product, UpdateProductPayload>(
      API_ENDPOINTS.products.update(tenantId, productId),
      payload,
    );
  },

  async deleteProduct(tenantId: string, productId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.products.remove(tenantId, productId));
  },

  async bulkUpdateStatus(
    tenantId: string,
    productIds: string[],
    status: Product['status'],
  ): Promise<{ updatedCount: number }> {
    return apiPost<{ updatedCount: number }, { productIds: string[]; status: Product['status'] }>(
      API_ENDPOINTS.products.bulkStatus(tenantId),
      { productIds, status },
    );
  },

  async getProductSuppliers(tenantId: string, productId: string): Promise<SupplierProductLink[]> {
    return apiGet<SupplierProductLink[]>(API_ENDPOINTS.products.suppliers(tenantId, productId));
  },

  async getProductActivities(tenantId: string, productId: string): Promise<ProductActivity[]> {
    return apiGet<ProductActivity[]>(API_ENDPOINTS.products.activity(tenantId, productId));
  },

  async getCategories(tenantId: string): Promise<ProductCategory[]> {
    return apiGet<ProductCategory[]>(API_ENDPOINTS.products.categories(tenantId));
  },

  async createCategory(tenantId: string, payload: CategoryPayload): Promise<ProductCategory> {
    return apiPost<ProductCategory, CategoryPayload>(
      API_ENDPOINTS.products.categories(tenantId),
      payload,
    );
  },

  async updateCategory(
    tenantId: string,
    categoryId: string,
    payload: CategoryPayload,
  ): Promise<ProductCategory> {
    return apiPatch<ProductCategory, CategoryPayload>(
      API_ENDPOINTS.products.categoryDetail(tenantId, categoryId),
      payload,
    );
  },

  async deleteCategory(tenantId: string, categoryId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.products.categoryDetail(tenantId, categoryId));
  },

  async getBrands(tenantId: string): Promise<ProductBrand[]> {
    return apiGet<ProductBrand[]>(API_ENDPOINTS.products.brands(tenantId));
  },

  async createBrand(tenantId: string, payload: BrandPayload): Promise<ProductBrand> {
    return apiPost<ProductBrand, BrandPayload>(API_ENDPOINTS.products.brands(tenantId), payload);
  },

  async updateBrand(
    tenantId: string,
    brandId: string,
    payload: BrandPayload,
  ): Promise<ProductBrand> {
    return apiPatch<ProductBrand, BrandPayload>(
      API_ENDPOINTS.products.brandDetail(tenantId, brandId),
      payload,
    );
  },

  async deleteBrand(tenantId: string, brandId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.products.brandDetail(tenantId, brandId));
  },

  async getUnits(tenantId: string): Promise<UnitOfMeasurement[]> {
    return apiGet<UnitOfMeasurement[]>(API_ENDPOINTS.products.units(tenantId));
  },

  async createUnit(tenantId: string, payload: UnitPayload): Promise<UnitOfMeasurement> {
    return apiPost<UnitOfMeasurement, UnitPayload>(API_ENDPOINTS.products.units(tenantId), payload);
  },

  async updateUnit(
    tenantId: string,
    unitId: string,
    payload: UnitPayload,
  ): Promise<UnitOfMeasurement> {
    return apiPatch<UnitOfMeasurement, UnitPayload>(
      API_ENDPOINTS.products.unitDetail(tenantId, unitId),
      payload,
    );
  },
};
