import type { PurchaseBill } from '@/features/billing/types/billing';
import type {
  CreateGrnPayload,
  CreatePurchaseOrderPayload,
  CreateRequisitionPayload,
  CreateSupplierQuotationPayload,
  GoodsReceiptNote,
  PurchaseDashboardMetrics,
  PurchaseOrder,
  PurchaseRequisitionRecord,
  SupplierQuotation,
} from '@/features/purchasing/types/purchasing';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const purchasingService = {
  async getDashboard(
    tenantId: string,
    params?: { supplierId?: string; dateFrom?: string; dateTo?: string },
  ): Promise<PurchaseDashboardMetrics> {
    return apiGet<PurchaseDashboardMetrics>(API_ENDPOINTS.purchasing.dashboard(tenantId), { params });
  },

  async getRequisitions(
    tenantId: string,
    params?: { search?: string; status?: string; priority?: string; page?: number; pageSize?: number },
  ): Promise<PaginatedResponse<PurchaseRequisitionRecord>> {
    return apiGet<PaginatedResponse<PurchaseRequisitionRecord>>(
      API_ENDPOINTS.purchasing.requisitions(tenantId),
      { params },
    );
  },

  async createRequisition(
    tenantId: string,
    payload: CreateRequisitionPayload,
  ): Promise<PurchaseRequisitionRecord> {
    return apiPost<PurchaseRequisitionRecord, CreateRequisitionPayload>(
      API_ENDPOINTS.purchasing.requisitions(tenantId),
      payload,
    );
  },

  async requisitionAction(
    tenantId: string,
    requisitionId: string,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'comments' | 'convert-to-po',
    payload?: Record<string, unknown>,
  ): Promise<unknown> {
    return apiPost(
      API_ENDPOINTS.purchasing.requisitionAction(tenantId, requisitionId, action),
      payload ?? {},
    );
  },

  async getSupplierQuotations(
    tenantId: string,
    params?: { search?: string; status?: string },
  ): Promise<SupplierQuotation[]> {
    return apiGet<SupplierQuotation[]>(API_ENDPOINTS.purchasing.quotations(tenantId), { params });
  },

  async createSupplierQuotation(
    tenantId: string,
    payload: CreateSupplierQuotationPayload,
  ): Promise<SupplierQuotation> {
    return apiPost<SupplierQuotation, CreateSupplierQuotationPayload>(
      API_ENDPOINTS.purchasing.quotations(tenantId),
      payload,
    );
  },

  async quotationAction(
    tenantId: string,
    quotationId: string,
    action: 'accept' | 'reject' | 'convert-to-po',
    payload?: Record<string, unknown>,
  ): Promise<unknown> {
    return apiPost(
      API_ENDPOINTS.purchasing.quotationAction(tenantId, quotationId, action),
      payload ?? {},
    );
  },

  async getPurchaseOrders(
    tenantId: string,
    params?: {
      search?: string;
      supplierId?: string;
      warehouseId?: string;
      status?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<PaginatedResponse<PurchaseOrder>> {
    return apiGet<PaginatedResponse<PurchaseOrder>>(API_ENDPOINTS.purchasing.orders(tenantId), {
      params,
    });
  },

  async getPurchaseOrderById(
    tenantId: string,
    orderId: string,
  ): Promise<{ order: PurchaseOrder; grns: GoodsReceiptNote[]; bills: PurchaseBill[] }> {
    return apiGet(API_ENDPOINTS.purchasing.orderDetail(tenantId, orderId));
  },

  async createPurchaseOrder(
    tenantId: string,
    payload: CreatePurchaseOrderPayload,
  ): Promise<PurchaseOrder> {
    return apiPost<PurchaseOrder, CreatePurchaseOrderPayload>(
      API_ENDPOINTS.purchasing.orders(tenantId),
      payload,
    );
  },

  async updatePurchaseOrder(
    tenantId: string,
    orderId: string,
    payload: CreatePurchaseOrderPayload,
  ): Promise<PurchaseOrder> {
    return apiPatch<PurchaseOrder, CreatePurchaseOrderPayload>(
      API_ENDPOINTS.purchasing.orderDetail(tenantId, orderId),
      payload,
    );
  },

  async orderAction(
    tenantId: string,
    orderId: string,
    action: 'submit' | 'approve' | 'reject' | 'send' | 'confirm' | 'update-delivery-date' | 'cancel',
    payload?: Record<string, unknown>,
  ): Promise<PurchaseOrder> {
    return apiPost<PurchaseOrder>(
      API_ENDPOINTS.purchasing.orderAction(tenantId, orderId, action),
      payload ?? {},
    );
  },

  async getGrns(
    tenantId: string,
    params?: { purchaseOrderId?: string; search?: string },
  ): Promise<GoodsReceiptNote[]> {
    return apiGet<GoodsReceiptNote[]>(API_ENDPOINTS.purchasing.grns(tenantId), { params });
  },

  async createGrn(tenantId: string, payload: CreateGrnPayload): Promise<GoodsReceiptNote> {
    return apiPost<GoodsReceiptNote, CreateGrnPayload>(
      API_ENDPOINTS.purchasing.grns(tenantId),
      payload,
    );
  },
};
