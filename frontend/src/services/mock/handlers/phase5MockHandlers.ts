import type { CreateAutomationRulePayload, RunScheduledAutomationPayload } from '@/features/automation/types/automation';
import type {
  SendCommunicationPayload,
  UpdateConsentPayload,
  UpdateProviderConfigPayload,
} from '@/features/communications/types/communications';
import type {
  AssignDeliveryDriverPayload,
  CompleteDeliveryPayload,
  CreateDeliveryTaskPayload,
  CreateRoutePayload,
  DeliveryRoute,
  DeliveryStaffSummary,
  DeliveryTask,
  FailOrRescheduleDeliveryPayload,
} from '@/features/logistics/types/logistics';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  cancelAutomationExecution,
  emitDomainEvent,
  retryAutomationExecution,
  runScheduledAutomations,
} from '../phase5AutomationEngine';
import { dispatchExternalMockCommunication } from '../phase5CommsService';
import { nextDocumentNumber } from '../referenceNumbers';

function syncOrderDeliveredAfterTask(
  db: ReturnType<typeof getMockDb>,
  tenantId: string,
  task: DeliveryTask,
  actorName: string,
  nowIso: string,
) {
  const dsp = db.dispatches.find((d) => d.id === task.dispatchId && d.tenantId === tenantId);
  if (dsp && dsp.status !== 'delivered') {
    dsp.status = 'delivered';
    dsp.deliveredAt = task.proof?.confirmationTime ?? nowIso;
    dsp.deliveryNotes = task.proof?.notes ?? dsp.deliveryNotes;
    dsp.updatedAt = nowIso;
  }

  const so = db.salesOrders.find((o) => o.id === task.salesOrderId && o.tenantId === tenantId);
  if (so && so.status !== 'delivered') {
    const allDispatched = so.items.every((i) => i.dispatchedQuantity >= i.quantity);
    const allDispatchesDelivered = db.dispatches
      .filter((d) => d.tenantId === tenantId && d.salesOrderId === so.id && d.status !== 'cancelled')
      .every((d) => d.status === 'delivered');

    if (allDispatched && allDispatchesDelivered) {
      so.status = 'delivered';
      so.fulfilmentStatus = 'delivered';
      so.updatedAt = nowIso;
      if (!so.timeline.some((t) => t.type === 'delivered' && t.details.includes(task.shipmentNumber))) {
        so.timeline.push({
          id: `tl-${Date.now()}`,
          type: 'delivered',
          label: 'Delivered (POD Confirmed)',
          actorName,
          details: `Completed delivery ${task.deliveryNumber} (${task.shipmentNumber}) received by ${task.proof?.recipientName ?? 'Customer'}.`,
          timestamp: nowIso,
        });
      }
    }
  }

  if (task.routeId) {
    const route = db.deliveryRoutes.find((r) => r.id === task.routeId && r.tenantId === tenantId);
    if (route) {
      const routeTasks = db.deliveryTasks.filter((t) => route.deliveryIds.includes(t.id) && t.tenantId === tenantId);
      route.completedStops = routeTasks.filter((t) => t.status === 'delivered').length;
      if (routeTasks.length > 0 && route.completedStops >= routeTasks.length) {
        route.status = 'completed';
      }
      route.updatedAt = nowIso;
    }
  }
}

export function handlePhase5MockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // ======================== LOGISTICS: DELIVERIES ========================
  const deliveriesMatch = path.match(/^\/tenants\/([^/]+)\/logistics\/deliveries\/$/);
  if (deliveriesMatch) {
    const tenantId = deliveriesMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'logistics.view');
      let list = db.deliveryTasks.filter((t) => t.tenantId === tenantId);
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const empId = (params.assignedEmployeeId as string | undefined) ?? query.get('assignedEmployeeId') ?? 'all';
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      if (status && status !== 'all') list = list.filter((t) => t.status === status);
      if (empId && empId !== 'all') list = list.filter((t) => t.assignedEmployeeId === empId);
      if (search) {
        list = list.filter(
          (t) =>
            t.deliveryNumber.toLowerCase().includes(search) ||
            t.shipmentNumber.toLowerCase().includes(search) ||
            t.orderNumber.toLowerCase().includes(search) ||
            t.customerName.toLowerCase().includes(search) ||
            (t.assignedEmployeeName ?? '').toLowerCase().includes(search),
        );
      }
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'logistics.assign_driver');
      const body = parseBody<CreateDeliveryTaskPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:dlv_create:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }

      const dsp = db.dispatches.find((d) => d.id === body.dispatchId && d.tenantId === tenantId);
      if (!dsp) {
        throw makeError(config, 404, 'DISPATCH_NOT_FOUND', 'Selected dispatch/shipment does not belong to this business.');
      }
      if (!['dispatched', 'in_transit', 'ready_for_dispatch'].includes(dsp.status)) {
        throw makeError(
          config,
          400,
          'DISPATCH_INELIGIBLE',
          `Cannot create delivery task from shipment in "${dsp.status}" status.`,
        );
      }

      const existing = db.deliveryTasks.find(
        (t) => t.tenantId === tenantId && t.dispatchId === dsp.id && t.status !== 'cancelled',
      );
      if (existing) {
        throw makeError(
          config,
          409,
          'DELIVERY_TASK_EXISTS',
          `Shipment ${dsp.shipmentNumber} already has active delivery task ${existing.deliveryNumber}.`,
        );
      }

      let emp = body.assignedEmployeeId
        ? db.employees.find((e) => e.id === body.assignedEmployeeId && e.tenantId === tenantId)
        : dsp.deliveryEmployeeId
          ? db.employees.find((e) => e.id === dsp.deliveryEmployeeId && e.tenantId === tenantId)
          : undefined;
      if (body.assignedEmployeeId && !emp) {
        throw makeError(config, 404, 'EMPLOYEE_NOT_FOUND', 'Assigned driver must belong to the active business.');
      }
      if (emp && emp.status !== 'active') {
        throw makeError(config, 400, 'INACTIVE_DRIVER', 'Cannot assign an inactive employee to a delivery task.');
      }

      if (emp) {
        dsp.deliveryEmployeeId = emp.id;
        dsp.deliveryEmployeeName = emp.fullName;
      }

      const nowIso = new Date().toISOString();
      const dlvId = `dlv-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const route = body.routeId
        ? db.deliveryRoutes.find((r) => r.id === body.routeId && r.tenantId === tenantId)
        : undefined;
      if (body.routeId && !route) {
        throw makeError(config, 404, 'ROUTE_NOT_FOUND', 'Selected route does not belong to this business.');
      }

      const created: DeliveryTask = {
        id: dlvId,
        tenantId,
        deliveryNumber: nextDocumentNumber(db.docSequences, tenantId, 'DLV'),
        dispatchId: dsp.id,
        dispatchNumber: dsp.dispatchNumber,
        shipmentNumber: dsp.shipmentNumber,
        challanNumber: dsp.challanNumber,
        salesOrderId: dsp.salesOrderId,
        orderNumber: dsp.orderNumber,
        customerId: dsp.customerId,
        customerName: dsp.customerName,
        deliveryAddress: dsp.deliveryAddress,
        warehouseId: dsp.warehouseId,
        warehouseName: dsp.warehouseName,
        assignedEmployeeId: emp?.id,
        assignedEmployeeName: emp?.fullName,
        routeId: route?.id,
        routeNumber: route?.routeNumber,
        stopSequence: route ? route.deliveryIds.length + 1 : undefined,
        transporterName: dsp.transporterName,
        vehicleNumber: dsp.vehicleNumber,
        trackingReference: dsp.trackingReference || dsp.shipmentNumber,
        scheduledDate: body.scheduledDate || dsp.dispatchDate,
        timeWindow: body.timeWindow,
        attemptCount: 0,
        status: emp ? 'assigned' : 'pending_assignment',
        items: dsp.items.map((i) => ({
          salesOrderItemId: i.salesOrderItemId,
          productId: i.productId,
          productName: i.productName,
          sku: i.sku,
          unitName: i.unitName,
          dispatchedQuantity: i.dispatchQuantity,
          deliveredQuantity: 0,
          remainingQuantity: i.dispatchQuantity,
        })),
        checkpoints: [
          {
            id: `trk-${Date.now()}`,
            tenantId,
            deliveryId: dlvId,
            dispatchId: dsp.id,
            shipmentNumber: dsp.shipmentNumber,
            status: emp ? 'assigned' : 'pending_assignment',
            checkpointLocation: dsp.warehouseName,
            notes: body.notes?.trim() || (emp ? `Assigned to ${emp.fullName}.` : 'Delivery task queued.'),
            actorName: user.fullName,
            timestamp: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (route) {
        route.deliveryIds.push(created.id);
        route.totalStops = route.deliveryIds.length;
        route.updatedAt = nowIso;
      }

      db.deliveryTasks.unshift(created);
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:dlv_create:${body.idempotencyKey}`] = created;
      }
      return { matched: true, data: created };
    }
  }

  const deliveryDetailMatch = path.match(/^\/tenants\/([^/]+)\/logistics\/deliveries\/([^/]+)\/$/);
  if (deliveryDetailMatch && method === 'GET') {
    const [, tenantId, deliveryId] = deliveryDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'logistics.view');
    const task = db.deliveryTasks.find((t) => t.id === deliveryId && t.tenantId === tenantId);
    if (!task) throw makeError(config, 404, 'DELIVERY_NOT_FOUND', 'Delivery task not found.');
    return { matched: true, data: task };
  }

  const deliveryActionMatch = path.match(
    /^\/tenants\/([^/]+)\/logistics\/deliveries\/([^/]+)\/([^/]+)\/$/,
  );
  if (deliveryActionMatch && method === 'POST') {
    const [, tenantId, deliveryId, action] = deliveryActionMatch;
    const user = requireAuthUser(config);
    const task = db.deliveryTasks.find((t) => t.id === deliveryId && t.tenantId === tenantId);
    if (!task) throw makeError(config, 404, 'DELIVERY_NOT_FOUND', 'Delivery task not found.');
    const nowIso = new Date().toISOString();

    if (action === 'assign') {
      requireTenantMembership(config, user, tenantId!, 'logistics.assign_driver');
      if (['delivered', 'cancelled'].includes(task.status)) {
        throw makeError(
          config,
          409,
          'DELIVERY_IMMUTABLE',
          `Cannot assign driver to delivery already in status "${task.status}".`,
        );
      }
      const body = parseBody<AssignDeliveryDriverPayload>(config.data);
      const emp = db.employees.find((e) => e.id === body.employeeId && e.tenantId === tenantId);
      if (!emp) {
        throw makeError(config, 404, 'EMPLOYEE_NOT_FOUND', 'Selected driver does not belong to this business.');
      }
      if (emp.status !== 'active') {
        throw makeError(config, 400, 'INACTIVE_DRIVER', 'Inactive employees cannot be assigned deliveries.');
      }

      task.assignedEmployeeId = emp.id;
      task.assignedEmployeeName = emp.fullName;
      if (body.vehicleNumber?.trim()) {
        task.vehicleNumber = body.vehicleNumber.trim().toUpperCase();
      }
      if (task.status === 'pending_assignment') {
        task.status = 'assigned';
      }
      task.updatedAt = nowIso;
      task.checkpoints.push({
        id: `trk-${Date.now()}`,
        tenantId: tenantId!,
        deliveryId: task.id,
        dispatchId: task.dispatchId,
        shipmentNumber: task.shipmentNumber,
        status: task.status,
        checkpointLocation: task.warehouseName,
        notes: body.notes?.trim() || `Assigned driver ${emp.fullName}.`,
        actorName: user.fullName,
        timestamp: nowIso,
      });

      const dsp = db.dispatches.find((d) => d.id === task.dispatchId && d.tenantId === tenantId);
      if (dsp) {
        dsp.deliveryEmployeeId = emp.id;
        dsp.deliveryEmployeeName = emp.fullName;
        if (task.vehicleNumber) dsp.vehicleNumber = task.vehicleNumber;
        dsp.updatedAt = nowIso;
      }
      return { matched: true, data: task };
    }

    if (action === 'status') {
      requireTenantMembership(config, user, tenantId!, 'logistics.update_delivery');
      const body = parseBody<FailOrRescheduleDeliveryPayload>(config.data);

      if (body.action === 'out_for_delivery') {
        if (!['assigned', 'rescheduled', 'partially_delivered'].includes(task.status)) {
          throw makeError(
            config,
            400,
            'INVALID_TRANSITION',
            `Cannot mark Out for Delivery from "${task.status}" without an assigned driver.`,
          );
        }
        if (!task.assignedEmployeeId) {
          throw makeError(config, 400, 'DRIVER_REQUIRED', 'Assign an active driver before dispatch transit.');
        }
        const dsp = db.dispatches.find((d) => d.id === task.dispatchId && d.tenantId === tenantId);
        if (dsp && !dsp.stockDeducted) {
          throw makeError(
            config,
            400,
            'DISPATCH_NOT_POSTED',
            'Dispatch shipment first in Fulfilment so stock is deducted before final delivery.',
          );
        }
        if (dsp && dsp.status === 'dispatched') {
          dsp.status = 'in_transit';
          dsp.updatedAt = nowIso;
        }
        task.status = 'out_for_delivery';
        task.attemptCount += 1;
      } else if (body.action === 'failed') {
        if (!['assigned', 'out_for_delivery', 'partially_delivered', 'rescheduled'].includes(task.status)) {
          throw makeError(config, 400, 'INVALID_TRANSITION', `Cannot mark Failed from "${task.status}".`);
        }
        if (!body.reason?.trim()) {
          throw makeError(config, 400, 'FAILURE_REASON_REQUIRED', 'Provide a reason for the failed delivery attempt.');
        }
        task.status = 'failed';
        task.attemptCount = Math.max(1, task.attemptCount);
        task.failureReason = body.reason.trim();
        emitDomainEvent(db, {
          tenantId: tenantId!,
          eventType: 'delivery.failed',
          entityType: 'delivery',
          entityId: task.id,
          entityNumber: task.deliveryNumber,
          actorUserId: user.id,
          actorName: user.fullName,
          dedupeKey: `${task.attemptCount}:${nowIso.slice(0, 10)}`,
          payload: {
            customerId: task.customerId,
            customerName: task.customerName,
            shipmentNumber: task.shipmentNumber,
            orderNumber: task.orderNumber,
            summary: `Delivery ${task.deliveryNumber} failed: ${task.failureReason}`,
          },
          nowIso,
        });
      } else if (body.action === 'reschedule') {
        if (!['failed', 'partially_delivered', 'assigned', 'rescheduled'].includes(task.status)) {
          throw makeError(config, 400, 'INVALID_TRANSITION', `Cannot reschedule delivery in "${task.status}" status.`);
        }
        if (!body.scheduledDate) {
          throw makeError(config, 400, 'SCHEDULE_DATE_REQUIRED', 'Provide a rescheduled delivery date.');
        }
        task.status = 'rescheduled';
        task.scheduledDate = body.scheduledDate;
        if (body.timeWindow !== undefined) task.timeWindow = body.timeWindow;
        task.failureReason = undefined;
      } else if (body.action === 'cancel') {
        if (['delivered', 'cancelled'].includes(task.status)) {
          throw makeError(
            config,
            409,
            'DELIVERY_IMMUTABLE',
            `Delivery in status "${task.status}" cannot be cancelled.`,
          );
        }
        task.status = 'cancelled';
        task.cancelledAt = nowIso;
      }

      task.updatedAt = nowIso;
      task.checkpoints.push({
        id: `trk-${Date.now()}`,
        tenantId: tenantId!,
        deliveryId: task.id,
        dispatchId: task.dispatchId,
        shipmentNumber: task.shipmentNumber,
        status: task.status,
        checkpointLocation: body.checkpointLocation?.trim() || task.deliveryAddress.city,
        notes:
          body.notes?.trim() ||
          body.reason?.trim() ||
          `Status transitioned to ${task.status.replace(/_/g, ' ')}.`,
        actorName: user.fullName,
        timestamp: nowIso,
      });

      return { matched: true, data: task };
    }

    if (action === 'complete') {
      requireTenantMembership(config, user, tenantId!, 'logistics.update_delivery');
      const body = parseBody<CompleteDeliveryPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:dlv_complete:${deliveryId}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }

      if (task.status === 'delivered') {
        throw makeError(
          config,
          409,
          'DELIVERY_ALREADY_COMPLETED',
          `Delivery ${task.deliveryNumber} was already completed with proof of delivery.`,
        );
      }
      if (task.status === 'cancelled' || task.status === 'pending_assignment') {
        throw makeError(
          config,
          400,
          'INVALID_TRANSITION',
          `Cannot record POD for delivery in "${task.status}" status.`,
        );
      }

      const dsp = db.dispatches.find((d) => d.id === task.dispatchId && d.tenantId === tenantId);
      if (!dsp || !dsp.stockDeducted) {
        throw makeError(
          config,
          400,
          'DISPATCH_NOT_POSTED',
          'Shipment must be physically dispatched before completing delivery.',
        );
      }

      if (body.mode === 'partial') {
        if (!body.itemDeliveries || body.itemDeliveries.length === 0) {
          throw makeError(config, 400, 'PARTIAL_ITEMS_REQUIRED', 'Specify delivered quantities for partial delivery.');
        }
        let deliveredNowTotal = 0;
        for (const upd of body.itemDeliveries) {
          const line = task.items.find((i) => i.salesOrderItemId === upd.salesOrderItemId);
          if (!line) throw makeError(config, 404, 'DELIVERY_ITEM_NOT_FOUND', 'Delivery item not found.');
          const qty = Math.max(0, Number(upd.deliveredQuantity));
          if (line.deliveredQuantity + qty > line.dispatchedQuantity) {
            throw makeError(
              config,
              400,
              'DELIVERY_QTY_EXCEEDED',
              `${line.productName}: delivered total (${line.deliveredQuantity + qty}) exceeds dispatched qty (${line.dispatchedQuantity}).`,
            );
          }
          line.deliveredQuantity += qty;
          line.remainingQuantity = Math.max(0, line.dispatchedQuantity - line.deliveredQuantity);
          deliveredNowTotal += qty;
        }
        if (deliveredNowTotal <= 0) {
          throw makeError(config, 400, 'ZERO_DELIVERED_QTY', 'Enter delivered quantity greater than zero.');
        }
      } else {
        for (const line of task.items) {
          line.deliveredQuantity = line.dispatchedQuantity;
          line.remainingQuantity = 0;
        }
      }

      const allItemsDelivered = task.items.every((i) => i.remainingQuantity === 0);
      task.status = allItemsDelivered ? 'delivered' : 'partially_delivered';
      task.proof = {
        id: `pod-${Date.now()}`,
        deliveryId: task.id,
        recipientName: body.recipientName.trim(),
        recipientPhoneMasked: body.recipientPhoneMasked?.trim() || undefined,
        confirmationTime: body.confirmationTime || nowIso,
        proofType: body.proofType,
        notes: body.notes?.trim() || undefined,
        attachment: body.attachment
          ? {
              ...body.attachment,
              isMockUpload: true,
            }
          : undefined,
        recordedByEmployeeName: user.fullName,
        createdAt: nowIso,
      };
      task.attemptCount = Math.max(1, task.attemptCount);
      if (allItemsDelivered) {
        task.completedAt = body.confirmationTime || nowIso;
      }
      task.updatedAt = nowIso;
      task.checkpoints.push({
        id: `trk-${Date.now()}`,
        tenantId: tenantId!,
        deliveryId: task.id,
        dispatchId: task.dispatchId,
        shipmentNumber: task.shipmentNumber,
        status: task.status,
        checkpointLocation:
          body.checkpointLocation?.trim() ||
          `${task.deliveryAddress.addressLine1}, ${task.deliveryAddress.city}`,
        notes:
          body.notes?.trim() ||
          `${allItemsDelivered ? 'Full POD' : 'Partial delivery'} confirmed by ${body.recipientName}.`,
        actorName: user.fullName,
        timestamp: body.confirmationTime || nowIso,
      });

      if (allItemsDelivered) {
        syncOrderDeliveredAfterTask(db, tenantId!, task, user.fullName, nowIso);
        emitDomainEvent(db, {
          tenantId: tenantId!,
          eventType: 'delivery.completed',
          entityType: 'delivery',
          entityId: task.id,
          entityNumber: task.deliveryNumber,
          actorUserId: user.id,
          actorName: user.fullName,
          dedupeKey: 'completed',
          payload: {
            customerId: task.customerId,
            customerName: task.customerName,
            salesOrderId: task.salesOrderId,
            orderNumber: task.orderNumber,
            shipmentNumber: task.shipmentNumber,
            recipientName: task.proof.recipientName,
          },
          nowIso,
        });
      }

      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:dlv_complete:${deliveryId}:${body.idempotencyKey}`] = task;
      }
      return { matched: true, data: task };
    }
  }

  // ======================== LOGISTICS: ROUTES, DRIVERS, TRACKING ========================
  const routesMatch = path.match(/^\/tenants\/([^/]+)\/logistics\/routes\/$/);
  if (routesMatch) {
    const tenantId = routesMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'logistics.view');
      return {
        matched: true,
        data: db.deliveryRoutes
          .filter((r) => r.tenantId === tenantId)
          .sort((a, b) => b.routeDate.localeCompare(a.routeDate)),
      };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'logistics.manage_routes');
      const body = parseBody<CreateRoutePayload>(config.data);
      const wh = db.warehouses.find((w) => w.id === body.warehouseId && w.tenantId === tenantId);
      if (!wh) throw makeError(config, 404, 'WAREHOUSE_NOT_FOUND', 'Origin warehouse not found.');

      const emp = body.driverEmployeeId
        ? db.employees.find((e) => e.id === body.driverEmployeeId && e.tenantId === tenantId && e.status === 'active')
        : undefined;
      if (body.driverEmployeeId && !emp) {
        throw makeError(config, 404, 'EMPLOYEE_NOT_FOUND', 'Selected active driver does not belong to this business.');
      }

      const routeId = `rte-${Date.now()}`;
      const routeNum = nextDocumentNumber(db.docSequences, tenantId, 'RTE');
      const nowIso = new Date().toISOString();

      const validDeliveries: DeliveryTask[] = [];
      for (const dlvId of body.deliveryIds) {
        const task = db.deliveryTasks.find((t) => t.id === dlvId && t.tenantId === tenantId);
        if (!task) {
          throw makeError(config, 404, 'DELIVERY_NOT_FOUND', `Delivery task ${dlvId} does not belong to this business.`);
        }
        validDeliveries.push(task);
      }

      const route: DeliveryRoute = {
        id: routeId,
        tenantId,
        routeNumber: routeNum,
        routeName: body.routeName.trim(),
        routeDate: body.routeDate,
        warehouseId: wh.id,
        warehouseName: wh.name,
        driverEmployeeId: emp?.id,
        driverEmployeeName: emp?.fullName,
        vehicleNumber: body.vehicleNumber?.trim().toUpperCase() || undefined,
        status: 'planned',
        deliveryIds: validDeliveries.map((t) => t.id),
        totalStops: validDeliveries.length,
        completedStops: validDeliveries.filter((t) => t.status === 'delivered').length,
        notes: body.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      validDeliveries.forEach((t, idx) => {
        t.routeId = route.id;
        t.routeNumber = route.routeNumber;
        t.stopSequence = idx + 1;
        if (emp && !t.assignedEmployeeId) {
          t.assignedEmployeeId = emp.id;
          t.assignedEmployeeName = emp.fullName;
          if (t.status === 'pending_assignment') t.status = 'assigned';
        }
        t.updatedAt = nowIso;
      });

      db.deliveryRoutes.unshift(route);
      return { matched: true, data: route };
    }
  }

  const routeActionMatch = path.match(/^\/tenants\/([^/]+)\/logistics\/routes\/([^/]+)\/([^/]+)\/$/);
  if (routeActionMatch && method === 'POST') {
    const [, tenantId, routeId, action] = routeActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'logistics.manage_routes');
    const route = db.deliveryRoutes.find((r) => r.id === routeId && r.tenantId === tenantId);
    if (!route) throw makeError(config, 404, 'ROUTE_NOT_FOUND', 'Route not found.');
    const nowIso = new Date().toISOString();

    if (action === 'start') {
      if (route.status !== 'planned') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only planned routes can be started.');
      }
      route.status = 'in_progress';
    } else if (action === 'complete') {
      if (!['planned', 'in_progress'].includes(route.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Route cannot be completed.');
      }
      route.status = 'completed';
    } else if (action === 'cancel') {
      if (route.status === 'completed') {
        throw makeError(config, 409, 'ROUTE_COMPLETED', 'Completed routes cannot be cancelled.');
      }
      route.status = 'cancelled';
    }
    route.updatedAt = nowIso;
    return { matched: true, data: route };
  }

  const driversMatch = path.match(/^\/tenants\/([^/]+)\/logistics\/drivers\/$/);
  if (driversMatch && method === 'GET') {
    const tenantId = driversMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'logistics.view');

    const tasks = db.deliveryTasks.filter((t) => t.tenantId === tenantId);
    const staffEmps = db.employees.filter(
      (e) =>
        e.tenantId === tenantId &&
        (e.roleName === 'Delivery Staff' ||
          e.department.toLowerCase() === 'logistics' ||
          tasks.some((t) => t.assignedEmployeeId === e.id)),
    );

    const summaries: DeliveryStaffSummary[] = staffEmps.map((e) => {
      const empTasks = tasks.filter((t) => t.assignedEmployeeId === e.id);
      return {
        employeeId: e.id,
        userId: e.userId,
        fullName: e.fullName,
        phone: e.phone,
        email: e.email,
        roleName: e.roleName,
        branchName: e.branchName,
        status: e.status,
        assignedCount: empTasks.filter((t) => ['assigned', 'rescheduled'].includes(t.status)).length,
        outForDeliveryCount: empTasks.filter((t) =>
          ['out_for_delivery', 'partially_delivered'].includes(t.status),
        ).length,
        deliveredCount: empTasks.filter((t) => t.status === 'delivered').length,
        failedCount: empTasks.filter((t) => t.status === 'failed').length,
      };
    });

    return { matched: true, data: summaries };
  }

  const trackMatch = path.match(/^\/tenants\/([^/]+)\/logistics\/tracking\/([^/]+)\/$/);
  if (trackMatch && method === 'GET') {
    const [, tenantId, rawRef] = trackMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'logistics.view');
    const q = decodeURIComponent(rawRef!).trim().toLowerCase();
    const task = db.deliveryTasks.find(
      (t) =>
        t.tenantId === tenantId &&
        (t.shipmentNumber.toLowerCase() === q ||
          t.deliveryNumber.toLowerCase() === q ||
          (t.trackingReference ?? '').toLowerCase() === q ||
          t.orderNumber.toLowerCase() === q),
    );
    if (task) {
      return {
        matched: true,
        data: {
          shipmentNumber: task.shipmentNumber,
          orderNumber: task.orderNumber,
          customerName: task.customerName,
          status: task.status,
          assignedDriver: task.assignedEmployeeName,
          vehicleNumber: task.vehicleNumber,
          checkpoints: task.checkpoints,
        },
      };
    }
    const dsp = db.dispatches.find(
      (d) =>
        d.tenantId === tenantId &&
        (d.shipmentNumber.toLowerCase() === q ||
          d.dispatchNumber.toLowerCase() === q ||
          d.orderNumber.toLowerCase() === q),
    );
    if (!dsp) {
      throw makeError(config, 404, 'TRACKING_NOT_FOUND', 'No shipment or delivery task matches that reference.');
    }
    return {
      matched: true,
      data: {
        shipmentNumber: dsp.shipmentNumber,
        orderNumber: dsp.orderNumber,
        customerName: dsp.customerName,
        status: dsp.status,
        assignedDriver: dsp.deliveryEmployeeName,
        vehicleNumber: dsp.vehicleNumber,
        checkpoints: [
          {
            id: `trk-dsp-${dsp.id}`,
            tenantId: tenantId!,
            deliveryId: '',
            dispatchId: dsp.id,
            shipmentNumber: dsp.shipmentNumber,
            status: dsp.status === 'delivered' ? 'delivered' : 'dispatched',
            checkpointLocation: dsp.warehouseName,
            notes: dsp.deliveryNotes || `Fulfilment shipment ${dsp.shipmentNumber} (${dsp.status}).`,
            actorName: dsp.deliveryEmployeeName || 'Warehouse',
            timestamp: dsp.deliveredAt || dsp.stockDeductedAt || dsp.createdAt,
          },
        ],
      },
    };
  }

  // ======================== COMMUNICATIONS & MOCK PROVIDERS ========================
  const commHistMatch = path.match(/^\/tenants\/([^/]+)\/communications\/history\/$/);
  if (commHistMatch && method === 'GET') {
    const tenantId = commHistMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'communications.view');

    let list = db.communicationLogs.filter((l) => l.tenantId === tenantId);
    const channel = (params.channel as string | undefined) ?? query.get('channel') ?? 'all';
    const recipientType =
      (params.recipientType as string | undefined) ?? query.get('recipientType') ?? 'all';
    const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
    const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();

    if (channel && channel !== 'all') list = list.filter((l) => l.channel === channel);
    if (recipientType && recipientType !== 'all') {
      list = list.filter((l) => l.recipientType === recipientType);
    }
    if (status && status !== 'all') list = list.filter((l) => l.deliveryStatus === status);
    if (search) {
      list = list.filter(
        (l) =>
          l.messageNumber.toLowerCase().includes(search) ||
          l.recipientName.toLowerCase().includes(search) ||
          l.subject.toLowerCase().includes(search) ||
          (l.sourceDocumentNumber ?? '').toLowerCase().includes(search),
      );
    }

    return {
      matched: true,
      data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const commSendMatch = path.match(/^\/tenants\/([^/]+)\/communications\/send\/$/);
  if (commSendMatch && method === 'POST') {
    const tenantId = commSendMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'communications.send');
    const body = parseBody<SendCommunicationPayload>(config.data);

    if (body.idempotencyKey) {
      const cached = db.processedIdempotencyKeys[`${tenantId}:comm_send:${body.idempotencyKey}`];
      if (cached) return { matched: true, data: cached };
    }

    const validRecipient =
      body.recipientType === 'customer'
        ? db.customers.find((c) => c.id === body.recipientId && c.tenantId === tenantId)
        : db.suppliers.find((s) => s.id === body.recipientId && s.tenantId === tenantId);
    if (!validRecipient) {
      throw makeError(
        config,
        404,
        'RECIPIENT_NOT_FOUND',
        'Recipient does not belong to the active business.',
      );
    }

    const entry = dispatchExternalMockCommunication(db, {
      tenantId,
      recipientType: body.recipientType,
      recipientId: body.recipientId,
      channel: body.channel,
      templateCode: body.templateCode,
      subject: body.subject,
      messageBody: body.messageBody,
      sourceEventType: 'manual_message',
      sourceEntityId: body.sourceEntityId,
      sourceDocumentNumber: body.sourceDocumentNumber,
      actorName: user.fullName,
    });

    if (body.idempotencyKey) {
      db.processedIdempotencyKeys[`${tenantId}:comm_send:${body.idempotencyKey}`] = entry;
    }
    return { matched: true, data: entry };
  }

  const providersMatch = path.match(/^\/tenants\/([^/]+)\/communications\/providers\/$/);
  if (providersMatch && method === 'GET') {
    const tenantId = providersMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'communications.view');
    return {
      matched: true,
      data: db.channelProviders.filter((p) => p.tenantId === tenantId),
    };
  }

  const providerDetailMatch = path.match(
    /^\/tenants\/([^/]+)\/communications\/providers\/([^/]+)\/$/,
  );
  if (providerDetailMatch && method === 'PATCH') {
    const [, tenantId, channel] = providerDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'communications.manage_providers');
    const prov = db.channelProviders.find(
      (p) => p.tenantId === tenantId && p.channel === channel,
    );
    if (!prov) throw makeError(config, 404, 'PROVIDER_NOT_FOUND', 'Communication channel config not found.');
    const body = parseBody<UpdateProviderConfigPayload>(config.data);
    if (body.enabled !== undefined) prov.enabled = Boolean(body.enabled);
    if (body.senderIdentifier !== undefined) prov.senderIdentifier = body.senderIdentifier.trim();
    if (body.businessAccountLabel !== undefined) {
      prov.businessAccountLabel = body.businessAccountLabel.trim();
    }
    prov.updatedAt = new Date().toISOString();
    return { matched: true, data: prov };
  }

  const consentsMatch = path.match(/^\/tenants\/([^/]+)\/communications\/consents\/$/);
  if (consentsMatch) {
    const tenantId = consentsMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'communications.view');
      return {
        matched: true,
        data: db.recipientConsents.filter((c) => c.tenantId === tenantId),
      };
    }
    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId, 'communications.manage_providers');
      const body = parseBody<UpdateConsentPayload>(config.data);
      const validParty =
        body.recipientType === 'customer'
          ? db.customers.find((c) => c.id === body.recipientId && c.tenantId === tenantId)
          : db.suppliers.find((s) => s.id === body.recipientId && s.tenantId === tenantId);
      if (!validParty) {
        throw makeError(config, 404, 'RECIPIENT_NOT_FOUND', 'Recipient does not belong to the active business.');
      }
      let rec = db.recipientConsents.find(
        (c) =>
          c.tenantId === tenantId &&
          c.recipientType === body.recipientType &&
          c.recipientId === body.recipientId,
      );
      const nowIso = new Date().toISOString();
      if (!rec) {
        rec = {
          id: `rc-${Date.now()}`,
          tenantId,
          recipientType: body.recipientType,
          recipientId: validParty.id,
          recipientName: validParty.name,
          contactSummary: `${validParty.phone} • ${validParty.email}`,
          emailOptIn: true,
          smsOptIn: true,
          whatsappOptIn: true,
          updatedAt: nowIso,
        };
        db.recipientConsents.push(rec);
      }
      if (body.emailOptIn !== undefined) rec.emailOptIn = Boolean(body.emailOptIn);
      if (body.smsOptIn !== undefined) rec.smsOptIn = Boolean(body.smsOptIn);
      if (body.whatsappOptIn !== undefined) rec.whatsappOptIn = Boolean(body.whatsappOptIn);
      rec.updatedAt = nowIso;
      return { matched: true, data: rec };
    }
  }

  const followUpsMatch = path.match(/^\/tenants\/([^/]+)\/communications\/follow-ups\/$/);
  if (followUpsMatch && method === 'GET') {
    const tenantId = followUpsMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'communications.view');
    return {
      matched: true,
      data: db.followUpTasks
        .filter((f) => f.tenantId === tenantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const followUpActionMatch = path.match(
    /^\/tenants\/([^/]+)\/communications\/follow-ups\/([^/]+)\/([^/]+)\/$/,
  );
  if (followUpActionMatch && method === 'POST') {
    const [, tenantId, taskId, action] = followUpActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'communications.send');
    const task = db.followUpTasks.find((t) => t.id === taskId && t.tenantId === tenantId);
    if (!task) throw makeError(config, 404, 'TASK_NOT_FOUND', 'Follow-up task not found.');
    task.status = action === 'complete' ? 'completed' : 'dismissed';
    task.updatedAt = new Date().toISOString();
    return { matched: true, data: task };
  }

  // ======================== AUTOMATION ENGINE & WORKFLOWS ========================
  const rulesMatch = path.match(/^\/tenants\/([^/]+)\/automation\/rules\/$/);
  if (rulesMatch) {
    const tenantId = rulesMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'automation.view');
      return {
        matched: true,
        data: db.automationRules.filter((r) => r.tenantId === tenantId),
      };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'automation.manage_rules');
      const body = parseBody<CreateAutomationRulePayload>(config.data);
      const nowIso = new Date().toISOString();
      const freq = body.scheduleFrequency ?? 'daily';
      const created = {
        id: `rule-${tenantId}-${Date.now()}`,
        tenantId,
        ruleCode: nextDocumentNumber(db.docSequences, tenantId, 'RUL'),
        name: body.name.trim(),
        description: body.description.trim(),
        triggerMode: body.triggerMode,
        triggerType: body.triggerType,
        enabled: Boolean(body.enabled),
        conditions: {
          daysThreshold: body.daysThreshold,
          minOrderValue: body.minOrderValue,
        },
        actionType: body.actionType,
        actionConfig: {
          targetRoleName: body.targetRoleName?.trim() || undefined,
          channel: body.channel,
          templateCode: body.templateCode?.trim() || undefined,
        },
        scheduleConfig:
          body.triggerMode === 'scheduled'
            ? {
                frequency: freq,
                cronExpression:
                  freq === 'hourly' ? '0 * * * *' : freq === 'weekly' ? '0 9 * * 1' : '0 9 * * *',
                label: `Mock ${freq} schedule`,
              }
            : undefined,
        maxRetries: Math.max(0, Math.min(10, Number(body.maxRetries ?? 3))),
        executionCount: 0,
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.automationRules.unshift(created);
      return { matched: true, data: created };
    }
  }

  const ruleDetailMatch = path.match(/^\/tenants\/([^/]+)\/automation\/rules\/([^/]+)\/$/);
  if (ruleDetailMatch && method === 'PATCH') {
    const [, tenantId, ruleId] = ruleDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'automation.manage_rules');
    const rule = db.automationRules.find((r) => r.id === ruleId && r.tenantId === tenantId);
    if (!rule) throw makeError(config, 404, 'RULE_NOT_FOUND', 'Automation rule not found.');
    const body = parseBody<Partial<CreateAutomationRulePayload> & { simulateFailure?: boolean }>(config.data);
    if (body.name) rule.name = body.name.trim();
    if (body.description) rule.description = body.description.trim();
    if (body.enabled !== undefined) rule.enabled = Boolean(body.enabled);
    if (body.daysThreshold !== undefined) rule.conditions.daysThreshold = body.daysThreshold;
    if (body.channel !== undefined) rule.actionConfig.channel = body.channel;
    if (body.targetRoleName !== undefined) rule.actionConfig.targetRoleName = body.targetRoleName;
    if (body.simulateFailure !== undefined) {
      rule.actionConfig.simulateFailure = Boolean(body.simulateFailure);
    }
    rule.updatedAt = new Date().toISOString();
    return { matched: true, data: rule };
  }

  const ruleToggleMatch = path.match(/^\/tenants\/([^/]+)\/automation\/rules\/([^/]+)\/toggle\/$/);
  if (ruleToggleMatch && method === 'POST') {
    const [, tenantId, ruleId] = ruleToggleMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'automation.manage_rules');
    const rule = db.automationRules.find((r) => r.id === ruleId && r.tenantId === tenantId);
    if (!rule) throw makeError(config, 404, 'RULE_NOT_FOUND', 'Automation rule not found.');
    rule.enabled = !rule.enabled;
    rule.updatedAt = new Date().toISOString();
    return { matched: true, data: rule };
  }

  const execListMatch = path.match(/^\/tenants\/([^/]+)\/automation\/executions\/$/);
  if (execListMatch && method === 'GET') {
    const tenantId = execListMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'automation.view');
    let list = db.automationExecutions.filter((e) => e.tenantId === tenantId);
    const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
    const mode = (params.triggerMode as string | undefined) ?? query.get('triggerMode') ?? 'all';
    const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
    if (status && status !== 'all') list = list.filter((e) => e.status === status);
    if (mode && mode !== 'all') list = list.filter((e) => e.triggerMode === mode);
    if (search) {
      list = list.filter(
        (e) =>
          e.executionNumber.toLowerCase().includes(search) ||
          e.ruleName.toLowerCase().includes(search) ||
          (e.sourceReference ?? '').toLowerCase().includes(search),
      );
    }
    return {
      matched: true,
      data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const execActionMatch = path.match(
    /^\/tenants\/([^/]+)\/automation\/executions\/([^/]+)\/([^/]+)\/$/,
  );
  if (execActionMatch && method === 'POST') {
    const [, tenantId, executionId, action] = execActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'automation.retry_execution');

    if (action === 'retry') {
      const res = retryAutomationExecution(db, tenantId!, executionId!, user.fullName);
      if (!res.ok) throw makeError(config, res.status, res.code, res.message);
      return { matched: true, data: res.execution };
    }
    if (action === 'cancel') {
      const res = cancelAutomationExecution(db, tenantId!, executionId!, user.fullName);
      if (!res.ok) throw makeError(config, res.status, res.code, res.message);
      return { matched: true, data: res.execution };
    }
  }

  const eventsMatch = path.match(/^\/tenants\/([^/]+)\/automation\/events\/$/);
  if (eventsMatch && method === 'GET') {
    const tenantId = eventsMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'automation.view');
    return {
      matched: true,
      data: [...db.domainEvents]
        .filter((e) => e.tenantId === tenantId)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    };
  }

  const runSchedMatch = path.match(/^\/tenants\/([^/]+)\/automation\/schedules\/run\/$/);
  if (runSchedMatch && method === 'POST') {
    const tenantId = runSchedMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'automation.manage_rules');
    const body = parseBody<RunScheduledAutomationPayload>(config.data ?? {});
    const res = runScheduledAutomations(db, tenantId, user.fullName, {
      asOfDate: body.asOfDate,
      ruleId: body.ruleId,
    });
    return {
      matched: true,
      data: {
        evaluationsRun: res.evaluationsRun,
        executionsCreated: res.executions.length,
        executions: res.executions,
      },
    };
  }

  return { matched: false };
}
