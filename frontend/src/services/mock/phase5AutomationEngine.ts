import type {
  AutomationExecution,
  AutomationRule,
  AutomationTriggerType,
  DomainEventRecord,
} from '@/features/automation/types/automation';
import type { CommunicationLog, CustomerFollowUpTask } from '@/features/communications/types/communications';
import type { PurchaseRequisition } from '@/features/inventory/types/inventory';
import {
  dispatchExternalMockCommunication,
  pushInternalEmployeeNotification,
} from './phase5CommsService';
import type { Phase5DbView } from './phase5Seed';
import { nextDocumentNumber } from './referenceNumbers';

export interface EmitDomainEventInput {
  tenantId: string;
  eventType: AutomationTriggerType | string;
  entityType: string;
  entityId: string;
  entityNumber?: string;
  actorUserId: string;
  actorName: string;
  dedupeKey?: string;
  correlationId?: string;
  causationEventId?: string;
  depth?: number;
  visitedRuleIds?: Set<string>;
  payload: Record<string, string | number | boolean | null>;
  nowIso?: string;
}

const MAX_EVENT_RECURSION_DEPTH = 2;

function diffDays(laterIsoDate: string, earlierIsoDate: string): number {
  const a = Date.parse(`${laterIsoDate.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${earlierIsoDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.floor((a - b) / (1000 * 60 * 60 * 24)));
}

function buildBackoffRetryTime(nowIso: string, attemptCount: number): string {
  const baseMs = Date.parse(nowIso) || Date.now();
  const minutes = Math.min(60, Math.pow(2, attemptCount) * 5);
  return new Date(baseMs + minutes * 60000).toISOString();
}

function executeRuleForSource(
  db: Phase5DbView,
  rule: AutomationRule,
  params: {
    tenantId: string;
    triggerType: AutomationTriggerType;
    eventId?: string;
    correlationId: string;
    idempotencyKey: string;
    sourceEntityType: string;
    sourceEntityId: string;
    sourceReference?: string;
    actorName: string;
    payload: Record<string, string | number | boolean | null>;
    existingExecution?: AutomationExecution;
    nowIso: string;
  },
): AutomationExecution | null {
  const { tenantId, idempotencyKey } = params;

  if (!params.existingExecution) {
    const duplicate = db.automationExecutions.find(
      (e) =>
        e.tenantId === tenantId &&
        e.idempotencyKey === idempotencyKey &&
        e.status !== 'cancelled',
    );
    if (duplicate) {
      return null;
    }
  }

  const execution: AutomationExecution = params.existingExecution ?? {
    id: `exe-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    tenantId,
    executionNumber: nextDocumentNumber(db.docSequences, tenantId, 'EXE'),
    ruleId: rule.id,
    ruleName: rule.name,
    triggerMode: rule.triggerMode,
    triggerType: params.triggerType,
    eventId: params.eventId,
    correlationId: params.correlationId,
    idempotencyKey,
    sourceEntityType: params.sourceEntityType,
    sourceEntityId: params.sourceEntityId,
    sourceReference: params.sourceReference,
    status: 'running',
    attemptCount: 0,
    maxRetries: rule.maxRetries,
    generatedActionRefs: [],
    createdAt: params.nowIso,
  };

  execution.attemptCount += 1;
  execution.status = 'running';
  execution.failureReason = undefined;

  if (!params.existingExecution) {
    db.automationExecutions.unshift(execution);
  }

  if (rule.actionConfig.simulateFailure) {
    execution.failureReason = 'SIMULATED_PROVIDER_TIMEOUT: Downstream mock worker flagged retry test failure.';
    execution.status = execution.attemptCount <= execution.maxRetries ? 'retrying' : 'failed';
    execution.nextRetryAt =
      execution.status === 'retrying'
        ? buildBackoffRetryTime(params.nowIso, execution.attemptCount)
        : undefined;
    rule.lastTriggeredAt = params.nowIso;
    rule.executionCount += params.existingExecution ? 0 : 1;
    return execution;
  }

  try {
    const generatedRefs: string[] = [];
    let summary = 'Completed automated workflow action.';

    if (rule.actionType === 'notify_employee_role') {
      const targetRole = rule.actionConfig.targetRoleName || 'Business Manager';
      const title =
        params.triggerType === 'order.confirmed'
          ? `Order Ready for Picking: ${params.sourceReference ?? params.sourceEntityId}`
          : params.triggerType === 'grn.completed'
            ? `GRN Received: ${params.sourceReference ?? params.sourceEntityId}`
            : params.triggerType === 'delivery.failed'
              ? `Delivery Failed Alert: ${params.sourceReference ?? params.sourceEntityId}`
              : params.triggerType === 'schedule.supplier_delivery_delayed'
                ? `Supplier Delivery Overdue: ${params.sourceReference ?? params.sourceEntityId}`
                : `Workflow Alert: ${rule.name}`;
      const description =
        String(params.payload.summary ?? '') ||
        `${rule.name} triggered for ${params.sourceReference ?? params.sourceEntityId}.`;
      const actionUrl =
        params.triggerType === 'order.confirmed'
          ? '/app/fulfilment/picking'
          : params.triggerType === 'grn.completed' ||
              params.triggerType === 'schedule.supplier_delivery_delayed'
            ? '/app/purchasing/orders'
            : params.triggerType === 'delivery.failed'
              ? '/app/logistics/deliveries'
              : '/app/automation/executions';

      const { logs } = pushInternalEmployeeNotification(db, {
        tenantId,
        targetRoleName: targetRole,
        title,
        description,
        category:
          params.triggerType.startsWith('order')
            ? 'order'
            : params.triggerType.startsWith('delivery')
              ? 'logistics'
              : 'automation',
        preferenceCategory: params.triggerType.startsWith('order') ? 'order' : 'system',
        actionUrl,
        sourceEventType: params.triggerType,
        sourceEntityId: params.sourceEntityId,
        sourceDocumentNumber: params.sourceReference,
        automationExecutionId: execution.id,
        actorName: `Automation (${rule.ruleCode})`,
        nowIso: params.nowIso,
      });
      logs.forEach((l) => generatedRefs.push(l.messageNumber));
      summary = `Notified role "${targetRole}" (${logs[0]?.deliveryStatus ?? 'mock_sent'}).`;
    } else if (rule.actionType === 'notify_customer' || rule.actionType === 'notify_supplier') {
      const recipientType = rule.actionType === 'notify_customer' ? 'customer' : 'supplier';
      const recipientId = String(
        recipientType === 'customer' ? params.payload.customerId ?? '' : params.payload.supplierId ?? '',
      );
      if (!recipientId) {
        throw new Error(`Missing ${recipientType}Id on event payload.`);
      }
      const ch = rule.actionConfig.channel && rule.actionConfig.channel !== 'in_app'
        ? rule.actionConfig.channel
        : 'whatsapp';

      let subject = `Order Update: ${params.sourceReference ?? params.sourceEntityId}`;
      let body = `Update for reference ${params.sourceReference ?? params.sourceEntityId}.`;
      let prefCategory: 'order' | 'payment' = 'order';

      if (params.triggerType === 'order.dispatched') {
        subject = `Shipment Dispatched: ${params.payload.orderNumber ?? params.sourceReference}`;
        body = `Your order ${params.payload.orderNumber ?? ''} has been dispatched under ${params.payload.shipmentNumber ?? params.sourceReference}${params.payload.trackingReference ? ` (Ref: ${params.payload.trackingReference})` : ''}.`;
      } else if (params.triggerType === 'delivery.completed') {
        // Ensure linked order reflects delivered if triggered standalone
        const orderId = String(params.payload.salesOrderId ?? '');
        const order = db.salesOrders.find((o) => o.id === orderId && o.tenantId === tenantId);
        if (order && order.status !== 'delivered') {
          order.status = 'delivered';
          order.fulfilmentStatus = 'delivered';
        }
        subject = `Delivery Confirmed: ${params.payload.orderNumber ?? params.sourceReference}`;
        body = `Shipment ${params.payload.shipmentNumber ?? params.sourceReference} was delivered${params.payload.recipientName ? ` and received by ${params.payload.recipientName}` : ''}.`;
      } else if (params.triggerType === 'schedule.invoice_overdue') {
        prefCategory = 'payment';
        subject = `Payment Reminder: ${params.sourceReference ?? 'Invoice'}`;
        body = `Friendly payment reminder: Invoice ${params.sourceReference ?? ''} was due on ${params.payload.dueDate ?? 'its due date'}. Please contact accounts for settlement confirmation.`;
      }

      const log: CommunicationLog = dispatchExternalMockCommunication(db, {
        tenantId,
        recipientType,
        recipientId,
        channel: ch,
        templateCode: rule.actionConfig.templateCode || 'operational_update',
        subject,
        messageBody: body,
        preferenceCategory: prefCategory,
        sourceEventType: params.triggerType,
        sourceEntityId: params.sourceEntityId,
        sourceDocumentNumber: params.sourceReference,
        automationExecutionId: execution.id,
        actorName: `Automation (${rule.ruleCode})`,
        nowIso: params.nowIso,
      });
      generatedRefs.push(log.messageNumber);

      if (log.deliveryStatus === 'failed') {
        execution.failureReason = log.failureReason;
        execution.status = execution.attemptCount <= execution.maxRetries ? 'retrying' : 'failed';
        execution.nextRetryAt =
          execution.status === 'retrying'
            ? buildBackoffRetryTime(params.nowIso, execution.attemptCount)
            : undefined;
        execution.generatedActionRefs = [...new Set([...execution.generatedActionRefs, ...generatedRefs])];
        rule.lastTriggeredAt = params.nowIso;
        rule.executionCount += params.existingExecution ? 0 : 1;
        return execution;
      }
      summary = `${ch.toUpperCase()} (${log.deliveryStatus}): ${log.failureReason ?? log.messageNumber}`;
    } else if (rule.actionType === 'create_purchase_requisition') {
      const productId = String(params.payload.productId ?? '');
      const warehouseId = String(params.payload.warehouseId ?? '');
      const product = db.products.find((p) => p.id === productId && p.tenantId === tenantId);
      const whObj = db.warehouses.find((w) => w.id === warehouseId && w.tenantId === tenantId);
      const warehouse = db.inventoryStocks.find(
        (s) => s.tenantId === tenantId && s.warehouseId === warehouseId,
      );
      if (!product || !warehouseId) {
        throw new Error('Low inventory trigger missing productId or warehouseId.');
      }

      const existingOpenReq = db.purchaseRequisitions.find(
        (r) =>
          r.tenantId === tenantId &&
          r.productId === productId &&
          r.warehouseId === warehouseId &&
          r.status === 'draft_mock',
      );
      if (existingOpenReq) {
        generatedRefs.push(existingOpenReq.requisitionNumber);
        summary = `Reused existing open requisition ${existingOpenReq.requisitionNumber} (duplicate PR prevented).`;
      } else {
        const availQty = Number(params.payload.availableQuantity ?? 0);
        const reorderQty = Math.max(10, product.reorderLevel * 2 - availQty);
        const reqNum = nextDocumentNumber(db.docSequences, tenantId, 'PR');
        const warehouseName = String(
          params.payload.warehouseName ?? whObj?.name ?? warehouse?.warehouseId ?? 'Main Warehouse',
        );
        const createdReq: PurchaseRequisition = {
          id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          tenantId,
          requisitionNumber: reqNum,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          warehouseId,
          warehouseName,
          requestedQuantity: reorderQty,
          preferredSupplierId: product.preferredSupplierId ?? null,
          preferredSupplierName: product.preferredSupplierName,
          notes: `Auto-generated by rule ${rule.ruleCode}: stock (${availQty}) <= reorder (${product.reorderLevel}).`,
          status: 'draft_mock',
          createdByName: `Automation (${rule.ruleCode})`,
          createdAt: params.nowIso,
        };
        db.purchaseRequisitions.unshift(createdReq);
        db.requisitions.unshift({
          id: `preq-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          tenantId,
          requisitionNumber: reqNum,
          requestedByUserId: 'automation-worker',
          requestedByName: `Automation (${rule.ruleCode})`,
          requiredWarehouseId: warehouseId,
          requiredWarehouseName: warehouseName,
          requestedDate: params.nowIso.slice(0, 10),
          requiredDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
          priority: 'high',
          reason: createdReq.notes ?? `Low-stock replenishment for ${product.sku}`,
          attachments: [],
          items: [
            {
              id: `pri-${Date.now()}`,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              unitName: product.primaryUnitName,
              requestedQuantity: reorderQty,
              estimatedUnitCost: product.purchasePrice,
              preferredSupplierId: product.preferredSupplierId ?? undefined,
              preferredSupplierName: product.preferredSupplierName,
            },
          ],
          status: 'draft',
          comments: [],
          activityHistory: [
            {
              id: `prh-${Date.now()}`,
              action: 'Auto-Created from Low Stock Rule',
              actorName: `Automation (${rule.ruleCode})`,
              details: createdReq.notes ?? `Low-stock replenishment for ${product.sku}`,
              createdAt: params.nowIso,
            },
          ],
          createdAt: params.nowIso,
          updatedAt: params.nowIso,
        });
        generatedRefs.push(reqNum);

        pushInternalEmployeeNotification(db, {
          tenantId,
          targetRoleName: 'Purchase Manager',
          title: `Auto Purchase Requisition: ${reqNum}`,
          description: `${product.name} (${product.sku}) dropped to ${availQty} units in ${warehouseName}; drafted ${reqNum} for ${reorderQty} ${product.primaryUnitName}.`,
          category: 'automation',
          actionUrl: '/app/purchasing/requisitions',
          sourceEventType: params.triggerType,
          sourceEntityId: createdReq.id,
          sourceDocumentNumber: reqNum,
          automationExecutionId: execution.id,
          actorName: `Automation (${rule.ruleCode})`,
          nowIso: params.nowIso,
        });
        summary = `Created draft Purchase Requisition ${reqNum} (${reorderQty} units) and notified Purchase Manager.`;
      }
    } else if (rule.actionType === 'create_customer_followup') {
      const customerId = String(params.payload.customerId ?? '');
      const customer = db.customers.find((c) => c.id === customerId && c.tenantId === tenantId);
      if (!customer) throw new Error('Inactive customer trigger missing customerId.');

      const existingTask = db.followUpTasks.find(
        (t) => t.tenantId === tenantId && t.customerId === customer.id && t.status === 'open',
      );
      if (existingTask) {
        generatedRefs.push(existingTask.taskNumber);
        summary = `Open follow-up task ${existingTask.taskNumber} already exists for ${customer.name}.`;
      } else {
        const salesEmp = db.employees.find(
          (e) => e.tenantId === tenantId && e.status === 'active' && e.roleName === 'Sales Executive',
        );
        const taskNum = nextDocumentNumber(db.docSequences, tenantId, 'TSK');
        const createdTask: CustomerFollowUpTask = {
          id: `tsk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          tenantId,
          taskNumber: taskNum,
          customerId: customer.id,
          customerName: customer.name,
          assignedEmployeeId: salesEmp?.id,
          assignedEmployeeName: salesEmp?.fullName ?? 'Sales Team',
          reason: `Customer inactive for ${params.payload.inactivityDays ?? 45}+ days (derived from latest order/invoice date).`,
          lastOrderDate: String(params.payload.lastOrderDate ?? ''),
          inactivityDays: Number(params.payload.inactivityDays ?? 0),
          status: 'open',
          createdByAutomationRuleId: rule.id,
          createdAt: params.nowIso,
          updatedAt: params.nowIso,
        };
        db.followUpTasks.unshift(createdTask);
        generatedRefs.push(taskNum);

        pushInternalEmployeeNotification(db, {
          tenantId,
          targetRoleName: 'Sales Executive',
          title: `Customer Follow-Up Task: ${customer.name}`,
          description: `${taskNum}: No orders recorded in ${createdTask.inactivityDays} days (since ${createdTask.lastOrderDate || 'onboarding'}).`,
          category: 'automation',
          actionUrl: '/app/communications/history',
          sourceEventType: params.triggerType,
          sourceEntityId: createdTask.id,
          sourceDocumentNumber: taskNum,
          automationExecutionId: execution.id,
          actorName: `Automation (${rule.ruleCode})`,
          nowIso: params.nowIso,
        });
        summary = `Created follow-up task ${taskNum} for ${customer.name}.`;
      }
    }

    execution.status = 'succeeded';
    execution.nextRetryAt = undefined;
    execution.completedAt = params.nowIso;
    execution.outcomeSummary = summary;
    execution.generatedActionRefs = [...new Set([...execution.generatedActionRefs, ...generatedRefs])];
  } catch (err) {
    execution.failureReason = err instanceof Error ? err.message : 'Automation execution failed.';
    execution.status = execution.attemptCount <= execution.maxRetries ? 'retrying' : 'failed';
    execution.nextRetryAt =
      execution.status === 'retrying'
        ? buildBackoffRetryTime(params.nowIso, execution.attemptCount)
        : undefined;
  }

  rule.lastTriggeredAt = params.nowIso;
  rule.executionCount += params.existingExecution ? 0 : 1;
  return execution;
}

/**
 * Emits a tenant-scoped domain event and safely runs matching event-based automation rules.
 * Protects against recursion loops (depth + visitedRuleIds) and duplicate runs (idempotencyKey).
 */
export function emitDomainEvent(
  db: Phase5DbView,
  input: EmitDomainEventInput,
): { event: DomainEventRecord; executions: AutomationExecution[] } {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const depth = input.depth ?? 0;
  const visitedRuleIds = input.visitedRuleIds ?? new Set<string>();
  const correlationId = input.correlationId ?? `corr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const eventKey = `${input.eventType}:${input.entityType}:${input.entityId}:${input.dedupeKey ?? nowIso.slice(0, 10)}`;

  let event = db.domainEvents.find(
    (e) => e.tenantId === input.tenantId && e.eventKey === eventKey,
  );
  if (!event) {
    event = {
      id: `evt-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      eventKey,
      tenantId: input.tenantId,
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId,
      entityNumber: input.entityNumber,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      correlationId,
      causationEventId: input.causationEventId,
      occurredAt: nowIso,
      payload: input.payload,
    };
    db.domainEvents.unshift(event);
  }

  if (depth >= MAX_EVENT_RECURSION_DEPTH) {
    return { event, executions: [] };
  }

  const matchingRules = db.automationRules.filter(
    (r) =>
      r.tenantId === input.tenantId &&
      r.enabled &&
      r.triggerMode === 'event' &&
      r.triggerType === input.eventType &&
      !visitedRuleIds.has(r.id),
  );

  const executions: AutomationExecution[] = [];
  for (const rule of matchingRules) {
    if (
      typeof rule.conditions.minOrderValue === 'number' &&
      Number(input.payload.orderTotal ?? 0) < rule.conditions.minOrderValue
    ) {
      continue;
    }

    visitedRuleIds.add(rule.id);
    const createdExec = executeRuleForSource(db, rule, {
      tenantId: input.tenantId,
      triggerType: rule.triggerType,
      eventId: event.id,
      correlationId,
      idempotencyKey: `auto:${input.tenantId}:${rule.id}:${event.eventKey}`,
      sourceEntityType: input.entityType,
      sourceEntityId: input.entityId,
      sourceReference: input.entityNumber,
      actorName: input.actorName,
      payload: input.payload,
      nowIso,
    });
    if (createdExec) {
      executions.push(createdExec);
    }
  }

  return { event, executions };
}

/**
 * Evaluates scheduled rules on demand (mock worker boundary for future Django Celery/cron).
 * Uses real invoice dueDates, PO expectedDeliveryDates, customer activity dates, and stock levels.
 */
export function runScheduledAutomations(
  db: Phase5DbView,
  tenantId: string,
  actorName: string,
  options: { asOfDate?: string; ruleId?: string; nowIso?: string } = {},
): { evaluationsRun: number; executions: AutomationExecution[] } {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const asOfDate = options.asOfDate ?? '2026-12-22';

  const scheduledRules = db.automationRules.filter(
    (r) =>
      r.tenantId === tenantId &&
      r.enabled &&
      r.triggerMode === 'scheduled' &&
      (!options.ruleId || r.id === options.ruleId),
  );

  const executions: AutomationExecution[] = [];
  let evaluationsRun = 0;

  for (const rule of scheduledRules) {
    evaluationsRun += 1;
    const correlationId = `sched-${Date.now()}-${rule.ruleCode}`;

    if (rule.triggerType === 'schedule.invoice_overdue') {
      const graceDays = rule.conditions.daysThreshold ?? 0;
      const overdueInvoices = db.salesInvoices.filter(
        (inv) =>
          inv.tenantId === tenantId &&
          inv.outstandingAmount > 0 &&
          ['issued', 'partially_paid', 'overdue'].includes(inv.status) &&
          inv.dueDate < asOfDate &&
          diffDays(asOfDate, inv.dueDate) > graceDays,
      );
      for (const inv of overdueInvoices) {
        const ex = executeRuleForSource(db, rule, {
          tenantId,
          triggerType: rule.triggerType,
          correlationId,
          idempotencyKey: `sched:${tenantId}:${rule.id}:inv:${inv.id}:${asOfDate}`,
          sourceEntityType: 'sales_invoice',
          sourceEntityId: inv.id,
          sourceReference: inv.invoiceNumber,
          actorName,
          payload: {
            customerId: inv.customerId,
            customerName: inv.customerName,
            dueDate: inv.dueDate,
            overdueDays: diffDays(asOfDate, inv.dueDate),
          },
          nowIso,
        });
        if (ex) executions.push(ex);
      }
    } else if (rule.triggerType === 'schedule.supplier_delivery_delayed') {
      const graceDays = rule.conditions.daysThreshold ?? 0;
      const delayedPos = db.purchaseOrders.filter(
        (po) =>
          po.tenantId === tenantId &&
          ['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(po.status) &&
          po.totalReceivedQuantity < po.totalOrderedQuantity &&
          po.expectedDeliveryDate < asOfDate &&
          diffDays(asOfDate, po.expectedDeliveryDate) > graceDays,
      );
      for (const po of delayedPos) {
        const ex = executeRuleForSource(db, rule, {
          tenantId,
          triggerType: rule.triggerType,
          correlationId,
          idempotencyKey: `sched:${tenantId}:${rule.id}:po:${po.id}:${asOfDate}`,
          sourceEntityType: 'purchase_order',
          sourceEntityId: po.id,
          sourceReference: po.poNumber,
          actorName,
          payload: {
            supplierId: po.supplierId,
            supplierName: po.supplierName,
            expectedDeliveryDate: po.expectedDeliveryDate,
            summary: `PO ${po.poNumber} from ${po.supplierName} expected on ${po.expectedDeliveryDate} is overdue by ${diffDays(asOfDate, po.expectedDeliveryDate)} day(s).`,
          },
          nowIso,
        });
        if (ex) executions.push(ex);
      }
    } else if (rule.triggerType === 'schedule.customer_inactive') {
      const threshold = rule.conditions.daysThreshold ?? 45;
      const activeCustomers = db.customers.filter(
        (c) => c.tenantId === tenantId && c.status === 'active',
      );
      for (const cust of activeCustomers) {
        const dates = [
          cust.createdAt.slice(0, 10),
          ...db.salesOrders
            .filter((o) => o.tenantId === tenantId && o.customerId === cust.id && o.status !== 'cancelled')
            .map((o) => o.orderDate),
          ...db.salesInvoices
            .filter((i) => i.tenantId === tenantId && i.customerId === cust.id && i.status !== 'cancelled')
            .map((i) => i.invoiceDate),
        ].sort();
        const latestActivity = dates[dates.length - 1] ?? cust.createdAt.slice(0, 10);
        const inactivityDays = diffDays(asOfDate, latestActivity);
        if (inactivityDays >= threshold) {
          const ex = executeRuleForSource(db, rule, {
            tenantId,
            triggerType: rule.triggerType,
            correlationId,
            idempotencyKey: `sched:${tenantId}:${rule.id}:cust:${cust.id}:${asOfDate.slice(0, 7)}`,
            sourceEntityType: 'customer',
            sourceEntityId: cust.id,
            sourceReference: cust.code,
            actorName,
            payload: {
              customerId: cust.id,
              customerName: cust.name,
              lastOrderDate: latestActivity,
              inactivityDays,
            },
            nowIso,
          });
          if (ex) executions.push(ex);
        }
      }
    } else if (rule.triggerType === 'schedule.low_inventory_scan') {
      const byProdWh = new Map<string, number>();
      for (const stk of db.inventoryStocks) {
        if (stk.tenantId !== tenantId) continue;
        const k = `${stk.productId}::${stk.warehouseId}`;
        byProdWh.set(k, (byProdWh.get(k) ?? 0) + stk.availableQuantity);
      }
      for (const [key, avail] of byProdWh.entries()) {
        const [productId, warehouseId] = key.split('::');
        const prod = db.products.find((p) => p.id === productId && p.tenantId === tenantId);
        if (!prod || !prod.trackInventory || prod.reorderLevel <= 0 || avail > prod.reorderLevel) {
          continue;
        }
        const ex = executeRuleForSource(db, rule, {
          tenantId,
          triggerType: rule.triggerType,
          correlationId,
          idempotencyKey: `sched:${tenantId}:${rule.id}:low:${productId}:${warehouseId}:${asOfDate}`,
          sourceEntityType: 'inventory_stock',
          sourceEntityId: key,
          sourceReference: prod.sku,
          actorName,
          payload: {
            productId: prod.id,
            warehouseId: warehouseId!,
            availableQuantity: avail,
          },
          nowIso,
        });
        if (ex) executions.push(ex);
      }
    }
  }

  return { evaluationsRun, executions };
}

export function retryAutomationExecution(
  db: Phase5DbView,
  tenantId: string,
  executionId: string,
  actorName: string,
): { ok: true; execution: AutomationExecution } | { ok: false; status: number; code: string; message: string } {
  const exec = db.automationExecutions.find((e) => e.id === executionId && e.tenantId === tenantId);
  if (!exec) {
    return { ok: false, status: 404, code: 'EXECUTION_NOT_FOUND', message: 'Automation execution not found.' };
  }
  if (exec.status === 'succeeded' || exec.status === 'cancelled') {
    return {
      ok: false,
      status: 409,
      code: 'EXECUTION_NOT_RETRYABLE',
      message: `Cannot retry execution already in status "${exec.status}".`,
    };
  }
  if (exec.attemptCount > exec.maxRetries) {
    return {
      ok: false,
      status: 400,
      code: 'MAX_RETRIES_EXCEEDED',
      message: `Maximum retry limit (${exec.maxRetries}) reached.`,
    };
  }
  const rule = db.automationRules.find((r) => r.id === exec.ruleId && r.tenantId === tenantId);
  if (!rule) {
    return { ok: false, status: 404, code: 'RULE_NOT_FOUND', message: 'Linked automation rule no longer exists.' };
  }

  const event = exec.eventId
    ? db.domainEvents.find((ev) => ev.id === exec.eventId && ev.tenantId === tenantId)
    : undefined;

  const updated = executeRuleForSource(db, rule, {
    tenantId,
    triggerType: exec.triggerType,
    eventId: exec.eventId,
    correlationId: exec.correlationId,
    idempotencyKey: exec.idempotencyKey,
    sourceEntityType: exec.sourceEntityType,
    sourceEntityId: exec.sourceEntityId,
    sourceReference: exec.sourceReference,
    actorName,
    payload: event?.payload ?? {
      summary: `Manual retry of ${exec.executionNumber} for ${exec.sourceReference ?? exec.sourceEntityId}.`,
    },
    existingExecution: exec,
    nowIso: new Date().toISOString(),
  });

  return { ok: true, execution: updated ?? exec };
}

export function cancelAutomationExecution(
  db: Phase5DbView,
  tenantId: string,
  executionId: string,
  actorName: string,
): { ok: true; execution: AutomationExecution } | { ok: false; status: number; code: string; message: string } {
  const exec = db.automationExecutions.find((e) => e.id === executionId && e.tenantId === tenantId);
  if (!exec) {
    return { ok: false, status: 404, code: 'EXECUTION_NOT_FOUND', message: 'Automation execution not found.' };
  }
  if (exec.status === 'succeeded' || exec.status === 'cancelled') {
    return {
      ok: false,
      status: 409,
      code: 'EXECUTION_NOT_CANCELLABLE',
      message: `Cannot cancel execution in status "${exec.status}".`,
    };
  }
  exec.status = 'cancelled';
  exec.nextRetryAt = undefined;
  exec.cancelledAt = new Date().toISOString();
  exec.cancelledByName = actorName;
  return { ok: true, execution: exec };
}
