import type {
  StorageLocation,
  StorageLocationPayload,
  Warehouse,
  WarehouseListParams,
  WarehousePayload,
} from '@/features/warehouses/types/warehouse';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const warehouseService = {
  async getWarehouses(
    tenantId: string,
    params: WarehouseListParams = {},
  ): Promise<PaginatedResponse<Warehouse>> {
    return apiGet<PaginatedResponse<Warehouse>>(API_ENDPOINTS.warehouses.list(tenantId), {
      params,
    });
  },

  async getWarehouseById(tenantId: string, warehouseId: string): Promise<Warehouse> {
    return apiGet<Warehouse>(API_ENDPOINTS.warehouses.detail(tenantId, warehouseId));
  },

  async createWarehouse(tenantId: string, payload: WarehousePayload): Promise<Warehouse> {
    return apiPost<Warehouse, WarehousePayload>(
      API_ENDPOINTS.warehouses.create(tenantId),
      payload,
    );
  },

  async updateWarehouse(
    tenantId: string,
    warehouseId: string,
    payload: Partial<WarehousePayload>,
  ): Promise<Warehouse> {
    return apiPatch<Warehouse, Partial<WarehousePayload>>(
      API_ENDPOINTS.warehouses.update(tenantId, warehouseId),
      payload,
    );
  },

  async deleteWarehouse(tenantId: string, warehouseId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.warehouses.remove(tenantId, warehouseId));
  },

  async getStorageLocations(
    tenantId: string,
    params: { warehouseId?: string; search?: string } = {},
  ): Promise<StorageLocation[]> {
    return apiGet<StorageLocation[]>(API_ENDPOINTS.warehouses.locations(tenantId), { params });
  },

  async createStorageLocation(
    tenantId: string,
    payload: StorageLocationPayload,
  ): Promise<StorageLocation> {
    return apiPost<StorageLocation, StorageLocationPayload>(
      API_ENDPOINTS.warehouses.locations(tenantId),
      payload,
    );
  },

  async updateStorageLocation(
    tenantId: string,
    locationId: string,
    payload: Partial<StorageLocationPayload>,
  ): Promise<StorageLocation> {
    return apiPatch<StorageLocation, Partial<StorageLocationPayload>>(
      API_ENDPOINTS.warehouses.locationDetail(tenantId, locationId),
      payload,
    );
  },
};
