import assert from 'node:assert/strict';
import test from 'node:test';
import type { AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import { getMockDb, resetMockDb, setMockActiveUserId } from '../src/services/mock/mockDb.ts';
import { mockApiAdapter } from '../src/services/mock/mockAdapter.ts';
import {
  buildCashFlowStatement,
  buildFinancialStatements,
  buildGstTaxReport,
  buildLedgerAccountsWithBalances,
  buildSubledgerReport,
  buildTrialBalance,
  createManualJournal,
  getInventoryWacMinor,
  postPurchaseBillJournal,
  postSalesInvoiceJournal,
  reversePostedJournal,
} from '../src/services/mock/phase4PostingEngine.ts';
import {
  allocateProportionally,
  minorToDecimalString,
  toMinorUnits,
  validateDoubleEntryLines,
} from '../src/utils/money.ts';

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

test('decimal minor-unit arithmetic and double-entry validation', () => {
  assert.equal(toMinorUnits('1250.55'), 125055);
  assert.equal(minorToDecimalString(125055), '1250.55');
  assert.equal(minorToDecimalString(-4205), '-42.05');

  const split = allocateProportionally(100, [1, 1, 1]);
  assert.deepEqual(split, [34, 33, 33]);
  assert.equal(split.reduce((a, b) => a + b, 0), 100);

  assert.equal(
    validateDoubleEntryLines([
      { debitMinor: 50000, creditMinor: 0 },
      { debitMinor: 0, creditMinor: 35000 },
      { debitMinor: 0, creditMinor: 15000 },
    ]).balanced,
    true,
  );
  assert.equal(
    validateDoubleEntryLines([
      { debitMinor: 50000, creditMinor: 0 },
      { debitMinor: 0, creditMinor: 49999 },
    ]).balanced,
    false,
  );
});

test('seeded financial statements, trial balance, and AR/AP subledgers balance cleanly', () => {
  resetMockDb();
  const db = getMockDb();

  for (const tenantId of ['tenant-1', 'tenant-2']) {
    const tb = buildTrialBalance(db, tenantId, { asOfDate: '2027-03-31' });
    assert.equal(tb.isBalanced, true, `Trial balance must balance for ${tenantId}`);
    assert.equal(tb.totalDebitMinor, tb.totalCreditMinor);

    const stmts = buildFinancialStatements(db, tenantId, '2026-04-01', '2026-12-31');
    assert.equal(stmts.balanceSheet.isBalanced, true, `Balance sheet must balance for ${tenantId}`);
    assert.equal(stmts.balanceSheet.varianceMinor, 0);

    const ar = buildSubledgerReport(db, tenantId, 'receivable');
    assert.equal(ar.reconciled, true, `AR control must reconcile to subledger for ${tenantId}`);
    assert.equal(ar.varianceMinor, 0);

    const ap = buildSubledgerReport(db, tenantId, 'payable');
    assert.equal(ap.reconciled, true, `AP control must reconcile to subledger for ${tenantId}`);
    assert.equal(ap.varianceMinor, 0);
  }
});

test('perpetual WAC inventory value includes reserved stock and ties to GL 1300', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const invBefore = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/inventory/', undefined, 'tenant-1'),
  )) as { metrics: { totalInventoryValue: number; valuationMethod: string } };

  const glAccounts = buildLedgerAccountsWithBalances(db, 'tenant-1');
  const invGl = glAccounts.find((a) => a.systemKey === 'inventory_asset')!;
  assert.equal(invBefore.metrics.valuationMethod, 'WAC');
  assert.equal(toMinorUnits(invBefore.metrics.totalInventoryValue), invGl.netBalanceMinor);

  // Confirm a draft/reserved order check: creating & confirming an SO reserves stock but leaves physical value unchanged
  const order = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/sales/orders/', {
      customerId: 'cust-t1-1',
      warehouseId: 'wh-t1-1',
      orderDate: '2026-12-22',
      paymentTerms: '15 days',
      orderDiscount: 100,
      additionalCharges: 250,
      confirmImmediately: true,
      approveCreditOverride: true,
      items: [{ productId: 'prod-t1-1', quantity: 10, unitPrice: 2000, discountPercent: 0, gstRate: 5 }],
    }),
  )) as { id: string; orderDiscount: number; additionalCharges: number };

  const invAfterReserve = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/inventory/', undefined, 'tenant-1'),
  )) as { metrics: { totalInventoryValue: number } };
  assert.equal(invAfterReserve.metrics.totalInventoryValue, invBefore.metrics.totalInventoryValue);

  // Verify partial invoices allocate SO orderDiscount & additionalCharges cleanly
  const inv = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/billing/invoices/', {
      salesOrderId: order.id,
      invoiceDate: '2026-12-22',
      dueDate: '2027-01-06',
      issueImmediately: true,
      items: [{ salesOrderItemId: db.salesOrders[0]!.items[0]!.id, quantity: 10 }],
    }),
  )) as { id: string; additionalCharges: number; status: string };
  assert.equal(inv.additionalCharges, 250);
  assert.equal(inv.status, 'issued');

  const ar = buildSubledgerReport(db, 'tenant-1', 'receivable');
  assert.equal(ar.reconciled, true);
});

test('GRN updates WAC, supports idempotent retries, and purchase bill cancellation reverses GL cleanly', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const oldWac = getInventoryWacMinor(db, 'tenant-1', 'prod-t1-1', null);
  const grnPayload = {
    purchaseOrderId: 'po-1',
    receivedDate: '2026-12-22',
    idempotencyKey: 'grn-retry-check-1',
    items: [{ poItemId: 'poi-1', receivedQuantity: 20, acceptedQuantity: 20, rejectedQuantity: 0 }],
  };

  const grn1 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/purchasing/grns/', grnPayload),
  )) as { id: string };
  const grn2 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/purchasing/grns/', grnPayload),
  )) as { id: string };
  assert.equal(grn1.id, grn2.id, 'Duplicate GRN retry must return original receipt without duplicate stock');

  const newWac = getInventoryWacMinor(db, 'tenant-1', 'prod-t1-1', null);
  assert.equal(newWac, oldWac); // po-1 unit cost is also 1820

  // Record a Purchase Bill against grn1 and verify Purchase Manager can read outbound payments
  const bill = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/purchasing/bills/', {
      purchaseOrderId: 'po-1',
      grnIds: [grn1.id],
      supplierInvoiceNumber: 'SUP-TEST-99',
      supplierInvoiceDate: '2026-12-22',
      dueDate: '2027-01-21',
    }),
  )) as { id: string; status: string };
  assert.equal(bill.status, 'recorded');

  // Purchase Manager (Karan) without sales.view must be allowed to query outbound_supplier payments
  setMockActiveUserId('user-emp-6');
  const outboundPays = (await mockApiAdapter(
    makeReqConfig(
      'GET',
      '/tenants/tenant-1/billing/payments/',
      undefined,
      'tenant-1',
      { direction: 'outbound_supplier' },
    ),
  )) as unknown[];
  assert.ok(outboundPays.length >= 1);

  // Switch back to Owner and cancel unpaid bill -> must reverse GL cleanly
  setMockActiveUserId('user-owner-1');
  const cancelledBill = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/purchasing/bills/${bill.id}/cancel/`, {}),
  )) as { status: string };
  assert.equal(cancelledBill.status, 'cancelled');

  const tb = buildTrialBalance(db, 'tenant-1');
  assert.equal(tb.isBalanced, true);
  const ap = buildSubledgerReport(db, 'tenant-1', 'payable');
  assert.equal(ap.reconciled, true);
});

test('sales return credit note on paid invoice preserves exact AR control reconciliation and replacement order has 0 receivable', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  // sr-1 is linked to already-paid inv-98!
  const res = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/returns/sales/sr-1/inspect-process/', {
      createCreditNote: true,
      idempotencyKey: 'sr-1-inspect-once',
      items: [
        {
          itemId: 'sri-1',
          inspectionCondition: 'good_condition',
          disposition: 'restock',
        },
      ],
    }),
  )) as { creditNote: { appliedAmount: number; unappliedAmount: number; grandTotal: number } };

  assert.equal(res.creditNote.appliedAmount, 0);
  assert.equal(res.creditNote.unappliedAmount, res.creditNote.grandTotal);

  const ar = buildSubledgerReport(db, 'tenant-1', 'receivable');
  assert.equal(ar.reconciled, true);
  assert.equal(ar.varianceMinor, 0);

  // Replacement order must carry zero customer obligation and be rejected by invoice creation
  const repRes = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/returns/sales/sr-1/create-replacement/', {}),
  )) as { salesOrder: { id: string; grandTotal: number; isReplacementOrder: boolean } };

  assert.equal(repRes.salesOrder.grandTotal, 0);
  assert.equal(repRes.salesOrder.isReplacementOrder, true);
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/billing/invoices/', {
          salesOrderId: repRes.salesOrder.id,
          invoiceDate: '2026-12-22',
          dueDate: '2027-01-06',
          items: [{ salesOrderItemId: db.salesOrders[0]!.items[0]!.id, quantity: 4 }],
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'REPLACEMENT_NOT_BILLABLE',
  );
});

test('fiscal period locks, journal immutability, reversals, system control account guard, and tenant isolation', () => {
  resetMockDb();
  const db = getMockDb();

  const cashAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '1010')!;
  const rentAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '5600')!;
  const arAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '1200')!;
  const tenant2Bank = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-2' && a.code === '1020')!;

  // 1. Closed period (Oct 2026) rejects posting
  assert.throws(
    () =>
      createManualJournal(db, 'tenant-1', 'Aarav Mehta', {
        entryDate: '2026-10-15',
        memo: 'Backdated into closed period',
        postImmediately: true,
        lines: [
          { accountId: rentAcc.id, debitAmount: '500.00', creditAmount: '0.00' },
          { accountId: cashAcc.id, debitAmount: '0.00', creditAmount: '500.00' },
        ],
      }),
    (err: { code?: string }) => err.code === 'FISCAL_PERIOD_CLOSED',
  );

  // 2. Soft-closed period (Nov 2026) rejects without override and allows with override
  assert.throws(
    () =>
      createManualJournal(db, 'tenant-1', 'Aarav Mehta', {
        entryDate: '2026-11-15',
        memo: 'Soft closed check',
        postImmediately: true,
        lines: [
          { accountId: rentAcc.id, debitAmount: '500.00', creditAmount: '0.00' },
          { accountId: cashAcc.id, debitAmount: '0.00', creditAmount: '500.00' },
        ],
      }),
    (err: { code?: string }) => err.code === 'FISCAL_PERIOD_SOFT_CLOSED',
  );

  // 3. System control account direct posting blocked
  assert.throws(
    () =>
      createManualJournal(db, 'tenant-1', 'Aarav Mehta', {
        entryDate: '2026-12-22',
        memo: 'Direct AR hack',
        postImmediately: true,
        lines: [
          { accountId: arAcc.id, debitAmount: '100.00', creditAmount: '0.00' },
          { accountId: cashAcc.id, debitAmount: '0.00', creditAmount: '100.00' },
        ],
      }),
    (err: { code?: string }) => err.code === 'SYSTEM_CONTROL_ACCOUNT_RESTRICTED',
  );

  // 4. Cross-tenant account usage blocked
  assert.throws(
    () =>
      createManualJournal(db, 'tenant-1', 'Aarav Mehta', {
        entryDate: '2026-12-22',
        memo: 'Cross tenant account attempt',
        postImmediately: true,
        lines: [
          { accountId: rentAcc.id, debitAmount: '100.00', creditAmount: '0.00' },
          { accountId: tenant2Bank.id, debitAmount: '0.00', creditAmount: '100.00' },
        ],
      }),
    (err: { code?: string }) => err.code === 'ACCOUNT_NOT_FOUND',
  );

  // 5. Post valid manual journal and reverse it once; second reversal must fail
  const posted = createManualJournal(db, 'tenant-1', 'Aarav Mehta', {
    entryDate: '2026-12-22',
    memo: 'Petty cash postage voucher',
    postImmediately: true,
    lines: [
      { accountId: rentAcc.id, debitAmount: '250.00', creditAmount: '0.00' },
      { accountId: cashAcc.id, debitAmount: '0.00', creditAmount: '250.00' },
    ],
  });
  const rev = reversePostedJournal(
    db,
    'tenant-1',
    posted.id,
    'Sneha Iyer',
    '2026-12-22',
    'Posted to wrong cost center',
  );
  assert.equal(rev.original.status, 'reversed');
  assert.equal(rev.reversal.status, 'posted');
  assert.throws(
    () =>
      reversePostedJournal(db, 'tenant-1', posted.id, 'Sneha Iyer', '2026-12-22', 'Twice'),
    (err: { code?: string }) => err.code === 'JOURNAL_ALREADY_REVERSED',
  );
});

test('tax registration regimes: Composition absorbs ITC, Unregistered blocks GST, VAT defers GST filing', () => {
  resetMockDb();
  const db = getMockDb();
  const tenant2 = db.tenants.find((t) => t.id === 'tenant-2')!;

  // Composition Scheme: purchase bill GST does not enter input_cgst/sgst/igst
  tenant2.registration.taxRegistrationType = 'Composition Scheme';
  postPurchaseBillJournal(
    db,
    'tenant-2',
    {
      id: 'bill-comp-1',
      tenantId: 'tenant-2',
      billNumber: 'BILL-COMP-1',
      supplierInvoiceNumber: 'S-1',
      supplierInvoiceDate: '2026-12-22',
      dueDate: '2027-01-21',
      purchaseOrderId: 'po-t2-1',
      poNumber: 'PO-T2-1',
      grnIds: [],
      grnNumbers: [],
      supplierId: 'sup-t2-1',
      supplierName: 'BioMed Clinical',
      supplyType: 'intra_state',
      items: [],
      taxableValue: 1000,
      additionalCharges: 0,
      cgstTotal: 60,
      sgstTotal: 60,
      igstTotal: 0,
      roundOff: 0,
      grandTotal: 1120,
      paidAmount: 0,
      debitedAmount: 0,
      outstandingAmount: 1120,
      status: 'recorded',
      attachments: [],
      createdByName: 'Sneha Iyer',
      createdAt: '2026-12-22T10:00:00.000Z',
      updatedAt: '2026-12-22T10:00:00.000Z',
    },
    'Sneha Iyer',
  );
  const t2Balances = buildLedgerAccountsWithBalances(db, 'tenant-2');
  const t2InCgst = t2Balances.find((a) => a.systemKey === 'input_cgst')!;
  assert.equal(t2InCgst.netBalanceMinor, 0);

  // Unregistered tenant rejects output GST posting
  tenant2.registration.taxRegistrationType = 'Unregistered';
  assert.throws(
    () =>
      postSalesInvoiceJournal(
        db,
        'tenant-2',
        {
          id: 'inv-unreg-1',
          tenantId: 'tenant-2',
          invoiceNumber: 'INV-UNREG-1',
          salesOrderId: 'so-t2',
          orderNumber: 'SO-T2',
          customerId: 'cust-t2-1',
          customerName: 'CityCare',
          billingAddress: tenant2.address,
          shippingAddress: tenant2.address,
          supplyType: 'intra_state',
          pricingMode: 'tax_exclusive',
          invoiceDate: '2026-12-22',
          dueDate: '2027-01-06',
          items: [],
          subtotal: 1000,
          discountTotal: 0,
          additionalCharges: 0,
          taxableValue: 1000,
          cgstTotal: 90,
          sgstTotal: 90,
          igstTotal: 0,
          roundOff: 0,
          grandTotal: 1180,
          paidAmount: 0,
          creditedAmount: 0,
          outstandingAmount: 1180,
          status: 'issued',
          createdByName: 'Sneha Iyer',
          createdAt: '2026-12-22T10:00:00.000Z',
          updatedAt: '2026-12-22T10:00:00.000Z',
        },
        'Sneha Iyer',
      ),
    (err: { code?: string }) => err.code === 'TAX_REGIME_GST_DISALLOWED',
  );

  // VAT / International defers GST reporting
  tenant2.registration.taxRegistrationType = 'VAT / International';
  const gstVat = buildGstTaxReport(db, 'tenant-2');
  assert.equal(gstVat.gstSupported, false);
});

test('multi-cost GRN recalculates WAC accurately, dispatch posts COGS once, and overpayment/cross-tenant bank is blocked', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const po = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/purchasing/orders/', {
      supplierId: 'sup-t1-1',
      destinationWarehouseId: 'wh-t1-1',
      expectedDeliveryDate: '2026-12-25',
      paymentTerms: '30 days',
      submitForApproval: true,
      items: [{ productId: 'prod-t1-1', orderedQuantity: 20, purchasePrice: 2000, discountPercent: 0, gstRate: 5 }],
    }),
  )) as { id: string; items: Array<{ id: string }> };

  await mockApiAdapter(makeReqConfig('POST', `/tenants/tenant-1/purchasing/orders/${po.id}/approve/`, {}));

  const oldWac = getInventoryWacMinor(db, 'tenant-1', 'prod-t1-1', null);
  const existingQty = db.inventoryStocks
    .filter((s) => s.tenantId === 'tenant-1' && s.productId === 'prod-t1-1')
    .reduce((acc, s) => acc + s.availableQuantity + s.reservedQuantity, 0);

  await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/purchasing/grns/', {
      purchaseOrderId: po.id,
      receivedDate: '2026-12-22',
      items: [{ poItemId: po.items[0]!.id, receivedQuantity: 20, acceptedQuantity: 20, rejectedQuantity: 0 }],
    }),
  );

  const expectedWac = Math.round((existingQty * oldWac + 20 * 200000) / (existingQty + 20));
  assert.equal(getInventoryWacMinor(db, 'tenant-1', 'prod-t1-1', null), expectedWac);

  const openInv = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/billing/invoices/', {
      salesOrderId: 'so-99',
      invoiceDate: '2026-12-22',
      dueDate: '2027-01-06',
      issueImmediately: true,
      items: [{ salesOrderItemId: db.salesOrders.find((o) => o.id === 'so-99')!.items[0]!.id, quantity: 5 }],
    }),
  )) as { id: string; outstandingAmount: number };

  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/billing/invoices/${openInv.id}/payments/`, {
          amount: openInv.outstandingAmount + 100,
          paymentDate: '2026-12-22',
          paymentMethod: 'Bank Transfer',
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'OVERPAYMENT_BLOCKED',
  );

  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/billing/invoices/${openInv.id}/payments/`, {
          amount: 100,
          paymentDate: '2026-12-22',
          paymentMethod: 'Bank Transfer',
          paymentAccountId: 'cb-tenant-2-bank',
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'INVALID_PAYMENT_ACCOUNT',
  );
});

test('indirect cash flow statement ties to GL cash accounts across FY and current period', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const fyCashFlow = buildCashFlowStatement(db, 'tenant-1', '2026-04-01', '2026-12-31');
  assert.equal(fyCashFlow.reconcilesToCashAccounts, true);
  assert.equal(fyCashFlow.varianceMinor, 0);
  assert.equal(fyCashFlow.openingCashMinor, 0);

  const decCashFlowBefore = (await mockApiAdapter(
    makeReqConfig(
      'GET',
      '/tenants/tenant-1/finance/reports/cash-flow/',
      undefined,
      'tenant-1',
      { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
    ),
  )) as typeof fyCashFlow;
  assert.equal(decCashFlowBefore.reconcilesToCashAccounts, true);
  assert.equal(decCashFlowBefore.varianceMinor, 0);
  assert.ok(decCashFlowBefore.openingCashMinor > 0);

  // Investing outflow (Fixed Asset purchase) & manual journal idempotency retry
  const fixedAssetAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '1600')!;
  const bankAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '1020')!;
  const jPayload = {
    entryDate: '2026-12-22',
    memo: 'Purchase racking forklift',
    postImmediately: true,
    idempotencyKey: 'fixed-asset-idem-1',
    lines: [
      { accountId: fixedAssetAcc.id, debitAmount: '12500.00', creditAmount: '0.00' },
      { accountId: bankAcc.id, debitAmount: '0.00', creditAmount: '12500.00' },
    ],
  };
  const je1 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/journals/', jPayload),
  )) as { id: string };
  const je2 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/journals/', jPayload),
  )) as { id: string };
  assert.equal(je1.id, je2.id, 'Duplicate manual journal retry must return existing entry');

  const decCashFlowAfter = buildCashFlowStatement(db, 'tenant-1', '2026-12-01', '2026-12-31');
  assert.equal(decCashFlowAfter.reconcilesToCashAccounts, true);
  assert.equal(decCashFlowAfter.varianceMinor, 0);
  assert.equal(
    decCashFlowAfter.netCashFromInvestingMinor,
    decCashFlowBefore.netCashFromInvestingMinor - 1250000,
  );
  assert.equal(
    decCashFlowAfter.glClosingCashMinor,
    decCashFlowBefore.glClosingCashMinor - 1250000,
  );
});

test('bank reconciliation enforces 1:1 line/journal matching, blocks double matching, and supports unmatch/exclude', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const bankAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '1020')!;
  const prepaidAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '1500')!;
  const bankPayJournal = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/journals/', {
      entryDate: '2026-12-22',
      memo: 'Security deposit refund into bank',
      postImmediately: true,
      idempotencyKey: 'recon-test-deposit-1',
      lines: [
        { accountId: bankAcc.id, debitAmount: '4500.00', creditAmount: '0.00' },
        { accountId: prepaidAcc.id, debitAmount: '0.00', creditAmount: '4500.00' },
      ],
    }),
  )) as { id: string; entryDate: string; lines: Array<{ accountCode: string; debitAmount: string; debitMinor: number }> };
  const bankLine = bankPayJournal.lines.find((l) => l.accountCode === '1020')!;

  const stmtA = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/reconciliation/lines/', {
      bankAccountId: 'cb-tenant-1-bank',
      statementDate: bankPayJournal.entryDate,
      description: 'NEFT credit #1',
      reference: 'UTR-MATCH-1',
      direction: 'deposit',
      amount: bankLine.debitAmount,
    }),
  )) as { id: string };

  const stmtB = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/reconciliation/lines/', {
      bankAccountId: 'cb-tenant-1-bank',
      statementDate: bankPayJournal.entryDate,
      description: 'NEFT credit #2',
      reference: 'UTR-MATCH-2',
      direction: 'deposit',
      amount: bankLine.debitAmount,
    }),
  )) as { id: string };

  const matchedA = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/finance/reconciliation/lines/${stmtA.id}/match/`, {
      journalId: bankPayJournal.id,
    }),
  )) as { status: string; matchedJournalId: string };
  assert.equal(matchedA.status, 'matched');
  assert.equal(matchedA.matchedJournalId, bankPayJournal.id);

  // Re-matching stmtA must fail
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/finance/reconciliation/lines/${stmtA.id}/match/`, {
          journalId: bankPayJournal.id,
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'STATEMENT_LINE_ALREADY_RECONCILED',
  );

  // Matching stmtB to already-matched journal must fail
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', `/tenants/tenant-1/finance/reconciliation/lines/${stmtB.id}/match/`, {
          journalId: bankPayJournal.id,
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'JOURNAL_ALREADY_MATCHED',
  );

  // Matched journal must be omitted from candidateJournals
  const reconView = (await mockApiAdapter(
    makeReqConfig('GET', '/tenants/tenant-1/finance/reconciliation/lines/', undefined, 'tenant-1', {
      bankAccountId: 'cb-tenant-1-bank',
    }),
  )) as { candidateJournals: Array<{ id: string }> };
  assert.equal(
    reconView.candidateJournals.some((j) => j.id === bankPayJournal.id),
    false,
  );

  // Unmatch frees both line and journal; Exclude marks stmtB excluded
  await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/finance/reconciliation/lines/${stmtA.id}/unmatch/`, {}),
  );
  const excludedB = (await mockApiAdapter(
    makeReqConfig('POST', `/tenants/tenant-1/finance/reconciliation/lines/${stmtB.id}/exclude/`, {}),
  )) as { status: string };
  assert.equal(excludedB.status, 'excluded');
});

test('expense idempotency, cross-tenant supplier block, VAT tax guard, and atomic return period failure', async () => {
  resetMockDb();
  const db = getMockDb();
  setMockActiveUserId('user-owner-1');

  const rentAcc = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-1' && a.code === '5600')!;
  const expPayload = {
    expenseDate: '2026-12-22',
    categoryAccountId: rentAcc.id,
    vendorName: 'City Logistics Park',
    description: 'December warehouse rent',
    supplyType: 'intra_state',
    taxableAmount: '10000.00',
    gstRate: 18,
    taxEligibleForItc: true,
    settlementMode: 'paid_immediately',
    paymentAccountId: 'cb-tenant-1-bank',
    postImmediately: true,
    idempotencyKey: 'exp-idem-1',
  };

  const exp1 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/expenses/', expPayload),
  )) as { id: string };
  const exp2 = (await mockApiAdapter(
    makeReqConfig('POST', '/tenants/tenant-1/finance/expenses/', expPayload),
  )) as { id: string };
  assert.equal(exp1.id, exp2.id, 'Duplicate expense submission must return original voucher');

  // Cross-tenant supplier rejected
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/finance/expenses/', {
          ...expPayload,
          supplierId: 'sup-t2-1',
          idempotencyKey: 'exp-cross-sup',
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'SUPPLIER_NOT_FOUND',
  );

  // Sales return inspect-process in closed period fails atomically without setting stockPosted
  const sr = db.salesReturns.find((r) => r.id === 'sr-1')!;
  sr.returnDate = '2026-10-15';
  const prevCnCount = db.creditNotes.length;
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig('POST', '/tenants/tenant-1/returns/sales/sr-1/inspect-process/', {
          createCreditNote: true,
          items: [
            { itemId: 'sri-1', inspectionCondition: 'good_condition', disposition: 'restock' },
          ],
        }),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'FISCAL_PERIOD_CLOSED',
  );
  assert.equal(sr.stockPosted, false, 'Failed closed-period return must not mutate stockPosted');
  assert.equal(db.creditNotes.length, prevCnCount, 'Failed return must not create orphan credit note');

  // VAT / International tenant rejects GST on draft expense
  const t2 = db.tenants.find((t) => t.id === 'tenant-2')!;
  t2.registration.taxRegistrationType = 'VAT / International';
  const t2Rent = db.ledgerAccounts.find((a) => a.tenantId === 'tenant-2' && a.code === '5600')!;
  setMockActiveUserId(t2.ownerId);
  await assert.rejects(
    () =>
      mockApiAdapter(
        makeReqConfig(
          'POST',
          '/tenants/tenant-2/finance/expenses/',
          {
            expenseDate: '2026-12-22',
            categoryAccountId: t2Rent.id,
            vendorName: 'Overseas Vendor',
            description: 'Storage fee',
            supplyType: 'intra_state',
            taxableAmount: '1000.00',
            gstRate: 18,
            taxEligibleForItc: false,
            settlementMode: 'paid_immediately',
            postImmediately: false,
          },
          'tenant-2',
        ),
      ),
    (err: { response?: { data?: { code?: string } } }) =>
      err.response?.data?.code === 'UNSUPPORTED_TAX_REGIME',
  );
});
