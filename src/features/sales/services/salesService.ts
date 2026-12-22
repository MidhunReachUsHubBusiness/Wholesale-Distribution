import type { CreditNote, PaymentRecord, SalesInvoice } from '@/features/billing/types/billing';
import type { Customer } from '@/features/customers/types/customer';
import type {
  DispatchRecord,
  PackingRecord,
  PickingList,
} from '@/features/fulfilment/types/fulfilment';
import type {
  CreateSalesOrderPayload,
  CreateSalesQuotationPayload,
  SalesDashboardMetrics,
  SalesOrder,
  SalesQuotation,
} from '@/features/sales/types/sales';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const salesService = {
  async getDashboard(
    tenantId: string,
    params?: { dateFrom?: string; dateTo?: string },
  ): Promise<SalesDashboardMetrics> {
    return apiGet<SalesDashboardMetrics>(API_ENDPOINTS.sales.dashboard(tenantId), { params });
  },

  async getQuotations(
    tenantId: string,
    params?: { search?: string; status?: string },
  ): Promise<SalesQuotation[]> {
    return apiGet<SalesQuotation[]>(API_ENDPOINTS.sales.quotations(tenantId), { params });
  },

  async createQuotation(
    tenantId: string,
    payload: CreateSalesQuotationPayload,
  ): Promise<SalesQuotation> {
    return apiPost<SalesQuotation, CreateSalesQuotationPayload>(
      API_ENDPOINTS.sales.quotations(tenantId),
      payload,
    );
  },

  async quotationAction(
    tenantId: string,
    quotationId: string,
    action: 'send' | 'accept' | 'reject' | 'duplicate' | 'convert-to-order',
  ): Promise<unknown> {
    return apiPost(API_ENDPOINTS.sales.quotationAction(tenantId, quotationId, action), {});
  },

  async getOrders(
    tenantId: string,
    params?: {
      search?: string;
      customerId?: string;
      warehouseId?: string;
      status?: string;
      paymentStatus?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<PaginatedResponse<SalesOrder>> {
    return apiGet<PaginatedResponse<SalesOrder>>(API_ENDPOINTS.sales.orders(tenantId), { params });
  },

  async getOrderDetail(
    tenantId: string,
    orderId: string,
  ): Promise<{
    order: SalesOrder;
    customer?: Customer;
    invoices: SalesInvoice[];
    dispatches: DispatchRecord[];
    pickingLists: PickingList[];
    packingRecords: PackingRecord[];
    payments: PaymentRecord[];
    creditNotes?: CreditNote[];
  }> {
    return apiGet(API_ENDPOINTS.sales.orderDetail(tenantId, orderId));
  },

  async createOrder(tenantId: string, payload: CreateSalesOrderPayload): Promise<SalesOrder> {
    return apiPost<SalesOrder, CreateSalesOrderPayload>(
      API_ENDPOINTS.sales.orders(tenantId),
      payload,
    );
  },

  async orderAction(
    tenantId: string,
    orderId: string,
    action: 'confirm' | 'cancel' | 'approve-credit',
    payload?: Record<string, unknown>,
  ): Promise<SalesOrder> {
    return apiPost<SalesOrder>(
      API_ENDPOINTS.sales.orderAction(tenantId, orderId, action),
      payload ?? {},
    );
  },
};
