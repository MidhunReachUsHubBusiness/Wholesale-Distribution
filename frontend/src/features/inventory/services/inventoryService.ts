import type {
  BatchListParams,
  CreateBatchPayload,
  CreateStockAdjustmentPayload,
  CreateStockTransferPayload,
  InventoryBatch,
  InventoryStockView,
  InventorySummaryMetrics,
  LowStockItem,
  PurchaseRequisition,
  StockMovement,
  StockMovementParams,
  StockOverviewParams,
  StockTransfer,
  TransferStatus,
} from '@/features/inventory/types/inventory';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export interface StockOverviewResponse extends PaginatedResponse<InventoryStockView> {
  metrics: InventorySummaryMetrics;
}

export const inventoryService = {
  async getStockOverview(
    tenantId: string,
    params: StockOverviewParams = {},
  ): Promise<StockOverviewResponse> {
    return apiGet<StockOverviewResponse>(API_ENDPOINTS.inventory.overview(tenantId), { params });
  },

  async getStockByProduct(tenantId: string, productId: string): Promise<InventoryStockView[]> {
    return apiGet<InventoryStockView[]>(API_ENDPOINTS.inventory.byProduct(tenantId, productId));
  },

  async getStockByWarehouse(
    tenantId: string,
    warehouseId: string,
  ): Promise<InventoryStockView[]> {
    return apiGet<InventoryStockView[]>(API_ENDPOINTS.inventory.byWarehouse(tenantId, warehouseId));
  },

  async getStockMovements(
    tenantId: string,
    params: StockMovementParams = {},
  ): Promise<PaginatedResponse<StockMovement>> {
    return apiGet<PaginatedResponse<StockMovement>>(API_ENDPOINTS.inventory.movements(tenantId), {
      params,
    });
  },

  async createStockAdjustment(
    tenantId: string,
    payload: CreateStockAdjustmentPayload,
  ): Promise<{ stock: InventoryStockView; movement: StockMovement }> {
    return apiPost<
      { stock: InventoryStockView; movement: StockMovement },
      CreateStockAdjustmentPayload
    >(API_ENDPOINTS.inventory.adjustments(tenantId), payload);
  },

  async getTransfers(tenantId: string): Promise<StockTransfer[]> {
    return apiGet<StockTransfer[]>(API_ENDPOINTS.inventory.transfers(tenantId));
  },

  async createStockTransfer(
    tenantId: string,
    payload: CreateStockTransferPayload,
  ): Promise<StockTransfer> {
    return apiPost<StockTransfer, CreateStockTransferPayload>(
      API_ENDPOINTS.inventory.transfers(tenantId),
      payload,
    );
  },

  async updateTransferStatus(
    tenantId: string,
    transferId: string,
    status: TransferStatus,
  ): Promise<StockTransfer> {
    return apiPatch<StockTransfer, { status: TransferStatus }>(
      API_ENDPOINTS.inventory.transferStatus(tenantId, transferId),
      { status },
    );
  },

  async getLowStockProducts(
    tenantId: string,
    params: { warehouseId?: string; search?: string } = {},
  ): Promise<LowStockItem[]> {
    return apiGet<LowStockItem[]>(API_ENDPOINTS.inventory.lowStock(tenantId), { params });
  },

  async getPurchaseRequisitions(tenantId: string): Promise<PurchaseRequisition[]> {
    return apiGet<PurchaseRequisition[]>(API_ENDPOINTS.inventory.requisitions(tenantId));
  },

  async createPurchaseRequisition(
    tenantId: string,
    payload: { productId: string; warehouseId: string; requestedQuantity: number; notes?: string },
  ): Promise<PurchaseRequisition> {
    return apiPost<
      PurchaseRequisition,
      { productId: string; warehouseId: string; requestedQuantity: number; notes?: string }
    >(API_ENDPOINTS.inventory.requisitions(tenantId), payload);
  },

  async getBatches(tenantId: string, params: BatchListParams = {}): Promise<InventoryBatch[]> {
    return apiGet<InventoryBatch[]>(API_ENDPOINTS.inventory.batches(tenantId), { params });
  },

  async createBatch(tenantId: string, payload: CreateBatchPayload): Promise<InventoryBatch> {
    return apiPost<InventoryBatch, CreateBatchPayload>(
      API_ENDPOINTS.inventory.batches(tenantId),
      payload,
    );
  },
};
