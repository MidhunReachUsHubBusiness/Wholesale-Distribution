import type {
  DispatchRecord,
  FulfilmentDashboardMetrics,
  PackingRecord,
  PickingList,
} from '@/features/fulfilment/types/fulfilment';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';

export const fulfilmentService = {
  async getDashboard(tenantId: string): Promise<FulfilmentDashboardMetrics> {
    return apiGet<FulfilmentDashboardMetrics>(API_ENDPOINTS.fulfilment.dashboard(tenantId));
  },

  async getPickingLists(tenantId: string, status = 'all'): Promise<PickingList[]> {
    return apiGet<PickingList[]>(API_ENDPOINTS.fulfilment.pickingLists(tenantId), {
      params: { status },
    });
  },

  async createPickingList(
    tenantId: string,
    payload: { salesOrderId: string; assignedEmployeeId?: string; notes?: string },
  ): Promise<PickingList> {
    return apiPost<PickingList>(API_ENDPOINTS.fulfilment.pickingLists(tenantId), payload);
  },

  async pickingAction(
    tenantId: string,
    pickingId: string,
    action: 'assign' | 'update-item' | 'complete',
    payload?: Record<string, unknown>,
  ): Promise<PickingList> {
    return apiPost<PickingList>(
      API_ENDPOINTS.fulfilment.pickingAction(tenantId, pickingId, action),
      payload ?? {},
    );
  },

  async getPackingRecords(tenantId: string): Promise<PackingRecord[]> {
    return apiGet<PackingRecord[]>(API_ENDPOINTS.fulfilment.packingRecords(tenantId));
  },

  async createPackingRecord(
    tenantId: string,
    payload: {
      pickingListId: string;
      packingDate: string;
      notes?: string;
      packages: Array<{
        packageLabel: string;
        boxType: string;
        weightKg: number;
        dimensions?: string;
        items: Array<{ salesOrderItemId: string; quantity: number }>;
      }>;
    },
  ): Promise<PackingRecord> {
    return apiPost<PackingRecord>(API_ENDPOINTS.fulfilment.packingRecords(tenantId), payload);
  },

  async getDispatches(tenantId: string, status = 'all'): Promise<DispatchRecord[]> {
    return apiGet<DispatchRecord[]>(API_ENDPOINTS.fulfilment.dispatches(tenantId), {
      params: { status },
    });
  },

  async prepareDispatch(
    tenantId: string,
    payload: {
      salesOrderId: string;
      packingRecordId?: string;
      deliveryEmployeeId?: string;
      transporterName?: string;
      vehicleNumber?: string;
      trackingReference?: string;
      dispatchDate: string;
      deliveryNotes?: string;
      items: Array<{ salesOrderItemId: string; dispatchQuantity: number }>;
    },
  ): Promise<DispatchRecord> {
    return apiPost<DispatchRecord>(API_ENDPOINTS.fulfilment.dispatches(tenantId), payload);
  },

  async dispatchAction(
    tenantId: string,
    dispatchId: string,
    action: 'dispatch' | 'deliver',
  ): Promise<DispatchRecord> {
    return apiPost<DispatchRecord>(
      API_ENDPOINTS.fulfilment.dispatchAction(tenantId, dispatchId, action),
      {},
    );
  },
};
