import type { CreditNote, DebitNote } from '@/features/billing/types/billing';
import type {
  CreatePurchaseReturnPayload,
  CreateSalesReturnPayload,
  InspectAndProcessSalesReturnPayload,
  PurchaseReturn,
  ReplacementOrder,
  SalesReturn,
} from '@/features/returns/types/returns';
import type { SalesOrder } from '@/features/sales/types/sales';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';

export const returnsService = {
  async getSalesReturns(
    tenantId: string,
    params?: { status?: string; search?: string },
  ): Promise<SalesReturn[]> {
    return apiGet<SalesReturn[]>(API_ENDPOINTS.returns.salesReturns(tenantId), { params });
  },

  async createSalesReturn(
    tenantId: string,
    payload: CreateSalesReturnPayload,
  ): Promise<SalesReturn> {
    return apiPost<SalesReturn, CreateSalesReturnPayload>(
      API_ENDPOINTS.returns.salesReturns(tenantId),
      payload,
    );
  },

  async salesReturnAction(
    tenantId: string,
    returnId: string,
    action: 'submit' | 'approve' | 'reject' | 'inspect-process' | 'create-replacement',
    payload?: InspectAndProcessSalesReturnPayload | Record<string, unknown>,
  ): Promise<{
    salesReturn?: SalesReturn;
    creditNote?: CreditNote;
    replacement?: ReplacementOrder;
    salesOrder?: SalesOrder;
  } & Partial<SalesReturn>> {
    return apiPost(
      API_ENDPOINTS.returns.salesReturnAction(tenantId, returnId, action),
      payload ?? {},
    );
  },

  async getPurchaseReturns(
    tenantId: string,
    params?: { status?: string },
  ): Promise<PurchaseReturn[]> {
    return apiGet<PurchaseReturn[]>(API_ENDPOINTS.returns.purchaseReturns(tenantId), { params });
  },

  async createPurchaseReturn(
    tenantId: string,
    payload: CreatePurchaseReturnPayload,
  ): Promise<PurchaseReturn> {
    return apiPost<PurchaseReturn, CreatePurchaseReturnPayload>(
      API_ENDPOINTS.returns.purchaseReturns(tenantId),
      payload,
    );
  },

  async purchaseReturnAction(
    tenantId: string,
    returnId: string,
    action: 'approve' | 'dispatch' | 'complete' | 'cancel',
  ): Promise<{ purchaseReturn?: PurchaseReturn; debitNote?: DebitNote } & Partial<PurchaseReturn>> {
    return apiPost(API_ENDPOINTS.returns.purchaseReturnAction(tenantId, returnId, action), {});
  },

  async getReplacements(tenantId: string): Promise<ReplacementOrder[]> {
    return apiGet<ReplacementOrder[]>(API_ENDPOINTS.returns.replacements(tenantId));
  },
};
