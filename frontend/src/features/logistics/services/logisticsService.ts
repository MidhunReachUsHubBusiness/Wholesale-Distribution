import type {
  AssignDeliveryDriverPayload,
  CompleteDeliveryPayload,
  CreateDeliveryTaskPayload,
  CreateRoutePayload,
  DeliveryRoute,
  DeliveryStaffSummary,
  DeliveryTask,
  FailOrRescheduleDeliveryPayload,
  ShipmentTrackingEvent,
} from '@/features/logistics/types/logistics';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';

export const logisticsService = {
  async getDeliveries(
    tenantId: string,
    params?: { status?: string; assignedEmployeeId?: string; search?: string },
  ): Promise<DeliveryTask[]> {
    return apiGet<DeliveryTask[]>(API_ENDPOINTS.logistics.deliveries(tenantId), { params });
  },

  async getDeliveryById(tenantId: string, deliveryId: string): Promise<DeliveryTask> {
    return apiGet<DeliveryTask>(API_ENDPOINTS.logistics.deliveryDetail(tenantId, deliveryId));
  },

  async createDeliveryTask(
    tenantId: string,
    payload: CreateDeliveryTaskPayload,
  ): Promise<DeliveryTask> {
    return apiPost<DeliveryTask, CreateDeliveryTaskPayload>(
      API_ENDPOINTS.logistics.deliveries(tenantId),
      payload,
    );
  },

  async assignDriver(
    tenantId: string,
    deliveryId: string,
    payload: AssignDeliveryDriverPayload,
  ): Promise<DeliveryTask> {
    return apiPost<DeliveryTask, AssignDeliveryDriverPayload>(
      API_ENDPOINTS.logistics.deliveryAction(tenantId, deliveryId, 'assign'),
      payload,
    );
  },

  async updateDeliveryStatus(
    tenantId: string,
    deliveryId: string,
    payload: FailOrRescheduleDeliveryPayload,
  ): Promise<DeliveryTask> {
    return apiPost<DeliveryTask, FailOrRescheduleDeliveryPayload>(
      API_ENDPOINTS.logistics.deliveryAction(tenantId, deliveryId, 'status'),
      payload,
    );
  },

  async completeDeliveryWithProof(
    tenantId: string,
    deliveryId: string,
    payload: CompleteDeliveryPayload,
  ): Promise<DeliveryTask> {
    return apiPost<DeliveryTask, CompleteDeliveryPayload>(
      API_ENDPOINTS.logistics.deliveryAction(tenantId, deliveryId, 'complete'),
      payload,
    );
  },

  async getRoutes(tenantId: string): Promise<DeliveryRoute[]> {
    return apiGet<DeliveryRoute[]>(API_ENDPOINTS.logistics.routes(tenantId));
  },

  async createRoute(tenantId: string, payload: CreateRoutePayload): Promise<DeliveryRoute> {
    return apiPost<DeliveryRoute, CreateRoutePayload>(
      API_ENDPOINTS.logistics.routes(tenantId),
      payload,
    );
  },

  async routeAction(
    tenantId: string,
    routeId: string,
    action: 'start' | 'complete' | 'cancel',
  ): Promise<DeliveryRoute> {
    return apiPost<DeliveryRoute>(
      API_ENDPOINTS.logistics.routeAction(tenantId, routeId, action),
      {},
    );
  },

  async getDrivers(tenantId: string): Promise<DeliveryStaffSummary[]> {
    return apiGet<DeliveryStaffSummary[]>(API_ENDPOINTS.logistics.drivers(tenantId));
  },

  async trackShipment(
    tenantId: string,
    trackingRef: string,
  ): Promise<{
    shipmentNumber: string;
    orderNumber: string;
    customerName: string;
    status: string;
    assignedDriver?: string;
    vehicleNumber?: string;
    checkpoints: ShipmentTrackingEvent[];
  }> {
    return apiGet(API_ENDPOINTS.logistics.tracking(tenantId, trackingRef));
  },
};
