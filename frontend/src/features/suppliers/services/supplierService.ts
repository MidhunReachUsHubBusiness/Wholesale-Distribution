import type {
  AssociateSupplierProductPayload,
  Supplier,
  SupplierListParams,
  SupplierPayload,
  SupplierProductLink,
} from '@/features/suppliers/types/supplier';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const supplierService = {
  async getSuppliers(
    tenantId: string,
    params: SupplierListParams = {},
  ): Promise<PaginatedResponse<Supplier>> {
    return apiGet<PaginatedResponse<Supplier>>(API_ENDPOINTS.suppliers.list(tenantId), { params });
  },

  async getSupplierById(tenantId: string, supplierId: string): Promise<Supplier> {
    return apiGet<Supplier>(API_ENDPOINTS.suppliers.detail(tenantId, supplierId));
  },

  async createSupplier(tenantId: string, payload: SupplierPayload): Promise<Supplier> {
    return apiPost<Supplier, SupplierPayload>(API_ENDPOINTS.suppliers.create(tenantId), payload);
  },

  async updateSupplier(
    tenantId: string,
    supplierId: string,
    payload: Partial<SupplierPayload>,
  ): Promise<Supplier> {
    return apiPatch<Supplier, Partial<SupplierPayload>>(
      API_ENDPOINTS.suppliers.update(tenantId, supplierId),
      payload,
    );
  },

  async deleteSupplier(tenantId: string, supplierId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.suppliers.remove(tenantId, supplierId));
  },

  async getSupplierProducts(tenantId: string, supplierId: string): Promise<SupplierProductLink[]> {
    return apiGet<SupplierProductLink[]>(API_ENDPOINTS.suppliers.products(tenantId, supplierId));
  },

  async associateProduct(
    tenantId: string,
    supplierId: string,
    payload: AssociateSupplierProductPayload,
  ): Promise<SupplierProductLink> {
    return apiPost<SupplierProductLink, AssociateSupplierProductPayload>(
      API_ENDPOINTS.suppliers.associateProduct(tenantId, supplierId),
      payload,
    );
  },

  async removeProductLink(tenantId: string, supplierId: string, linkId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.suppliers.removeProductLink(tenantId, supplierId, linkId));
  },
};
