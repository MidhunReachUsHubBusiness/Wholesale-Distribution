import type { BusinessAddress } from '@/types/tenant';

export type DeliveryStatus =
  | 'pending_assignment'
  | 'assigned'
  | 'out_for_delivery'
  | 'partially_delivered'
  | 'rescheduled'
  | 'failed'
  | 'delivered'
  | 'cancelled';

export type ProofVerificationMethod =
  | 'signed_challan'
  | 'photo_mock'
  | 'otp_mock'
  | 'signature_mock';

export interface DeliveryProofAttachment {
  fileName: string;
  mimeType: string;
  sizeLabel: string;
  /** Mock object reference only — not backed by cloud storage. */
  mockStorageRef: string;
  isMockUpload: true;
  note?: string;
}

export interface DeliveryProof {
  id: string;
  deliveryId: string;
  recipientName: string;
  recipientPhoneMasked?: string;
  confirmationTime: string;
  proofType: ProofVerificationMethod;
  notes?: string;
  attachmentFileId?: string;
  attachment?: DeliveryProofAttachment;
  recordedByEmployeeName: string;
  createdAt: string;
}

export interface DeliveryTaskItem {
  salesOrderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  unitName: string;
  dispatchedQuantity: number;
  deliveredQuantity: number;
  remainingQuantity: number;
}

export interface ShipmentTrackingEvent {
  id: string;
  tenantId: string;
  deliveryId: string;
  dispatchId: string;
  shipmentNumber: string;
  status: DeliveryStatus | 'dispatched';
  checkpointLocation: string;
  notes: string;
  actorName: string;
  timestamp: string;
}

export interface DeliveryTask {
  id: string;
  tenantId: string;
  deliveryNumber: string;
  dispatchId: string;
  dispatchNumber: string;
  shipmentNumber: string;
  challanNumber: string;
  salesOrderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  deliveryAddress: BusinessAddress;
  warehouseId: string;
  warehouseName: string;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  routeId?: string;
  routeNumber?: string;
  stopSequence?: number;
  transporterName?: string;
  vehicleNumber?: string;
  trackingReference?: string;
  scheduledDate: string;
  timeWindow?: string;
  attemptCount: number;
  status: DeliveryStatus;
  failureReason?: string;
  items: DeliveryTaskItem[];
  proof?: DeliveryProof;
  checkpoints: ShipmentTrackingEvent[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  cancelledAt?: string;
}

export type DeliveryRouteStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled';

export interface DeliveryRoute {
  id: string;
  tenantId: string;
  routeNumber: string;
  routeName: string;
  routeDate: string;
  warehouseId: string;
  warehouseName: string;
  driverEmployeeId?: string;
  driverEmployeeName?: string;
  vehicleNumber?: string;
  status: DeliveryRouteStatus;
  deliveryIds: string[];
  totalStops: number;
  completedStops: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryStaffSummary {
  employeeId: string;
  userId: string;
  fullName: string;
  phone: string;
  email: string;
  roleName: string;
  branchName?: string;
  status: 'active' | 'inactive';
  assignedCount: number;
  outForDeliveryCount: number;
  deliveredCount: number;
  failedCount: number;
}

export interface CreateDeliveryTaskPayload {
  dispatchId: string;
  assignedEmployeeId?: string;
  scheduledDate: string;
  timeWindow?: string;
  routeId?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface AssignDeliveryDriverPayload {
  employeeId: string;
  vehicleNumber?: string;
  notes?: string;
}

export interface CompleteDeliveryPayload {
  mode: 'full' | 'partial';
  recipientName: string;
  recipientPhoneMasked?: string;
  confirmationTime: string;
  proofType: ProofVerificationMethod;
  checkpointLocation?: string;
  notes?: string;
  attachmentFileId?: string;
  attachment?: DeliveryProofAttachment;
  itemDeliveries?: Array<{
    salesOrderItemId: string;
    deliveredQuantity: number;
  }>;
  idempotencyKey?: string;
}

export interface FailOrRescheduleDeliveryPayload {
  action: 'out_for_delivery' | 'failed' | 'reschedule' | 'cancel';
  reason?: string;
  scheduledDate?: string;
  timeWindow?: string;
  checkpointLocation?: string;
  notes?: string;
}

export interface CreateRoutePayload {
  routeName: string;
  routeDate: string;
  warehouseId: string;
  driverEmployeeId?: string;
  vehicleNumber?: string;
  deliveryIds: string[];
  notes?: string;
}
