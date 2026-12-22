import type {
  DispatchItem,
  DispatchRecord,
  FulfilmentDashboardMetrics,
  PackingRecord,
  PickingList,
} from '@/features/fulfilment/types/fulfilment';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  consumeReservedStockOnDispatch,
  getStockAvailability,
} from '../phase3InventoryOps';
import {
  AccountingDomainError,
  assertPeriodAllowsPosting,
  postDispatchCogsJournal,
  resolvePeriodForDate,
} from '../phase4PostingEngine';
import { emitDomainEvent } from '../phase5AutomationEngine';
import { nextDocumentNumber } from '../referenceNumbers';

export function handleFulfilmentMockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // Fulfilment Dashboard
  const dashMatch = path.match(/^\/tenants\/([^/]+)\/fulfilment\/dashboard\/$/);
  if (dashMatch && method === 'GET') {
    const tenantId = dashMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'fulfilment.view');

    const orders = db.salesOrders.filter((o) => o.tenantId === tenantId);
    const pickings = db.pickingLists.filter((p) => p.tenantId === tenantId);
    const packings = db.packingRecords.filter((p) => p.tenantId === tenantId);
    const dispatches = db.dispatches.filter((d) => d.tenantId === tenantId);

    const metrics: FulfilmentDashboardMetrics = {
      awaitingPicking: orders.filter(
        (o) =>
          o.status === 'confirmed' &&
          !pickings.some((p) => p.salesOrderId === o.id && p.status === 'completed'),
      ).length,
      pickingInProgress: pickings.filter((p) =>
        ['assigned', 'in_progress', 'partially_picked'].includes(p.status),
      ).length,
      awaitingPacking: pickings.filter(
        (p) =>
          p.status === 'completed' &&
          !packings.some((pk) => pk.pickingListId === p.id && pk.status === 'packed'),
      ).length,
      packedOrders: packings.filter((p) => p.status === 'packed').length,
      readyForDispatch: dispatches.filter((d) => d.status === 'ready_for_dispatch').length,
      partiallyFulfilled: orders.filter((o) => o.status === 'partially_dispatched').length,
      inTransitOrDispatched: dispatches.filter((d) => ['dispatched', 'in_transit'].includes(d.status)).length,
      deliveredCount: dispatches.filter((d) => d.status === 'delivered').length,
    };

    return { matched: true, data: metrics };
  }

  // Picking Lists
  const pickListMatch = path.match(/^\/tenants\/([^/]+)\/fulfilment\/picking\/$/);
  if (pickListMatch) {
    const tenantId = pickListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'fulfilment.view');
      let list = db.pickingLists.filter((p) => p.tenantId === tenantId);
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (status && status !== 'all') list = list.filter((p) => p.status === status);
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'fulfilment.assign_picking');
      const body = parseBody<{ salesOrderId: string; assignedEmployeeId?: string; notes?: string }>(config.data);
      const so = db.salesOrders.find((o) => o.id === body.salesOrderId && o.tenantId === tenantId);
      if (!so) throw makeError(config, 404, 'ORDER_NOT_FOUND', 'Sales order not found.');
      if (!so.stockReserved || ['draft', 'pending_approval', 'cancelled', 'delivered'].includes(so.status)) {
        throw makeError(
          config,
          400,
          'ORDER_NOT_ELIGIBLE_FOR_PICKING',
          'Only confirmed orders with reserved stock can generate a picking list.',
        );
      }
      if (db.pickingLists.some((p) => p.salesOrderId === so.id && p.status !== 'cancelled')) {
        throw makeError(config, 409, 'PICKING_EXISTS', `Active picking list already exists for ${so.orderNumber}.`);
      }

      const picker = body.assignedEmployeeId
        ? db.employees.find((e) => e.id === body.assignedEmployeeId && e.tenantId === tenantId)
        : undefined;
      const nowIso = new Date().toISOString();

      const pickingList: PickingList = {
        id: `pck-${Date.now()}`,
        tenantId,
        pickingNumber: nextDocumentNumber(db.docSequences, tenantId, 'PCK'),
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        customerName: so.customerName,
        warehouseId: so.warehouseId,
        warehouseName: so.warehouseName,
        assignedEmployeeId: picker?.id,
        assignedEmployeeName: picker?.fullName,
        status: picker ? 'assigned' : 'pending',
        notes: body.notes?.trim() || undefined,
        items: so.items
          .filter((i) => i.reservedQuantity > i.pickedQuantity)
          .map((item, idx) => {
            const avail = getStockAvailability(
              db,
              tenantId,
              item.productId,
              so.warehouseId,
              item.variantId,
            );
            const reqQty = item.reservedQuantity - item.pickedQuantity;
            return {
              id: `pcki-${Date.now()}-${idx}`,
              salesOrderItemId: item.id,
              productId: item.productId,
              productName: item.productName,
              sku: item.sku,
              variantId: item.variantId ?? null,
              variantName: item.variantName,
              unitName: item.unitName,
              storageLocationId: avail.locationId,
              storageLocationPath: avail.locationPath,
              requiredQuantity: reqQty,
              pickedQuantity: 0,
              remainingQuantity: reqQty,
              status: 'pending',
            };
          }),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      so.status = 'picking';
      so.fulfilmentStatus = 'picking';
      so.updatedAt = nowIso;
      db.pickingLists.unshift(pickingList);
      return { matched: true, data: pickingList };
    }
  }

  // Picking List Actions
  const pickActionMatch = path.match(/^\/tenants\/([^/]+)\/fulfilment\/picking\/([^/]+)\/([^/]+)\/$/);
  if (pickActionMatch && method === 'POST') {
    const [, tenantId, pickingId, action] = pickActionMatch;
    const user = requireAuthUser(config);
    const pck = db.pickingLists.find((p) => p.id === pickingId && p.tenantId === tenantId);
    if (!pck) throw makeError(config, 404, 'PICKING_NOT_FOUND', 'Picking list not found.');
    const so = db.salesOrders.find((o) => o.id === pck.salesOrderId && o.tenantId === tenantId);
    const nowIso = new Date().toISOString();

    if (action === 'assign') {
      requireTenantMembership(config, user, tenantId!, 'fulfilment.assign_picking');
      const body = parseBody<{ employeeId: string }>(config.data);
      const emp = db.employees.find((e) => e.id === body.employeeId && e.tenantId === tenantId);
      if (!emp) throw makeError(config, 404, 'EMPLOYEE_NOT_FOUND', 'Assigned employee not found.');
      pck.assignedEmployeeId = emp.id;
      pck.assignedEmployeeName = emp.fullName;
      if (pck.status === 'pending') pck.status = 'assigned';
      pck.updatedAt = nowIso;
      return { matched: true, data: pck };
    }

    if (action === 'update-item') {
      requireTenantMembership(config, user, tenantId!, 'fulfilment.perform_picking');
      if (['completed', 'cancelled'].includes(pck.status)) {
        throw makeError(config, 400, 'PICKING_LOCKED', 'Completed or cancelled picking lists cannot be altered.');
      }
      const body = parseBody<{
        itemId: string;
        pickedQuantity: number;
        markUnavailable?: boolean;
        unavailabilityReason?: string;
      }>(config.data);
      const item = pck.items.find((i) => i.id === body.itemId);
      if (!item) throw makeError(config, 404, 'PICKING_ITEM_NOT_FOUND', 'Picking line not found.');

      const qty = Math.max(0, Number(body.pickedQuantity));
      if (qty > item.requiredQuantity) {
        throw makeError(
          config,
          400,
          'EXCEEDS_REQUIRED_QTY',
          `Picked quantity (${qty}) cannot exceed required quantity (${item.requiredQuantity}).`,
        );
      }
      item.pickedQuantity = qty;
      item.remainingQuantity = item.requiredQuantity - qty;
      if (body.markUnavailable) {
        item.status = 'unavailable';
        item.unavailabilityReason = body.unavailabilityReason?.trim() || 'Shortage found at storage bin.';
      } else if (qty === item.requiredQuantity) {
        item.status = 'picked';
        item.unavailabilityReason = undefined;
      } else if (qty > 0) {
        item.status = 'partial';
      } else {
        item.status = 'pending';
      }

      if (so) {
        const soItem = so.items.find((i) => i.id === item.salesOrderItemId);
        if (soItem) {
          soItem.pickedQuantity = qty;
          so.pickedQuantity = so.items.reduce((sum, i) => sum + i.pickedQuantity, 0);
          so.status = 'picking';
          so.fulfilmentStatus = 'picking';
          so.updatedAt = nowIso;
        }
      }

      pck.status = pck.items.some((i) => i.pickedQuantity > 0 && i.remainingQuantity > 0)
        ? 'partially_picked'
        : 'in_progress';
      pck.updatedAt = nowIso;
      return { matched: true, data: pck };
    }

    if (action === 'complete') {
      requireTenantMembership(config, user, tenantId!, 'fulfilment.perform_picking');
      if (['completed', 'cancelled'].includes(pck.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Picking list already closed.');
      }
      const totalPicked = pck.items.reduce((sum, i) => sum + i.pickedQuantity, 0);
      if (totalPicked <= 0) {
        throw makeError(config, 400, 'NO_ITEMS_PICKED', 'Pick at least 1 unit before completing picking.');
      }

      pck.status = 'completed';
      pck.completedAt = nowIso;
      pck.updatedAt = nowIso;

      if (so) {
        so.status = 'packing';
        so.timeline.push({
          id: `tl-${Date.now()}`,
          type: 'picking_started',
          label: 'Picking Completed',
          actorName: user.fullName,
          details: `Picked ${totalPicked} unit(s) via ${pck.pickingNumber}.`,
          timestamp: nowIso,
        });
        so.updatedAt = nowIso;
      }

      return { matched: true, data: pck };
    }
  }

  // Packing Management
  const packListMatch = path.match(/^\/tenants\/([^/]+)\/fulfilment\/packing\/$/);
  if (packListMatch) {
    const tenantId = packListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'fulfilment.view');
      return {
        matched: true,
        data: db.packingRecords
          .filter((p) => p.tenantId === tenantId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'fulfilment.manage_packing');
      const body = parseBody<{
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
      }>(config.data);

      const pck = db.pickingLists.find((p) => p.id === body.pickingListId && p.tenantId === tenantId);
      if (!pck || pck.status !== 'completed') {
        throw makeError(
          config,
          400,
          'PICKING_NOT_COMPLETED',
          'Packing requires a completed picking list.',
        );
      }
      const so = db.salesOrders.find((o) => o.id === pck.salesOrderId && o.tenantId === tenantId);
      if (!so) throw makeError(config, 404, 'ORDER_NOT_FOUND', 'Sales order not found.');

      // Validate packed quantities across packages never exceed pickedQuantity minus already packed
      const sumPackedForLine = new Map<string, number>();
      const builtPackages = body.packages.map((pkg, pkgIdx) => ({
        id: `packbox-${Date.now()}-${pkgIdx}`,
        packageLabel: pkg.packageLabel,
        boxType: pkg.boxType,
        weightKg: Math.max(0, Number(pkg.weightKg)),
        dimensions: pkg.dimensions?.trim() || undefined,
        items: pkg.items
          .filter((i) => Number(i.quantity) > 0)
          .map((line) => {
            const pickItem = pck.items.find((pi) => pi.salesOrderItemId === line.salesOrderItemId);
            const soItem = so.items.find((si) => si.id === line.salesOrderItemId);
            if (!pickItem || !soItem) {
              throw makeError(config, 404, 'LINE_NOT_FOUND', 'Order line not found on picking list.');
            }
            const nextCount = (sumPackedForLine.get(line.salesOrderItemId) ?? 0) + Number(line.quantity);
            const remainingPackable = pickItem.pickedQuantity - soItem.packedQuantity;
            if (nextCount > remainingPackable) {
              throw makeError(
                config,
                400,
                'PACK_EXCEEDS_PICKED',
                `${soItem.productName}: cannot pack ${nextCount} units; only ${remainingPackable} picked & unpacked units available.`,
              );
            }
            sumPackedForLine.set(line.salesOrderItemId, nextCount);
            return {
              salesOrderItemId: soItem.id,
              productId: soItem.productId,
              productName: soItem.productName,
              sku: soItem.sku,
              variantId: soItem.variantId ?? null,
              variantName: soItem.variantName,
              unitName: soItem.unitName,
              quantity: Number(line.quantity),
            };
          }),
      }));

      if (builtPackages.every((p) => p.items.length === 0)) {
        throw makeError(config, 400, 'EMPTY_PACKAGES', 'Assign at least one picked item to a package.');
      }

      for (const [soItemId, qty] of sumPackedForLine.entries()) {
        const soItem = so.items.find((si) => si.id === soItemId);
        if (soItem) soItem.packedQuantity += qty;
      }
      so.packedQuantity = so.items.reduce((sum, i) => sum + i.packedQuantity, 0);

      const allPickedArePacked = so.items.every((i) => i.packedQuantity >= i.pickedQuantity);
      const nowIso = new Date().toISOString();

      const record: PackingRecord = {
        id: `pkg-${Date.now()}`,
        tenantId,
        packingNumber: nextDocumentNumber(db.docSequences, tenantId, 'PKG'),
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        pickingListId: pck.id,
        pickingNumber: pck.pickingNumber,
        warehouseId: so.warehouseId,
        warehouseName: so.warehouseName,
        customerName: so.customerName,
        packingEmployeeId: pck.assignedEmployeeId,
        packingEmployeeName: user.fullName,
        packingDate: body.packingDate || nowIso.slice(0, 10),
        packageCount: builtPackages.length,
        totalWeightKg: builtPackages.reduce((sum, p) => sum + p.weightKg, 0),
        status: allPickedArePacked ? 'packed' : 'partially_packed',
        packages: builtPackages,
        notes: body.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      so.status = 'ready_for_dispatch';
      so.fulfilmentStatus = 'packed';
      so.updatedAt = nowIso;
      so.timeline.push({
        id: `tl-${Date.now()}`,
        type: 'packed',
        label: 'Packed',
        actorName: user.fullName,
        details: `Packed into ${record.packageCount} package(s) via ${record.packingNumber}.`,
        timestamp: nowIso,
      });

      db.packingRecords.unshift(record);
      return { matched: true, data: record };
    }
  }

  // Dispatch Preparation & Shipments
  const dispListMatch = path.match(/^\/tenants\/([^/]+)\/fulfilment\/dispatches\/$/);
  if (dispListMatch) {
    const tenantId = dispListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'fulfilment.view');
      let list = db.dispatches.filter((d) => d.tenantId === tenantId);
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (status && status !== 'all') list = list.filter((d) => d.status === status);
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'fulfilment.prepare_dispatch');
      const body = parseBody<{
        salesOrderId: string;
        packingRecordId?: string;
        deliveryEmployeeId?: string;
        transporterName?: string;
        vehicleNumber?: string;
        trackingReference?: string;
        dispatchDate: string;
        deliveryNotes?: string;
        items: Array<{ salesOrderItemId: string; dispatchQuantity: number }>;
      }>(config.data);

      const so = db.salesOrders.find((o) => o.id === body.salesOrderId && o.tenantId === tenantId);
      if (!so) throw makeError(config, 404, 'ORDER_NOT_FOUND', 'Sales order not found.');

      const packingRec = body.packingRecordId
        ? db.packingRecords.find((p) => p.id === body.packingRecordId && p.salesOrderId === so.id)
        : db.packingRecords.find((p) => p.salesOrderId === so.id);

      const emp = body.deliveryEmployeeId
        ? db.employees.find((e) => e.id === body.deliveryEmployeeId && e.tenantId === tenantId)
        : undefined;

      const items: DispatchItem[] = [];
      let totalDispatch = 0;

      for (const reqLine of body.items) {
        const qty = Math.max(0, Number(reqLine.dispatchQuantity));
        if (qty === 0) continue;
        const soItem = so.items.find((i) => i.id === reqLine.salesOrderItemId);
        if (!soItem) throw makeError(config, 404, 'ORDER_LINE_NOT_FOUND', 'Sales order line not found.');

        const maxPackDispatchable = soItem.packedQuantity - soItem.dispatchedQuantity;
        if (qty > maxPackDispatchable) {
          throw makeError(
            config,
            400,
            'DISPATCH_EXCEEDS_PACKED',
            `${soItem.productName}: cannot prepare ${qty} for dispatch; only ${maxPackDispatchable} packed & un-dispatched units available.`,
          );
        }
        if (qty > soItem.reservedQuantity) {
          throw makeError(
            config,
            400,
            'UNRESERVED_DISPATCH_BLOCKED',
            `${soItem.productName}: cannot dispatch unreserved stock (${soItem.reservedQuantity} reserved).`,
          );
        }

        items.push({
          salesOrderItemId: soItem.id,
          productId: soItem.productId,
          productName: soItem.productName,
          sku: soItem.sku,
          variantId: soItem.variantId ?? null,
          variantName: soItem.variantName,
          unitName: soItem.unitName,
          orderedQuantity: soItem.quantity,
          packedQuantity: soItem.packedQuantity,
          previouslyDispatchedQuantity: soItem.dispatchedQuantity,
          dispatchQuantity: qty,
          remainingQuantity: soItem.quantity - (soItem.dispatchedQuantity + qty),
        });
        totalDispatch += qty;
      }

      if (items.length === 0) {
        throw makeError(config, 400, 'EMPTY_DISPATCH', 'Specify dispatch quantity for at least one packed item.');
      }

      const linkedInvoice = db.salesInvoices.find(
        (i) => i.tenantId === tenantId && i.salesOrderId === so.id && i.status !== 'cancelled',
      );
      const nowIso = new Date().toISOString();

      const record: DispatchRecord = {
        id: `dsp-${Date.now()}`,
        tenantId,
        dispatchNumber: nextDocumentNumber(db.docSequences, tenantId, 'DSP'),
        shipmentNumber: nextDocumentNumber(db.docSequences, tenantId, 'SHP'),
        challanNumber: nextDocumentNumber(db.docSequences, tenantId, 'CHL'),
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        packingRecordId: packingRec?.id,
        packingNumber: packingRec?.packingNumber,
        customerId: so.customerId,
        customerName: so.customerName,
        deliveryAddress: so.shippingAddress,
        warehouseId: so.warehouseId,
        warehouseName: so.warehouseName,
        deliveryEmployeeId: emp?.id,
        deliveryEmployeeName: emp?.fullName,
        transporterName: body.transporterName?.trim() || undefined,
        vehicleNumber: body.vehicleNumber?.trim().toUpperCase() || undefined,
        trackingReference: body.trackingReference?.trim().toUpperCase() || undefined,
        dispatchDate: body.dispatchDate || nowIso.slice(0, 10),
        invoiceId: linkedInvoice?.id,
        invoiceNumber: linkedInvoice?.invoiceNumber,
        invoiceStatus: linkedInvoice?.status,
        packageCount: packingRec?.packageCount ?? 1,
        totalDispatchQuantity: totalDispatch,
        status: 'ready_for_dispatch',
        stockDeducted: false,
        deliveryNotes: body.deliveryNotes?.trim() || undefined,
        items,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.dispatches.unshift(record);
      return { matched: true, data: record };
    }
  }

  // Dispatch Actions: dispatch (consume reserved stock once!), deliver
  const dispActionMatch = path.match(/^\/tenants\/([^/]+)\/fulfilment\/dispatches\/([^/]+)\/([^/]+)\/$/);
  if (dispActionMatch && method === 'POST') {
    const [, tenantId, dispatchId, action] = dispActionMatch;
    const user = requireAuthUser(config);
    const dsp = db.dispatches.find((d) => d.id === dispatchId && d.tenantId === tenantId);
    if (!dsp) throw makeError(config, 404, 'DISPATCH_NOT_FOUND', 'Dispatch record not found.');
    const so = db.salesOrders.find((o) => o.id === dsp.salesOrderId && o.tenantId === tenantId);
    const nowIso = new Date().toISOString();

    if (action === 'dispatch') {
      requireTenantMembership(config, user, tenantId!, 'fulfilment.dispatch_orders');
      const body = parseBody<{ idempotencyKey?: string }>(config.data ?? {});
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:dispatch:${dispatchId}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (dsp.stockDeducted || ['dispatched', 'in_transit', 'delivered', 'cancelled'].includes(dsp.status)) {
        throw makeError(
          config,
          409,
          'DUPLICATE_DISPATCH_BLOCKED',
          'Dispatch stock deduction was already executed for this shipment.',
        );
      }

      // Refresh linked invoice status
      const linkedInv = db.salesInvoices.find(
        (i) => i.tenantId === tenantId && i.salesOrderId === dsp.salesOrderId && i.status !== 'cancelled',
      );
      if (linkedInv) {
        dsp.invoiceId = linkedInv.id;
        dsp.invoiceNumber = linkedInv.invoiceNumber;
        dsp.invoiceStatus = linkedInv.status;
      }

      try {
        assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, dsp.dispatchDate || nowIso.slice(0, 10)));
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }

      // Pre-validate reserved stock for ALL items before mutating inventory atomically
      for (const item of dsp.items) {
        const avail = getStockAvailability(
          db,
          tenantId!,
          item.productId,
          dsp.warehouseId,
          item.variantId,
        );
        if (avail.reservedQuantity < item.dispatchQuantity) {
          throw makeError(
            config,
            400,
            'RESERVED_STOCK_MISMATCH',
            `${item.productName}: reserved stock (${avail.reservedQuantity}) is below dispatch quantity (${item.dispatchQuantity}).`,
          );
        }
      }

      for (const item of dsp.items) {
        const res = consumeReservedStockOnDispatch(db, {
          tenantId: tenantId!,
          productId: item.productId,
          variantId: item.variantId,
          warehouseId: dsp.warehouseId,
          quantity: item.dispatchQuantity,
          actorName: user.fullName,
          dispatchNumber: dsp.shipmentNumber,
          orderNumber: dsp.orderNumber,
        });
        if (!res.ok) {
          throw makeError(config, 400, 'RESERVED_STOCK_MISMATCH', res.error ?? 'Insufficient reserved stock.');
        }

        if (so) {
          const soItem = so.items.find((i) => i.id === item.salesOrderItemId);
          if (soItem) {
            soItem.reservedQuantity = Math.max(0, soItem.reservedQuantity - item.dispatchQuantity);
            soItem.dispatchedQuantity += item.dispatchQuantity;
          }
        }
      }

      dsp.stockDeducted = true;
      dsp.stockDeductedAt = nowIso;
      dsp.status = 'dispatched';
      dsp.updatedAt = nowIso;

      postDispatchCogsJournal(db, tenantId!, dsp, user.fullName, Boolean(so?.isReplacementOrder));
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:dispatch:${dispatchId}:${body.idempotencyKey}`] = dsp;
      }

      if (so) {
        so.reservedQuantity = so.items.reduce((sum, i) => sum + i.reservedQuantity, 0);
        so.dispatchedQuantity = so.items.reduce((sum, i) => sum + i.dispatchedQuantity, 0);
        const allDispatched = so.items.every((i) => i.dispatchedQuantity >= i.quantity);
        so.status = allDispatched ? 'dispatched' : 'partially_dispatched';
        so.fulfilmentStatus = allDispatched ? 'dispatched' : 'partially_dispatched';
        so.stockReserved = so.reservedQuantity > 0;
        so.updatedAt = nowIso;
        so.timeline.push({
          id: `tl-${Date.now()}`,
          type: 'dispatched',
          label: allDispatched ? 'Dispatched' : 'Partially Dispatched',
          actorName: user.fullName,
          details: `Dispatched ${dsp.totalDispatchQuantity} unit(s) under ${dsp.shipmentNumber} (${dsp.vehicleNumber || 'Carrier'}).`,
          timestamp: nowIso,
        });
      }

      // Sync or provision a Phase 5 DeliveryTask referencing this existing DispatchRecord
      const existingTask = db.deliveryTasks.find(
        (t) => t.tenantId === tenantId && t.dispatchId === dsp.id && t.status !== 'cancelled',
      );
      if (!existingTask) {
        const dlvId = `dlv-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        db.deliveryTasks.unshift({
          id: dlvId,
          tenantId: tenantId!,
          deliveryNumber: nextDocumentNumber(db.docSequences, tenantId!, 'DLV'),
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
          assignedEmployeeId: dsp.deliveryEmployeeId,
          assignedEmployeeName: dsp.deliveryEmployeeName,
          transporterName: dsp.transporterName,
          vehicleNumber: dsp.vehicleNumber,
          trackingReference: dsp.trackingReference || dsp.shipmentNumber,
          scheduledDate: dsp.dispatchDate,
          attemptCount: 0,
          status: dsp.deliveryEmployeeId ? 'assigned' : 'pending_assignment',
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
              tenantId: tenantId!,
              deliveryId: dlvId,
              dispatchId: dsp.id,
              shipmentNumber: dsp.shipmentNumber,
              status: 'dispatched',
              checkpointLocation: dsp.warehouseName,
              notes: `Shipment dispatched (${dsp.totalDispatchQuantity} units).`,
              actorName: user.fullName,
              timestamp: nowIso,
            },
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else {
        existingTask.checkpoints.push({
          id: `trk-${Date.now()}`,
          tenantId: tenantId!,
          deliveryId: existingTask.id,
          dispatchId: dsp.id,
          shipmentNumber: dsp.shipmentNumber,
          status: 'dispatched',
          checkpointLocation: dsp.warehouseName,
          notes: `Shipment ${dsp.shipmentNumber} departed warehouse.`,
          actorName: user.fullName,
          timestamp: nowIso,
        });
        existingTask.updatedAt = nowIso;
      }

      emitDomainEvent(db, {
        tenantId: tenantId!,
        eventType: 'order.dispatched',
        entityType: 'dispatch',
        entityId: dsp.id,
        entityNumber: dsp.shipmentNumber,
        actorUserId: user.id,
        actorName: user.fullName,
        dedupeKey: 'dispatched',
        payload: {
          customerId: dsp.customerId,
          customerName: dsp.customerName,
          salesOrderId: dsp.salesOrderId,
          orderNumber: dsp.orderNumber,
          shipmentNumber: dsp.shipmentNumber,
          trackingReference: dsp.trackingReference || dsp.shipmentNumber,
        },
        nowIso,
      });

      return { matched: true, data: dsp };
    }

    if (action === 'deliver') {
      requireTenantMembership(config, user, tenantId!, 'fulfilment.dispatch_orders');
      if (!['dispatched', 'in_transit'].includes(dsp.status)) {
        throw makeError(config, 400, 'NOT_YET_DISPATCHED', 'Shipment must be dispatched before marking delivered.');
      }
      dsp.status = 'delivered';
      dsp.deliveredAt = nowIso;
      dsp.updatedAt = nowIso;

      const linkedTask = db.deliveryTasks.find(
        (t) => t.tenantId === tenantId && t.dispatchId === dsp.id && t.status !== 'cancelled',
      );
      if (linkedTask && linkedTask.status !== 'delivered') {
        linkedTask.status = 'delivered';
        linkedTask.completedAt = nowIso;
        linkedTask.updatedAt = nowIso;
        linkedTask.items.forEach((line) => {
          line.deliveredQuantity = line.dispatchedQuantity;
          line.remainingQuantity = 0;
        });
        linkedTask.checkpoints.push({
          id: `trk-${Date.now()}`,
          tenantId: tenantId!,
          deliveryId: linkedTask.id,
          dispatchId: dsp.id,
          shipmentNumber: dsp.shipmentNumber,
          status: 'delivered',
          checkpointLocation: `${dsp.deliveryAddress.addressLine1}, ${dsp.deliveryAddress.city}`,
          notes: `Marked delivered via Fulfilment Shipments by ${user.fullName}.`,
          actorName: user.fullName,
          timestamp: nowIso,
        });
        if (linkedTask.routeId) {
          const rte = db.deliveryRoutes.find((r) => r.id === linkedTask.routeId && r.tenantId === tenantId);
          if (rte) {
            rte.completedStops = db.deliveryTasks.filter(
              (t) => rte.deliveryIds.includes(t.id) && t.status === 'delivered',
            ).length;
            if (rte.completedStops >= rte.deliveryIds.length) rte.status = 'completed';
          }
        }
      }

      if (so) {
        const allDelivered =
          so.items.every((i) => i.dispatchedQuantity >= i.quantity) &&
          db.dispatches
            .filter((d) => d.salesOrderId === so.id && d.status !== 'cancelled')
            .every((d) => d.status === 'delivered');

        if (allDelivered) {
          so.status = 'delivered';
          so.fulfilmentStatus = 'delivered';
          so.timeline.push({
            id: `tl-${Date.now()}`,
            type: 'delivered',
            label: 'Delivered',
            actorName: user.fullName,
            details: `Completed delivery for shipment ${dsp.shipmentNumber}.`,
            timestamp: nowIso,
          });
        }
        so.updatedAt = nowIso;
      }

      emitDomainEvent(db, {
        tenantId: tenantId!,
        eventType: 'delivery.completed',
        entityType: 'delivery',
        entityId: linkedTask?.id ?? dsp.id,
        entityNumber: linkedTask?.deliveryNumber ?? dsp.shipmentNumber,
        actorUserId: user.id,
        actorName: user.fullName,
        dedupeKey: 'completed',
        payload: {
          customerId: dsp.customerId,
          customerName: dsp.customerName,
          salesOrderId: dsp.salesOrderId,
          orderNumber: dsp.orderNumber,
          shipmentNumber: dsp.shipmentNumber,
          recipientName: linkedTask?.proof?.recipientName ?? dsp.customerName,
        },
        nowIso,
      });

      return { matched: true, data: dsp };
    }
  }

  return { matched: false };
}
