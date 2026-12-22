import type {
  AutomationExecution,
  AutomationRule,
  DomainEventRecord,
} from '@/features/automation/types/automation';
import type {
  CommunicationChannelProviderConfig,
  CommunicationLog,
  CustomerFollowUpTask,
  RecipientChannelConsent,
} from '@/features/communications/types/communications';
import type { Customer } from '@/features/customers/types/customer';
import type { Employee } from '@/types/employee';
import type { DispatchRecord } from '@/features/fulfilment/types/fulfilment';
import type { InventoryStock } from '@/features/inventory/types/inventory';
import type {
  DeliveryRoute,
  DeliveryTask,
  ShipmentTrackingEvent,
} from '@/features/logistics/types/logistics';
import type { Product } from '@/features/products/types/product';
import type { PurchaseOrder, PurchaseRequisitionRecord } from '@/features/purchasing/types/purchasing';
import type { PurchaseRequisition } from '@/features/inventory/types/inventory';
import type { SalesInvoice } from '@/features/billing/types/billing';
import type { SalesOrder } from '@/features/sales/types/sales';
import type { Supplier } from '@/features/suppliers/types/supplier';
import type { AppNotification } from '@/types/api';
import type { BusinessSettings } from '@/types/settings';
import type { Tenant } from '@/types/tenant';
import type { Warehouse } from '@/features/warehouses/types/warehouse';
import { nextDocumentNumber } from './referenceNumbers';

export interface Phase5DatabaseSlice {
  deliveryTasks: DeliveryTask[];
  deliveryRoutes: DeliveryRoute[];
  channelProviders: CommunicationChannelProviderConfig[];
  recipientConsents: RecipientChannelConsent[];
  communicationLogs: CommunicationLog[];
  followUpTasks: CustomerFollowUpTask[];
  automationRules: AutomationRule[];
  automationExecutions: AutomationExecution[];
  domainEvents: DomainEventRecord[];
}

export interface Phase5DbView extends Phase5DatabaseSlice {
  tenants: Tenant[];
  employees: Employee[];
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  warehouses: Warehouse[];
  inventoryStocks: InventoryStock[];
  salesOrders: SalesOrder[];
  dispatches: DispatchRecord[];
  salesInvoices: SalesInvoice[];
  purchaseOrders: PurchaseOrder[];
  purchaseRequisitions: PurchaseRequisition[];
  requisitions: PurchaseRequisitionRecord[];
  settingsByTenant: Record<string, BusinessSettings>;
  notifications: AppNotification[];
  docSequences: Record<string, number>;
}

export function createEmptyPhase5Slice(): Phase5DatabaseSlice {
  return {
    deliveryTasks: [],
    deliveryRoutes: [],
    channelProviders: [],
    recipientConsents: [],
    communicationLogs: [],
    followUpTasks: [],
    automationRules: [],
    automationExecutions: [],
    domainEvents: [],
  };
}

export function buildDefaultProvidersForTenant(
  tenant: Tenant,
  nowIso: string,
): CommunicationChannelProviderConfig[] {
  return [
    {
      id: `prov-${tenant.id}-whatsapp`,
      tenantId: tenant.id,
      channel: 'whatsapp',
      displayProviderName: 'WhatsApp Business Cloud API (Mock Boundary)',
      isMockProvider: true,
      providerMode: 'mock_simulated',
      enabled: true,
      senderIdentifier: tenant.phone,
      businessAccountLabel: `${tenant.name} WABA Mock`,
      supportedTemplates: [
        {
          code: 'shipment_dispatched',
          label: 'Shipment Dispatched Alert',
          channelSupport: ['whatsapp', 'sms', 'email'],
          samplePreview: 'Order {{order_number}} has been dispatched via {{tracking_reference}}.',
        },
        {
          code: 'delivery_confirmed',
          label: 'Delivery Completed Confirmation',
          channelSupport: ['whatsapp', 'sms', 'email'],
          samplePreview: 'Shipment {{shipment_number}} was delivered and received by {{recipient_name}}.',
        },
        {
          code: 'invoice_overdue',
          label: 'Overdue Invoice Reminder',
          channelSupport: ['whatsapp', 'email', 'sms'],
          samplePreview: 'Reminder: Invoice {{invoice_number}} was due on {{due_date}}.',
        },
      ],
      updatedAt: nowIso,
    },
    {
      id: `prov-${tenant.id}-email`,
      tenantId: tenant.id,
      channel: 'email',
      displayProviderName: 'Transactional SMTP Mailer (Mock Boundary)',
      isMockProvider: true,
      providerMode: 'mock_simulated',
      enabled: true,
      senderIdentifier: tenant.email,
      businessAccountLabel: `${tenant.name} Mailer Mock`,
      supportedTemplates: [
        {
          code: 'invoice_overdue',
          label: 'Invoice Payment Reminder',
          channelSupport: ['email', 'whatsapp'],
          samplePreview: 'Friendly payment reminder for invoice {{invoice_number}}.',
        },
        {
          code: 'supplier_po_update',
          label: 'Supplier Delivery Inquiry',
          channelSupport: ['email', 'whatsapp'],
          samplePreview: 'Please share updated ETA for PO {{po_number}}.',
        },
      ],
      updatedAt: nowIso,
    },
    {
      id: `prov-${tenant.id}-sms`,
      tenantId: tenant.id,
      channel: 'sms',
      displayProviderName: 'Transactional SMS Gateway (Mock Boundary)',
      isMockProvider: true,
      providerMode: 'mock_simulated',
      enabled: true,
      senderIdentifier: tenant.slug.slice(0, 6).toUpperCase() || 'TXSMS',
      businessAccountLabel: `${tenant.name} DLT Header Mock`,
      supportedTemplates: [
        {
          code: 'delivery_otp',
          label: 'Dispatch / Delivery Notice',
          channelSupport: ['sms', 'whatsapp'],
          samplePreview: 'Your shipment {{shipment_number}} is out for delivery today.',
        },
      ],
      updatedAt: nowIso,
    },
    {
      id: `prov-${tenant.id}-in_app`,
      tenantId: tenant.id,
      channel: 'in_app',
      displayProviderName: 'Workspace Internal Notification Bus (Local Mock)',
      isMockProvider: true,
      providerMode: 'mock_simulated',
      enabled: true,
      senderIdentifier: 'system-events',
      businessAccountLabel: 'In-App Bell & Feed',
      supportedTemplates: [
        {
          code: 'internal_role_alert',
          label: 'Role Operations Alert',
          channelSupport: ['in_app'],
          samplePreview: 'Operational alert routed to {{role_name}}.',
        },
      ],
      updatedAt: nowIso,
    },
  ];
}

export function buildDefaultRulesForTenant(tenant: Tenant, nowIso: string): AutomationRule[] {
  return [
    {
      id: `rule-${tenant.id}-order-wh`,
      tenantId: tenant.id,
      ruleCode: nextDocumentNumber({}, tenant.id, 'RUL'),
      name: 'New Order Confirmed -> Notify Warehouse',
      description: 'Notify Warehouse Managers via in-app alert when a sales order is confirmed.',
      triggerMode: 'event',
      triggerType: 'order.confirmed',
      enabled: true,
      conditions: {},
      actionType: 'notify_employee_role',
      actionConfig: {
        targetRoleName: 'Warehouse Manager',
        channel: 'in_app',
        templateCode: 'internal_role_alert',
      },
      maxRetries: 3,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-grn-pm`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0102`,
      name: 'GRN Completed -> Notify Purchase Manager',
      description: 'Alert Purchase Managers when goods receipt stock posting finishes.',
      triggerMode: 'event',
      triggerType: 'grn.completed',
      enabled: true,
      conditions: {},
      actionType: 'notify_employee_role',
      actionConfig: {
        targetRoleName: 'Purchase Manager',
        channel: 'in_app',
        templateCode: 'internal_role_alert',
      },
      maxRetries: 3,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-dispatch-cust`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0103`,
      name: 'Order Dispatched -> Customer Shipment Notification',
      description: 'Send mock WhatsApp shipment notice to opted-in customers upon dispatch.',
      triggerMode: 'event',
      triggerType: 'order.dispatched',
      enabled: true,
      conditions: {},
      actionType: 'notify_customer',
      actionConfig: {
        channel: 'whatsapp',
        templateCode: 'shipment_dispatched',
      },
      maxRetries: 3,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-delivered-cust`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0104`,
      name: 'Delivery Completed -> Confirm Order & Notify Customer',
      description: 'Ensure linked sales order reflects delivered status and send mock delivery confirmation.',
      triggerMode: 'event',
      triggerType: 'delivery.completed',
      enabled: true,
      conditions: {},
      actionType: 'notify_customer',
      actionConfig: {
        channel: 'whatsapp',
        templateCode: 'delivery_confirmed',
      },
      maxRetries: 3,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-lowstock-pr`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0105`,
      name: 'Low Inventory -> Auto Draft Purchase Requisition',
      description: 'Create an internal draft Purchase Requisition when warehouse stock falls at or below reorder level.',
      triggerMode: 'event',
      triggerType: 'inventory.low_stock',
      enabled: true,
      conditions: {},
      actionType: 'create_purchase_requisition',
      actionConfig: {
        targetRoleName: 'Purchase Manager',
        channel: 'in_app',
      },
      maxRetries: 2,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-overdue-inv`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0106`,
      name: 'Scheduled Overdue Invoice -> Payment Reminder',
      description: 'Send polite mock email reminder for issued/partially-paid invoices past due date.',
      triggerMode: 'scheduled',
      triggerType: 'schedule.invoice_overdue',
      enabled: true,
      conditions: { daysThreshold: 0 },
      actionType: 'notify_customer',
      actionConfig: {
        channel: 'email',
        templateCode: 'invoice_overdue',
      },
      scheduleConfig: {
        frequency: 'daily',
        cronExpression: '0 9 * * *',
        label: 'Daily at 09:00 AM',
      },
      maxRetries: 3,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-inactive-cust`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0107`,
      name: 'Scheduled Inactive Customer -> Follow-Up Task',
      description: 'Create sales follow-up task when an active customer has no recent order or invoice within threshold days.',
      triggerMode: 'scheduled',
      triggerType: 'schedule.customer_inactive',
      enabled: true,
      conditions: {
        daysThreshold: 45,
        unsupportedConditionNote: 'Evaluated from latest Sales Order / Invoice / Customer creation date (CRM last-contact timestamp not modeled separately).',
      },
      actionType: 'create_customer_followup',
      actionConfig: {
        targetRoleName: 'Sales Executive',
        channel: 'in_app',
      },
      scheduleConfig: {
        frequency: 'weekly',
        cronExpression: '0 10 * * 1',
        label: 'Weekly on Monday',
      },
      maxRetries: 2,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: `rule-${tenant.id}-delayed-po`,
      tenantId: tenant.id,
      ruleCode: `RUL-2026-0108`,
      name: 'Scheduled Supplier Delivery Delayed -> Alert Purchase Manager',
      description: 'Notify Purchase Managers when open approved/sent POs pass their expected delivery date.',
      triggerMode: 'scheduled',
      triggerType: 'schedule.supplier_delivery_delayed',
      enabled: true,
      conditions: { daysThreshold: 0 },
      actionType: 'notify_employee_role',
      actionConfig: {
        targetRoleName: 'Purchase Manager',
        channel: 'in_app',
      },
      scheduleConfig: {
        frequency: 'daily',
        cronExpression: '0 11 * * *',
        label: 'Daily at 11:00 AM',
      },
      maxRetries: 2,
      executionCount: 0,
      createdByName: 'System Seed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function initializePhase5ForTenant(db: Phase5DbView, tenant: Tenant, nowIso: string): void {
  db.docSequences[`${tenant.id}:DLV:2026`] = db.docSequences[`${tenant.id}:DLV:2026`] ?? 100;
  db.docSequences[`${tenant.id}:RTE:2026`] = db.docSequences[`${tenant.id}:RTE:2026`] ?? 100;
  db.docSequences[`${tenant.id}:EVT:2026`] = db.docSequences[`${tenant.id}:EVT:2026`] ?? 100;
  db.docSequences[`${tenant.id}:MSG:2026`] = db.docSequences[`${tenant.id}:MSG:2026`] ?? 100;
  db.docSequences[`${tenant.id}:RUL:2026`] = db.docSequences[`${tenant.id}:RUL:2026`] ?? 108;
  db.docSequences[`${tenant.id}:EXE:2026`] = db.docSequences[`${tenant.id}:EXE:2026`] ?? 100;
  db.docSequences[`${tenant.id}:TSK:2026`] = db.docSequences[`${tenant.id}:TSK:2026`] ?? 100;

  db.channelProviders.push(...buildDefaultProvidersForTenant(tenant, nowIso));
  db.automationRules.push(...buildDefaultRulesForTenant(tenant, nowIso));

  for (const c of db.customers.filter((cust) => cust.tenantId === tenant.id)) {
    db.recipientConsents.push({
      id: `rc-c-${c.id}`,
      tenantId: tenant.id,
      recipientType: 'customer',
      recipientId: c.id,
      recipientName: c.name,
      contactSummary: `${c.phone} • ${c.email}`,
      emailOptIn: true,
      smsOptIn: true,
      whatsappOptIn: true,
      updatedAt: nowIso,
    });
  }

  for (const s of db.suppliers.filter((sup) => sup.tenantId === tenant.id)) {
    db.recipientConsents.push({
      id: `rc-s-${s.id}`,
      tenantId: tenant.id,
      recipientType: 'supplier',
      recipientId: s.id,
      recipientName: s.name,
      contactSummary: `${s.phone} • ${s.email}`,
      emailOptIn: true,
      smsOptIn: false,
      whatsappOptIn: true,
      updatedAt: nowIso,
    });
  }
}

export function seedInitialPhase5State(db: Phase5DbView): void {
  const nowIso = '2026-12-22T09:00:00.000Z';
  for (const tenant of db.tenants) {
    initializePhase5ForTenant(db, tenant, nowIso);
  }

  // Sync existing delivered dispatch dsp-98 cleanly to a completed Phase 5 DeliveryTask & Route
  const dsp98 = db.dispatches.find((d) => d.id === 'dsp-98' && d.tenantId === 'tenant-1');
  if (dsp98) {
    const dlvId = 'dlv-98';
    const routeId = 'rte-98';
    const checkpoints: ShipmentTrackingEvent[] = [
      {
        id: 'trk-98-1',
        tenantId: 'tenant-1',
        deliveryId: dlvId,
        dispatchId: dsp98.id,
        shipmentNumber: dsp98.shipmentNumber,
        status: 'dispatched',
        checkpointLocation: dsp98.warehouseName,
        notes: `Shipment dispatched on ${dsp98.vehicleNumber ?? 'fleet vehicle'}.`,
        actorName: 'Karan Malhotra',
        timestamp: dsp98.stockDeductedAt ?? '2026-12-14T08:15:00.000Z',
      },
      {
        id: 'trk-98-2',
        tenantId: 'tenant-1',
        deliveryId: dlvId,
        dispatchId: dsp98.id,
        shipmentNumber: dsp98.shipmentNumber,
        status: 'out_for_delivery',
        checkpointLocation: 'Powai Corridor Hub',
        notes: 'Assigned driver departed warehouse hub.',
        actorName: dsp98.deliveryEmployeeName ?? 'Imran Qureshi',
        timestamp: '2026-12-14T10:00:00.000Z',
      },
      {
        id: 'trk-98-3',
        tenantId: 'tenant-1',
        deliveryId: dlvId,
        dispatchId: dsp98.id,
        shipmentNumber: dsp98.shipmentNumber,
        status: 'delivered',
        checkpointLocation: `${dsp98.deliveryAddress.addressLine1}, ${dsp98.deliveryAddress.city}`,
        notes: dsp98.deliveryNotes ?? 'Delivered and acknowledged at Powai dock.',
        actorName: dsp98.deliveryEmployeeName ?? 'Imran Qureshi',
        timestamp: dsp98.deliveredAt ?? '2026-12-14T13:45:00.000Z',
      },
    ];

    db.deliveryRoutes.push({
      id: routeId,
      tenantId: 'tenant-1',
      routeNumber: 'RTE-2026-0098',
      routeName: 'Powai & Eastern Suburbs Morning Run',
      routeDate: dsp98.dispatchDate,
      warehouseId: dsp98.warehouseId,
      warehouseName: dsp98.warehouseName,
      driverEmployeeId: dsp98.deliveryEmployeeId,
      driverEmployeeName: dsp98.deliveryEmployeeName,
      vehicleNumber: dsp98.vehicleNumber,
      status: 'completed',
      deliveryIds: [dlvId],
      totalStops: 1,
      completedStops: 1,
      notes: 'All scheduled stops completed on time.',
      createdAt: '2026-12-14T07:50:00.000Z',
      updatedAt: '2026-12-14T13:45:00.000Z',
    });

    db.deliveryTasks.push({
      id: dlvId,
      tenantId: 'tenant-1',
      deliveryNumber: 'DLV-2026-0098',
      dispatchId: dsp98.id,
      dispatchNumber: dsp98.dispatchNumber,
      shipmentNumber: dsp98.shipmentNumber,
      challanNumber: dsp98.challanNumber,
      salesOrderId: dsp98.salesOrderId,
      orderNumber: dsp98.orderNumber,
      customerId: dsp98.customerId,
      customerName: dsp98.customerName,
      deliveryAddress: dsp98.deliveryAddress,
      warehouseId: dsp98.warehouseId,
      warehouseName: dsp98.warehouseName,
      assignedEmployeeId: dsp98.deliveryEmployeeId,
      assignedEmployeeName: dsp98.deliveryEmployeeName,
      routeId,
      routeNumber: 'RTE-2026-0098',
      stopSequence: 1,
      transporterName: dsp98.transporterName,
      vehicleNumber: dsp98.vehicleNumber,
      trackingReference: dsp98.trackingReference,
      scheduledDate: dsp98.dispatchDate,
      timeWindow: '09:00 - 14:00',
      attemptCount: 1,
      status: 'delivered',
      items: dsp98.items.map((i) => ({
        salesOrderItemId: i.salesOrderItemId,
        productId: i.productId,
        productName: i.productName,
        sku: i.sku,
        unitName: i.unitName,
        dispatchedQuantity: i.dispatchQuantity,
        deliveredQuantity: i.dispatchQuantity,
        remainingQuantity: 0,
      })),
      proof: {
        id: 'pod-98',
        deliveryId: dlvId,
        recipientName: 'Suresh Menon (Dock Supervisor)',
        recipientPhoneMasked: '+91 ******4120',
        confirmationTime: dsp98.deliveredAt ?? '2026-12-14T13:45:00.000Z',
        proofType: 'signed_challan',
        notes: 'Received all 2 pallets intact with signed delivery challan.',
        attachment: {
          fileName: 'CHL-2026-0098-signed.pdf',
          mimeType: 'application/pdf',
          sizeLabel: '420 KB (Mock)',
          mockStorageRef: 'mock://pods/tenant-1/chl-2026-0098-signed.pdf',
          isMockUpload: true,
          note: 'Mock POD attachment metadata reference.',
        },
        recordedByEmployeeName: dsp98.deliveryEmployeeName ?? 'Imran Qureshi',
        createdAt: dsp98.deliveredAt ?? '2026-12-14T13:45:00.000Z',
      },
      checkpoints,
      createdAt: dsp98.createdAt,
      updatedAt: dsp98.deliveredAt ?? dsp98.updatedAt,
      completedAt: dsp98.deliveredAt ?? dsp98.updatedAt,
    });

    db.communicationLogs.push({
      id: 'msg-seed-1',
      tenantId: 'tenant-1',
      messageNumber: 'MSG-2026-0098',
      recipientType: 'customer',
      recipientId: dsp98.customerId,
      recipientName: dsp98.customerName,
      recipientContact: '+91 98201 77410',
      channel: 'whatsapp',
      deliveryStatus: 'mock_sent',
      isMockDelivery: true,
      providerLabel: 'WhatsApp Business Cloud API (Mock Boundary)',
      templateCode: 'delivery_confirmed',
      subject: `Delivery Completed: ${dsp98.orderNumber}`,
      bodyPreview: `Simulated WhatsApp notice: Shipment ${dsp98.shipmentNumber} for ${dsp98.orderNumber} was delivered to Powai dock.`,
      sourceEventType: 'delivery.completed',
      sourceEntityId: dlvId,
      sourceDocumentNumber: dsp98.shipmentNumber,
      automationExecutionId: 'exe-seed-1',
      createdByName: 'Automation Engine',
      createdAt: '2026-12-14T13:46:00.000Z',
      updatedAt: '2026-12-14T13:46:00.000Z',
    });

    db.domainEvents.push({
      id: 'evt-seed-1',
      eventKey: `delivery.completed:delivery:${dlvId}:2026-12-14`,
      tenantId: 'tenant-1',
      eventType: 'delivery.completed',
      entityType: 'delivery',
      entityId: dlvId,
      entityNumber: 'DLV-2026-0098',
      actorUserId: 'user-emp-8',
      actorName: 'Imran Qureshi',
      correlationId: 'corr-seed-98',
      occurredAt: '2026-12-14T13:45:00.000Z',
      payload: {
        shipmentNumber: dsp98.shipmentNumber,
        orderNumber: dsp98.orderNumber,
        customerId: dsp98.customerId,
      },
    });

    db.automationExecutions.push({
      id: 'exe-seed-1',
      tenantId: 'tenant-1',
      executionNumber: 'EXE-2026-0098',
      ruleId: 'rule-tenant-1-delivered-cust',
      ruleName: 'Delivery Completed -> Confirm Order & Notify Customer',
      triggerMode: 'event',
      triggerType: 'delivery.completed',
      eventId: 'evt-seed-1',
      correlationId: 'corr-seed-98',
      idempotencyKey: 'auto:tenant-1:rule-tenant-1-delivered-cust:delivery.completed:delivery:dlv-98:2026-12-14',
      sourceEntityType: 'delivery',
      sourceEntityId: dlvId,
      sourceReference: 'DLV-2026-0098',
      status: 'succeeded',
      attemptCount: 1,
      maxRetries: 3,
      outcomeSummary: 'Simulated WhatsApp delivery confirmation logged for Metro Mart Retail Chain.',
      generatedActionRefs: ['MSG-2026-0098'],
      createdAt: '2026-12-14T13:45:10.000Z',
      completedAt: '2026-12-14T13:46:00.000Z',
    });
  }
}
