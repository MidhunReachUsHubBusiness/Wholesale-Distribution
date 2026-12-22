import type {
  CreatePurchaseBillPayload,
  CreateSalesInvoicePayload,
  CreditNote,
  DebitNote,
  PaymentRecord,
  PurchaseBill,
  RecordPaymentPayload,
  SalesInvoice,
} from '@/features/billing/types/billing';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const billingService = {
  async getInvoices(
    tenantId: string,
    params?: {
      search?: string;
      status?: string;
      customerId?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<PaginatedResponse<SalesInvoice>> {
    return apiGet<PaginatedResponse<SalesInvoice>>(API_ENDPOINTS.billing.invoices(tenantId), {
      params,
    });
  },

  async getInvoiceDetail(
    tenantId: string,
    invoiceId: string,
  ): Promise<{ invoice: SalesInvoice; payments: PaymentRecord[]; creditNotes: CreditNote[] }> {
    return apiGet(API_ENDPOINTS.billing.invoiceDetail(tenantId, invoiceId));
  },

  async createInvoice(
    tenantId: string,
    payload: CreateSalesInvoicePayload,
  ): Promise<SalesInvoice> {
    return apiPost<SalesInvoice, CreateSalesInvoicePayload>(
      API_ENDPOINTS.billing.invoices(tenantId),
      payload,
    );
  },

  async invoiceAction(
    tenantId: string,
    invoiceId: string,
    action: 'issue' | 'cancel',
  ): Promise<SalesInvoice> {
    return apiPost<SalesInvoice>(API_ENDPOINTS.billing.invoiceAction(tenantId, invoiceId, action), {});
  },

  async recordInvoicePayment(
    tenantId: string,
    invoiceId: string,
    payload: RecordPaymentPayload,
  ): Promise<{ invoice: SalesInvoice; payment: PaymentRecord }> {
    return apiPost(API_ENDPOINTS.billing.invoiceAction(tenantId, invoiceId, 'payments'), payload);
  },

  async getPurchaseBills(
    tenantId: string,
    params?: { search?: string; status?: string },
  ): Promise<PurchaseBill[]> {
    return apiGet<PurchaseBill[]>(API_ENDPOINTS.purchasing.bills(tenantId), { params });
  },

  async createPurchaseBill(
    tenantId: string,
    payload: CreatePurchaseBillPayload,
  ): Promise<PurchaseBill> {
    return apiPost<PurchaseBill, CreatePurchaseBillPayload>(
      API_ENDPOINTS.purchasing.bills(tenantId),
      payload,
    );
  },

  async cancelPurchaseBill(tenantId: string, billId: string): Promise<PurchaseBill> {
    return apiPost<PurchaseBill>(API_ENDPOINTS.purchasing.billAction(tenantId, billId, 'cancel'), {});
  },

  async recordBillPayment(
    tenantId: string,
    billId: string,
    payload: RecordPaymentPayload,
  ): Promise<{ bill: PurchaseBill; payment: PaymentRecord }> {
    return apiPost(API_ENDPOINTS.purchasing.billPayments(tenantId, billId), payload);
  },

  async getPayments(
    tenantId: string,
    params?: { direction?: string; documentId?: string },
  ): Promise<PaymentRecord[]> {
    return apiGet<PaymentRecord[]>(API_ENDPOINTS.billing.payments(tenantId), { params });
  },

  async getCreditNotes(tenantId: string): Promise<CreditNote[]> {
    return apiGet<CreditNote[]>(API_ENDPOINTS.billing.creditNotes(tenantId));
  },

  async getDebitNotes(tenantId: string): Promise<DebitNote[]> {
    return apiGet<DebitNote[]>(API_ENDPOINTS.billing.debitNotes(tenantId));
  },
};
