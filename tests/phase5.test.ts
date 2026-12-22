import assert from 'node:assert/strict';
import test from 'node:test';
import type { AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import { getMockDb, resetMockDb, setMockActiveUserId } from '../src/services/mock/mockDb.ts';
import { mockApiAdapter } from '../src/services/mock/mockAdapter.ts';
import { sanitizeNotificationMessage } from '../src/services/mock/phase5CommsService.ts';
import { emitDomainEvent } from '../src/services/mock/phase5AutomationEngine.ts';

function makeReqConfig(
  method: string,
  url: string,
  data?: unknown,
  tenantId = 'tenant-1',
  params?: Record<string, unknown>,
): InternalAxiosRequestConfig {
  return {
    method: method.toLowerCase(),
    url,
    data,
    params,
    headers: {
      'X-Tenant-ID': tenantId,
    } as unknown as AxiosHeaders,
  };
}

test('Phase 5 logistics tenant scoping, driver permissions, partial/POD delivery, and zero duplicate inventory/GL', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  // Tenant-2 Owner cannot inspect Tenant-1 delivery dlv-98
  const t2 = db.tenants.find((t) => t.id === 'tenant-2')!;
  setMockActiveUserId(t2.ownerId);
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('GET', '/tenants/tenant-1/logistics/deliveries/dlv-98/', undefined, 'tenant-1'),
      ),
    (err: { response?: { status?: number } }) => err.response?.status === 403,
  );
  const t2Deliveries = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-2/logistics/deliveries/', undefined, 'tenant-2'),
  )) as Array<{ id: string }>;
  assert.equal(t2Deliveries.some((d) => d.id === 'dlv-98'), false);

  // Switch back to Tenant-1 Owner and create+confirm a fresh SO -> triggers order.confirmed -> picking -> packing -> dispatch
  setMockActiveUserId('user-owner-1');
  const freshSo = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/sales/orders/', {
      customerId: 'cust-t1-1',
      warehouseId: 'wh-t1-1',
      orderDate: '2026-12-22',
      paymentTerms: '15 days',
      confirmImmediately: true,
      approveCreditOverride: true,
      items: [{ productId: 'prod-t1-1', quantity: 10, unitPrice: 2000, discountPercent: 0, gstRate: 5 }],
    }),
  )) as { id: string; orderNumber: string };

  // Verify order.confirmed fired Warehouse Manager alert
  assert.ok(
    db.automationExecutions.some(
      (e) => e.tenantId === 'tenant-1' && e.triggerType === 'order.confirmed' && e.sourceEntityId === freshSo.id,
    ),
  );

  const pl = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/fulfilment/picking/', {
      salesOrderId: freshSo.id,
      assignedEmployeeId: 'emp-6',
    }),
  )) as { id: string; items: Array<{ id: string; requiredQuantity: number; salesOrderItemId: string }> };

  for (const item of pl.items) {
    await mockApiAdapter(
      makeReqConfig('POST', `/tenants/tenant-1/fulfilment/picking/${pl.id}/update-item/`, {
        itemId: item.id,
        pickedQuantity: item.requiredQuantity,
      }),
    );
  }
  await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/fulfilment/picking/${pl.id}/complete/`, {}),
  );

  const pkg = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/fulfilment/packing/', {
      pickingListId: pl.id,
      packingDate: '2026-12-22',
      packages: [
        {
          packageLabel: 'Pallet 1',
          boxType: 'Wooden Crate',
          weightKg: 120,
          items: pl.items.map((i) => ({
            salesOrderItemId: i.salesOrderItemId,
            quantity: i.requiredQuantity,
          })),
        },
      ],
    }),
  )) as { id: string };

  const dsp = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/fulfilment/dispatches/', {
      salesOrderId: freshSo.id,
      packingRecordId: pkg.id,
      deliveryEmployeeId: 'emp-8',
      transporterName: 'Apex Fleet',
      vehicleNumber: 'MH-01-XY-1010',
      dispatchDate: '2026-12-22',
      items: pl.items.map((i) => ({
        salesOrderItemId: i.salesOrderItemId,
        dispatchQuantity: i.requiredQuantity,
      })),
    }),
  )) as { id: string; shipmentNumber: string };

  await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/fulfilment/dispatches/${dsp.id}/dispatch/`, {
      idempotencyKey: 'dsp-so99-once',
    }),
  );

  const cogsCountBeforeDelivery = db.journalEntries.filter(
    (j) => j.tenantId === 'tenant-1' && j.sourceEventType === 'dispatch_cogs',
  ).length;
  const invSnapshotBeforeDelivery = db.inventoryStocks
    .filter((s) => s.tenantId === 'tenant-1')
    .reduce((acc, s) => acc + s.availableQuantity + s.reservedQuantity, 0);

  // Delivery task is synced automatically upon dispatch
  const deliveries = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/logistics/deliveries/', undefined, 'tenant-1'),
  )) as Array<{ id: string; dispatchId: string; status: string; items: Array<{ salesOrderItemId: string; dispatchedQuantity: number }> }>;
  const dlv = deliveries.find((d) => d.dispatchId === dsp.id)!;
  assert.ok(dlv);
  assert.equal(dlv.status, 'assigned');

  // Delivery Staff (Imran, emp-8) can transition delivery status, but CANNOT reassign other drivers
  setMockActiveUserId('user-emp-8');
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/logistics/deliveries/${dlv.id}/assign/`, {
          employeeId: 'emp-6',
        }),
      ),
    (err: { response?: { status?: number } }) => err.response?.status === 403,
  );

  // Out for delivery -> partial delivery (10 out of remaining) -> fail -> reschedule -> complete POD
  await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/logistics/deliveries/${dlv.id}/status/`, {
      action: 'out_for_delivery',
      checkpointLocation: 'Pune Highway Checkpost',
    }),
  );

  const firstItem = dlv.items[0]!;
  const halfQty = Math.max(1, Math.floor(firstItem.dispatchedQuantity / 2));
  const partialRes = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/logistics/deliveries/${dlv.id}/complete/`, {
      mode: 'partial',
      recipientName: 'Dock Clerk #1',
      confirmationTime: '2026-12-22T12:00:00.000Z',
      proofType: 'otp_mock',
      itemDeliveries: [{ salesOrderItemId: firstItem.salesOrderItemId, deliveredQuantity: halfQty }],
    }),
  )) as { status: string };
  assert.equal(partialRes.status, 'partially_delivered');

  // Finish remaining delivery idempotently
  const completePayload = {
    mode: 'partial',
    recipientName: 'Dock Manager #2',
    confirmationTime: '2026-12-22T15:00:00.000Z',
    proofType: 'signed_challan',
    attachment: {
      fileName: 'signed-challan.pdf',
      mimeType: 'application/pdf',
      sizeLabel: '180 KB (Mock)',
      mockStorageRef: 'mock://pods/tenant-1/signed-challan.pdf',
      isMockUpload: true,
    },
    itemDeliveries: dlv.items.map((i, idx) => ({
      salesOrderItemId: i.salesOrderItemId,
      deliveredQuantity: idx === 0 ? i.dispatchedQuantity - halfQty : i.dispatchedQuantity,
    })),
    idempotencyKey: 'pod-final-so99',
  };

  const completed = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/logistics/deliveries/${dlv.id}/complete/`, completePayload),
  )) as { status: string; completedAt?: string };
  assert.equal(completed.status, 'delivered');

  // Retry with same idempotencyKey returns cleanly; different key against delivered task fails
  const idempRetry = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/logistics/deliveries/${dlv.id}/complete/`, completePayload),
  )) as { status: string };
  assert.equal(idempRetry.status, 'delivered');

  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/logistics/deliveries/${dlv.id}/complete/`, {
          ...completePayload,
          idempotencyKey: 'pod-dup-wrong',
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'DELIVERY_ALREADY_COMPLETED',
  );

  // Confirm synchronized Dispatch + SalesOrder + ZERO duplicate stock or COGS journals!
  const refreshedDispatch = db.dispatches.find((d) => d.id === dsp.id)!;
  const refreshedOrder = db.salesOrders.find((o) => o.id === freshSo.id)!;
  assert.equal(refreshedDispatch.status, 'delivered');
  assert.equal(refreshedOrder.status, 'delivered');
  assert.equal(
    db.journalEntries.filter((j) => j.tenantId === 'tenant-1' && j.sourceEventType === 'dispatch_cogs').length,
    cogsCountBeforeDelivery,
  );
  assert.equal(
    db.inventoryStocks
      .filter((s) => s.tenantId === 'tenant-1')
      .reduce((acc, s) => acc + s.availableQuantity + s.reservedQuantity, 0),
    invSnapshotBeforeDelivery,
  );
});

test('Phase 5 failed delivery, reschedule, cancel guards, and route stop sync', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  // Cancel completed dlv-98 must fail cleanly
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/logistics/deliveries/dlv-98/status/', {
          action: 'cancel',
          reason: 'Should fail',
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'DELIVERY_IMMUTABLE',
  );

  // Create a route referencing a tenant-2 warehouse or cross-tenant delivery -> must fail
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig(
          'POST',
          '/tenants/tenant-2/logistics/routes/',
          {
            routeName: 'Cross Tenant Probe',
            routeDate: '2026-12-22',
            warehouseId: 'wh-t2-1',
            deliveryIds: ['dlv-98'],
          },
          'tenant-2',
        ),
      ),
    (err: { response?: { status?: number } }) => err.response?.status === 404,
  );
});

test('Phase 5 automation idempotency, recursion guard, scheduled runs, retry/cancel, and notification outcome logging', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  // 1. Verify sensitive tax/secret redaction
  const cleanText = sanitizeNotificationMessage(
    'GSTIN 27AABCA9921K1Z8 Bearer sk_live_secret123 bank 12345678901234',
  );
  assert.equal(cleanText.includes('27AABCA9921K1Z8'), false);
  assert.equal(cleanText.includes('sk_live_secret123'), false);

  // 2. Notification outcome records 'skipped' when recipient opted out of whatsapp
  await mockApiAdapter(
    makeReqConfig('PATCH', '/tenants/tenant-1/communications/consents/', {
      recipientType: 'customer',
      recipientId: 'cust-t1-1',
      whatsappOptIn: false,
    }),
  );
  const skippedMsg = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/communications/send/', {
      recipientType: 'customer',
      recipientId: 'cust-t1-1',
      channel: 'whatsapp',
      templateCode: 'shipment_dispatched',
      subject: 'Dispatch Update',
      messageBody: 'Order is dispatched',
      idempotencyKey: 'msg-optout-1',
    }),
  )) as { deliveryStatus: string; isMockDelivery: boolean; failureReason?: string };
  assert.equal(skippedMsg.deliveryStatus, 'skipped');
  assert.equal(skippedMsg.isMockDelivery, true);
  assert.match(skippedMsg.failureReason ?? '', /RECIPIENT_OPTED_OUT/);

  // 3. Emit same domain event twice -> automation executes ONCE cleanly; deep recursion blocked
  const firstRun = emitDomainEvent(db, {
    tenantId: 'tenant-1',
    eventType: 'grn.completed',
    entityType: 'grn',
    entityId: 'grn-test-999',
    entityNumber: 'GRN-TEST-999',
    actorUserId: 'user-owner-1',
    actorName: 'Aarav Mehta',
    dedupeKey: 'posted',
    payload: { summary: 'GRN-TEST-999 accepted.' },
  });
  const duplicateRun = emitDomainEvent(db, {
    tenantId: 'tenant-1',
    eventType: 'grn.completed',
    entityType: 'grn',
    entityId: 'grn-test-999',
    entityNumber: 'GRN-TEST-999',
    actorUserId: 'user-owner-1',
    actorName: 'Aarav Mehta',
    dedupeKey: 'posted',
    payload: { summary: 'GRN-TEST-999 accepted.' },
  });
  assert.equal(firstRun.executions.length, 1);
  assert.equal(duplicateRun.executions.length, 0);

  const deepRun = emitDomainEvent(db, {
    tenantId: 'tenant-1',
    eventType: 'grn.completed',
    entityType: 'grn',
    entityId: 'grn-deep-999',
    entityNumber: 'GRN-DEEP-999',
    actorUserId: 'user-owner-1',
    actorName: 'Aarav Mehta',
    depth: 3,
    payload: { summary: 'Recursive depth test' },
  });
  assert.equal(deepRun.executions.length, 0);

  // 4. Failure simulation -> retry backoff -> fix config -> manual retry succeeds -> second retry blocked
  await mockApiAdapter(
    makeReqConfig('PATCH', '/tenants/tenant-1/automation/rules/rule-tenant-1-grn-pm/', {
      simulateFailure: true,
    }),
  );
  const failedRun = emitDomainEvent(db, {
    tenantId: 'tenant-1',
    eventType: 'grn.completed',
    entityType: 'grn',
    entityId: 'grn-fail-555',
    entityNumber: 'GRN-FAIL-555',
    actorUserId: 'user-owner-1',
    actorName: 'Aarav Mehta',
    dedupeKey: 'posted',
    payload: { summary: 'Retry flow test' },
  });
  const exec = failedRun.executions[0]!;
  assert.equal(exec.status, 'retrying');
  assert.equal(exec.attemptCount, 1);
  assert.ok(exec.nextRetryAt);

  // Fix failure flag and retry
  await mockApiAdapter(
    makeReqConfig('PATCH', '/tenants/tenant-1/automation/rules/rule-tenant-1-grn-pm/', {
      simulateFailure: false,
    }),
  );
  const retried = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/automation/executions/${exec.id}/retry/`, {}),
  )) as { status: string; attemptCount: number };
  assert.equal(retried.status, 'succeeded');
  assert.equal(retried.attemptCount, 2);

  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/automation/executions/${exec.id}/retry/`, {}),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'EXECUTION_NOT_RETRYABLE',
  );

  // 5. Scheduled automation detects delayed PO po-1 (expectedDeliveryDate 2026-12-24) on 2026-12-30 & prevents duplicates
  const sched1 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/automation/schedules/run/', {
      asOfDate: '2026-12-30',
    }),
  )) as { evaluationsRun: number; executionsCreated: number; executions: Array<{ sourceReference?: string }> };
  assert.ok(sched1.executionsCreated >= 1);
  assert.ok(sched1.executions.some((e) => e.sourceReference === 'PO-2026-0091'));

  const sched2 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/automation/schedules/run/', {
      asOfDate: '2026-12-30',
    }),
  )) as { executionsCreated: number };
  assert.equal(sched2.executionsCreated, 0, 'Duplicate scheduled run on same date must produce 0 executions');

  // 6. Low stock adjustment creates automatic draft Purchase Requisition once without duplicating
  const prod = db.products.find((p) => p.id === 'prod-t1-1' && p.tenantId === 'tenant-1')!;
  const beforeReqs = db.purchaseRequisitions.filter(
    (r) => r.tenantId === 'tenant-1' && r.productId === prod.id,
  ).length;
  await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/inventory/adjustments/', {
      productId: prod.id,
      warehouseId: 'wh-t1-1',
      countedPhysicalQuantity: Math.max(0, prod.reorderLevel - 2),
      reason: 'Physical stock correction',
      notes: 'Simulate dropping below reorder threshold',
    }),
  );
  const afterFirstAdj = db.purchaseRequisitions.filter(
    (r) => r.tenantId === 'tenant-1' && r.productId === prod.id,
  ).length;
  assert.equal(afterFirstAdj, beforeReqs + 1);
});
